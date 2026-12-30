import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { setTimeout as sleep } from 'node:timers/promises';

test('production refuses to start without lifecycle configuration', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'podforme-prod-guard-'));
  try {
    const result = spawnSync(process.execPath, ['src/server.mjs'], {
      encoding: 'utf8',
      env: { ...process.env, DATA_DIR: dir, TURSO_DATABASE_URL: '', NODE_ENV: 'production', LIFECYCLE_EMAILS: '0' },
      timeout: 10000,
    });
    assert.notEqual(result.status, 0);
    assert.match(result.stderr, /Production requires LIFECYCLE_EMAILS=1/);
  } finally { await rm(dir, { recursive: true, force: true }); }
});

test('the in-process lifecycle task sends a due email without an HTTP request', async t => {
  const dir = await mkdtemp(join(tmpdir(), 'podforme-prod-mail-'));
  Object.assign(process.env, { DATA_DIR: dir, TURSO_DATABASE_URL: '', NODE_ENV: 'production',
    LIFECYCLE_EMAILS: '1', APP_ORIGIN: 'https://example.org', RESEND_API_KEY: 'test',
    RESEND_FROM: 'PodForMe <hello@example.org>' });
  delete process.env.VERCEL;
  delete process.env.PODFORME_MOBILE_TEST;
  const { db, session } = await import('../src/store.mjs');
  const { captureDraft, armMail } = await import('../src/lifecycle.mjs');
  const messages = [];
  t.mock.method(globalThis, 'fetch', async (url, options) => {
    assert.equal(url, 'https://api.resend.com/emails');
    messages.push(JSON.parse(options.body));
    return new Response('{}');
  });
  try {
    await db.prepare('INSERT INTO sessions(id,created,updated,profile,step,variant,attribution) VALUES(?,?,?,?,?,?,?)')
      .run('owner', '2027-01-01', '2027-01-01', JSON.stringify({ email: 'listener@example.org', topics: ['history'] }), 'email', 'A', '{}');
    await captureDraft(await session('owner'), true);
    await db.prepare("UPDATE mail_queue SET due=? WHERE kind='saved'").run(Date.now());
    await armMail();
    for (let i = 0; i < 100; i++) {
      if ((await db.prepare("SELECT status FROM mail_queue WHERE kind='saved'").get()).status === 'sent') break;
      await sleep(20);
    }
    assert.equal((await db.prepare("SELECT status FROM mail_queue WHERE kind='saved'").get()).status, 'sent');
    assert.equal(messages.length, 1);
    assert.equal(messages[0].subject, 'Your History Session 1 is saved');
  } finally {
    await db.close();
    await rm(dir, { recursive: true, force: true });
  }
});
