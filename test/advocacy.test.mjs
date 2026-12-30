import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { execFileSync } from 'node:child_process';

test('reusable clips, activation, mutual rewards and founding access', async t => {
  const dir = await mkdtemp(join(tmpdir(), 'podforme-advocacy-'));
  Object.assign(process.env, { DATA_DIR: dir, TURSO_DATABASE_URL: '', APP_ORIGIN: 'https://example.org',
    LIFECYCLE_EMAILS: '1', RESEND_API_KEY: 'test', RESEND_FROM: 'hello@example.org',
    STRIPE_ACCOUNT_ID: 'acct', STRIPE_PRICE_ID: 'monthly', STRIPE_ANNUAL_PRICE_ID: 'annual',
    FOUNDING_VOICE_ID: 'preview-voice' });
  const { db, session, transaction, media, activeOrder, hash } = await import('../src/store.mjs');
  const { createShare, shareStats, activateReferral, processAdvocacy, advocatePreferences } = await import('../src/advocacy.mjs');
  const { redeemGift } = await import('../src/lifecycle.mjs');
  const { authenticated } = await import('../src/login.mjs');
  const { handlePublicShare, publishEpisode } = await import('../src/public-share.mjs');
  process.env.VERCEL = '1'; // Keep the background timer out of this deterministic test.
  t.after(async () => { await db.close(); await rm(dir, { recursive: true, force: true }); });
  const addSession = async (id, ref = '') => {
    await db.prepare('INSERT INTO sessions(id,created,updated,profile,step,variant,attribution) VALUES(?,?,?,?,?,?,?)')
      .run(id, '2027-01-01', '2027-01-01', JSON.stringify({ email: id + '@example.org', listenerName: id }), 'checkout', 'A', JSON.stringify({ ref }));
    await db.prepare("INSERT INTO previews(id,session_id,rev,status,content,created) VALUES(?,?,0,'ready',?,?)")
      .run(id + '-preview', id, JSON.stringify({ name: 'Timekeepers' }), '2027-01-01');
    return await session(id);
  };
  const sender = await addSession('Maya');
  await db.prepare("INSERT INTO orders(id,session_id,price_id,amount,created,status,expires,subscription,customer,email,paid_invoice) VALUES('order',?,'monthly',1500,?,'active',?,'sub','cus',?,'in') ")
    .run(sender.id, Date.now(), Date.now() + 86400000 * 30, 'Maya@example.org');
  for (const id of ['one', 'two']) {
    await db.prepare("INSERT INTO episodes(id,session_id,day,created,status,content,duration,feedback) VALUES(?,?,?,?,'ready',?,36,'more')")
      .run(id, sender.id, id, '2027-01-01', JSON.stringify({ title: id }));
  }
  execFileSync('ffmpeg', ['-loglevel', 'error', '-f', 'lavfi', '-i', 'sine=duration=36', join(media, 'one.mp3')]);
  await db.prepare('INSERT INTO delivery(session_id,email,opted_in,delivered_at) VALUES(?,?,1,?)')
    .run(sender.id, 'maya@example.org', Date.now());
  assert.equal((await shareStats(sender.id)).eligible, false);
  await assert.rejects(() => createShare(sender, 'one', 'sender-device'));
  await db.prepare('UPDATE delivery SET delivered_at=? WHERE session_id=?').run(Date.now() - 86400000, sender.id);
  assert.equal((await shareStats(sender.id)).eligible, true);
  const { url } = await createShare(sender, 'one', 'sender-device');
  assert.equal((await createShare(sender, 'one', 'sender-device')).url, url);
  const code = url.split('/').pop();
  const response = { headers: {}, setHeader(k, v) { this.headers[k] = v; }, writeHead(status, headers) { this.status = status; Object.assign(this.headers, headers); }, end(body) { this.body = body; } };
  await handlePublicShare({ method: 'GET', headers: {} }, response, '/c/' + code);
  assert.match(response.body, /Maya shared a coaching clip/);
  assert.match(response.body, /\$15\/mo or \$120\/yr/);
  const content = { title: '<Example>', description: 'A decision', actionPrompt: 'Try it today',
    sources: [{ title: 'Research', url: 'https://example.org/source' }] };
  await db.prepare("UPDATE episodes SET duration=65,content=?,feedback=NULL WHERE id='two'").run(JSON.stringify(content));
  execFileSync('ffmpeg', ['-loglevel', 'error', '-f', 'lavfi', '-i', 'sine=duration=65', join(media, 'two.mp3')]);
  assert.equal(await publishEpisode('other', 'two'), null);
  const clip = await publishEpisode(sender.id, 'two');
  assert.equal((await publishEpisode(sender.id, 'two')).url, clip.url);
  const path = new URL(clip.url).pathname;
  await handlePublicShare({ method: 'GET', headers: {} }, response, path);
  assert.match(response.body, /&lt;Example&gt;.*Research/s);
  assert.doesNotMatch(response.body, /Maya|[?&]ref=/);
  await handlePublicShare({ method: 'GET', headers: { range: 'bytes=0-99' } }, response, path + '/audio');
  assert.equal(response.status, 206);
  assert.equal(response.body.length, 100);
  await db.prepare("UPDATE episodes SET feedback='more' WHERE id='two'").run();
  const { handleRequest } = await import('../src/server.mjs');
  const cookies = [];
  const getView = async query => {
    const res = { setHeader() {}, appendHeader(key, value) { if (key === 'Set-Cookie') cookies.push(value.split(';')[0]); },
      writeHead(status) { this.status = status; }, end(body) { this.body = body; } };
    await handleRequest({ method: 'GET', url: '/api/session' + query, headers: { cookie: cookies.join('; ') } }, res);
    assert.equal(res.status, 200);
    return JSON.parse(res.body);
  };
  await getView('');
  const arrival = await getView('?ref=' + code);
  assert.equal(arrival.sharedClip.audio, '/c/' + code + '/audio');
  assert.equal((await getView('')).sharedClip.name, 'Maya');
  assert.equal(arrival.offer.annual_cents, 12000);
  assert.equal(arrival.offer.monthly_cents, 1500);
  const guests = [];
  for (const id of ['Alex', 'Sam', 'Jo']) {
    const guest = await addSession(id, code);
    await transaction(() => redeemGift(guest, id + '-device'));
    const expiry = (await activeOrder(id)).expires;
    guests.push({ id, expiry });
    for (const ep of ['a', 'b']) {
      await db.prepare("INSERT INTO episodes(id,session_id,day,created,status,content,duration) VALUES(?,?,?,?,'ready','{}',36)")
        .run(id + ep, id, ep, '2027-01-01');
      await db.prepare('INSERT INTO episode_completions VALUES(?)').run(id + ep);
    }
    await transaction(() => activateReferral(id));
    await transaction(() => activateReferral(id));
  }
  assert.equal((await shareStats(sender.id)).activated, 3);
  assert.equal((await shareStats(sender.id)).founding, true);
  await advocatePreferences(sender.id, { voice: true, format: true });
  assert.equal((await shareStats(sender.id)).perks.voice, true);
  await assert.rejects(() => advocatePreferences('Alex', { voice: true, format: true }));
  const credits = [], mail = [];
  const billing = {
    accounts: { retrieveCurrent: async () => ({ id: 'acct' }) },
    subscriptions: { retrieve: async () => ({ customer: 'cus', metadata: { product: 'podforme', attempt: 'order', account: 'acct' } }) },
    customers: { createBalanceTransaction: async (...args) => { credits.push(args); } },
  };
  t.mock.method(globalThis, 'fetch', async (_url, options) => {
    mail.push(JSON.parse(options.body));
    return new Response('{}');
  });
  await processAdvocacy(billing);
  await processAdvocacy(billing);
  assert.equal(credits.length, 3);
  assert.ok(credits.every(([, credit]) => credit.amount === -1500));
  assert.equal(mail.length, 6);
  for (const { id, expiry } of guests) assert.equal((await activeOrder(id)).expires, expiry + 30 * 86400000);
  for (const [id, device] of [['SameDevice', 'sender-device'], ['Repeat', 'Alex-device'], ['NoDevice', undefined]]) {
    const guest = await addSession(id, code);
    await transaction(() => redeemGift(guest, device));
    await db.prepare("INSERT INTO orders(id,session_id,price_id,amount,created,status,expires,subscription,customer,email,paid_invoice) VALUES(?,?,'annual',12000,?,'active',?,?,?,?,?)")
      .run(id, id, Date.now(), Date.now() + 86400000, id, id, id + '@example.org', id);
    await transaction(() => activateReferral(id));
  }
  assert.equal((await shareStats(sender.id)).activated, 3);
  await transaction(() => activateReferral('NoDevice', 'verified-card'));
  assert.equal((await shareStats(sender.id)).activated, 4);
  for (let i = 0; i < 8; i++)
    await db.prepare('INSERT INTO reward_reservations VALUES(?,?,?)').run('prior-' + i, 'maya@example.org', Date.now());
  assert.equal((await shareStats(sender.id)).used, 12);
  await assert.rejects(() => createShare(sender, 'one', 'sender-device'));
  const capped = await addSession('Capped', code);
  await transaction(() => redeemGift(capped, 'capped-device'));
  await db.prepare("INSERT INTO orders(id,session_id,price_id,amount,created,status,expires,subscription,customer,email,paid_invoice) VALUES('capped',?,'annual',12000,?,'active',?,'sub-capped','cus-capped',?,'in-capped')")
    .run(capped.id, Date.now(), Date.now() + 86400000, 'Capped@example.org');
  await transaction(() => activateReferral(capped.id, 'new-card'));
  assert.equal((await shareStats(sender.id)).activated, 4);
  await db.prepare("UPDATE orders SET status='canceled' WHERE id='order'").run();
  await db.prepare('UPDATE referral_claims SET gift_until=? WHERE recipient=?').run(Date.now() - 1, 'Alex');
  for (const id of ['Maya', 'Alex']) {
    const token = 'token-' + id;
    await db.prepare('INSERT INTO logins VALUES(?,?,?)').run(hash(token), id, Date.now() + 60000);
    assert.equal(await authenticated(token), undefined);
    assert.equal((await authenticated(token, false, true)).id, id);
  }

});
