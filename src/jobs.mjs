import { SESSION_COMPLETION_RATIO, TOPIC_EDIT_SESSIONS } from './listening-policy.mjs';
import { shareStats } from './advocacy.mjs';
import { resolvePublicSources } from './source-urls.mjs';
import { episodeReady, day, sendPreviewBackup, drainMail } from './lifecycle.mjs';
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
  record,
  transaction,
  setState,
} from './store.mjs';
import { LIBRARY_TOPIC_LIMIT, TOPICS, normalizeTimeZone, validateProfile, validateTopics } from './editorial.mjs';
import { enhancePrompt, preparePreviewPlan, researchProgram, writeProgram } from './program.mjs';
import { foundingFormatInstructions } from './instructions.mjs';
import { narrate } from './narration.mjs';
import { removeRecording } from './audio-storage.mjs';
import { logGenerationFailure } from './service-response.mjs';

const running = new Set();
const lease = db.prepare(`INSERT INTO generation_leases(id,expires) VALUES(?,?)
  ON CONFLICT(id) DO UPDATE SET expires=excluded.expires WHERE generation_leases.expires<=?`);
const key = process.env.OPENAI_API_KEY;
export const generationAvailable = process.env.EDITORIAL_PROVIDER === 'vertex'
  ? !!process.env.GOOGLE_CLOUD_PROJECT && !!process.env.AUDIO_SPEECH_PROVIDER
  : !!key;

const nextDue = db.prepare('SELECT due_at FROM episode_schedule ORDER BY due_at LIMIT 1');
const dueSessions = db.prepare('SELECT session_id FROM episode_schedule WHERE due_at<=? ORDER BY due_at LIMIT 100');
const setDue = db.prepare('INSERT OR REPLACE INTO episode_schedule(session_id,due_at) VALUES(?,?)');
const markStage = db.prepare(`INSERT INTO generation_progress(id,stage,started) VALUES(?,?,?)
  ON CONFLICT(id) DO UPDATE SET stage=excluded.stage,
    started=CASE WHEN stage<>excluded.stage OR retry_at>0 THEN excluded.started ELSE started END,
    attempts=CASE WHEN stage<>excluded.stage THEN 0 ELSE attempts END, retry_at=0`);
const progressFor = db.prepare('SELECT * FROM generation_progress WHERE id=?');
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

export async function showTopics(s) {
  const saved = await db.prepare('SELECT * FROM show_topics WHERE session_id=?').get(s.id);
  const completed = (await db.prepare(
    `SELECT count(*) AS total FROM episodes e
     LEFT JOIN listening l ON l.episode_id=e.id
     WHERE e.session_id=? AND e.status='ready' AND e.duration>0
     AND (l.seconds >= e.duration * ${SESSION_COMPLETION_RATIO}
       OR e.id IN (SELECT episode_id FROM episode_completions))`,
  ).get(s.id)).total;
  return {
    ids: (saved ? JSON.parse(saved.topics) : JSON.parse(s.profile).topics).slice(0, LIBRARY_TOPIC_LIMIT),
    completed,
    required: TOPIC_EDIT_SESSIONS,
    version: saved?.version ?? 0,
    canEdit: completed >= TOPIC_EDIT_SESSIONS,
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
  const episodes = await Promise.all(rows.map(async (row, index) => {
    const content = JSON.parse(row.content);
    const playable = row.status === 'ready';
    const adaptation = content.context?.adaptation;
    return {
      id: row.id,
      number: rows.length - index,
      status: row.status,
      date: row.day,
      title: content.title || (!topics.version && show.episodes[rows.length - 1 - index]?.title) || 'Your next session',
      description: content.description,
      actionPrompt: content.actionPrompt || null,
      adaptationReason: adaptation
        ? (adaptation.value === 'more'
          ? `Built deeper after you marked “${adaptation.title}” Useful.`
          : `Shifted to a fresh angle after you chose Less like this for “${adaptation.title}”.`)
        : null,
      sources: row.status === 'failed' ? [] : await resolvePublicSources(content),
      topics: content.topics || (topics.version ? labels(topics.ids) : show.episodes[0].topics),
      saved: !!row.saved,
      feedback: row.feedback,
      position: row.position,
      audio: playable ? '/api/audio/' + row.id : null,
      minutes: playable ? Math.round(row.duration / 60) : null,
    };
  }));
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
      sources: await resolvePublicSources(previewContent),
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
  profile.topics = profile.topics.slice(0, LIBRARY_TOPIC_LIMIT);
  const previous = (await db
    .prepare(
      "SELECT day,content,feedback,saved FROM episodes WHERE session_id=? AND day<? AND status='ready' ORDER BY day DESC LIMIT 30",
    )
    .all(s.id, job.day))
    .map((row) => {
      const { title, topics, description, actionPrompt } = JSON.parse(row.content);
      return { day: row.day, title, topics, description, actionPrompt, feedback: row.feedback, saved: !!row.saved };
    });
  const last = previous[0];
  const adaptation = last?.feedback ? {
    title: last.title, value: last.feedback,
    direction: last.feedback === 'more' ? 'go deeper with a concrete case study and sharper field drill' : 'move past that angle and test a different mental model',
  } : null;
  const weekend = Temporal.PlainDate.from(job.day).dayOfWeek === 6 &&
    !!await db.prepare('SELECT 1 FROM testimonials WHERE session_id=? AND received>?').get(s.id, Date.now() - 30 * day);
  if (weekend) profile.duration = 25;
  const perks = (await shareStats(s.id)).perks;
  return {
    adaptation, weekend,
    yesterday: last?.day === Temporal.PlainDate.from(job.day).subtract({ days: 1 }).toString()
      ? [last.description, last.actionPrompt] : null,
    foundingFormat: perks?.format ? {
      name: perks.formatName,
      instructions: process.env.FOUNDING_PORTALS_FORMAT_INSTRUCTIONS || foundingFormatInstructions,
    } : null,
    foundingVoice: !!perks?.voice && !!process.env.FOUNDING_VOICE_ID,
    show: saved ? { name: preview.name, cover: preview.cover } : publicShow(preview),
    next: saved ? null : preview.episodes[previous.length] || null,
    opening: previous.length ? null : preview.script,
    recent: previous,
    date: job.day,
  };
}

export async function generationProgress(id) {
  const progress = await progressFor.get(id);
  return progress ? { stage: progress.stage, started: progress.started, retryAt: progress.retry_at } : null;
}

function retryable(error) {
  return error?.status === 429 || error?.status >= 500 ||
    ['AbortError', 'TimeoutError', 'TypeError', 'ZodError'].includes(error?.name) ||
    /incomplete|needs more independent sources|needs more editorial work|did not match|recording ended early/i.test(error?.message || '');
}

async function runJob(table, job, singleStage = false) {
  const s = await session(job.session_id);
  if (!s) return;
  const preview = table === 'previews';
  const started = Date.now();
  const filepath = join(media, job.id + '.mp3');
  let stage = 'prepare';
  const saveContent = db.prepare(`UPDATE ${table} SET content=? WHERE id=? AND status='generating'`);
  async function begin(next) {
    stage = next;
    await markStage.run(job.id, next, Date.now());
  }
  async function checkpoint(data) {
    const updated = await saveContent.run(JSON.stringify(data), job.id);
    if (!updated.changes || (!preview && !await activeOrder(s.id))) throw Error('The job is no longer active.');
  }
  try {
    const saved = JSON.parse(s.profile);
    // Earlier shows saved only format IDs. Keep those preferences usable for existing subscribers.
    const guide = saved.conceptGuide ?? (saved.concepts ?? []).map(id => ({ id, format: id }));
    const profile = validateProfile(saved, true, Math.max(LIBRARY_TOPIC_LIMIT, saved.topics?.length ?? 0), guide);
    const context = preview ? null : JSON.parse(job.content).context || await contextFor(s, job, profile);
    if (context?.weekend) profile.duration = 25;
    let content = JSON.parse(job.content);
    if (!preview && !content.context) {
      content.context = context;
      await checkpoint(content);
    }
    if (!content.plan && !content.script) {
      await begin('enhance');
      content.plan = preview ? preparePreviewPlan(profile) : await enhancePrompt(key, profile, context);
      await checkpoint({ ...content, context });
      if (singleStage && !preview) return true;
    }
    if (!content.research && !content.script) {
      await begin('research');
      content.research = await researchProgram(key, content.plan, context);
      await checkpoint({ ...content, context });
      if (singleStage) return true;
    }
    if (!content.script) {
      await begin('write');
      content = await writeProgram(key, content.plan, content.research, context);
      if (!preview) content.context = context;
      await checkpoint(content);
      if (singleStage) return true;
    }
    await begin('narration');
    const duration = await narrate(key, content.script, filepath, preview ? null : profile.duration, job, context?.foundingVoice ? process.env.FOUNDING_VOICE_ID : undefined);
    await begin('persist');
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
    if (!preview && process.env.PODFORME_SCHEDULED) await drainMail().catch(() => {
      console.error('Welcome email queued for the next scheduled delivery.');
    });
    if (preview) await sendPreviewBackup(s, job.id).catch(() => {
      console.error('Could not send the preview backup link.');
    });
  } catch (error) {
    logGenerationFailure(preview ? 'preview' : 'episode', stage, error);
    await removeRecording(job.id, s.id).catch(() => console.error('Could not remove the failed recording.'));
    await rm(filepath, { force: true });
    const progress = await progressFor.get(job.id);
    if (progress && stage !== 'persist' && retryable(error) && progress.attempts < 2) {
      const delay = 2000 * 4 ** progress.attempts;
      await db.prepare('UPDATE generation_progress SET attempts=attempts+1,retry_at=? WHERE id=?')
        .run(Date.now() + delay, job.id);
      if (!process.env.VERCEL) setTimeout(() => void processQueue(), delay).unref();
      return;
    }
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

export async function processQueue({ previewId, drain = false } = {}) {
  if (!generationAvailable) return;
  if (!process.env.VERCEL) await armScheduler();
  for (const table of ['previews', 'episodes']) {
    if (previewId && table !== 'previews') continue;
    const rows = await db
      .prepare(`SELECT * FROM ${table} WHERE status='generating'
        AND NOT EXISTS (SELECT 1 FROM generation_progress p WHERE p.id=${table}.id AND p.retry_at>?)
        ${process.env.VERCEL ? `AND NOT EXISTS (SELECT 1 FROM generation_leases l WHERE l.id=${table}.id AND l.expires>?)` : ''}
        ${previewId ? 'AND id=?' : ''}
        ${table === 'episodes' ? "AND (EXISTS (SELECT 1 FROM orders WHERE session_id=episodes.session_id AND status='active' AND expires>?) OR EXISTS (SELECT 1 FROM referral_claims WHERE recipient=episodes.session_id AND gift_until>?) OR EXISTS (SELECT 1 FROM gift_passes WHERE recipient=episodes.session_id AND status='redeemed' AND expires>?))" : ''}
        ORDER BY created LIMIT 3`)
      .all(Date.now(), ...(process.env.VERCEL ? [Date.now()] : []), ...(previewId ? [previewId] : []),
        ...(table === 'episodes' ? [Date.now(), Date.now(), Date.now()] : []));
    for (const job of rows) {
      if (running.size >= 3) return;
      if (running.has(job.id)) continue;
      if (table === 'episodes' && !await activeOrder(job.session_id)) continue;
      if (running.has(job.id) || running.size >= 3) continue;
      if (process.env.VERCEL && !(await lease.run(job.id, Date.now() + 310000, Date.now())).changes) continue;
      const current = process.env.VERCEL
        ? await db.prepare(`SELECT * FROM ${table} WHERE id=? AND status='generating'`).get(job.id)
        : job;
      if (!current) {
        if (process.env.VERCEL) await db.prepare('DELETE FROM generation_leases WHERE id=?').run(job.id);
        continue;
      }
      running.add(job.id);
      const work = (async () => {
        const started = Date.now();
        let next = current;
        let more = await runJob(table, next, !!process.env.VERCEL);
        // Scheduled work has no open browser to resume it. Continue
        // checkpointed work while the function has time left.
        while (process.env.VERCEL && (table === 'episodes' || drain) && more && Date.now() - started < 120000) {
          next = await db.prepare(`SELECT * FROM ${table} WHERE id=? AND status='generating'`).get(job.id);
          if (!next) break;
          // Speech and encoding can take longer than an editorial request.
          if (JSON.parse(next.content).script && Date.now() - started > 60000) break;
          more = await runJob(table, next, true);
        }
      })()
        .finally(async () => {
          running.delete(job.id);
          if (process.env.VERCEL) await db.prepare('DELETE FROM generation_leases WHERE id=?').run(job.id);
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
    await db.prepare('DELETE FROM generation_progress WHERE id=?').run(prior.id);
  } else {
    s = await setState(s, profile, 'generate');
    await db.prepare('DELETE FROM offer_edits WHERE session_id=?').run(s.id);
    await db.prepare(
      "INSERT INTO previews(id,session_id,rev,status,content,created) VALUES(?,?,?,'generating','{}',?)",
    ).run(randomUUID(), s.id, s.rev, now());
  }
  await record(s, 'preview_generation_started', {}, 'server');
}

export async function schedule() {
  if (!generationAvailable) return;
  for (const { session_id } of await dueSessions.all(Date.now()))
    await transaction(async () => enqueueEpisode(await session(session_id)));
  // Recover older accounts and missed deliveries once at startup.
  for (const item of await db
    .prepare(`SELECT orders.session_id FROM orders LEFT JOIN episode_schedule USING(session_id)
      WHERE status='active' AND expires>? AND (due_at IS NULL OR due_at<=?)`)
    .all(Date.now(), Date.now())) {
    await transaction(async () => await enqueueEpisode(await session(item.session_id)));
  }
  await processQueue({ drain: true });
}
