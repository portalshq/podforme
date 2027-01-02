import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createServer } from 'node:http';
import { once } from 'node:events';

test('UTMs reach RudderStack with consent, retries and stable IDs', async t => {
  const dir = await mkdtemp(join(tmpdir(), 'podforme-analytics-'));
  Object.assign(process.env, { DATA_DIR: dir, TURSO_DATABASE_URL: '', RUDDERSTACK_DATA_PLANE_URL: '',
    VERCEL: '', VERCEL_ENV: '', ANALYTICS_ENVIRONMENT: '' });
  const { db, hash, record, session: loadSession } = await import('../src/store.mjs');
  const { clientEventNames, serverEventNames } = await import('../src/analytics-events.mjs');
  const { handleRequest } = await import('../src/server.mjs');
  const { drainAnalytics, analyticsConfig } = await import('../src/analytics.mjs');
  const server = createServer(handleRequest);
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(async () => {
    await new Promise(resolve => server.close(resolve));
    await db.close();
    await rm(dir, { recursive: true, force: true });
  });
  const base = 'http://127.0.0.1:' + server.address().port;
  const session = await fetch(base + '/api/session?utm_source=linkedin&utm_medium=paid_social&utm_campaign=career_launch&utm_content=video_a&utm_term=leadership');
  assert.equal(session.status, 200);
  const cookie = session.headers.getSetCookie()[0].split(';')[0];
  const post = (path, body) => fetch(base + path, {
    method: 'POST', headers: { cookie, 'content-type': 'application/json' }, body: JSON.stringify(body),
  });
  assert.equal((await post('/api/event', { name: 'page_viewed' })).status, 200);
  const env = { VERCEL_ENV: 'production', RUDDERSTACK_PRODUCTION_WRITE_KEY: 'test-key',
    RUDDERSTACK_DATA_PLANE_URL: 'https://rudder.example.test' };
  assert.equal(analyticsConfig({ ...env, VERCEL_ENV: 'preview', RUDDERSTACK_SERVER_WRITE_KEY: 'test-key' }), null);
  const requests = [];
  const send = async (url, options) => {
    requests.push({ url, options, body: JSON.parse(options.body) });
    return { ok: requests.length > 1, status: requests.length > 1 ? 200 : 503 };
  };
  await drainAnalytics(db, hash, { env, send });
  assert.equal(requests.length, 1);
  await db.prepare("UPDATE analytics_outbox SET due=0 WHERE status='pending'").run();
  await drainAnalytics(db, hash, { env, send });
  assert.equal(requests.length, 2);
  const { body, url, options } = requests[1];
  assert.equal(String(url), 'https://rudder.example.test/v1/track');
  assert.equal(options.headers.Authorization, 'Basic ' + Buffer.from('test-key:').toString('base64'));
  assert.equal(body.messageId, requests[0].body.messageId);
  assert.equal(body.event, 'custom.page_viewed');
  assert.equal(body.properties.portals_provenance, 'client');
  assert.equal(body.properties.product_name, 'podforme');
  assert.equal(body.integrations['Google Analytics 4 (GA4)'], true);
  for (const [key, value] of Object.entries({ source: 'linkedin', medium: 'paid_social',
    campaign: 'career_launch', content: 'video_a', term: 'leadership' }))
    assert.equal(body.properties['utm_' + key], value);
  assert.equal(body.context.campaign.name, 'career_launch');
  assert.equal(body.context.campaign.source, 'linkedin');
  assert.equal((await post('/api/event', { name: 'funnel_viewed' })).status, 200);
  assert.equal((await post('/api/consent', { enabled: false })).status, 200);
  await drainAnalytics(db, hash, { env, send });
  assert.equal(requests.length, 2);
  assert.equal((await db.prepare("SELECT count(*) n FROM analytics_outbox WHERE status='excluded'").get()).n, 1);
  await post('/api/consent', { enabled: true });
  for (const name of clientEventNames) {
    assert.equal((await post('/api/event', { name, email: 'private@example.org',
      portals_provenance: 'server', utm_source: 'forged' })).status, 200, name);
  }
  assert.equal((await post('/api/event', { name: 'payment_succeeded' })).status, 400);
  const owner = await loadSession(cookie.split('=')[1]);
  for (const name of serverEventNames) await record(owner, name, {}, 'server');
  await drainAnalytics(db, hash, { env, send, limit: 100 });
  const emitted = requests.slice(2).map(request => request.body);
  for (const name of clientEventNames) assert.ok(emitted.some(event =>
    event.event === 'custom.' + name && event.properties.portals_provenance === 'client'), name);
  for (const name of serverEventNames) assert.ok(emitted.some(event =>
    event.event === 'custom.' + name && event.properties.portals_provenance === 'server'), name);
  for (const event of emitted) {
    assert.equal(event.properties.utm_source, 'linkedin');
    assert.equal(event.properties.email, undefined);
    assert.equal(event.properties.product_name, 'podforme');
  }
  const before = (await db.prepare('SELECT count(*) n FROM analytics_outbox').get()).n;
  await assert.rejects(db.transaction(async () => {
    await record(owner, 'checkout_result', { outcome: 'succeeded' }, 'server');
    throw Error('rollback');
  }));
  assert.equal((await db.prepare('SELECT count(*) n FROM analytics_outbox').get()).n, before);
});
