import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import Stripe from 'stripe';
import { db, hash, record, session, transaction, activeOrder } from './store.mjs';
import { rewardLimit, monthlyPrice } from './catalog.mjs';
import { armReferrals } from './referral-events.mjs';
import { makeClip } from './clips.mjs';

const day = 86_400_000;
const origin = process.env.APP_ORIGIN ? new URL(process.env.APP_ORIGIN).origin : '';
const random = () => randomBytes(32).toString('hex');
const stripe = process.env.STRIPE_SECRET_KEY ? new Stripe(process.env.STRIPE_SECRET_KEY, {
  timeout: 15000, maxNetworkRetries: 1,
}) : null;


export async function invitation(code) {
  return await db.prepare('SELECT sender,code FROM share_clips WHERE code=? UNION ALL SELECT sender,code FROM campaign_links WHERE code=? UNION ALL SELECT sender,code FROM referrals WHERE code=? AND claimed IS NULL LIMIT 1').get(code, code, code);
}

export async function campaignReferral(id) {
  await db.prepare('INSERT OR IGNORE INTO campaign_links(code,sender) VALUES(?,?)').run(random(), id);
  return await db.prepare('SELECT * FROM campaign_links WHERE sender=?').get(id);
}

export async function shareStats(id) {
  const stats = await db.prepare(`SELECT
    (SELECT count(*) FROM episode_completions c JOIN episodes e ON e.id=c.episode_id WHERE e.session_id=? AND e.status='ready') AS finished,
    (SELECT count(*) FROM episodes WHERE session_id=? AND status='ready' AND feedback='more') AS useful,
    (SELECT count(*) FROM referral_claims WHERE sender=? AND activated IS NOT NULL) AS activated`).get(id, id, id);
  const delivery = await db.prepare('SELECT delivered_at FROM delivery WHERE session_id=?').get(id);
  const first = delivery?.delivered_at ?? (await db.prepare(
    "SELECT min(created) AS first FROM episodes WHERE session_id=? AND status='ready'"
  ).get(id)).first;
  const start = typeof first === 'number' ? first : Date.parse(first);
  const owner = await activeOrder(id);
  const used = owner?.email ? await rewardCount(owner.email) : 0;
  const founder = await db.prepare('SELECT * FROM founding_advocates WHERE owner=?').get(id);
  const preferences = founder && await db.prepare('SELECT * FROM advocate_preferences WHERE owner=?').get(id);
  return { ...stats, eligible: Date.now() >= start + day && (stats.finished >= 3 || stats.useful >= 2),
    used, limit: rewardLimit, founding: !!founder,
    perks: founder ? { voiceAvailable: !!process.env.FOUNDING_VOICE_ID, formatAvailable: true,
      formatName: process.env.FOUNDING_PORTALS_FORMAT || 'Field notes',
      voice: !!preferences?.voice, format: !!preferences?.format } : null };
}

export async function advocatePreferences(id, values) {
  if (!(await shareStats(id)).founding) throw Error('Founding Advocate access is required.');
  if (typeof values.voice !== 'boolean' || typeof values.format !== 'boolean' ||
      (values.voice && !process.env.FOUNDING_VOICE_ID)) throw Error('Invalid preferences.');
  await db.prepare('INSERT OR REPLACE INTO advocate_preferences(owner,voice,format) VALUES(?,?,?)')
    .run(id, Number(values.voice), Number(values.format));
}

// The browser can replay a server-issued cookie but cannot choose its device identifier.
function deviceSignature(id) {
  return createHmac('sha256', process.env.RESEND_API_KEY).update('device:' + id).digest('hex');
}

export function newDevice() {
  const id = random();
  return id + '.' + deviceSignature(id);
}

export function verifiedDevice(cookie) {
  if (!cookie || !/^[a-f0-9]{64}\.[a-f0-9]{64}$/.test(cookie)) return;
  const [id, signature] = cookie.split('.');
  if (timingSafeEqual(Buffer.from(signature), Buffer.from(deviceSignature(id)))) return id;
}

export async function bindDevice(id, device) {
  if (!device) return;
  await db.prepare('INSERT OR IGNORE INTO reward_devices(owner,device) VALUES(?,?)').run(id, hash(device));
}

async function rewardCount(email) {
  const row = await db.prepare('SELECT count(*) AS total FROM reward_reservations WHERE email=? AND reserved>?')
    .get(email.toLowerCase(), Date.now() - 365 * day);
  return row.total;
}

export async function createShare(s, episodeId, device) {
  const stats = await shareStats(s.id);
  if (stats.used >= stats.limit) throw Error('You’ve reached the limit of ' + stats.limit + ' free months this year.');
  if (!stats.eligible || !(await activeOrder(s.id))?.subscription)
    throw Error('Sharing opens after your first day and three finished episodes or two Useful ratings.');
  await bindDevice(s.id, device);
  const episode = await db.prepare("SELECT * FROM episodes WHERE id=? AND session_id=? AND status='ready' AND feedback='more'").get(episodeId, s.id);
  if (!episode || episode.duration < 30) throw Error('Choose an episode you marked Useful.');
  let share = await db.prepare('SELECT code FROM share_clips WHERE sender=? AND episode=?').get(s.id, episode.id);
  if (!share) {
    const audio = await makeClip(episode, 30);
    const profile = JSON.parse(s.profile);
    const show = JSON.parse((await db.prepare('SELECT content FROM previews WHERE session_id=? AND rev=?').get(s.id, s.rev)).content);
    const first = (profile.listenerName || '').trim().split(/\s+/)[0].slice(0, 40);
    await db.prepare(`INSERT OR IGNORE INTO share_clips(code,sender,episode,audio,first_name,show_name,title,created)
      VALUES(?,?,?,?,?,?,?,?)`).run(random(), s.id, episode.id, audio, first, show.name, JSON.parse(episode.content).title, Date.now());
    share = await db.prepare('SELECT code FROM share_clips WHERE sender=? AND episode=?').get(s.id, episode.id);
  }
  return { url: origin + '/c/' + share.code, minutes: JSON.parse(s.profile).duration || 10 };
}

// Only reserve both rewards together, inside the same write transaction as activation.
async function reserveRewards(claim, now) {
  const sender = await activeOrder(claim.sender);
  const recipient = await activeOrder(claim.recipient);
  if (!sender?.subscription || !recipient || !sender.email || !claim.email) return false;
  const emails = [sender.email.toLowerCase(), claim.email.toLowerCase()];
  if (emails[0] === emails[1] || recipient.email?.toLowerCase() !== emails[1]) return false;
  const devices = await db.prepare('SELECT owner,device FROM reward_devices WHERE owner IN (?,?)').all(claim.sender, claim.recipient);
  const senderDevice = devices.find(row => row.owner === claim.sender)?.device;
  const friendDevice = devices.find(row => row.owner === claim.recipient)?.device;
  if (senderDevice && senderDevice === friendDevice) return false;
  const cards = await db.prepare('SELECT owner,fingerprint FROM reward_payment_methods WHERE owner IN (?,?)')
    .all(claim.sender, claim.recipient);
  const senderCard = cards.find(row => row.owner === claim.sender)?.fingerprint;
  const friendCard = cards.find(row => row.owner === claim.recipient)?.fingerprint;
  if (senderCard && senderCard === friendCard) return false;
  if ((!senderDevice && !senderCard) || (!friendDevice && !friendCard)) return false;
  const identifiers = [];
  if (senderDevice) identifiers.push([senderDevice, emails[0]]);
  if (friendDevice) identifiers.push([friendDevice, emails[1]]);
  if (senderCard) identifiers.push([senderCard, emails[0]]);
  if (friendCard) identifiers.push([friendCard, emails[1]]);
  for (const [identifier, email] of identifiers) {
    const existing = await db.prepare('SELECT email FROM reward_identities WHERE identifier=?').get(identifier);
    if (existing && existing.email !== email) return false;
  }
  for (const email of emails) {
    if (await rewardCount(email) >= rewardLimit) return false;
  }
  for (const [identifier, email] of identifiers)
    await db.prepare('INSERT OR IGNORE INTO reward_identities VALUES(?,?)').run(identifier, email);
  for (const email of emails)
    await db.prepare('INSERT INTO reward_reservations VALUES(?,?,?)').run(claim.recipient, email, now);
  return true;
}

// Called inside the playback or verified billing transaction.
export async function activateReferral(id, payment = null) {
  if (payment) {
    await db.prepare('INSERT OR REPLACE INTO reward_payment_methods(owner,fingerprint) VALUES(?,?)')
      .run(id, hash('payment:' + payment));
  }
  const claim = await db.prepare('SELECT * FROM referral_claims WHERE recipient=? AND activated IS NULL').get(id);
  if (!claim) return;
  const paid = await db.prepare(`SELECT 1 FROM orders WHERE session_id=? AND status='active'
    AND subscription IS NOT NULL AND paid_invoice IS NOT NULL AND expires>?`).get(id, Date.now());
  const second = await db.prepare(`SELECT e.id FROM episodes e JOIN episode_completions c ON c.episode_id=e.id
    WHERE e.session_id=? AND e.status='ready' AND e.id=(SELECT id FROM episodes WHERE session_id=? ORDER BY day LIMIT 1 OFFSET 1)`).get(id, id);
  if (!paid && !second) return;
  const now = Date.now();
  if (!await reserveRewards(claim, now)) return;
  if (!(await db.prepare('UPDATE referral_claims SET activated=? WHERE recipient=? AND activated IS NULL').run(now, id)).changes) return;
  for (const owner of [claim.sender, id]) {
    await db.prepare('INSERT OR IGNORE INTO advocacy_rewards(recipient,owner,due) VALUES(?,?,?)').run(id, owner, now);
  }
  const count = (await shareStats(claim.sender)).activated;
  if (count >= 3) {

    const monthly = process.env.STRIPE_PRICE_ID || null;
    const annual = process.env.STRIPE_ANNUAL_PRICE_ID || null;
    const unlocked = await db.prepare('INSERT OR IGNORE INTO founding_advocates(owner,unlocked,monthly_price,annual_price) VALUES(?,?,?,?)')
      .run(claim.sender, now, monthly, annual);
    if (unlocked.changes) await record(await session(claim.sender), 'founding_advocate_unlocked', {}, 'server');
  }
  await record(await session(id), 'referral_activated', { share_id: hash(claim.code) }, 'server');
  db.afterCommit(armAdvocacy);
  db.afterCommit(armReferrals);
}

async function applyReward(reward, billing) {
  const order = await db.prepare(`SELECT * FROM orders WHERE session_id=? AND subscription IS NOT NULL
    AND customer IS NOT NULL ORDER BY created DESC LIMIT 1`).get(reward.owner);
  if (order) {
    if (!billing || !process.env.STRIPE_ACCOUNT_ID) throw Error('Billing is not configured');
    const account = await billing.accounts.retrieveCurrent();
    const sub = await billing.subscriptions.retrieve(order.subscription);
    if (account.id !== process.env.STRIPE_ACCOUNT_ID || sub.customer !== order.customer ||
        sub.metadata?.product !== 'podforme' || sub.metadata?.attempt !== order.id ||
        sub.metadata?.account !== account.id) throw Error('Billing account mismatch');
    await billing.customers.createBalanceTransaction(order.customer, {
      amount: -monthlyPrice, currency: 'usd', description: 'PodForMe referral reward',
      metadata: { referral_recipient: hash(reward.recipient), product: 'podforme' },
    }, { idempotencyKey: 'podforme-reward-' + hash(reward.recipient + ':' + reward.owner) });
  }
  await transaction(async () => {
    if (!order) {
      const changed = await db.prepare("UPDATE advocacy_rewards SET status='applied' WHERE recipient=? AND owner=? AND status='pending'")
        .run(reward.recipient, reward.owner);
      if (!changed.changes) return;
      const claim = await db.prepare('SELECT * FROM referral_claims WHERE recipient=?').get(reward.owner);
      if (!claim) throw Error('Gift account missing');
      await db.prepare('UPDATE referral_claims SET gift_until=max(gift_until,?)+? WHERE recipient=?').run(Date.now(), 30 * day, reward.owner);
      await db.prepare('UPDATE episode_schedule SET due_at=min(due_at,?) WHERE session_id=?').run(Date.now(), reward.owner);
    }
    await db.prepare("UPDATE advocacy_rewards SET status='applied' WHERE recipient=? AND owner=?").run(reward.recipient, reward.owner);
    const pending = await db.prepare("SELECT 1 FROM advocacy_rewards WHERE recipient=? AND status!='applied'").get(reward.recipient);
    if (!pending) {
      for (const owner of [reward.recipient, (await db.prepare('SELECT sender FROM referral_claims WHERE recipient=?').get(reward.recipient)).sender])
        await db.prepare('INSERT OR IGNORE INTO advocacy_mail(recipient,owner,due) VALUES(?,?,?)').run(reward.recipient, owner, Date.now());
    }
  });
}

async function sendConfirmation(job) {
  const claim = await db.prepare('SELECT * FROM referral_claims WHERE recipient=?').get(job.recipient);
  const ownerEmail = job.owner === claim.recipient ? claim.email :
    (await db.prepare('SELECT email FROM orders WHERE session_id=? AND email IS NOT NULL ORDER BY created DESC LIMIT 1').get(job.owner))?.email;
  if (!ownerEmail || !process.env.RESEND_API_KEY || !process.env.RESEND_FROM) throw Error('Mail is not configured');
  const senderName = (await db.prepare('SELECT first_name FROM share_clips WHERE code=?').get(claim.code))?.first_name;
  const recipient = await session(claim.recipient);
  const friendName = (JSON.parse(recipient.profile).listenerName || '').trim().split(/\s+/)[0] || 'Your friend';
  const paid = await db.prepare('SELECT amount FROM orders WHERE session_id=? AND subscription IS NOT NULL ORDER BY created DESC LIMIT 1').get(job.owner);
  const other = job.owner === claim.recipient ? senderName : friendName;
  const subject = other && other !== 'Your friend' ? 'Your free month is live (and ' + other + '’s too)' : 'Your free month is live';
  const completed = await db.prepare(`SELECT 1 FROM episodes e JOIN episode_completions c ON c.episode_id=e.id
    WHERE e.id=(SELECT id FROM episodes WHERE session_id=? ORDER BY day LIMIT 1 OFFSET 1)`).get(claim.recipient);
  const reason = job.owner === claim.recipient
    ? (completed ? 'You finished Episode 2.' : 'You subscribed to your show.')
    : friendName + (completed ? ' built their show and tuned into Episode 2.' : ' subscribed to their show.');
  const benefit = !paid ? 'We added 30 days to your gift.' : paid.amount === monthlyPrice
    ? 'Your $15 credit covers one monthly payment.' : 'We added $15 toward your annual renewal.';
  const text = reason + ' As promised, we added 1 free month to both accounts. ' + benefit + ' No code needed.';
  const response = await fetch('https://api.resend.com/emails', {
    method: 'POST', signal: AbortSignal.timeout(15000),
    headers: { authorization: 'Bearer ' + process.env.RESEND_API_KEY, 'content-type': 'application/json',
      'idempotency-key': 'podforme-advocacy-' + hash(job.recipient + ':' + job.owner) },
    body: JSON.stringify({ from: process.env.RESEND_FROM, to: [ownerEmail], subject, text }),
  });
  if (!response.ok) throw Error('Mail unavailable');
}

let timer;
let running = false;
export async function armAdvocacy() {
  if (running || process.env.VERCEL || process.env.PODFORME_MOBILE_TEST === '1') return;
  clearTimeout(timer);
  const job = await db.prepare(`SELECT min(due) AS due FROM (
    SELECT due FROM advocacy_rewards WHERE status='pending'
    UNION ALL SELECT due FROM advocacy_mail WHERE status='pending')`).get();
  if (job?.due == null) return;
  timer = setTimeout(() => void processAdvocacy(), Math.min(2 ** 31 - 1, Math.max(0, job.due - Date.now())));
  timer.unref();
}

export async function processAdvocacy(billing = stripe) {
  if (running) return;
  running = true;
  try {
    for (const [table, action, success] of [
      ['advocacy_rewards', applyReward, 'applied'], ['advocacy_mail', sendConfirmation, 'sent'],
    ]) {
      const jobs = await db.prepare(`SELECT * FROM ${table} WHERE status='pending' AND due<=? ORDER BY due,recipient LIMIT 50`).all(Date.now());
      const run = async job => {
        try {
          await action(job, billing);
          await db.prepare(`UPDATE ${table} SET status=? WHERE recipient=? AND owner=?`).run(success, job.recipient, job.owner);
        } catch {
          await db.prepare(`UPDATE ${table} SET attempts=attempts+1,due=? WHERE recipient=? AND owner=?`)
            .run(Date.now() + Math.min(day, 60000 * 2 ** Math.min(job.attempts, 10)), job.recipient, job.owner);
        }
      };
      if (table === 'advocacy_mail') {
        for (const recipient of new Set(jobs.map(job => job.recipient)))
          await Promise.all(jobs.filter(job => job.recipient === recipient).map(run));
      } else {
        for (const job of jobs) await run(job);
      }
    }
  } finally {
    running = false;
    await armAdvocacy();
  }
}
