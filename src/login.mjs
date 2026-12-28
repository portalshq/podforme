import { randomBytes, randomInt, timingSafeEqual } from 'node:crypto';
import { db, hash, transaction, session, activeOrder, orderFor } from './store.mjs';

const tenMinutes = 600_000;
const month = 30 * 86_400_000;
const emailAddress = (value) => {
  if (typeof value !== 'string' || value.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value))
    throw Error('Enter a valid email address.');
  return value.trim().toLowerCase();
};

async function findAccount(email) {
  const order = await db
    .prepare(
      "SELECT session_id FROM orders WHERE email=? AND status='active' AND expires>? ORDER BY created DESC LIMIT 1",
    )
    .get(email, Date.now());
  const founder = await db.prepare(`SELECT o.session_id FROM orders o JOIN founding_advocates f ON f.owner=o.session_id
    WHERE o.email=? AND o.subscription IS NOT NULL ORDER BY o.created DESC LIMIT 1`).get(email);
  return order?.session_id || founder?.session_id || (await db.prepare(`SELECT recipient FROM (
    SELECT recipient,email FROM referral_claims UNION ALL
    SELECT recipient,email FROM gift_passes WHERE status='redeemed'
  ) c WHERE email=? AND NOT EXISTS (SELECT 1 FROM orders o WHERE o.session_id=c.recipient AND o.subscription IS NOT NULL)`)
    .get(email))?.recipient;
}

export async function requestCode(value, sessionId) {
  const email = emailAddress(value);
  if (!process.env.RESEND_API_KEY || !process.env.RESEND_FROM)
    throw Object.assign(Error('Sign-in is temporarily unavailable.'), { status: 503 });
  const now = Date.now();
  const owner = await findAccount(email);
  if (!owner) return;
  const test = process.env.PODFORME_MOBILE_TEST === '1';
  if (test && owner !== sessionId) return;
  const current = await db.prepare('SELECT sent FROM login_codes WHERE email=?').get(email);
  if (current && current.sent > now - 60000 && !test) return;
  const code = String(randomInt(100000, 1000000));
  const codeHash = hash(email + ':' + code);
  await db.prepare(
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
    await db.prepare('DELETE FROM login_codes WHERE email=? AND code_hash=?').run(email, codeHash);
    throw Object.assign(Error('We couldn’t send your code. Please try again.'), { status: 503 });
  }
}

export async function authenticate(value, code) {
  const email = emailAddress(value);
  const valid = await transaction(async () => {
    const challenge = await db.prepare('SELECT * FROM login_codes WHERE email=?').get(email);
    if (!challenge || challenge.expires <= Date.now() || challenge.attempts >= 5) return;
    await db.prepare('UPDATE login_codes SET attempts=attempts+1 WHERE email=?').run(email);
    const challengeHash = Buffer.from(challenge.code_hash, 'hex');
    if (!timingSafeEqual(challengeHash, Buffer.from(hash(email + ':' + code), 'hex'))) return;
    const account = await findAccount(email);
    if (!account) return;
    await db.prepare('DELETE FROM login_codes WHERE email=?').run(email);
    const token = randomBytes(32).toString('hex');
    await db.prepare('INSERT INTO logins(token_hash,session_id,expires) VALUES(?,?,?)').run(
      hash(token),
      account,
      Date.now() + month,
    );
    return { token, account: await session(account) };
  });
  if (!valid) throw Error('That code is invalid or expired. Check it or request a new one.');
  return valid;
}

export async function authenticated(token, includeCanceled = false, allowReturning = false) {
  if (!token) return;
  const login = await db
    .prepare('SELECT session_id FROM logins WHERE token_hash=? AND expires>?')
    .get(hash(token), Date.now());
  if (!login) return;
  if (allowReturning && await db.prepare(`SELECT 1 FROM founding_advocates f JOIN orders o ON o.session_id=f.owner
    WHERE f.owner=? AND o.subscription IS NOT NULL`).get(login.session_id))
    return await session(login.session_id);
  if (allowReturning && await db.prepare(`SELECT 1 FROM (SELECT recipient FROM referral_claims UNION ALL SELECT recipient FROM gift_passes WHERE status='redeemed') c WHERE recipient=?
    AND NOT EXISTS (SELECT 1 FROM orders o WHERE o.session_id=c.recipient AND o.subscription IS NOT NULL)`).get(login.session_id))
    return await session(login.session_id);
  if (includeCanceled ? (await orderFor(login.session_id))?.subscription : await activeOrder(login.session_id))
    return await session(login.session_id);
}

export async function logout(token) {
  if (token) await db.prepare('DELETE FROM logins WHERE token_hash=?').run(hash(token));
}
