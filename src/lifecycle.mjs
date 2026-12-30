import { SESSION_COMPLETION_RATIO } from './listening-policy.mjs';
import { smsEnabled, sendRecoveryText } from './recovery-sms.mjs';
import { join } from 'node:path';
import { enhancePrompt, researchProgram, writeProgram } from './program.mjs';
import { narrate } from './narration.mjs';
import { rewardLimit, refundDays } from './catalog.mjs';
import { invitation, shareStats, activateReferral, campaignReferral } from './advocacy.mjs';
import { armReferrals } from './referral-events.mjs';
import { createHmac, randomBytes, randomUUID } from 'node:crypto';
import { db, media, hash, activeOrder, currentPreview, orderFor, record, session, transaction } from './store.mjs';
import { Temporal } from '@js-temporal/polyfill';
import { DEFAULT_PROFILE, TOPICS, LIBRARY_TOPIC_LIMIT, validateProfile } from './editorial.mjs';
import { makeClip, learningCard } from './clips.mjs';

export const day = 86_400_000;
const hour = day / 24;
const origin = process.env.APP_ORIGIN ? new URL(process.env.APP_ORIGIN).origin : '';
const previewOrigin = origin || (process.env.VERCEL_ENV === 'production' ? 'https://podforme.com' : '');
export const previewEmail = !!(previewOrigin.startsWith('https://') && process.env.RESEND_API_KEY &&
  process.env.RESEND_FROM && process.env.PODFORME_MOBILE_TEST !== '1');
export const enabled = !!(process.env.LIFECYCLE_EMAILS === '1' && process.env.RESEND_API_KEY &&
  process.env.RESEND_FROM && origin.startsWith('https://') && (!process.env.VERCEL || process.env.PODFORME_SCHEDULED) &&
  process.env.PODFORME_MOBILE_TEST !== '1');
const getDelivery = db.prepare('SELECT * FROM delivery WHERE session_id=?');
const episodeById = db.prepare("SELECT * FROM episodes WHERE id=? AND session_id=? AND status='ready'");
const next = db.prepare("SELECT * FROM mail_queue WHERE status='pending' ORDER BY due LIMIT 1");
const draft = new Set(['saved', 'teaser', 'resume']);
const recoverySchedule = [['saved', hour], ['teaser', day], ['resume', 3 * day]];
const random = () => randomBytes(32).toString('hex');
export const escape = value => String(value).replaceAll('&', '&amp;').replaceAll('<', '&lt;')
  .replaceAll('>', '&gt;').replaceAll('"', '&quot;').replaceAll("'", '&#39;');

async function queue(id, kind, due, episode = null) {
  await db.prepare('INSERT OR IGNORE INTO mail_queue(session_id,kind,due,id,episode) VALUES(?,?,?,?,?)')
    .run(id, kind, due, randomUUID(), episode);
  db.afterCommit(armMail);
}

export async function captureDraft(s, optedIn) {
  if (!enabled) return;
  const { email } = JSON.parse(s.profile);
  const existing = await getDelivery.get(s.id);
  if (!email) {
    if (existing && !existing.delivered_at) {
      await db.prepare('UPDATE delivery SET opted_in=0,stopped=1 WHERE session_id=?').run(s.id);
      await stopDraft(s.id);
      await db.prepare('DELETE FROM recovery_sms WHERE session_id=?').run(s.id);
    }
    return;
  }
  if (existing?.delivered_at) return;
  if (existing) {
    if (existing.email !== email) {
      await db.prepare('DELETE FROM recovery_sms WHERE session_id=?').run(s.id);
      await db.prepare("DELETE FROM mail_queue WHERE session_id=? AND kind LIKE 'sms-%' AND status='pending'").run(s.id);
    }
    await db.prepare('UPDATE delivery SET email=?,opted_in=?,stopped=? WHERE session_id=?')
      .run(email, Number(optedIn), Number(!optedIn), s.id);
    if (!optedIn) return stopDraft(s.id, false);
    if (existing.opted_in) return;
  } else {
    await db.prepare('INSERT INTO delivery(session_id,email,opted_in) VALUES(?,?,?)')
      .run(s.id, email, Number(optedIn));
    if (!optedIn) return;
  }
  const start = Date.now();
  for (const [kind, delay] of recoverySchedule) {
    await queue(s.id, kind, start + delay);
    await db.prepare("UPDATE mail_queue SET status='pending',due=? WHERE session_id=? AND kind=? AND status='skipped'")
      .run(start + delay, s.id, kind);
  }
}

export async function scheduleRecoveryTexts(s, phone) {
  const delivery = await getDelivery.get(s.id);
  if (!enabled || !smsEnabled || !delivery || delivery.delivered_at || await activeOrder(s.id))
    throw Error('This coach is no longer eligible for reminders.');
  const now = Date.now();
  await db.prepare('INSERT OR REPLACE INTO recovery_sms VALUES(?,?,?)').run(s.id, phone, now);
  for (const [kind, delay] of recoverySchedule) {
    const deadline = await db.prepare('SELECT due,status FROM mail_queue WHERE session_id=? AND kind=?').get(s.id, kind);
    if (deadline?.status === 'sent') continue;
    const due = deadline?.status === 'pending' ? deadline.due : now + delay;
    await queue(s.id, 'sms-' + kind, due);
  }
}

export async function stopDraft(id, includeSms = true) {
  await db.prepare(`UPDATE mail_queue SET status='skipped' WHERE session_id=? AND status='pending'
    AND (kind IN ('saved','teaser','resume') OR (? AND kind LIKE 'sms-%'))`).run(id, Number(includeSms));
}

export async function episodeReady(s, episode, adaptation) {
  if (!enabled) return;
  const order = await activeOrder(s.id);
  if (!order?.email) return;
  const now = Date.now();
  const consent = await getDelivery.get(s.id);
  if (!consent?.delivered_at) {
    await stopDraft(s.id);
    const optIn = consent?.email === order.email && consent.opted_in && !consent.stopped;
    await db.prepare(`INSERT INTO delivery(session_id,email,opted_in,first_episode,delivered_at)
      VALUES(?,?,?,?,?) ON CONFLICT(session_id) DO UPDATE SET email=excluded.email,
      opted_in=excluded.opted_in,first_episode=excluded.first_episode,delivered_at=excluded.delivered_at`)
      .run(s.id, order.email, Number(!!optIn), episode, now);
    await queue(s.id, 'welcome', now, episode);
    if (optIn) {
      await queue(s.id, 'nudge', now + 4 * hour, episode);
      await checkReview(s.id);
      await queue(s.id, 'card', now + 14 * day);
      if (order.price_id !== 'gift') await queue(s.id, 'annual', now + 21 * day);
    }
  } else if (adaptation && consent.opted_in && !consent.stopped && now <= consent.delivered_at + 4 * day) {
    await db.prepare('INSERT INTO listening(episode_id,acted_on) VALUES(?,?) ON CONFLICT(episode_id) DO UPDATE SET acted_on=excluded.acted_on')
      .run(episode, JSON.stringify(adaptation));
    await queue(s.id, 'adaptation', Math.max(now, consent.delivered_at + 2 * day), episode);
  }
}

async function checkReview(id) {
  const delivery = await getDelivery.get(id);
  if (!delivery?.opted_in || delivery.stopped || !delivery.delivered_at ||
      Date.now() >= delivery.delivered_at + 8 * day) return;
  const { finished, useful } = await stats(id);
  if (finished >= 2 || useful >= 2)
    await queue(id, 'review', Math.max(Date.now(), delivery.delivered_at + 5 * day));
}

export async function markOpened(id) {
  await db.prepare(`INSERT INTO listening(episode_id,opened) VALUES(?,?)
    ON CONFLICT(episode_id) DO UPDATE SET opened=coalesce(opened,excluded.opened)`).run(id, Date.now());
}

export async function listen(episode, played) {
  if (!Number.isFinite(played) || played < 0 || played > 60) return;
  if (!played) return await markOpened(episode.id);
  await db.prepare(`INSERT INTO listening(episode_id,opened,seconds) VALUES(?,?,?)
    ON CONFLICT(episode_id) DO UPDATE SET opened=coalesce(opened,excluded.opened),
    seconds=min(?,seconds+excluded.seconds)`).run(episode.id, Date.now(), Math.min(played, episode.duration), episode.duration);
  await engagementChanged(episode.session_id);
}

export async function rateEpisode(s, episode, value) {
  await db.prepare('UPDATE episodes SET feedback=? WHERE id=?').run(value, episode.id);
  await record(s, 'feedback_submitted', { value });
  if (value === 'more') await engagementChanged(s.id, episode.id);
}

export async function stats(id) {
  return await db.prepare(`SELECT count(CASE WHEN l.seconds >= e.duration * ${SESSION_COMPLETION_RATIO} THEN 1 END) AS finished,
    count(CASE WHEN e.feedback='more' THEN 1 END) AS useful,
    count(CASE WHEN l.seconds>0 THEN 1 END) AS played, coalesce(sum(l.seconds),0) AS seconds
    FROM episodes e LEFT JOIN listening l ON l.episode_id=e.id WHERE e.session_id=? AND e.status='ready'`).get(id);
}

async function issueLink(job, kind, episode = null, lifetime = 7 * day) {
  const id = job.session_id;
  const token = createHmac('sha256', process.env.RESEND_API_KEY).update(job.id + ':' + kind).digest('hex')
    .slice(0, kind === 'note' ? 48 : 64);
  await db.prepare('INSERT OR IGNORE INTO mail_links VALUES(?,?,?,?,?)').run(hash(token), id, kind, episode, Date.now() + lifetime);
  return (kind === 'preview-offer' ? previewOrigin : origin) + '/listen/' + token;
}

// Send only the requested preview. Marketing follow-ups have their own opt-in.
export async function sendPreviewBackup(s, previewId) {
  const { email } = JSON.parse(s.profile);
  if (!previewEmail || !email) return;
  const link = await issueLink({ id: previewId, session_id: s.id }, 'preview-offer', previewId);
  const response = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    signal: AbortSignal.timeout(10000),
    headers: {
      authorization: 'Bearer ' + process.env.RESEND_API_KEY,
      'content-type': 'application/json',
      'idempotency-key': 'podforme-preview-' + previewId,
    },
    body: JSON.stringify({
      from: process.env.RESEND_FROM, to: [email], subject: 'Your PodForMe Session 1 preview',
      text: 'Listen to your personalized coaching preview here. Keep this link private. It opens your saved coaching plan for seven days.\n\n' + link,
    }),
  });
  if (!response.ok) throw Error('Preview email unavailable.');
}

export async function getLink(token) {
  return await db.prepare('SELECT * FROM mail_links WHERE digest=? AND expires>?').get(hash(token), Date.now());
}

export async function referral(id) {
  await db.prepare('INSERT OR IGNORE INTO referrals(code,sender) VALUES(?,?)').run(random(), id);
  return await db.prepare('SELECT * FROM referrals WHERE sender=?').get(id);
}

export async function queuePass(pass) {
  const id = random();
  const time = new Date().toISOString();
  await db.prepare(`INSERT INTO sessions(id,created,updated,profile,step,variant,attribution)
    VALUES(?,?,?,?,'motivation','A',?)`).run(id, time, time,
    JSON.stringify({ ...DEFAULT_PROFILE, email: pass.email }), JSON.stringify({ pass: pass.id }));
  await db.prepare('INSERT INTO delivery(session_id,email,opted_in) VALUES(?,?,0)').run(id, pass.email);
  await queue(id, 'pass', Date.now());
}

export async function passFor(s) {
  const { pass } = JSON.parse(s.attribution);
  if (!pass || await orderFor(s.id)) return;
  return db.prepare("SELECT * FROM gift_passes WHERE id=? AND status='paid' AND email=?")
    .get(pass, JSON.parse(s.profile).email);
}

export async function giftFor(s) {
  if (!enabled || await orderFor(s.id) || await activeOrder(s.id)) return;
  const pass = await passFor(s);
  if (pass) return { pass, months: pass.months };
  const { ref } = JSON.parse(s.attribution);
  if (!ref) return;
  const gift = await invitation(ref);
  if (!gift || gift.sender === s.id || !(await activeOrder(gift.sender))?.subscription) return;
  const { email } = JSON.parse(s.profile);
  const sender = await activeOrder(gift.sender);
  if (!email || email === sender.email?.toLowerCase() || await db.prepare(
    'SELECT 1 FROM orders WHERE lower(email)=lower(?) UNION SELECT 1 FROM referral_claims WHERE lower(email)=lower(?)'
  ).get(email, email)) return;
  return gift;
}

export async function inviteGift(s) {
  if (!await giftFor(s)) throw Error('This gift is no longer available.');
  const email = JSON.parse(s.profile).email;
  await db.prepare('INSERT OR IGNORE INTO delivery(session_id,email,opted_in) VALUES(?,?,0)').run(s.id, email);
  await queue(s.id, 'gift', Date.now());
  return { sent: true };
}

export async function redeemGift(s, device) {
  const gift = await giftFor(s);
  if (!gift) throw Error('This gift is no longer available.');
  const { email } = JSON.parse(s.profile);
  const now = Date.now();
  if (gift.pass) {
    const expires = Temporal.Instant.fromEpochMilliseconds(now).toZonedDateTimeISO('UTC')
      .add({ months: gift.months }).epochMilliseconds;
    const updated = await db.prepare("UPDATE gift_passes SET status='redeemed',recipient=?,expires=? WHERE id=? AND status='paid'")
      .run(s.id, expires, gift.pass.id);
    if (!updated.changes) throw Error('This Gift Pass has already been redeemed.');
    await stopDraft(s.id);
    return;
  }
  if (device) await db.prepare('INSERT INTO reward_devices(owner,device) VALUES(?,?)').run(s.id, hash(device));
  await db.prepare('INSERT INTO referral_claims(recipient,sender,code,email,claimed,gift_until) VALUES(?,?,?,?,?,?)')
    .run(s.id, gift.sender, gift.code, email, now, now + 14 * day);
  await db.prepare('UPDATE referrals SET recipient=?,claimed=?,email=? WHERE code=? AND claimed IS NULL')
    .run(s.id, now, email, gift.code);
  await stopDraft(s.id);
  await record(s, 'gift_redeemed', { share_id: hash(gift.code), source_product: 'podforme' }, 'server');
  db.afterCommit(armReferrals);
  await record(await session(gift.sender), 'gift_accepted', {}, 'server');
}

export async function engagementChanged(id, usefulEpisode = null) {
  await activateReferral(id);
  if (!enabled) return;
  await checkReview(id);
  const delivery = await getDelivery.get(id);
  const order = await activeOrder(id);
  if (order?.subscription && delivery?.opted_in && !delivery.stopped && delivery.delivered_at &&
      Date.now() < delivery.delivered_at + 8 * day) {
    const stats = await shareStats(id);
    if (stats.used >= stats.limit || (stats.finished < 3 && stats.useful < 2) || !stats.useful) return;
    await queue(id, 'referral', Math.max(Date.now(), delivery.delivered_at + 7 * day), usefulEpisode);
    if (usefulEpisode) await db.prepare("UPDATE mail_queue SET episode=? WHERE session_id=? AND kind='referral' AND status='pending'")
      .run(usefulEpisode, id);
  }
}

async function eligible(job, s, delivery) {
  if (!delivery || !s) return false;
  const order = await activeOrder(s.id);
  if (job.kind === 'pass') return !!await passFor(s);
  if (job.kind === 'gift') return delivery.email === JSON.parse(s.profile).email && !!await giftFor(s);
  if (job.kind.startsWith('sms-')) {
    const consent = await db.prepare('SELECT 1 FROM recovery_sms WHERE session_id=?').get(s.id);
    return smsEnabled && !!consent && !order && !(await orderFor(s.id))?.subscription &&
      !await db.prepare("SELECT 1 FROM orders WHERE email=? AND status='active' AND expires>?").get(delivery.email, Date.now());
  }
  if (draft.has(job.kind)) return delivery.opted_in && !delivery.stopped && !order && !(await orderFor(s.id))?.subscription &&
    !await db.prepare("SELECT 1 FROM orders WHERE email=? AND status='active' AND expires>?").get(delivery.email, Date.now());
  if (!order || order.email !== delivery.email) return false;
  if (job.kind === 'welcome') return true;
  if (!delivery.opted_in || delivery.stopped) return false;
  if (job.kind === 'nudge') {
    const opened = await db.prepare('SELECT opened FROM listening WHERE episode_id=?').get(job.episode);
    return !opened?.opened && !(await episodeById.get(job.episode, s.id))?.position;
  }
  if (job.kind === 'review') {
    const { finished, useful } = await stats(s.id);
    return Date.now() < delivery.delivered_at + 8 * day && (finished >= 2 || useful >= 2);
  }
  if (job.kind === 'referral') {
    const stats = await shareStats(s.id);
    return !!order.subscription && stats.eligible && stats.useful > 0 && stats.used < stats.limit &&
      Date.now() < delivery.delivered_at + 8 * day;
  }
  if (job.kind === 'annual') return !!order.subscription && !order.cancel_at && Date.now() < delivery.delivered_at + 31 * day;
  if (job.kind === 'card') return !!order.subscription;
  if (job.kind === 'adaptation') return Date.now() < delivery.delivered_at + 4 * day;
  return true;
}

function attachment(filename, bytes) {
  return { filename, content: Buffer.from(bytes).toString('base64') };
}

async function draftTeaser(s, preview) {
  if (preview?.status === 'ready' && preview.duration >= 30) return preview;
  const saved = JSON.parse(s.profile);
  const guide = saved.conceptGuide ?? (saved.concepts ?? []).map(id => ({ id, format: id }));
  const profile = validateProfile(saved, true, Math.max(LIBRARY_TOPIC_LIMIT, saved.topics?.length ?? 0), guide);
  await db.prepare('INSERT OR IGNORE INTO draft_teasers(session_id,id) VALUES(?,?)').run(s.id, randomUUID());
  const draft = await db.prepare('SELECT * FROM draft_teasers WHERE session_id=?').get(s.id);
  if (draft.duration >= 30) return draft;
  const key = process.env.OPENAI_API_KEY;
  const plan = await enhancePrompt(key, profile, null);
  const research = await researchProgram(key, plan, null);
  const content = await writeProgram(key, plan, research, null);
  const duration = await narrate(key, content.script, join(media, draft.id + '.mp3'), null, { id: draft.id, session_id: s.id });
  await db.prepare('UPDATE draft_teasers SET content=?,duration=? WHERE session_id=?')
    .run(JSON.stringify(content), duration, s.id);
  return { ...draft, content: JSON.stringify(content), duration };
}

async function compose(job, s, delivery) {
  const profile = JSON.parse(s.profile);
  const preview = await currentPreview(s);
  const show = preview ? JSON.parse(preview.content) : {};
  const episode = job.episode && await episodeById.get(job.episode, s.id);
  const episodeContent = episode && JSON.parse(episode.content);
  const title = episodeContent?.title;
  const link = (kind, id = job.episode, lifetime) => issueLink(job, kind, id, lifetime);
  const lines = [];
  const actions = [];
  const topic = TOPICS.find(t => t.id === profile.topics[0])?.label || 'Your coaching plan';
  const attachments = [];
  let subject, reply_to;
  if (job.kind.startsWith('sms-')) {
    const { phone } = await db.prepare('SELECT phone FROM recovery_sms WHERE session_id=?').get(s.id);
    const phrases = { 'sms-saved': 'Session 1 is saved.', 'sms-teaser': 'Your coaching preview is ready.', 'sms-resume': 'Hear Session 1.' };
    if (job.kind === 'sms-teaser' && preview?.status !== 'ready') phrases[job.kind] = 'Your syllabus outline is saved.';
    return { phone, text: 'PodForMe · ' + topic + ' ' + phrases[job.kind] + ' ' + await link('resume') };
  }
  switch (job.kind) {
    case 'saved': {
      subject = 'Your ' + topic + ' Session 1 is saved';
      lines.push(preview?.status === 'ready' && show.episodes?.[0] ? 'Listen to “' + show.episodes[0].title + '” and review your coaching syllabus.'
        : 'Your syllabus outline is saved. Pick up where you left off whenever you’re ready.');
      actions.push(['Resume my coaching plan', await link('resume')]);
      break;
    }
    case 'teaser': {
      const teaser = await draftTeaser(s, preview);
      const teaserShow = JSON.parse(teaser.content);
      const excerpts = teaserShow.script.match(/[^.!?]+[.!?]+|[^.!?]+$/g)?.map(t => t.trim()).filter(Boolean) || [];
      if (excerpts.length < 3) return;
      subject = 'Your ' + topic + ' coaching preview is ready';
      lines.push('You asked “' + profile.focusPrompt + '”', ...excerpts.slice(0, 3).map(line => '• ' + line));
      attachments.push(attachment('preview.mp3', await makeClip({ ...teaser, session_id: s.id }, 30)));
      actions.push(['Hear the full session preview', await link('resume')]);
      break;
    }
    case 'resume':
      subject = 'One more look at your ' + topic + ' coaching plan';
      lines.push('Hear your custom coaching session before you decide. Every plan includes a ' + refundDays + '-day refund guarantee.');

      actions.push(['Resume my coaching plan', await link('resume')]);
      break;
    case 'pass': {
      const pass = await passFor(s);
      subject = 'You received a ' + pass.months + '-month PodForMe Coaching Pass';
      lines.push('Build a personal audio coach around the skills and decisions you want to master. Your pass starts when you activate your plan. No card or automatic renewal.');
      actions.push(['Build my coach', await link('pass', null, 365 * day)]);
      break;
    }
    case 'gift':
      const pass = await passFor(s);
      subject = pass ? 'Activate your Coaching Pass' : 'Claim your free 14-day audio coach';
      lines.push('Confirm your email to start your custom coaching syllabus. No card required. Your gift ends after ' +
        (pass ? pass.months + ' months.' : '14 days.'));
      actions.push(['Start my coaching plan', await link('gift', null, day)]);
      break;
    case 'welcome':
      subject = 'Your first coaching session is ready';
      lines.push('Welcome to ' + show.name + '. Session 1 is “' + title + '”.');
      if (episodeContent?.actionPrompt) lines.push('Apply today: ' + episodeContent.actionPrompt);
      actions.push(['Play Session 1', await link('play', episode.id, 2 * day)], ['👍 Useful', await link('more')], ['👎 Less like this', await link('less')]);
      lines.push('Your private feed works in Apple Podcasts (Library → Add a Show by URL) and Overcast (+ → Add URL). Keep it private.',
        await link('feed', null, 366 * day), 'For Spotify, open the web player instead. Spotify requires a connected subscription for private shows.');
      break;
    case 'nudge':
      subject = 'A ' + Math.max(5, Math.round(episode.duration / 60)) + '-minute drill for your next walk';
      lines.push('Your first ' + Math.round(episode.duration / 60) + '-minute coaching session is ready for your walk or commute.',
        '— ' + (process.env.PODFORME_FOUNDER || 'The founder of PodForMe'));
      actions.push(['Play Session 1', await link('play')]);
      break;
    case 'adaptation': {
      const change = JSON.parse((await db.prepare('SELECT acted_on FROM listening WHERE episode_id=?').get(episode.id)).acted_on);
      subject = 'How your feedback shaped ' + show.name;
      lines.push('You marked “' + change.title + '” as ' + (change.value === 'more' ? 'Useful' : 'Less like this') +
        '. We adjusted your syllabus to ' + change.direction + ' in “' + title + '”.');
      actions.push(['Hear how your syllabus adapted', await link('play')]);
      break;
    }
    case 'review': {
      subject = 'What did you apply this week?';
      lines.push('What’s one mental model or prompt from this week you actually used?');
      const review = process.env.PUBLIC_REVIEW_URL || 'https://www.trustpilot.com/evaluate/' + new URL(origin).hostname;
      if (review?.startsWith('https://')) actions.push(['Leave a public review', review]);
      if (process.env.TESTIMONIAL_DOMAIN && process.env.RESEND_WEBHOOK_SECRET) {
        const token = (await link('note', null, 30 * day)).split('/').pop();
        reply_to = 'note-' + token + '@' + process.env.TESTIMONIAL_DOMAIN;
        lines.push('Optional: reply with a voice or video note of up to 15 seconds for a free month of weekend deep-dives. Any opinion counts. We’ll ask before publishing.');
      }
      break;
    }
    case 'card': {
      const useful = await db.prepare("SELECT * FROM episodes WHERE session_id=? AND feedback='more' AND status='ready' AND duration>=20 ORDER BY day DESC LIMIT 1").get(s.id);
      if (!useful || !(await activeOrder(s.id)).subscription || !(await shareStats(s.id)).eligible) return;
      const ref = await campaignReferral(s.id);
      let card = await db.prepare('SELECT image,video FROM learning_cards WHERE session_id=?').get(s.id);
      if (!card) {
        card = await learningCard(useful, origin + '/start?ref=' + ref.code);
        await db.prepare('INSERT INTO learning_cards(session_id,code,image,video,expires) VALUES(?,?,?,?,?)')
          .run(s.id, random(), card.image, card.video, Date.now() + 90 * day);
      }
      const { image, video } = card;
      subject = 'My 2027 Learning Stack';
      lines.push('Here’s a session from “' + JSON.parse(useful.content).title + '” that you marked Useful. Your card and 20-second clip are attached.');
      attachments.push(attachment('learning-stack.png', image), attachment('learning-stack.mp4', video));
      actions.push(['Preview and share', await link('share', null, 90 * day)]);
      break;
    }
    case 'referral': {
      const useful = episode?.feedback === 'more' ? episode : await db.prepare(
        "SELECT * FROM episodes WHERE session_id=? AND feedback='more' AND status='ready' ORDER BY day DESC LIMIT 1"
      ).get(s.id);
      if (!useful) return;
      subject = 'Gift 14 days of PodForMe';
      lines.push('Know someone working on the same skill? Share a 30-second coaching clip from “' + JSON.parse(useful.content).title + '”, which you marked Useful.',
        'When they finish two sessions or become a paying member, you both get a free month at the same standard rate.',
        'Limit of ' + rewardLimit + ' free months per year. Unique email and verified device or payment method required.');
      actions.push(['Share clip & gift 14 days', await link('referral', useful.id, 7 * day)]);
      break;
    }
    case 'annual': {
      const { seconds, played } = await stats(s.id);
      if (!played && (await activeOrder(s.id)).price_id === process.env.STRIPE_ANNUAL_PRICE_ID) return;
      subject = 'Your coaching recap';
      const time = seconds >= 3600 ? (seconds / 3600).toFixed(1) + ' hours' : Math.max(1, Math.round(seconds / 60)) + ' minutes';
      if (played) lines.push('You completed ' + played + ' coaching session' + (played === 1 ? '' : 's') + ' (' + time + ') in the web player.');
      if (played && process.env.STRIPE_ANNUAL_PRICE_ID && (await activeOrder(s.id)).price_id !== process.env.STRIPE_ANNUAL_PRICE_ID)
        actions.push(['Switch to annual billing', await link('annual')]);
      const sharing = await shareStats(s.id);
      if (sharing.eligible && sharing.used < sharing.limit && (await activeOrder(s.id)).subscription) {
        const useful = await db.prepare("SELECT 1 FROM episodes WHERE session_id=? AND feedback='more' AND status='ready'").get(s.id);
        if (useful) {
          lines.push('Give a friend a free 14-day personal audio coach. Share a clip from a session you liked. Limit of ' + rewardLimit + ' free months a year.');
          actions.push(['Share clip & gift 14 days', await link('referral', null, 7 * day)]);
        }
      }
      if (!actions.length) return;
      if (!played) subject = 'A free 14-day coaching pass for a friend';
      break;
    }
  }
  if (!subject) return;
  if (job.kind === 'pass' || job.kind === 'gift')
    return { from: process.env.RESEND_FROM, to: [delivery.email], subject,
      text: [...lines, ...actions.map(([label, url]) => label + '\n' + url)].join('\n\n') };
  const unsubscribe = await link('stop', null, 366 * day);
  const text = [...lines, ...actions.map(([label, url]) => label + '\n' + url), 'Stop follow-ups\n' + unsubscribe].join('\n\n');
  const html = [...lines.map(line => '<p>' + escape(line) + '</p>'),
    ...actions.map(([label, url]) => '<p><a href="' + escape(url) + '">' + escape(label) + '</a></p>'),
    '<p><a href="' + unsubscribe + '">Stop follow-ups</a></p>'].join('');
  return { from: process.env.RESEND_FROM, to: [delivery.email], subject, text,
    ...(job.kind === 'saved' ? {} : { html }), ...(reply_to ? { reply_to } : {}),
    ...(attachments.length ? { attachments } : {}),
    headers: { 'List-Unsubscribe': '<' + unsubscribe + '>', 'List-Unsubscribe-Post': 'List-Unsubscribe=One-Click' } };
}

let timer;
let running = false;
let nextSend = 0;
// Poll at least once a minute so a missed wake-up or transient database failure
// cannot strand pending email jobs while the app server remains running.
const mailPollInterval = 60_000;
function wakeMail() {
  void deliverDue().catch(() => {
    console.error('Lifecycle email task could not access the queue; retrying.');
    clearTimeout(timer);
    timer = setTimeout(wakeMail, mailPollInterval);
    timer.unref();
  });
}

export async function armMail() {
  if (!enabled || running || process.env.VERCEL) return;
  const job = await next.get();
  clearTimeout(timer);
  const delay = job ? Math.max(0, job.due - Date.now(), nextSend - Date.now()) : mailPollInterval;
  timer = setTimeout(wakeMail, Math.min(mailPollInterval, delay));
  timer.unref();
}

export async function drainMail() {
  if (!enabled || running) return;
  for (let count = 0; count < 20; count++) {
    const job = await next.get();
    if (!job || job.due > Date.now()) return;
    await deliverDue();
    if (nextSend > Date.now()) await new Promise(resolve => setTimeout(resolve, nextSend - Date.now()));
  }
}

export async function deliverDue() {
  if (!enabled || running) return;
  running = true;
  try {
    const job = await next.get();
    if (!job || job.due > Date.now()) return;
    const s = await session(job.session_id);
    const delivery = await getDelivery.get(job.session_id);
    const update = status => db.prepare('UPDATE mail_queue SET status=? WHERE id=?').run(status, job.id);
    const now = Date.now();
    if (!await eligible(job, s, delivery)) return await update('skipped');
    try {
      const message = await compose(job, s, delivery);
      if (!message || !await eligible(job, s, await getDelivery.get(s.id))) return await update('skipped');
      nextSend = Date.now() + 550;
      if (job.kind.startsWith('sms-')) {
        await sendRecoveryText(message.phone, message.text);
        await update('sent');
        return;
      }
      const response = await fetch('https://api.resend.com/emails', {
        method: 'POST', signal: AbortSignal.timeout(15_000),
        headers: { authorization: 'Bearer ' + process.env.RESEND_API_KEY, 'content-type': 'application/json',
          'idempotency-key': 'podforme-' + job.id },
        body: JSON.stringify(message),
      });
      if (!response.ok) {
        if (response.status !== 429 && response.status < 500) return await update('failed');
        throw Error('Mail provider unavailable');
      }
      await transaction(async () => {
        await update('sent');
        await record(s, 'lifecycle_email_sent', { kind: job.kind }, 'server');
      });
    } catch {
      if (job.kind.startsWith('sms-') || job.attempts >= 4) await update('failed');
      else await db.prepare('UPDATE mail_queue SET attempts=attempts+1,due=? WHERE id=?').run(now + 60_000 * 2 ** job.attempts, job.id);
    }
  } finally {
    running = false;
    await armMail();
  }
}
