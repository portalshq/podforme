import { randomBytes, randomInt, timingSafeEqual } from 'node:crypto';
import { db, hash, transaction, session, activeOrder } from './store.mjs';

const tenMinutes = 600_000;
const month = 30 * 86_400_000;
const emailAddress = (value) => {
  if (typeof value !== 'string' || value.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value))
    throw Error('Enter a valid email address.');
  return value.trim().toLowerCase();
};

function findAccount(email) {
  const order = db
    .prepare(
      "SELECT session_id FROM orders WHERE email=? AND status='active' AND expires>? ORDER BY created DESC LIMIT 1",
    )
    .get(email, Date.now());
  return order?.session_id;
}

export async function requestCode(value, sessionId) {
  const email = emailAddress(value);
  if (!process.env.RESEND_API_KEY || !process.env.RESEND_FROM)
    throw Object.assign(Error('Sign-in is temporarily unavailable.'), { status: 503 });
  const now = Date.now();
  const owner = findAccount(email);
  if (!owner) return;
  const test = process.env.PODFORME_MOBILE_TEST === '1';
  if (test && owner !== sessionId) return;
  const current = db.prepare('SELECT sent FROM login_codes WHERE email=?').get(email);
  if (current && current.sent > now - 60000 && !test) return;
  const code = String(randomInt(100000, 1000000));
  const codeHash = hash(email + ':' + code);
  db.prepare(
    `INSERT OR REPLACE INTO login_codes(email,code_hash,expires,attempts,sent) VALUES(?,?,?,0,?)`,
  ).run(email, codeHash, now + tenMinutes, now);
  if (test) return code;
  try {
    const result = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: {
        authorization: 'Bearer ' + process.env.RESEND_API_KEY,
        'content-type': 'application/json',
        'idempotency-key': 'podforme-login-' + codeHash,
      },
      body: JSON.stringify({
        from: process.env.RESEND_FROM,
        to: [email],
        subject: 'Your PodForMe sign-in code',
        text:
          'Your PodForMe sign-in code is ' +
          code +
          '. It expires in 10 minutes. If you didn’t request it, you can ignore this email.',
      }),
      signal: AbortSignal.timeout(12000),
    });
    if (!result.ok) throw Error();
  } catch {
    db.prepare('DELETE FROM login_codes WHERE email=? AND code_hash=?').run(email, codeHash);
    throw Object.assign(Error('We couldn’t send your code. Please try again.'), { status: 503 });
  }
}

export function authenticate(value, code) {
  const email = emailAddress(value);
  const valid = transaction(() => {
    const challenge = db.prepare('SELECT * FROM login_codes WHERE email=?').get(email);
    if (!challenge || challenge.expires <= Date.now() || challenge.attempts >= 5) return;
    db.prepare('UPDATE login_codes SET attempts=attempts+1 WHERE email=?').run(email);
    const challengeHash = Buffer.from(challenge.code_hash, 'hex');
    if (!timingSafeEqual(challengeHash, Buffer.from(hash(email + ':' + code), 'hex'))) return;
    const account = findAccount(email);
    if (!account) return;
    db.prepare('DELETE FROM login_codes WHERE email=?').run(email);
    const token = randomBytes(32).toString('hex');
    db.prepare('INSERT INTO logins(token_hash,session_id,expires) VALUES(?,?,?)').run(
      hash(token),
      account,
      Date.now() + month,
    );
    return { token, account: session(account) };
  });
  if (!valid) throw Error('That code is invalid or expired. Check it or request a new one.');
  return valid;
}

export function authenticated(token) {
  if (!token) return;
  const login = db
    .prepare('SELECT session_id FROM logins WHERE token_hash=? AND expires>?')
    .get(hash(token), Date.now());
  if (login && activeOrder(login.session_id)) return session(login.session_id);
}

export function logout(token) {
  if (token) db.prepare('DELETE FROM logins WHERE token_hash=?').run(hash(token));
}
