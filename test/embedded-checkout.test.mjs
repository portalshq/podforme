import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';

test('checkout redirects to Stripe and replaces legacy embedded sessions', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'podforme-elements-'));
  try {
    const script = `
      import assert from 'node:assert/strict';
      import Stripe from 'stripe';
      import { Readable } from 'node:stream';
      const stripe = new Stripe('sk_test_fixture');
      const replace = (resource, method, fn) => { Object.getPrototypeOf(resource)[method] = fn; };
      const sessions = new Map();
      let creates = 0;
      replace(stripe.accounts, 'retrieveCurrent', async () => ({ id: 'acct_fixture' }));
      replace(stripe.prices, 'retrieve', async () => ({
        id: 'price_annual', active: true, livemode: false, unit_amount: 12000, currency: 'usd',
        recurring: { interval: 'year', interval_count: 1 },
      }));
      replace(stripe.checkout.sessions, 'create', async input => {
        assert.deepEqual(input.managed_payments, { enabled: false });
        assert.deepEqual(input.adaptive_pricing, { enabled: false });
        assert.equal(input.ui_mode, 'hosted_page');
        const id = 'cs_test_' + (++creates);
        const session = { ...input, id, status: 'open',
          ...(input.ui_mode === 'elements' ? { client_secret: 'secret_fixture' } : { url: 'https://checkout.stripe.com/' + id }) };
        sessions.set(id, session);
        return session;
      });
      replace(stripe.checkout.sessions, 'retrieve', async id => sessions.get(id));
      replace(stripe.checkout.sessions, 'expire', async id => { sessions.get(id).status = 'expired'; });
      const { db, now } = await import('./src/store.mjs');
      const { beginCheckout } = await import('./src/billing.mjs');
      await db.prepare('INSERT INTO sessions(id,created,updated,profile,step,variant,attribution) VALUES(?,?,?,?,?,?,?)')
        .run('session', now(), now(), '{}', 'checkout', 'A', '{}');
      const user = { id: 'session', profile: '{}' };
      const first = await beginCheckout(user, 'annual', false, false, 'localhost:5173');
      assert.deepEqual(first, { url: 'https://checkout.stripe.com/cs_test_1' });
      assert.equal(sessions.get('cs_test_1').success_url, 'http://localhost:5173/checkout/return?session_id={CHECKOUT_SESSION_ID}');
      assert.equal(sessions.get('cs_test_1').cancel_url, 'http://localhost:5173/offer');
      assert.deepEqual(await beginCheckout(user, 'annual'), first);
      assert.equal(creates, 1);
      sessions.get('cs_test_1').ui_mode = 'elements';
      delete sessions.get('cs_test_1').url;
      const hosted = await beginCheckout(user, 'annual', false, false, 'localhost:5173');
      assert.equal(sessions.get('cs_test_1').status, 'expired');
      assert.equal(hosted.url, 'https://checkout.stripe.com/cs_test_2');
      const id = 'a'.repeat(64);
      await db.prepare('INSERT INTO sessions(id,created,updated,profile,step,variant,attribution) VALUES(?,?,?,?,?,?,?)')
        .run(id, now(), now(), '{}', 'checkout', 'A', '{}');
      await db.prepare('INSERT INTO previews(id,session_id,rev,status,content,created) VALUES(?,?,?,?,?,?)')
        .run('preview', id, 0, 'ready', '{"episodes":[]}', now());
      const { handleRequest } = await import('./src/server.mjs');
      const request = Readable.from([Buffer.from(JSON.stringify({ billing: 'annual' }))]);
      Object.assign(request, { method: 'POST', url: '/api/checkout', headers: {
        host: 'localhost:5173', cookie: 'pf_session=' + id, 'content-type': 'application/json',
      } });
      const headers = {};
      let status, response;
      const res = {
        setHeader(name, value) { headers[name] = value; },
        appendHeader(name, value) { headers[name] = value; },
        writeHead(code) { status = code; },
        end(body) { response = JSON.parse(body); },
      };
      await handleRequest(request, res);
      assert.equal(status, 200, JSON.stringify(response));
      assert.deepEqual(response, { url: 'https://checkout.stripe.com/cs_test_3' });
      // Reopening answers must invalidate the buyer's previous payment URL.
      const edit = Readable.from([Buffer.from(JSON.stringify({ revision: 0 }))]);
      Object.assign(edit, { method: 'POST', url: '/api/offer/edit', headers: request.headers });
      await handleRequest(edit, res);
      assert.equal(status, 200, JSON.stringify(response));
      assert.equal(response.step, 'topics');
      assert.equal(sessions.get('cs_test_3').status, 'expired');
      assert.equal((await db.prepare('SELECT status FROM orders WHERE stripe_id=?').get('cs_test_3')).status, 'expired');
    `;
    const result = spawnSync(process.execPath, ['--input-type=module', '-e', script], {
      cwd: new URL('../', import.meta.url), encoding: 'utf8', timeout: 15000,
      env: { ...process.env, DATA_DIR: dir, TURSO_DATABASE_URL: '', VERCEL: '', NODE_ENV: 'test',
        STRIPE_SECRET_KEY: 'sk_test_fixture', STRIPE_PUBLISHABLE_KEY: 'pk_test_fixture',
        STRIPE_ACCOUNT_ID: 'acct_fixture', STRIPE_ANNUAL_PRICE_ID: 'price_annual',
        STRIPE_WEBHOOK_SECRET: 'whsec_fixture', APP_ORIGIN: 'https://example.org',
        RESEND_API_KEY: 'fixture', RESEND_FROM: 'test@example.org', OPENAI_API_KEY: 'fixture' },
    });
    assert.equal(result.status, 0, result.stderr || result.stdout);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});
