import { armReferrals } from './referral-events.mjs';
import { createHmac, randomBytes, randomUUID } from 'node:crypto';
import { db, hash, activeOrder, currentPreview, orderFor, record, session, transaction } from './store.mjs';
import { TOPICS } from './editorial.mjs';
import { makeClip, learningCard } from './clips.mjs';

export const day = 86_400_000;
const hour = day / 24;
const origin = process.env.APP_ORIGIN ? new URL(process.env.APP_ORIGIN).origin : '';
export const enabled = !!(process.env.LIFECYCLE_EMAILS === '1' && process.env.RESEND_API_KEY &&
  process.env.RESEND_FROM && origin.startsWith('https://') && !process.env.VERCEL &&
  process.env.PODFORME_MOBILE_TEST !== '1');
const getDelivery = db.prepare('SELECT * FROM delivery WHERE session_id=?');
const episodeById = db.prepare("SELECT * FROM episodes WHERE id=? AND session_id=? AND status='ready'");
const next = db.prepare("SELECT * FROM mail_queue WHERE status='pending' ORDER BY due LIMIT 1");
const draft = new Set(['saved', 'teaser', 'resume']);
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
  if (!email || await getDelivery.get(s.id)) return;
  await db.prepare('INSERT INTO delivery(session_id,email,opted_in) VALUES(?,?,?)')
    .run(s.id, email, Number(optedIn));
  if (!optedIn) return;
  const start = Date.now();
  await queue(s.id, 'saved', start + 30 * 60_000);
  await queue(s.id, 'teaser', start + day);
  await queue(s.id, 'resume', start + 3 * day);
}

export async function stopDraft(id) {
  await db.prepare("UPDATE mail_queue SET status='skipped' WHERE session_id=? AND kind IN ('saved','teaser','resume') AND status='pending'").run(id);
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
  if (enabled) await checkReview(episode.session_id);
}

export async function rateEpisode(s, episode, value) {
  await db.prepare('UPDATE episodes SET feedback=? WHERE id=?').run(value, episode.id);
  await record(s, 'feedback_submitted', { value });
  if (enabled && value === 'more') await checkReview(s.id);
}

export async function stats(id) {
  return await db.prepare(`SELECT count(CASE WHEN l.seconds >= e.duration * 0.9 THEN 1 END) AS finished,
    count(CASE WHEN e.feedback='more' THEN 1 END) AS useful,
    count(CASE WHEN l.seconds>0 THEN 1 END) AS played, coalesce(sum(l.seconds),0) AS seconds
    FROM episodes e LEFT JOIN listening l ON l.episode_id=e.id WHERE e.session_id=? AND e.status='ready'`).get(id);
}

async function issueLink(job, kind, episode = null, lifetime = 7 * day) {
  const id = job.session_id;
  const token = createHmac('sha256', process.env.RESEND_API_KEY).update(job.id + ':' + kind).digest('hex')
    .slice(0, kind === 'note' ? 48 : 64);
  await db.prepare('INSERT OR IGNORE INTO mail_links VALUES(?,?,?,?,?)').run(hash(token), id, kind, episode, Date.now() + lifetime);
  return origin + '/listen/' + token;
}

export async function getLink(token) {
  return await db.prepare('SELECT * FROM mail_links WHERE digest=? AND expires>?').get(hash(token), Date.now());
}

export async function referral(id) {
  await db.prepare('INSERT OR IGNORE INTO referrals(code,sender) VALUES(?,?)').run(random(), id);
  return await db.prepare('SELECT * FROM referrals WHERE sender=?').get(id);
}

export async function giftFor(s) {
  if (!enabled || await orderFor(s.id) || await activeOrder(s.id)) return;
  const { ref } = JSON.parse(s.attribution);
  const gift = await db.prepare('SELECT * FROM referrals WHERE code=? AND claimed IS NULL').get(ref);
  if (!gift || !(await activeOrder(gift.sender))?.subscription) return;
  const { email } = JSON.parse(s.profile);
  if (!email || await db.prepare('SELECT 1 FROM orders WHERE email=? UNION SELECT 1 FROM referrals WHERE email=?').get(email, email)) return;
  return gift;
}

export async function inviteGift(s) {
  if (!await giftFor(s)) throw Error('This gift is no longer available.');
  await queue(s.id, 'gift', Date.now());
  return { sent: true };
}

export async function redeemGift(s) {
  const gift = await giftFor(s);
  if (!gift) throw Error('This gift is no longer available.');
  const { email } = JSON.parse(s.profile);
  await db.prepare('UPDATE referrals SET recipient=?,claimed=?,email=? WHERE code=?').run(s.id, Date.now(), email, gift.code);
  await stopDraft(s.id);
  await record(s, 'gift_redeemed', { share_id: hash(gift.code), source_product: 'podforme' }, 'server');
  db.afterCommit(armReferrals);
  await record(await session(gift.sender), 'gift_accepted', {}, 'server');
}

async function eligible(job, s, delivery) {
  if (!delivery || !s) return false;
  const order = await activeOrder(s.id);
  if (job.kind === 'gift') return !!await giftFor(s);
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
  if (job.kind === 'annual') return !!order.subscription && !order.cancel_at && Date.now() < delivery.delivered_at + 31 * day;
  if (job.kind === 'card') return !!order.subscription;
  if (job.kind === 'adaptation') return Date.now() < delivery.delivered_at + 4 * day;
  return true;
}

function attachment(filename, bytes) {
  return { filename, content: Buffer.from(bytes).toString('base64') };
}

async function compose(job, s, delivery) {
  const profile = JSON.parse(s.profile);
  const preview = await currentPreview(s);
  const show = JSON.parse(preview.content);
  const episode = job.episode && await episodeById.get(job.episode, s.id);
  const title = episode && JSON.parse(episode.content).title;
  const link = (kind, id = job.episode, lifetime) => issueLink(job, kind, id, lifetime);
  const lines = [];
  const actions = [];
  const attachments = [];
  let subject, reply_to;
  switch (job.kind) {
    case 'saved': {
      const topic = TOPICS.find(t => t.id === profile.topics[0])?.label || 'your show';
      subject = 'Your draft outline for ' + topic + ' is saved';
      lines.push('Your draft is saved. Pick up where you left off whenever you’re ready.');
      actions.push(['Resume my show', await link('resume')]);
      break;
    }
    case 'teaser': {
      if (preview.status !== 'ready' || preview.duration < 30) return;
      const excerpts = show.script.match(/[^.!?]+[.!?]+|[^.!?]+$/g)?.map(t => t.trim()).filter(Boolean) || [];
      if (excerpts.length < 3) return;
      subject = 'A first listen to ' + show.name;
      lines.push('You asked “' + profile.focusPrompt + '”', ...excerpts.slice(0, 3).map(line => '• ' + line));
      attachments.push(attachment('preview.mp3', await makeClip(preview, 30)));
      actions.push(['Hear the full preview', await link('resume')]);
      break;
    }
    case 'resume':
      subject = 'Your first listen is free';
      lines.push('Hear your personalized preview before you decide. Your subscription includes a 14-day refund guarantee.');
      actions.push(['Resume my show', await link('resume')]);
      break;
    case 'gift':
      subject = 'Claim your free 14-day show';
      lines.push('Confirm your email to start your custom show. No card required. Your gift ends after 14 days.');
      actions.push(['Start my free show', await link('gift', null, day)]);
      break;
    case 'welcome':
      subject = 'Your first episode is ready';
      lines.push('Welcome to ' + show.name + '. Your first episode is “' + title + '”.');
      actions.push(['Play Episode 1', await link('play', episode.id, 2 * day)], ['👍 Useful', await link('more')], ['👎 Skip', await link('less')]);
      lines.push('Your private feed works in Apple Podcasts (Library → Add a Show by URL) and Overcast (+ → Add URL). Keep it private.',
        await link('feed', null, 366 * day), 'For Spotify, open the web player instead. Spotify requires a connected subscription for private shows.');
      break;
    case 'nudge':
      subject = 'A listen for your next walk';
      lines.push('Your first ' + Math.round(episode.duration / 60) + '-minute episode is ready for your walk or lunch.',
        '— ' + (process.env.PODFORME_FOUNDER || 'The founder of PodForMe'));
      actions.push(['Play Episode 1', await link('play')]);
      break;
    case 'adaptation': {
      const change = JSON.parse((await db.prepare('SELECT acted_on FROM listening WHERE episode_id=?').get(episode.id)).acted_on);
      subject = 'How your feedback shaped ' + show.name;
      lines.push('You marked “' + change.title + '” as ' + (change.value === 'more' ? 'Useful' : 'Skip') +
        '. We used that feedback to ' + change.direction + ' in “' + title + '”.');
      actions.push(['Hear what changed', await link('play')]);
      break;
    }
    case 'review': {
      subject = 'What stayed with you this week?';
      lines.push('What’s one idea from this week you actually used or thought about?');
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
      if (!useful || !(await activeOrder(s.id)).subscription) return;
      const ref = await referral(s.id);
      let card = await db.prepare('SELECT image,video FROM learning_cards WHERE session_id=?').get(s.id);
      if (!card) {
        card = await learningCard(useful, origin + '/start?ref=' + ref.code);
        await db.prepare('INSERT INTO learning_cards(session_id,code,image,video,expires) VALUES(?,?,?,?,?)')
          .run(s.id, random(), card.image, card.video, Date.now() + 90 * day);
      }
      const { image, video } = card;
      subject = 'My 2027 Learning Stack';
      lines.push('Here’s a moment from “' + JSON.parse(useful.content).title + '”, an episode you found useful. Your card and 20-second clip are attached.');
      attachments.push(attachment('learning-stack.png', image), attachment('learning-stack.mp4', video));
      actions.push(['Preview and share', await link('share', null, 90 * day)]);
      break;
    }
    case 'annual': {
      const { seconds, played } = await stats(s.id);
      if (!played && (await activeOrder(s.id)).price_id === process.env.STRIPE_ANNUAL_PRICE_ID) return;
      subject = 'Your listening recap and a gift for a friend';
      const time = seconds >= 3600 ? (seconds / 3600).toFixed(1) + ' hours' : Math.max(1, Math.round(seconds / 60)) + ' minutes';
      if (played) lines.push('You listened to ' + played + ' episode' + (played === 1 ? '' : 's') + ' for ' + time + ' in the web player.');
      if (played && process.env.STRIPE_ANNUAL_PRICE_ID && (await activeOrder(s.id)).price_id !== process.env.STRIPE_ANNUAL_PRICE_ID)
        actions.push(['Switch to annual billing', await link('annual')]);
      const gift = await referral(s.id);
      if (!gift.claimed) {
        lines.push('Forward this link to a friend. The first person to activate it gets a custom show for 14 days.');
        actions.push(['Give a friend a free 14-day show', origin + '/start?utm_source=gift&ref=' + gift.code]);
      }
      if (!actions.length) return;
      if (!played) subject = 'A free 14-day show for a friend';
      break;
    }
  }
  if (!subject) return;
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
export async function armMail() {
  if (!enabled || running) return;
  const job = await next.get();
  clearTimeout(timer);
  if (!job) return;
  timer = setTimeout(() => void deliverDue(), Math.min(2 ** 31 - 1, Math.max(0, job.due - Date.now(), nextSend - Date.now())));
  timer.unref();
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
      if (job.attempts >= 4) await update('failed');
      else await db.prepare('UPDATE mail_queue SET attempts=attempts+1,due=? WHERE id=?').run(now + 60_000 * 2 ** job.attempts, job.id);
    }
  } finally {
    running = false;
    await armMail();
  }
}
