import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

test('verified recovery texts are independent of email consent and stop at payment', async t => {
  const dir = await mkdtemp(join(tmpdir(), 'podforme-sms-'));
  Object.assign(process.env, { DATA_DIR: dir, TURSO_DATABASE_URL: '', APP_ORIGIN: 'https://example.org',
    LIFECYCLE_EMAILS: '1', RESEND_API_KEY: 'test', RESEND_FROM: 'hello@example.org',
    TWILIO_ACCOUNT_SID: 'test', TWILIO_AUTH_TOKEN: 'test', TWILIO_VERIFY_SERVICE_SID: 'test',
    TWILIO_MESSAGING_SERVICE_SID: 'test' });
  const { db, session, transaction } = await import('../src/store.mjs');
  const { captureDraft, scheduleRecoveryTexts, deliverDue, stopDraft, day } = await import('../src/lifecycle.mjs');
  const { verifyPhone } = await import('../src/recovery-sms.mjs');
  t.after(async () => { await db.close(); await rm(dir, { recursive: true, force: true }); });
  const phone = '+15550101111';
  const texts = [];
  let now = Date.now();
  t.mock.method(Date, 'now', () => now);
  t.mock.method(globalThis, 'fetch', async (url, options) => {
    if (url.endsWith('/Verifications')) return Response.json({ status: 'pending' });
    if (url.endsWith('/VerificationCheck')) return Response.json({ status: 'approved', to: phone });
    assert.match(url, /Messages.json$/);
    texts.push(options.body.get('Body'));
    return Response.json({ status: 'queued' });
  });
  await db.prepare("INSERT INTO sessions(id,created,updated,profile,step,variant,attribution) VALUES('sms','2027','2027',?,'email','A','{}')")
    .run(JSON.stringify({ email: 'test@example.org', topics: ['history'] }));
  const s = await session('sms');
  await captureDraft(s, false);
  assert.equal(await verifyPhone(phone), false);
  assert.equal(await verifyPhone(phone, '123456'), true);
  await transaction(() => scheduleRecoveryTexts(s, phone));
  await captureDraft(s, false);
  now += 3600000;
  await deliverDue();
  assert.equal(texts.length, 1);
  assert.match(texts[0], /History.*https:\/\/example.org\/listen\/.*STOP/);
  await stopDraft(s.id);
  now += 3 * day;
  await deliverDue();
  assert.equal(texts.length, 1);
});
