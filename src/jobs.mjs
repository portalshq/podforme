import { shareStats } from './advocacy.mjs';
import { episodeReady, day, sendPreviewBackup } from './lifecycle.mjs';
import { randomUUID } from 'node:crypto';
import { waitUntil } from '@vercel/functions';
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
  publicSources,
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

async function armScheduler() {
  const due = (await nextDue.get())?.due_at;
  if (scheduledAt === due) return;
  clearTimeout(timer);
  scheduledAt = due;
  if (due === undefined) return;
  timer = setTimeout(async () => {
    scheduledAt = undefined;
    for (const { session_id } of await dueSessions.all(Date.now())) {
      await transaction(async () => await enqueueEpisode(await session(session_id)));
    }
    await processQueue();
    await armScheduler();
  }, Math.max(0, due - Date.now())).unref();
}

export async function enqueueEpisode(s) {
  const order = await activeOrder(s.id);
  if (!order) {
    await db.prepare('DELETE FROM episode_schedule WHERE session_id=?').run(s.id);
    return;
  }
  const profile = JSON.parse(s.profile);
  const timeZone = normalizeTimeZone(profile.timezone);
  const today = Temporal.Now.plainDateISO(timeZone);
  const day = today.toString();
  const delivery = today.toZonedDateTime({ timeZone, plainTime: profile.time });
  const last = await db.prepare('SELECT day FROM episodes WHERE session_id=? ORDER BY day DESC LIMIT 1').get(s.id);
  const shouldGenerate = !last || (last.day < day && delivery.epochMilliseconds <= Date.now());
  if (shouldGenerate) {
    await db.prepare(
      "INSERT OR IGNORE INTO episodes(id,session_id,day,created,status,content) VALUES(?,?,?,?,'generating','{}')",
    ).run(randomUUID(), s.id, day, now());
  }
  const next = shouldGenerate || last.day >= day
    ? today.add({ days: 1 }).toZonedDateTime({ timeZone, plainTime: profile.time })
    : delivery;
  await setDue.run(s.id, Math.min(next.epochMilliseconds, order.expires));
}

async function showTopics(s) {
  const saved = await db.prepare('SELECT * FROM show_topics WHERE session_id=?').get(s.id);
  const completed = (await db.prepare(
    `SELECT count(*) AS total FROM episodes WHERE session_id=? AND status='ready'
     AND (position >= duration * 0.9 OR id IN (SELECT episode_id FROM episode_completions))`,
  ).get(s.id)).total;
  return {
    ids: saved ? JSON.parse(saved.topics) : JSON.parse(s.profile).topics,
    version: saved?.version ?? 0,
    canEdit: completed >= 3,
  };
}

export async function updateShowTopics(s, { topics, version }) {
  const current = await showTopics(s);
  if (!current.canEdit) throw Error('Finish three episodes to edit your topics.');
  if (version !== current.version) {
    throw Object.assign(Error('Your topics changed. Reopen the editor.'), { status: 409 });
  }
  validateTopics(topics, LIBRARY_TOPIC_LIMIT);
  if (topics.join() === current.ids.join()) return;
  const last = await db.prepare('SELECT max(day) AS day FROM episodes WHERE session_id=?').get(s.id);
  // Keep the original preview revision and any episode already in production intact.
  await db.prepare(
    'INSERT OR REPLACE INTO show_topics(session_id,topics,version,after_day) VALUES(?,?,?,?)',
  ).run(s.id, JSON.stringify(topics), version + 1, last.day);
}

function labels(ids) {
  return ids.map(id => TOPICS.find(item => item.id === id).label);
}

export async function libraryFor(s, order) {
  const [preview, topics, rows, scheduled] = await Promise.all([
    currentPreview(s), showTopics(s),
    db.prepare('SELECT * FROM episodes WHERE session_id=? ORDER BY day DESC').all(s.id),
    db.prepare('SELECT due_at FROM episode_schedule WHERE session_id=?').get(s.id),
  ]);
  const previewContent = JSON.parse(preview.content);
  const show = publicShow(previewContent);
  const profile = JSON.parse(s.profile);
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
      sources: row.status === 'failed' ? [] : publicSources(content),
      topics: content.topics || (topics.version ? labels(topics.ids) : show.episodes[0].topics),
      saved: !!row.saved,
      feedback: row.feedback,
      position: row.position,
      audio: playable ? '/api/audio/' + row.id : null,
      minutes: playable ? Math.round(row.duration / 60) : null,
    };
  });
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
    show: {
      ...show,
      episodes: topics.version ? [] : show.episodes,
      audio: '/api/audio/' + preview.id,
      sources: publicSources(previewContent),
    },
    topics,
    episodes,
    subscription: {
      gift: order.price_id === 'gift',
      cancelAt: order.price_id === 'gift' ? new Date(order.expires).toLocaleDateString('en-US') : order.cancel_at ? new Date(order.cancel_at).toLocaleDateString('en-US') : null,
    },
    nextDelivery: day + ' at ' + time + ' · ' + normalizeTimeZone(profile.timezone),
  };
}

async function contextFor(s, job, profile) {
  const preview = JSON.parse((await currentPreview(s)).content);
  const saved = await db.prepare('SELECT * FROM show_topics WHERE session_id=? AND after_day<?').get(s.id, job.day);
  if (saved) profile.topics = JSON.parse(saved.topics);
  const previous = (await db
    .prepare(
      "SELECT content,feedback,saved FROM episodes WHERE session_id=? AND day<? AND status='ready' ORDER BY day DESC LIMIT 30",
    )
    .all(s.id, job.day))
    .map((row) => {
      const { title, topics, description } = JSON.parse(row.content);
      return { title, topics, description, feedback: row.feedback, saved: !!row.saved };
    });
  const last = previous[0];
  const adaptation = last?.feedback ? {
    title: last.title, value: last.feedback,
    direction: last.feedback === 'more' ? 'go deeper with a concrete case study' : 'move past that angle and try a different example',
  } : null;
  const weekend = Temporal.PlainDate.from(job.day).dayOfWeek === 6 &&
    !!await db.prepare('SELECT 1 FROM testimonials WHERE session_id=? AND received>?').get(s.id, Date.now() - 30 * day);
  if (weekend) profile.duration = 25;
  const perks = (await shareStats(s.id)).perks;
  return {
    adaptation, weekend,
    foundingFormat: perks?.format ? {
      name: perks.formatName,
      instructions: process.env.FOUNDING_PORTALS_FORMAT_INSTRUCTIONS || 'Use a concrete observation, an opposing interpretation and a practical experiment.',
    } : null,
    foundingVoice: !!perks?.voice && !!process.env.FOUNDING_VOICE_ID,
    show: saved ? { name: preview.name, cover: preview.cover } : publicShow(preview),
    next: saved ? null : preview.episodes[previous.length] || null,
    opening: previous.length ? null : preview.script,
    recent: previous,
    date: job.day,
  };
}

async function runJob(table, job) {
  const s = await session(job.session_id);
  if (!s) return;
  const preview = table === 'previews';
  const started = Date.now();
  const filepath = join(media, job.id + '.mp3');
  const saveContent = db.prepare(`UPDATE ${table} SET content=? WHERE id=? AND status='generating'`);
  async function checkpoint(data) {
    const updated = await saveContent.run(JSON.stringify(data), job.id);
    if (!updated.changes || (!preview && !await activeOrder(s.id))) throw Error('The job is no longer active.');
  }
  try {
    const saved = JSON.parse(s.profile);
    // Earlier shows saved only format IDs. Keep those preferences usable for existing subscribers.
    const guide = saved.conceptGuide ?? (saved.concepts ?? []).map(id => ({ id, format: id }));
    const profile = validateProfile(saved, true, LIBRARY_TOPIC_LIMIT, guide);
    const context = preview ? null : JSON.parse(job.content).context || await contextFor(s, job, profile);
    if (context?.weekend) profile.duration = 25;
    let content = JSON.parse(job.content);
    if (!preview && !content.context) {
      content.context = context;
      await checkpoint(content);
    }
    if (!content.script) {
      const plan = content.plan || (await enhancePrompt(key, profile, context));
      await checkpoint({ plan, context });
      const research = content.research || (await researchProgram(key, plan, context));
      await checkpoint({ plan, research, context });
      content = await writeProgram(key, plan, research, context);
      if (!preview) content.context = context;
      await checkpoint(content);
    }
    const duration = await narrate(key, content.script, filepath, preview ? null : profile.duration, job, context?.foundingVoice ? process.env.FOUNDING_VOICE_ID : undefined);
    await transaction(async () => {
      if (!await session(s.id) || (!preview && !await activeOrder(s.id))) throw Error('The job is no longer active.');
      await db.prepare(`UPDATE ${table} SET status='ready',duration=?,error=NULL WHERE id=?`).run(duration, job.id);
      if (!preview) await episodeReady(s, job.id, context.adaptation);
      if (preview)
        await db.prepare("UPDATE sessions SET step='checkout',updated=? WHERE id=? AND step='generate'").run(
          now(),
          s.id,
        );
      await record(
        s,
        preview ? 'preview_generation_completed' : 'episode_generated',
        { outcome: 'succeeded', elapsed_ms: Date.now() - started, audio_seconds: Math.round(duration) },
        'server',
      );
    });
    if (preview) await sendPreviewBackup(s, job.id).catch(() => {
      console.error('Could not send the preview backup link.');
    });
  } catch (error) {
    if (process.env.PODFORME_MOBILE_TEST === '1') console.error('Generation failed:', error.message.slice(0, 160));
    await removeRecording(job.id, s.id).catch(() => console.error('Could not remove the failed recording.'));
    await rm(filepath, { force: true });
    await db.prepare(`UPDATE ${table} SET status='failed',error=? WHERE id=?`).run(
      'Your choices are saved. Try again to finish your show.',
      job.id,
    );
    if (await session(s.id))
      await record(
        s,
        preview ? 'preview_generation_completed' : 'episode_generated',
        { outcome: 'failed', elapsed_ms: Date.now() - started },
        'server',
      );
  }
}

export async function processQueue() {
  if (!generationAvailable) return;
  if (!process.env.VERCEL) await armScheduler();
  for (const table of ['previews', 'episodes']) {
    const rows = await db
      .prepare(`SELECT * FROM ${table} WHERE status='generating'
        ${table === 'episodes' ? "AND (EXISTS (SELECT 1 FROM orders WHERE session_id=episodes.session_id AND status='active' AND expires>?) OR EXISTS (SELECT 1 FROM referral_claims WHERE recipient=episodes.session_id AND gift_until>?) OR EXISTS (SELECT 1 FROM gift_passes WHERE recipient=episodes.session_id AND status='redeemed' AND expires>?))" : ''}
        ORDER BY created LIMIT 3`)
      .all(...(table === 'episodes' ? [Date.now(), Date.now(), Date.now()] : []));
    for (const job of rows) {
      if (running.size >= 3) return;
      if (running.has(job.id)) continue;
      if (table === 'episodes' && !await activeOrder(job.session_id)) continue;
      if (running.has(job.id) || running.size >= 3) continue;
      running.add(job.id);
      const work = runJob(table, job)
        .finally(() => {
          running.delete(job.id);
          if (!process.env.VERCEL) return processQueue();
        })
        .catch(() => console.error('PodForMe could not persist an episode or resume the queue.'));
      if (process.env.VERCEL) waitUntil(work);
    }
  }
}

export async function generatePreview(s, profile) {
  const prior = await currentPreview(s);
  if (prior && prior.status !== 'failed') return;
  if (!generationAvailable)
    throw Object.assign(Error('Show creation is temporarily unavailable. Your answers are saved.'), {
      status: 503,
    });
  if (prior) {
    await db.prepare("UPDATE previews SET status='generating',error=NULL WHERE id=?").run(prior.id);
  } else {
    s = await setState(s, profile, 'generate');
    await db.prepare(
      "INSERT INTO previews(id,session_id,rev,status,content,created) VALUES(?,?,?,'generating','{}',?)",
    ).run(randomUUID(), s.id, s.rev, now());
  }
  await record(s, 'preview_generation_started', {}, 'server');
}

export async function schedule() {
  if (!generationAvailable) return;
  // Recover older accounts and missed deliveries once at startup.
  for (const item of await db
    .prepare(`SELECT orders.session_id FROM orders LEFT JOIN episode_schedule USING(session_id)
      WHERE status='active' AND expires>? AND (due_at IS NULL OR due_at<=?)`)
    .all(Date.now(), Date.now())) {
    await transaction(async () => await enqueueEpisode(await session(item.session_id)));
  }
  await processQueue();
}
