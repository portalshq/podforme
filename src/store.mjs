import { eventRegistry } from './analytics-events.mjs';
import { initializeAnalytics, scheduleAnalytics } from './analytics.mjs';
import { openDatabase, data, root } from './database.mjs';
import { createHash, randomUUID } from 'node:crypto';
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { INITIAL_TOPIC_LIMIT, fallbackTasteConcepts, tasteInputs, validateProfile } from './editorial.mjs';

export { data, root };
export const media = join(data, 'media');
export const now = () => new Date().toISOString();
export const hash = (value) => createHash('sha256').update(value).digest('hex');
mkdirSync(media, { recursive: true, mode: 0o700 });
export const db = openDatabase();
export const { transaction } = db;
await db.exec(`
CREATE TABLE IF NOT EXISTS sessions(id TEXT PRIMARY KEY, created TEXT NOT NULL, updated TEXT NOT NULL, profile TEXT NOT NULL, step TEXT NOT NULL, rev INTEGER NOT NULL DEFAULT 0, variant TEXT NOT NULL, attribution TEXT NOT NULL, consent INTEGER DEFAULT 0, started INTEGER DEFAULT 0);
CREATE TABLE IF NOT EXISTS previews(id TEXT PRIMARY KEY, session_id TEXT NOT NULL, rev INTEGER NOT NULL, status TEXT NOT NULL, content TEXT NOT NULL, created TEXT NOT NULL, duration REAL, error TEXT, UNIQUE(session_id,rev));
CREATE TABLE IF NOT EXISTS offer_edits(
  session_id TEXT PRIMARY KEY REFERENCES sessions(id) ON DELETE CASCADE,
  preview_id TEXT NOT NULL REFERENCES previews(id) ON DELETE CASCADE,
  profile TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS events(id TEXT PRIMARY KEY, session_id TEXT NOT NULL, name TEXT NOT NULL, occurred TEXT NOT NULL, app_id TEXT NOT NULL DEFAULT 'podforme', version INTEGER NOT NULL DEFAULT 1, properties TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS orders(
  id TEXT PRIMARY KEY, session_id TEXT NOT NULL REFERENCES sessions(id), stripe_id TEXT UNIQUE,
  price_id TEXT NOT NULL, amount INTEGER NOT NULL, created INTEGER NOT NULL,
  subscription TEXT UNIQUE, customer TEXT, email TEXT, status TEXT NOT NULL, expires INTEGER,
  cancel_at INTEGER, verified INTEGER, paid_invoice TEXT,
  refund_id TEXT, refund_amount INTEGER
);
CREATE INDEX IF NOT EXISTS orders_by_email ON orders(email);
CREATE INDEX IF NOT EXISTS orders_by_session ON orders(session_id,created);
CREATE INDEX IF NOT EXISTS orders_by_expiry ON orders(status,expires);
CREATE TABLE IF NOT EXISTS generation_leases(id TEXT PRIMARY KEY, expires INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS generation_progress(
  id TEXT PRIMARY KEY, stage TEXT NOT NULL, started INTEGER NOT NULL,
  attempts INTEGER NOT NULL DEFAULT 0, retry_at INTEGER NOT NULL DEFAULT 0
);
CREATE TABLE IF NOT EXISTS episode_schedule(
  session_id TEXT PRIMARY KEY REFERENCES sessions(id) ON DELETE CASCADE,
  due_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS episode_schedule_due ON episode_schedule(due_at);
CREATE TABLE IF NOT EXISTS webhook_events(id TEXT PRIMARY KEY, received INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS audio_renditions(
  id TEXT PRIMARY KEY, owner TEXT NOT NULL REFERENCES sessions(id) ON DELETE CASCADE,
  object_key TEXT NOT NULL, bucket TEXT NOT NULL, size INTEGER NOT NULL, sha256 TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS recording_chunks(
  id TEXT NOT NULL REFERENCES audio_renditions(id) ON DELETE CASCADE,
  offset INTEGER NOT NULL, bytes BLOB NOT NULL, PRIMARY KEY(id,offset)
);
CREATE TABLE IF NOT EXISTS launch_payments(
  invoice TEXT PRIMARY KEY, order_id TEXT NOT NULL REFERENCES orders(id),
  collected INTEGER NOT NULL, refunded INTEGER NOT NULL DEFAULT 0, annual INTEGER NOT NULL,
  received INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS login_codes(email TEXT PRIMARY KEY, code_hash TEXT NOT NULL, expires INTEGER NOT NULL, attempts INTEGER NOT NULL, sent INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS logins(token_hash TEXT PRIMARY KEY, session_id TEXT NOT NULL REFERENCES sessions(id), expires INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS episodes(
  id TEXT PRIMARY KEY, session_id TEXT NOT NULL REFERENCES sessions(id), day TEXT NOT NULL,
  created TEXT NOT NULL, status TEXT NOT NULL, content TEXT NOT NULL, duration REAL, error TEXT,
  position REAL NOT NULL DEFAULT 0, feedback TEXT, saved INTEGER NOT NULL DEFAULT 0,
  UNIQUE(session_id,day)
);
CREATE INDEX IF NOT EXISTS episodes_by_status ON episodes(status,created);
CREATE TABLE IF NOT EXISTS episode_completions(
  episode_id TEXT PRIMARY KEY REFERENCES episodes(id) ON DELETE CASCADE
);
CREATE TABLE IF NOT EXISTS launch_listens(
  episode_id TEXT PRIMARY KEY REFERENCES episode_completions(episode_id) ON DELETE CASCADE,
  finished_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS episode_shares(
  episode_id TEXT PRIMARY KEY REFERENCES episodes(id) ON DELETE CASCADE,
  token TEXT UNIQUE NOT NULL, audio BLOB NOT NULL
);
CREATE TABLE IF NOT EXISTS show_topics(
  session_id TEXT PRIMARY KEY REFERENCES sessions(id) ON DELETE CASCADE,
  topics TEXT NOT NULL, version INTEGER NOT NULL, after_day TEXT NOT NULL
);
`);

await transaction(async () => {
  const orderColumns = new Set((await db.prepare('PRAGMA table_info(orders)').all()).map(({ name }) => name));
  for (const column of ['refund_id', 'refund_amount']) {
    if (!orderColumns.has(column)) await db.exec(`ALTER TABLE orders ADD COLUMN ${column} ${column === 'refund_amount' ? 'INTEGER' : 'TEXT'}`);
  }
});

await db.exec(`
CREATE TABLE IF NOT EXISTS delivery(
  session_id TEXT PRIMARY KEY REFERENCES sessions(id) ON DELETE CASCADE,
  email TEXT NOT NULL, opted_in INTEGER NOT NULL, first_episode TEXT, delivered_at INTEGER, stopped INTEGER DEFAULT 0
);
CREATE TABLE IF NOT EXISTS recovery_sms(
  session_id TEXT PRIMARY KEY REFERENCES sessions(id) ON DELETE CASCADE,
  phone TEXT NOT NULL, verified_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS mail_queue(
  session_id TEXT REFERENCES sessions(id) ON DELETE CASCADE, kind TEXT, due INTEGER NOT NULL,
  id TEXT NOT NULL UNIQUE, status TEXT DEFAULT 'pending', attempts INTEGER DEFAULT 0, episode TEXT,
  PRIMARY KEY(session_id,kind)
);
CREATE INDEX IF NOT EXISTS mail_due ON mail_queue(due) WHERE status='pending';
CREATE TABLE IF NOT EXISTS mail_links(
  digest TEXT PRIMARY KEY, session_id TEXT REFERENCES sessions(id) ON DELETE CASCADE,
  kind TEXT, episode TEXT, expires INTEGER
);
CREATE INDEX IF NOT EXISTS mail_links_owner ON mail_links(session_id,kind);
CREATE TABLE IF NOT EXISTS listening(
  episode_id TEXT PRIMARY KEY REFERENCES episodes(id) ON DELETE CASCADE,
  opened INTEGER, seconds REAL DEFAULT 0, acted_on TEXT
);
CREATE TABLE IF NOT EXISTS referrals(
  code TEXT PRIMARY KEY, sender TEXT UNIQUE REFERENCES sessions(id) ON DELETE CASCADE,
  recipient TEXT UNIQUE REFERENCES sessions(id) ON DELETE SET NULL, claimed INTEGER, email TEXT UNIQUE
);
CREATE TABLE IF NOT EXISTS testimonials(
  session_id TEXT PRIMARY KEY REFERENCES sessions(id) ON DELETE CASCADE, received INTEGER,
  message_id TEXT UNIQUE, media BLOB, mime TEXT, approved INTEGER DEFAULT 0
);
CREATE TABLE IF NOT EXISTS learning_cards(
  session_id TEXT PRIMARY KEY REFERENCES sessions(id) ON DELETE CASCADE,
  code TEXT UNIQUE, video BLOB, image BLOB, published INTEGER DEFAULT 0, expires INTEGER
);
CREATE TABLE IF NOT EXISTS cancellation_feedback(
  session_id TEXT PRIMARY KEY REFERENCES sessions(id) ON DELETE CASCADE,
  outcome TEXT NOT NULL, reason_code TEXT NOT NULL, note TEXT,
  plan TEXT NOT NULL, days_active INTEGER NOT NULL, episodes_completed INTEGER NOT NULL,
  useful_skip_ratio REAL NOT NULL, created TEXT NOT NULL, updated TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS cancellation_feedback_refund_reason ON cancellation_feedback(outcome,reason_code);
`);

await db.exec(`
CREATE TABLE IF NOT EXISTS testimonial_publications(
  owner TEXT PRIMARY KEY REFERENCES testimonials(session_id) ON DELETE CASCADE,
  token TEXT NOT NULL UNIQUE, published INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS draft_teasers(
  session_id TEXT PRIMARY KEY REFERENCES sessions(id) ON DELETE CASCADE,
  id TEXT NOT NULL UNIQUE, content TEXT NOT NULL DEFAULT '{}', duration REAL
);
CREATE TABLE IF NOT EXISTS campaign_links(
  code TEXT PRIMARY KEY, sender TEXT NOT NULL UNIQUE REFERENCES sessions(id) ON DELETE CASCADE
);
CREATE TABLE IF NOT EXISTS gift_passes(
  id TEXT PRIMARY KEY, checkout_id TEXT UNIQUE, email TEXT NOT NULL, months INTEGER NOT NULL,
  amount INTEGER NOT NULL, status TEXT NOT NULL, recipient TEXT UNIQUE REFERENCES sessions(id),
  expires INTEGER
);
CREATE TABLE IF NOT EXISTS reward_identities(
  identifier TEXT PRIMARY KEY, email TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS reward_payment_methods(
  owner TEXT PRIMARY KEY REFERENCES sessions(id) ON DELETE CASCADE, fingerprint TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS reward_devices(
  owner TEXT PRIMARY KEY REFERENCES sessions(id) ON DELETE CASCADE, device TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS reward_reservations(
  recipient TEXT NOT NULL, email TEXT NOT NULL, reserved INTEGER NOT NULL,
  PRIMARY KEY(recipient,email)
);
CREATE INDEX IF NOT EXISTS reward_history ON reward_reservations(email,reserved);
CREATE TABLE IF NOT EXISTS share_clips(
  code TEXT PRIMARY KEY, sender TEXT NOT NULL REFERENCES sessions(id) ON DELETE CASCADE,
  episode TEXT NOT NULL REFERENCES episodes(id) ON DELETE CASCADE,
  audio BLOB NOT NULL, first_name TEXT NOT NULL, show_name TEXT NOT NULL, title TEXT NOT NULL,
  created INTEGER NOT NULL, UNIQUE(sender,episode)
);
CREATE TABLE IF NOT EXISTS referral_claims(
  recipient TEXT PRIMARY KEY REFERENCES sessions(id) ON DELETE CASCADE,
  sender TEXT NOT NULL REFERENCES sessions(id) ON DELETE CASCADE,
  code TEXT NOT NULL, email TEXT NOT NULL UNIQUE, claimed INTEGER NOT NULL,
  gift_until INTEGER NOT NULL, activated INTEGER
);
CREATE INDEX IF NOT EXISTS claims_sender ON referral_claims(sender,activated);
CREATE TABLE IF NOT EXISTS advocacy_rewards(
  recipient TEXT NOT NULL REFERENCES referral_claims(recipient) ON DELETE CASCADE,
  owner TEXT NOT NULL REFERENCES sessions(id) ON DELETE CASCADE,
  status TEXT NOT NULL DEFAULT 'pending', due INTEGER NOT NULL, attempts INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY(recipient,owner)
);
CREATE TABLE IF NOT EXISTS advocacy_mail(
  recipient TEXT NOT NULL REFERENCES referral_claims(recipient) ON DELETE CASCADE,
  owner TEXT NOT NULL REFERENCES sessions(id) ON DELETE CASCADE,
  status TEXT NOT NULL DEFAULT 'pending', due INTEGER NOT NULL, attempts INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY(recipient,owner)
);
CREATE TABLE IF NOT EXISTS advocate_preferences(
  owner TEXT PRIMARY KEY REFERENCES sessions(id) ON DELETE CASCADE,
  voice INTEGER NOT NULL DEFAULT 0, format INTEGER NOT NULL DEFAULT 0
);
CREATE TABLE IF NOT EXISTS founding_advocates(
  owner TEXT PRIMARY KEY REFERENCES sessions(id) ON DELETE CASCADE,
  unlocked INTEGER NOT NULL, monthly_price TEXT, annual_price TEXT, monthly_amount INTEGER NOT NULL DEFAULT 1500, annual_amount INTEGER NOT NULL DEFAULT 12000
);
`);

// Count previously issued rewards toward the rolling annual limit.
await db.exec(`INSERT OR IGNORE INTO reward_reservations(recipient,email,reserved)
  SELECT r.recipient,lower(CASE WHEN r.owner=c.recipient THEN c.email ELSE
    (SELECT email FROM orders WHERE session_id=r.owner AND email IS NOT NULL ORDER BY created DESC LIMIT 1) END),c.activated
  FROM advocacy_rewards r JOIN referral_claims c ON c.recipient=r.recipient
  WHERE c.activated IS NOT NULL AND r.status IN ('pending','applied')`);

// Preserve access for gifts created before reusable links were introduced.
await db.exec(`INSERT OR IGNORE INTO referral_claims(recipient,sender,code,email,claimed,gift_until)
  SELECT recipient,sender,code,email,claimed,claimed+1209600000 FROM referrals
  WHERE recipient IS NOT NULL AND email IS NOT NULL AND claimed IS NOT NULL`);


export async function session(id) {
  return await db.prepare('SELECT * FROM sessions WHERE id=?').get(id);
}

export async function currentPreview(s) {
  return await db.prepare('SELECT * FROM previews WHERE session_id=? AND rev=?').get(s.id, s.rev);
}

export async function setState(s, profile, step) {
  // Let older drafts shed topics gradually without accepting new oversized selections.
  const previous = JSON.parse(s.profile);
  const prior = previous.topics ?? [];
  const reducing = Array.isArray(profile?.topics) && profile.topics.every(id => prior.includes(id));
  const limit = reducing ? Math.max(INITIAL_TOPIC_LIMIT, prior.length) : INITIAL_TOPIC_LIMIT;
  let options = previous.conceptOptions ?? [];
  // A lost response can leave the browser showing local ideas while the server
  // has already saved a model response. Rebuild the cards from trusted inputs.
  const selected = Array.isArray(profile?.concepts) && profile.concepts[0];
  if (s.step === 'tasteTest' && !previous.concepts?.length && prior.length &&
      typeof selected === 'string' && selected.startsWith(`fallback-${s.rev}-`)) {
    const suffix = selected.slice(`fallback-${s.rev}-`.length);
    const match = /^([0-9a-f]{8})-\d+$/.exec(suffix);
    options = fallbackTasteConcepts(prior, s.rev, match ? match[1] : 'legacy');
  }
  const checked = validateProfile(profile, step === 'tasteTest' || step === 'generate', limit, options);
  if (checked.alertPhone && !checked.alertConsent && checked.alertPhone !== previous.alertPhone)
    throw Error('Confirm your consent or clear your mobile number.');
  if (checked.alertConsent) {
    const same = previous.alertConsent && checked.alertPhone === previous.alertPhone &&
      checked.alertChannel === previous.alertChannel;
    checked.alertConsentAt = same && previous.alertConsentAt ? previous.alertConsentAt : now();
  }
  if (JSON.parse(s.attribution).pass && checked.email !== previous.email)
    throw Error('Use the email address that received your Gift Pass.');
  if (options.length && JSON.stringify(tasteInputs(previous)) !== JSON.stringify(tasteInputs(checked))) {
    checked.concepts = [];
    delete checked.conceptGuide;
  } else if (options.length && step !== 'generate') {
    // Keep the four options for Back and reload. The locked show only needs the chosen guide.
    checked.conceptOptions = options;
  }
  if ((step === 'email' || step === 'generate') && !checked.concepts.length)
    throw Error('Choose at least one episode idea to continue.');
  const safe = JSON.stringify(checked);
  await db.prepare('UPDATE sessions SET profile=?,step=?,rev=?,updated=? WHERE id=?').run(
    safe,
    step,
    s.rev + Number(safe !== s.profile),
    now(),
    s.id,
  );
  return await session(s.id);
}

export async function record(s, name, props = {}, authority = 'browser') {
  if (!s) return;
  const clean = {
    funnel_id: 'new-year',
    funnel_session_id: hash(s.id).slice(0, 32),
    funnel_version: '2027.2',
    variant: s.variant,
    ...Object.fromEntries(Object.entries(props).filter(([, value]) => value !== null && value !== undefined)),
    portals_provenance: authority === 'server' ? 'server' : 'client',
  };
  eventRegistry.validate('custom.' + name, clean);
  // Check the saved preference at write time, including requests from older tabs.
  await db.prepare(`INSERT INTO events(id,session_id,name,occurred,properties)
    SELECT ?,id,?,?,? FROM sessions WHERE id=? AND (consent=1 OR ?=1)`).run(
    randomUUID(),
    'custom.' + name,
    now(),
    JSON.stringify(clean),
    s.id,
    Number(authority === 'server'),
  );
  scheduleAnalytics(db, hash);
}

export async function orderFor(id) {
  return await db.prepare('SELECT * FROM orders WHERE session_id=? ORDER BY created DESC LIMIT 1').get(id);
}

export async function activeOrder(id, order) {
  if (order === undefined) order = await orderFor(id);
  if (order?.status === 'active' && order.expires > Date.now()) return order;
  if (order?.subscription) return null;
  return (await db.prepare(`SELECT 'gift' AS price_id, email, gift_until AS expires
    FROM referral_claims WHERE recipient=? AND gift_until>?
    UNION ALL SELECT 'gift',email,expires FROM gift_passes WHERE recipient=? AND status='redeemed' AND expires>?
    LIMIT 1`).get(id, Date.now(), id, Date.now())) ?? null;
}

export function publicShow(content) {
  const { name, description, cover, duration, episodes, actionPrompt } = content;
  return { name, description, cover, duration, episodes, ...(actionPrompt ? { actionPrompt } : {}) };
}

export function publicSources(content) {
  const sources = content.sources ?? content.research?.sources;
  if (!Array.isArray(sources)) return [];
  const links = [];
  for (const source of sources) {
    if (typeof source?.url !== 'string') continue;
    const url = URL.parse(source.url);
    if (url?.protocol !== 'https:' || url.username || url.password) continue;
    if (/(^|\.)google(?:apis|usercontent)?\.com$/i.test(url.hostname) ||
        /(^|\.)google\.[a-z.]+$/i.test(url.hostname)) continue;
    const title = typeof source.title === 'string' ? source.title.trim() : '';
    links.push({ url: url.href, title: title || url.hostname });
  }
  return links;
}

await initializeAnalytics(db);
