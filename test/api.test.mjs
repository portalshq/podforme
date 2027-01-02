import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdtemp, rm, readFile, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { once } from 'node:events';
import Stripe from 'stripe';
import { setTimeout as sleep } from 'node:timers/promises';
import { fallbackTasteConcepts } from '../src/editorial.mjs';
test(
  'researched show, verified checkout, login, playback, feedback and access isolation',
  { timeout: 90000 },
  async () => {
    const dir = await mkdtemp(join(tmpdir(), 'podforme-test-')),
      port = 18400 + Math.floor(Math.random() * 1000),
      base = 'http://127.0.0.1:' + port;
    const testUrl = process.env.TURSO_TEST_DATABASE_URL;
    if (testUrl && !/^libsql:\/\/127\.0\.0\.1:\d+\?tls=0$/.test(testUrl))
      throw Error('The integration test requires an empty, disposable local libSQL server.');
    process.env.DATA_DIR = dir;
    process.env.TURSO_DATABASE_URL = testUrl || '';
    const { openDatabase } = await import('../src/database.mjs');
    const child = spawn(
      process.execPath,
      ['--experimental-test-module-mocks', '--import', './test/providers.mjs', 'src/server.mjs'],
      {
        env: {
          ...process.env,
          PORT: String(port),
          DATA_DIR: dir,
          APP_ORIGIN: base,
          SECURE_COOKIE: '0',
          OPENAI_API_KEY: 'test',
          RESEND_API_KEY: 'test',
          RESEND_FROM: 'test@example.org',
          STRIPE_ACCOUNT_ID: 'acct_podforme',
          STRIPE_SECRET_KEY: 'sk_test_fixture',
          STRIPE_ANNUAL_PRICE_ID: 'price_podforme',
          STRIPE_WEBHOOK_SECRET: 'test',
        },
        stdio: ['ignore', 'pipe', 'pipe'],
      },
    );
    const exited = once(child, 'exit');
    let logs = '';
    child.stdout.on('data', (x) => (logs += x));
    child.stderr.on('data', (x) => (logs += x));
    const cookies = new Map();
    const req = async (path, payload, custom = {}) => {
      const res = await fetch(base + path, {
        ...custom,
        method: payload === undefined ? 'GET' : 'POST',
        headers: {
          ...(cookies.size ? { cookie: [...cookies.values()].join('; ') } : {}),
          ...(payload === undefined ? {} : { 'content-type': 'application/json' }),
          ...custom.headers,
        },
        body: payload === undefined ? undefined : JSON.stringify(payload),
      });
      for (const header of res.headers.getSetCookie()) {
        const pair = header.split(';')[0];
        const name = pair.split('=')[0];
        if (header.includes('Max-Age=0')) cookies.delete(name);
        else cookies.set(name, pair);
      }
      return res;
    };
    const j = async (path, payload, code = 200) => {
      const res = await req(path, payload);
      const b = await res.json();
      assert.equal(res.status, code, JSON.stringify(b));
      return b;
    };
    try {
      for (let i = 0; i < 80; i++) {
        if (logs.includes('available')) break;
        await sleep(50);
      }
      assert.match(logs, /available/, logs);
      let s = await j('/api/session?utm_source=test_campaign');
      assert.equal(s.consent, true);
      assert.equal(s.step, 'landing');
      await j('/api/event', { name: 'page_viewed', step_id: 'motivation' });
      await j('/api/event', { name: 'funnel_viewed' });
      await j('/api/consent', { enabled: false });
      assert.equal((await j('/api/session')).consent, false);
      await j('/api/event', { name: 'page_viewed', step_id: 'privacy' });
      const optedOut = await fetch(base + '/api/session', { headers: { cookie: cookies.get('pf_analytics') } });
      assert.equal((await optedOut.json()).consent, false);
      const sample = await req('/sample', undefined, { redirect: 'manual' });
      assert.equal(sample.headers.get('location'), '/#sample');
      await j('/api/event', { name: 'funnel_viewed' });
      s = await j('/api/start', {});
      assert.equal(s.step, 'motivation');
      assert.deepEqual(s.editableSteps.slice(1, 5), ['motivation', 'topics', 'outcome', 'taste']);
      assert.ok(s.editableSteps.includes('schedule'));
      let p = {
        ...s.profile,
        topics: ['artificial-intelligence', 'entrepreneurship'],
        goal: 'learn',
        frustrations: ['too-much', 'not-enough-time'],
        depth: 'balanced',
        style: 'analytical',
        practical: 'action',
        routine: 'morning',
        duration: 5,
        time: '07:00',
        timezone: 'America/New_York',
        listenerName: 'Bryant’s Briefing',
        focusPrompt: 'Deciding whether to hire a sales lead or keep doing founder-led sales in Q2.',
        email: 'listener@example.org',
        alertPhone: '',
        alertChannel: 'sms',
      };
      s = await j('/api/profile', { profile: p, step: 'schedule', revision: s.revision });
      let resumed = await j('/api/session');
      assert.equal(resumed.step, 'schedule');
      assert.deepEqual(resumed.profile, p);
      assert.equal(resumed.locked, false);
      s = await j('/api/profile', {
        profile: { ...p, goal: 'career' },
        step: 'motivation',
        revision: s.revision,
      });
      assert.equal(s.profile.goal, 'career');
      assert.equal((await j('/api/start', {})).step, 'motivation');
      await j('/api/profile', { profile: p, step: 'generate', revision: s.revision }, 400);
      const tooMany = { ...p, topics: [...p.topics, 'history', 'robotics'] };
      await j('/api/profile', { profile: tooMany, step: 'topics', revision: s.revision }, 400);
      await j('/api/preview', { profile: tooMany, revision: s.revision }, 400);
      await j('/api/preview', { profile: { ...p, focusPrompt: 'too short' }, revision: s.revision }, 400);
      assert.equal((await j('/api/session')).locked, false);
      await j('/api/offer', {}, 400);
      await j('/api/taste-test', { revision: s.revision }, 400);
      s = await j('/api/profile', { profile: p, step: 'tasteTest', revision: s.revision });
      const generateIdeas = () => j('/api/taste-test', { revision: s.revision });
      const [{ conceptOptions }, concurrent] = await Promise.all([generateIdeas(), generateIdeas()]);
      assert.equal(conceptOptions.length, 4);
      assert.equal(new Set(conceptOptions.map(idea => idea.cover)).size, 4, logs);
      assert.deepEqual(concurrent.conceptOptions, conceptOptions);
      assert.deepEqual((await j('/api/session')).conceptOptions, conceptOptions);
      const ids = conceptOptions.map(idea => idea.id);
      for (const concepts of [[], ids, [ids[0], ids[0]], ['unknown']]) {
        await j('/api/profile', { profile: { ...p, concepts }, step: 'email', revision: s.revision }, 400);
      }
      await j('/api/preview', { profile: p, revision: s.revision }, 400);
      const selected = [conceptOptions[0], conceptOptions[2]];
      s = await j('/api/profile', {
        profile: { ...p, concepts: [ids[0], ids[2]], conceptGuide: [conceptOptions[1]] },
        step: 'tasteTest', revision: s.revision,
      });
      assert.deepEqual(s.profile.conceptGuide, selected);
      assert.deepEqual((await j('/api/session')).profile.conceptGuide, selected);
      const oldRevision = s.revision;
      s = await j('/api/profile', {
        profile: { ...s.profile, style: 'story' }, step: 'tasteTest', revision: s.revision,
      });
      assert.deepEqual(s.profile.concepts, []);
      assert.equal(s.profile.conceptGuide, undefined);
      assert.equal(s.conceptOptions, undefined);
      await j('/api/taste-test', { revision: oldRevision }, 409);
      await j('/api/profile', { profile: { ...s.profile, concepts: [ids[0]] }, step: 'email', revision: s.revision }, 400);
      // The browser can choose a local card if the generation response never arrives.
      const topics = ['artificial-intelligence', 'future-of-work'];
      s = await j('/api/profile', { profile: { ...s.profile, topics }, step: 'tasteTest', revision: s.revision });
      const fallback = fallbackTasteConcepts(topics, s.revision);
      const local = { ...s.profile, concepts: [fallback[0].id] };
      s = await j('/api/profile', { profile: local, step: 'email', revision: s.revision });
      assert.deepEqual(s.profile.conceptGuide, [fallback[0]]);
      s = await j('/api/profile', { profile: s.profile, step: 'tasteTest', revision: s.revision });
      assert.deepEqual(s.conceptOptions, fallback);
      s = await j('/api/profile', { profile: p, step: 'tasteTest', revision: s.revision });
      await j('/api/profile', { profile: { ...p, concepts: local.concepts }, step: 'email', revision: s.revision }, 400);
      const fresh = await generateIdeas();
      assert.notEqual(fresh.conceptOptions[0].id, ids[0]);
      s = await j('/api/profile', {
        profile: { ...p, concepts: [fresh.conceptOptions[0].id, fresh.conceptOptions[2].id] },
        step: 'tasteTest', revision: s.revision,
      });
      s = await j('/api/profile', { profile: s.profile, step: 'email', revision: s.revision });
      p = s.profile;
      s = await j('/api/preview', { profile: p, revision: s.revision }, 202);
      assert.equal(s.locked, true);
      assert.equal(s.step, 'generate');
      assert.deepEqual(s.profile, p);
      const id = s.preview.id;
      const blocked = await j(
        '/api/profile',
        { profile: { ...p, goal: 'career' }, step: 'motivation', revision: s.revision },
        409,
      );
      assert.equal(blocked.state.preview.id, id);
      assert.deepEqual(blocked.state.profile, p);
      assert.equal((await j('/api/start', {})).preview.id, id);
      assert.equal(
        (await j('/api/preview', { profile: { ...p, goal: 'career' }, revision: s.revision }, 202)).preview
          .id,
        id,
      );
      for (let i = 0; i < 100; i++) {
        s = await j('/api/session');
        if (s.preview.status !== 'generating') break;
        await sleep(250);
      }
      assert.equal(s.preview.status, 'ready', JSON.stringify(s.preview));
      assert.equal(s.step, 'checkout');
      assert.equal((await j('/api/start', {})).step, 'checkout');
      await j('/api/profile', { profile: p, step: 'email', revision: s.revision }, 409);
      assert.ok(s.preview.duration > 30);
      assert.equal(s.preview.content.episodes.length, 5);
      assert.equal(s.preview.content.script, undefined);
      assert.ok(s.preview.content.actionPrompt.includes('prospects'));
      const sources = [
        { title: 'Source A', url: 'https://example.org/a' },
        { title: 'Source B', url: 'https://example.org/b' },
      ];
      assert.deepEqual(s.preview.sources, sources);
      assert.equal(s.preview.content.name, 'The Working Draft');
      assert.equal(s.preview.content.cover, 'staircase');
      assert.equal(await readFile(join(dir, 'calls'), 'utf8'), 'taste\ntaste\nresearch\nwrite\nvoice\n');
      assert.equal(s.preview.id, id);
      let audio = await req(s.preview.audio, undefined, { headers: { range: 'bytes=0-99' } });
      assert.equal(audio.status, 206);
      assert.equal((await audio.arrayBuffer()).byteLength, 100);
      const foreign = await fetch(base + s.preview.audio);
      assert.equal(foreign.status, 404);
      const previewTranscript = await j('/api/transcript/' + id);
      assert.match(previewTranscript.transcript, /A founder shows a customer/);
      assert.deepEqual(Object.keys(previewTranscript), ['transcript']);
      assert.equal((await fetch(base + '/api/transcript/' + id)).status, 404);
      const cross = await req('/api/offer', {}, { headers: { origin: 'https://bad.example' } });
      assert.equal(cross.status, 403);
      s = await j('/api/preview', {}, 202);
      assert.equal(s.preview.id, id);
      s = await j('/api/offer', {});
      assert.equal(s.step, 'checkout');
      assert.equal(s.offer.available, true);
      assert.equal(s.offer.price_cents, 12000);
      assert.equal(s.canEditOffer, true);
      const originalRevision = s.revision;
      const editing = await j('/api/offer/edit', { revision: originalRevision });
      assert.equal(editing.step, 'topics');
      assert.equal(editing.editingOffer, true);
      assert.equal(editing.locked, false);
      assert.deepEqual(editing.profile.topics, p.topics);
      assert.deepEqual(editing.profile.concepts, []);
      await j('/api/offer/edit', { revision: originalRevision }, 409);
      const changed = await j('/api/profile', {
        step: 'taste', revision: editing.revision, profile: { ...editing.profile, topics: ['history'] },
      });
      assert.deepEqual((await j('/api/session')).profile.topics, ['history']);
      await j('/api/checkout', {}, 400);
      s = await j('/api/offer/edit', { revision: changed.revision, restore: true });
      assert.equal(s.preview.id, id);
      assert.deepEqual(s.profile, p);
      assert.ok(s.revision > changed.revision);
      await j('/api/checkout', { revision: originalRevision }, 409);
      assert.equal((await j('/api/preview', {}, 202)).step, 'checkout');
      assert.equal((await j('/api/start', {})).step, 'checkout');
      await j('/api/checkout/confirm', { id: 'cs_test_invented' }, 400);
      await j('/api/webhooks/stripe', { id: 'fake' }, 400);
      const checkout = await j('/api/checkout', {});
      assert.equal(checkout.url, base + '/checkout/return?session_id=cs_test_fixture');
      const webhook = async (type, id, payment_status) => {
        const object = type.startsWith('invoice.')
          ? { id: 'in_renewal', object: 'invoice', parent: { subscription_details: { subscription: id } } }
          : { id, payment_status, object: type.startsWith('customer.') ? 'subscription' : 'checkout.session' };
        const payload = JSON.stringify({
          id: 'evt_' + type,
          type,
          livemode: false,
          data: { object },
        });
        const signature = Stripe.webhooks.generateTestHeaderString({ payload, secret: 'test' });
        const response = await fetch(base + '/api/webhooks/stripe', {
          method: 'POST',
          headers: { 'content-type': 'application/json', 'stripe-signature': signature },
          body: payload,
        });
        assert.equal(response.status, 200);
      };
      await webhook('checkout.session.completed', 'cs_test_fixture', 'unpaid');
      await j('/api/checkout/confirm', { id: 'cs_test_fixture' }, 409);
      await j('/api/checkout', {}, 409);
      await webhook('checkout.session.async_payment_failed', 'cs_test_fixture', 'unpaid');
      const retry = await j('/api/checkout', {});
      assert.equal(retry.url, base + '/checkout/return?session_id=cs_test_fixture_2');
      await webhook('checkout.session.async_payment_succeeded', 'cs_test_fixture_2', 'paid');
      await webhook('checkout.session.async_payment_succeeded', 'cs_test_fixture_2', 'paid');
      s = await j('/api/checkout/confirm', { id: 'cs_test_fixture_2' });
      assert.equal(s.step, 'login');
      assert.equal(s.library, null);
      await j('/api/feedback', { value: 'save' }, 401);
      await j('/api/login/request', { email: s.paymentEmail });
      const code = await readFile(join(dir, 'test-code'), 'utf8');
      const login = { email: s.paymentEmail, code };
      await j('/api/login/verify', { ...login, code: '000000' }, 400);
      s = await j('/api/login/verify', login);
      assert.equal(s.step, 'activation');
      assert.equal(s.canEditOffer, false);
      await j('/api/offer/edit', { revision: s.revision }, 409);
      assert.equal(s.library.episodes.length, 1);
      await j('/api/show/name', { name: '  ' }, 400);
      await j('/api/show/name', { name: 'My morning report' });
      assert.equal((await j('/api/session')).library.show.name, 'My morning report');
      assert.deepEqual(s.library.show.sources, sources);
      await j('/api/login/verify', login, 400);
      for (let i = 0; i < 200; i++) {
        s = await j('/api/session');
        if (s.library.episodes[0].status !== 'generating') break;
        await sleep(200);
      }
      const ep = s.library.episodes[0];
      assert.equal(ep.status, 'ready', logs + ' ' + (await readFile(join(dir, 'calls'), 'utf8')));
      assert.ok(ep.actionPrompt.includes('prospects'));
      assert.deepEqual(ep.sources, sources);
      assert.equal((await fetch(base + ep.audio)).status, 404);
      assert.equal((await req(ep.audio)).status, 200);
      assert.match((await j('/api/transcript/' + ep.id)).transcript, /A founder shows a customer/);
      assert.equal((await fetch(base + '/api/transcript/' + ep.id)).status, 404);
      await j('/api/progress', { id: ep.id, seconds: 32 });
      await j('/api/feedback', { id: ep.id, value: 'more' });
      await j('/api/feedback', { id: ep.id, value: 'save' });
      const saved = (await j('/api/session')).library.episodes[0];
      assert.equal(saved.position, 32);
      assert.equal(saved.feedback, 'more');
      assert.equal(saved.saved, true);
      const db = openDatabase();
      const { launchTotals, launchSources } = await import('../src/launch-totals.mjs');
      const [source] = await launchSources(db);
      assert.equal(source.source, 'test_campaign');
      assert.equal(source.annual_buyers, 1);
      assert.equal(source.collected_after_refunds_cents, 12000);
      assert.deepEqual(await launchTotals(db), {
        target_cents: 50000,
        collected_after_refunds_cents: 12000,
        annual_buyers: 1,
        remaining_cents: 38000,
      });
      const update = { topics: ['history', 'music', 'film'], version: 0 };
      await j('/api/topics', update, 400);
      const addEpisode = db.prepare(
        `INSERT INTO episodes(id,session_id,day,created,status,content,duration)
         SELECT ?,session_id,?,created,'ready',content,duration FROM episodes WHERE id=?`,
      );
      await addEpisode.run('second', '2000-01-01', ep.id);
      await addEpisode.run('third', '2000-01-02', ep.id);
      for (const id of [ep.id, 'second', 'third']) {
        const { duration } = await db.prepare('SELECT duration FROM episodes WHERE id=?').get(id);
        const seek = await j('/api/progress', { id, seconds: duration });
        assert.equal(seek.finished, false);
        for (let played = 0; played < duration * 0.8; played += 60)
          await j('/api/progress', { id, seconds: duration, playedSeconds: Math.min(60, duration - played) });
      }
      assert.equal((await j('/api/session')).library.topics.canEdit, true);
      await j('/api/topics', { ...update, topics: [] }, 400);
      await j('/api/topics', { ...update, topics: ['unknown'] }, 400);
      await j('/api/topics', { ...update, topics: [...update.topics, 'books'] }, 400);
      const updated = await j('/api/topics', update);
      assert.deepEqual(updated.library.topics.ids, update.topics);
      assert.equal(updated.library.show.episodes.length, 0);
      assert.equal(updated.preview.id, id);
      assert.deepEqual(updated.profile, p);
      await j('/api/topics', update, 409);
      assert.deepEqual((await j('/api/session')).library.topics.ids, update.topics);
      // Run the next day's job through the real queue with the test providers.
      await addEpisode.run('next', '9999-01-01', ep.id);
      await db.prepare("UPDATE episodes SET status='failed',content='{}' WHERE id='next'").run();
      let following = (await j('/api/episodes/retry', {})).library.episodes[0];
      for (let i = 0; i < 100 && following.status === 'generating'; i++) {
        await sleep(200);
        following = (await j('/api/session')).library.episodes[0];
      }
      assert.equal(following.status, 'ready');
      assert.deepEqual(following.topics, ['History']);
      assert.equal((await db.prepare('SELECT count(*) n FROM previews').get()).n, 1);
      assert.equal(
        (await db.prepare("SELECT count(*) n FROM events WHERE name='custom.payment_succeeded'").get()).n,
        1,
      );
      assert.equal((await db.prepare("SELECT count(*) n FROM events WHERE name='custom.funnel_viewed'").get()).n, 1);
      assert.equal((await db.prepare("SELECT count(*) n FROM events WHERE name='custom.page_viewed'").get()).n, 1);
      await j('/api/consent', { enabled: true });
      assert.equal((await j('/api/session')).consent, true);
      await j('/api/event', {
        name: 'funnel_step_viewed',
        step_id: 'topics',
        elapsed_ms: 100,
        raw: 'secret',
      });
      await j('/api/event', { name: 'media_started', media_id: 'personal-preview' });
      const evt = await db.prepare("SELECT properties FROM events WHERE name='custom.funnel_step_viewed'").get();
      assert.ok(evt);
      assert.ok(!evt.properties.includes('secret'));
      for (const name of ['auth_result', 'checkout_result']) {
        const outcomes = await db.prepare('SELECT properties FROM events WHERE name=?').all('custom.' + name);
        assert.ok(outcomes.some(({ properties }) => JSON.parse(properties).outcome === 'succeeded'), name);
        assert.ok(outcomes.some(({ properties }) => JSON.parse(properties).outcome === 'failed'), name);
        assert.ok(outcomes.every(({ properties }) => JSON.parse(properties).portals_provenance === 'server'), name);
      }
      const subscription = (await db.prepare("SELECT subscription FROM orders WHERE status='active'").get()).subscription;
      const scheduled = async () => (await db.prepare('SELECT due_at FROM episode_schedule').get())?.due_at;
      assert.ok(await scheduled() > Date.now());
      await writeFile(join(dir, 'subscription-state'), 'past_due');
      await webhook('invoice.payment_failed', subscription);
      assert.equal(await scheduled(), undefined);
      assert.equal((await req(ep.audio)).status, 404);
      await writeFile(join(dir, 'subscription-state'), 'renewed');
      await webhook('invoice.paid', subscription);
      await webhook('invoice.paid', subscription);
      assert.ok(await scheduled() > Date.now());
      assert.equal((await req(ep.audio)).status, 200);
      assert.equal((await db.prepare("SELECT count(*) n FROM events WHERE name='custom.subscription_renewed'").get()).n, 1);
      await writeFile(join(dir, 'subscription-state'), 'canceled');
      await webhook('customer.subscription.deleted', subscription);
      assert.equal(await scheduled(), undefined);
      assert.equal((await req(ep.audio)).status, 404);
      await j('/api/logout', {});
      await j('/api/topics', update, 401);
      assert.equal((await req(ep.audio)).status, 404);
      assert.equal((await j('/api/session')).library, null);
      await j('/api/delete', {});
      await db.close();
    } finally {
      child.kill();
      await exited;
      await rm(dir, { recursive: true, force: true });
    }
  },
);
