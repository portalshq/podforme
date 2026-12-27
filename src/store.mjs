import { DatabaseSync } from 'node:sqlite';
import { createHash, randomUUID } from 'node:crypto';
import { mkdirSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { INITIAL_TOPIC_LIMIT, validateProfile } from './editorial.mjs';

export const root = resolve(fileURLToPath(new URL('../', import.meta.url)));
export const data = resolve(process.env.DATA_DIR || join(root, 'data'));
export const media = join(data, 'media');
export const now = () => new Date().toISOString();
export const hash = (value) => createHash('sha256').update(value).digest('hex');
mkdirSync(media, { recursive: true, mode: 0o700 });
export const db = new DatabaseSync(join(data, 'podforme.sqlite'));
db.exec(`PRAGMA journal_mode=WAL; PRAGMA busy_timeout=5000; PRAGMA foreign_keys=ON;
CREATE TABLE IF NOT EXISTS sessions(id TEXT PRIMARY KEY, created TEXT NOT NULL, updated TEXT NOT NULL, profile TEXT NOT NULL, step TEXT NOT NULL, rev INTEGER NOT NULL DEFAULT 0, variant TEXT NOT NULL, attribution TEXT NOT NULL, consent INTEGER DEFAULT 0, started INTEGER DEFAULT 0);
CREATE TABLE IF NOT EXISTS previews(id TEXT PRIMARY KEY, session_id TEXT NOT NULL, rev INTEGER NOT NULL, status TEXT NOT NULL, content TEXT NOT NULL, created TEXT NOT NULL, duration REAL, error TEXT, UNIQUE(session_id,rev));
CREATE TABLE IF NOT EXISTS events(id TEXT PRIMARY KEY, session_id TEXT NOT NULL, name TEXT NOT NULL, occurred TEXT NOT NULL, app_id TEXT NOT NULL DEFAULT 'podforme', version INTEGER NOT NULL DEFAULT 1, properties TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS orders(
  id TEXT PRIMARY KEY, session_id TEXT NOT NULL REFERENCES sessions(id), stripe_id TEXT UNIQUE,
  price_id TEXT NOT NULL, amount INTEGER NOT NULL, created INTEGER NOT NULL,
  subscription TEXT UNIQUE, customer TEXT, email TEXT, status TEXT NOT NULL, expires INTEGER,
  cancel_at INTEGER, verified INTEGER, paid_invoice TEXT
);
CREATE INDEX IF NOT EXISTS orders_by_email ON orders(email);
CREATE INDEX IF NOT EXISTS orders_by_session ON orders(session_id,created);
CREATE INDEX IF NOT EXISTS orders_by_expiry ON orders(status,expires);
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
CREATE TABLE IF NOT EXISTS show_topics(
  session_id TEXT PRIMARY KEY REFERENCES sessions(id) ON DELETE CASCADE,
  topics TEXT NOT NULL, version INTEGER NOT NULL, after_day TEXT NOT NULL
);
`);

export function transaction(work) {
  db.exec('BEGIN IMMEDIATE');
  try {
    const result = work();
    db.exec('COMMIT');
    return result;
  } catch (error) {
    db.exec('ROLLBACK');
    throw error;
  }
}

export function session(id) {
  return db.prepare('SELECT * FROM sessions WHERE id=?').get(id);
}

export function currentPreview(s) {
  return db.prepare('SELECT * FROM previews WHERE session_id=? AND rev=?').get(s.id, s.rev);
}

export function setState(s, profile, step) {
  // Let older drafts shed topics gradually without accepting new oversized selections.
  const prior = JSON.parse(s.profile).topics ?? [];
  const reducing = Array.isArray(profile?.topics) && profile.topics.every(id => prior.includes(id));
  const limit = reducing ? Math.max(INITIAL_TOPIC_LIMIT, prior.length) : INITIAL_TOPIC_LIMIT;
  const safe = JSON.stringify(validateProfile(profile, false, limit));
  db.prepare('UPDATE sessions SET profile=?,step=?,rev=?,updated=? WHERE id=?').run(
    safe,
    step,
    s.rev + Number(safe !== s.profile),
    now(),
    s.id,
  );
  return session(s.id);
}

export function record(s, name, props = {}, authority = 'browser') {
  if (!s || (authority === 'browser' && !s.consent)) return;
  const clean = {
    funnel_id: 'new-year',
    funnel_session_id: hash(s.id).slice(0, 32),
    funnel_version: '2027.2',
    variant: s.variant,
    ...props,
  };
  db.prepare('INSERT INTO events(id,session_id,name,occurred,properties) VALUES(?,?,?,?,?)').run(
    randomUUID(),
    s.id,
    'custom.' + name,
    now(),
    JSON.stringify(clean),
  );
}

export function orderFor(id) {
  return db.prepare('SELECT * FROM orders WHERE session_id=? ORDER BY created DESC LIMIT 1').get(id);
}

export function activeOrder(id) {
  const order = orderFor(id);
  return order?.status === 'active' && order.expires > Date.now() ? order : null;
}

export function publicShow(content) {
  const { name, description, cover, duration, episodes } = content;
  return { name, description, cover, duration, episodes };
}
