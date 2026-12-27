import { randomUUID } from 'node:crypto';
import { Temporal } from '@js-temporal/polyfill';
import { join } from 'node:path';
import { rm } from 'node:fs/promises';
import {
  db,
  media,
  now,
  activeOrder,
  session,
  currentPreview,
  publicShow,
  record,
  transaction,
  setState,
} from './store.mjs';
import { LIBRARY_TOPIC_LIMIT, TOPICS, normalizeTimeZone, validateProfile, validateTopics } from './editorial.mjs';
import { enhancePrompt, researchProgram, writeProgram } from './program.mjs';
import { narrate } from './narration.mjs';
import { removeRecording } from './audio-storage.mjs';

const running = new Set();
const key = process.env.OPENAI_API_KEY;
export const generationAvailable = process.env.EDITORIAL_PROVIDER === 'vertex'
  ? !!process.env.GOOGLE_CLOUD_PROJECT && !!process.env.AUDIO_SPEECH_PROVIDER
  : !!key;

const nextDue = db.prepare('SELECT due_at FROM episode_schedule ORDER BY due_at LIMIT 1');
const dueSessions = db.prepare('SELECT session_id FROM episode_schedule WHERE due_at<=? ORDER BY due_at LIMIT 100');
const setDue = db.prepare('INSERT OR REPLACE INTO episode_schedule(session_id,due_at) VALUES(?,?)');
let timer;
let scheduledAt;

function armScheduler() {
  const due = nextDue.get()?.due_at;
  if (scheduledAt === due) return;
  clearTimeout(timer);
  scheduledAt = due;
  if (due === undefined) return;
  timer = setTimeout(() => {
    scheduledAt = undefined;
    for (const { session_id } of dueSessions.all(Date.now())) {
      transaction(() => enqueueEpisode(session(session_id)));
    }
    processQueue();
    armScheduler();
  }, Math.max(0, due - Date.now())).unref();
}

export function enqueueEpisode(s) {
  const order = activeOrder(s.id);
  if (!order) {
    db.prepare('DELETE FROM episode_schedule WHERE session_id=?').run(s.id);
    return;
  }
  const profile = JSON.parse(s.profile);
  const timeZone = normalizeTimeZone(profile.timezone);
  const today = Temporal.Now.plainDateISO(timeZone);
  const day = today.toString();
  const delivery = today.toZonedDateTime({ timeZone, plainTime: profile.time });
  const last = db.prepare('SELECT day FROM episodes WHERE session_id=? ORDER BY day DESC LIMIT 1').get(s.id);
  const shouldGenerate = !last || (last.day < day && delivery.epochMilliseconds <= Date.now());
  if (shouldGenerate) {
    db.prepare(
      "INSERT OR IGNORE INTO episodes(id,session_id,day,created,status,content) VALUES(?,?,?,?,'generating','{}')",
    ).run(randomUUID(), s.id, day, now());
  }
  const next = shouldGenerate || last.day >= day
    ? today.add({ days: 1 }).toZonedDateTime({ timeZone, plainTime: profile.time })
    : delivery;
  setDue.run(s.id, Math.min(next.epochMilliseconds, order.expires));
}

function showTopics(s) {
  const saved = db.prepare('SELECT * FROM show_topics WHERE session_id=?').get(s.id);
  const completed = db.prepare(
    `SELECT count(*) AS total FROM episodes WHERE session_id=? AND status='ready'
     AND (position >= duration * 0.9 OR id IN (SELECT episode_id FROM episode_completions))`,
  ).get(s.id).total;
  return {
    ids: saved ? JSON.parse(saved.topics) : JSON.parse(s.profile).topics,
    version: saved?.version ?? 0,
    canEdit: completed >= 3,
  };
}

export function updateShowTopics(s, { topics, version }) {
  const current = showTopics(s);
  if (!current.canEdit) throw Error('Finish three episodes to edit your topics.');
  if (version !== current.version) {
    throw Object.assign(Error('Your topics changed. Reopen the editor.'), { status: 409 });
  }
  validateTopics(topics, LIBRARY_TOPIC_LIMIT);
  if (topics.join() === current.ids.join()) return;
  const last = db.prepare('SELECT max(day) AS day FROM episodes WHERE session_id=?').get(s.id);
  // Keep the original preview revision and any episode already in production intact.
  db.prepare(
    'INSERT OR REPLACE INTO show_topics(session_id,topics,version,after_day) VALUES(?,?,?,?)',
  ).run(s.id, JSON.stringify(topics), version + 1, last.day);
}

function labels(ids) {
  return ids.map(id => TOPICS.find(item => item.id === id).label);
}

export function libraryFor(s, order) {
  const preview = currentPreview(s);
  const show = publicShow(JSON.parse(preview.content));
  const profile = JSON.parse(s.profile);
  const topics = showTopics(s);
  const rows = db.prepare('SELECT * FROM episodes WHERE session_id=? ORDER BY day DESC').all(s.id);
  const episodes = rows.map((row, index) => {
    const content = JSON.parse(row.content);
    const playable = row.status === 'ready';
    return {
      id: row.id,
      number: rows.length - index,
      status: row.status,
      date: row.day,
      title: content.title || (!topics.version && show.episodes[rows.length - 1 - index]?.title) || 'Your next episode',
      description: content.description,
      topics: content.topics || (topics.version ? labels(topics.ids) : show.episodes[0].topics),
      saved: !!row.saved,
      feedback: row.feedback,
      position: row.position,
      audio: playable ? '/api/audio/' + row.id : null,
      minutes: playable ? Math.round(row.duration / 60) : null,
    };
  });
  const scheduled = db.prepare('SELECT due_at FROM episode_schedule WHERE session_id=?').get(s.id);
  const timeZone = normalizeTimeZone(profile.timezone);
  const nextDate = scheduled && scheduled.due_at < order.expires
    ? Temporal.Instant.fromEpochMilliseconds(scheduled.due_at).toZonedDateTimeISO(timeZone).toPlainDate().toString()
    : Temporal.PlainDate.from(rows[0]?.day || Temporal.Now.plainDateISO(timeZone)).add({ days: 1 }).toString();
  const day = new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' }).format(
    new Date(nextDate),
  );
  const time = new Intl.DateTimeFormat('en-US', {
    hour: 'numeric',
    minute: '2-digit',
    timeZone: 'UTC',
  }).format(new Date('2000-01-01T' + profile.time + ':00Z'));
  return {
    show: { ...show, episodes: topics.version ? [] : show.episodes, audio: '/api/audio/' + preview.id },
    topics,
    episodes,
    subscription: {
      cancelAt: order.cancel_at ? new Date(order.cancel_at).toLocaleDateString('en-US') : null,
    },
    nextDelivery: day + ' at ' + time + ' · ' + normalizeTimeZone(profile.timezone),
  };
}

function contextFor(s, job, profile) {
  const preview = JSON.parse(currentPreview(s).content);
  const saved = db.prepare('SELECT * FROM show_topics WHERE session_id=? AND after_day<?').get(s.id, job.day);
  if (saved) profile.topics = JSON.parse(saved.topics);
  const previous = db
    .prepare(
      "SELECT content,feedback,saved FROM episodes WHERE session_id=? AND day<? AND status='ready' ORDER BY day DESC LIMIT 30",
    )
    .all(s.id, job.day)
    .map((row) => {
      const { title, topics, description } = JSON.parse(row.content);
      return { title, topics, description, feedback: row.feedback, saved: !!row.saved };
    });
  return {
    show: saved ? { name: preview.name, cover: preview.cover } : publicShow(preview),
    next: saved ? null : preview.episodes[previous.length] || null,
    opening: previous.length ? null : preview.script,
    recent: previous,
    date: job.day,
  };
}

async function runJob(table, job) {
  const s = session(job.session_id);
  if (!s) return;
  const preview = table === 'previews';
  const started = Date.now();
  const filepath = join(media, job.id + '.mp3');
  const saveContent = db.prepare(`UPDATE ${table} SET content=? WHERE id=? AND status='generating'`);
  function checkpoint(data) {
    const updated = saveContent.run(JSON.stringify(data), job.id);
    if (!updated.changes || (!preview && !activeOrder(s.id))) throw Error('The job is no longer active.');
  }
  try {
    const profile = validateProfile(JSON.parse(s.profile), true, LIBRARY_TOPIC_LIMIT);
    const context = preview ? null : contextFor(s, job, profile);
    let content = JSON.parse(job.content);
    if (!content.script) {
      const plan = content.plan || (await enhancePrompt(key, profile, context));
      checkpoint({ plan });
      const research = content.research || (await researchProgram(key, plan, context));
      checkpoint({ plan, research });
      content = await writeProgram(key, plan, research, context);
      checkpoint(content);
    }
    const duration = await narrate(key, content.script, filepath, preview ? null : profile.duration, job);
    transaction(() => {
      if (!session(s.id) || (!preview && !activeOrder(s.id))) throw Error('The job is no longer active.');
      db.prepare(`UPDATE ${table} SET status='ready',duration=?,error=NULL WHERE id=?`).run(duration, job.id);
      if (preview)
        db.prepare("UPDATE sessions SET step='checkout',updated=? WHERE id=? AND step='generate'").run(
          now(),
          s.id,
        );
      record(
        s,
        preview ? 'preview_generation_completed' : 'episode_generated',
        { outcome: 'succeeded', elapsed_ms: Date.now() - started, audio_seconds: Math.round(duration) },
        'server',
      );
    });
  } catch (error) {
    if (process.env.PODFORME_MOBILE_TEST === '1') console.error('Generation failed:', error.message.slice(0, 160));
    await removeRecording(job.id, s.id).catch(() => console.error('Could not remove the failed recording.'));
    await rm(filepath, { force: true });
    db.prepare(`UPDATE ${table} SET status='failed',error=? WHERE id=?`).run(
      'Your choices are saved. Try again to finish your show.',
      job.id,
    );
    if (session(s.id))
      record(
        s,
        preview ? 'preview_generation_completed' : 'episode_generated',
        { outcome: 'failed', elapsed_ms: Date.now() - started },
        'server',
      );
  }
}

export function processQueue() {
  if (!generationAvailable) return;
  armScheduler();
  for (const table of ['previews', 'episodes']) {
    const rows = db
      .prepare(`SELECT * FROM ${table} WHERE status='generating'
        ${table === 'episodes' ? "AND EXISTS (SELECT 1 FROM orders WHERE session_id=episodes.session_id AND status='active' AND expires>?)" : ''}
        ORDER BY created LIMIT 3`)
      .all(...(table === 'episodes' ? [Date.now()] : []));
    for (const job of rows) {
      if (running.size >= 3) return;
      if (running.has(job.id)) continue;
      if (table === 'episodes' && !activeOrder(job.session_id)) continue;
      running.add(job.id);
      void runJob(table, job)
        .catch(() => console.error('PodForMe could not persist an episode.'))
        .finally(() => {
          running.delete(job.id);
          processQueue();
        });
    }
  }
}

export function generatePreview(s, profile) {
  const prior = currentPreview(s);
  if (prior && prior.status !== 'failed') return;
  if (!generationAvailable)
    throw Object.assign(Error('Show creation is temporarily unavailable. Your answers are saved.'), {
      status: 503,
    });
  if (prior) {
    db.prepare("UPDATE previews SET status='generating',error=NULL WHERE id=?").run(prior.id);
  } else {
    const safe = validateProfile(profile, true);
    s = setState(s, safe, 'generate');
    db.prepare(
      "INSERT INTO previews(id,session_id,rev,status,content,created) VALUES(?,?,?,'generating','{}',?)",
    ).run(randomUUID(), s.id, s.rev, now());
  }
  record(s, 'preview_generation_started', {}, 'server');
}

export function schedule() {
  if (!generationAvailable) return;
  // Recover older accounts and missed deliveries once at startup.
  for (const item of db
    .prepare(`SELECT orders.session_id FROM orders LEFT JOIN episode_schedule USING(session_id)
      WHERE status='active' AND expires>? AND (due_at IS NULL OR due_at<=?)`)
    .all(Date.now(), Date.now())) {
    transaction(() => enqueueEpisode(session(item.session_id)));
  }
  processQueue();
}
