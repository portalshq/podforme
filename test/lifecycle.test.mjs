import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { execFileSync } from 'node:child_process';
import { createHmac } from 'node:crypto';

test('delivery, engagement, scoped links and referral redemption', async t => {
  const dir = await mkdtemp(join(tmpdir(), 'podforme-mail-'));
  Object.assign(process.env, {
    DATA_DIR: dir, TURSO_DATABASE_URL: '', APP_ORIGIN: 'https://example.org', RESEND_API_KEY: 'test',
    RESEND_FROM: 'test@example.org', LIFECYCLE_EMAILS: '1', PUBLIC_REVIEW_URL: 'https://example.org/reviews',
    STRIPE_ANNUAL_PRICE_ID: 'price_year', TESTIMONIAL_DOMAIN: 'inbox.example.org', RESEND_WEBHOOK_SECRET: 'whsec_dGVzdA==',
    STRIPE_ACCOUNT_ID: 'acct_test', STRIPE_SECRET_KEY: 'sk_test_fixture', STRIPE_WEBHOOK_SECRET: 'test',
    OPENAI_API_KEY: 'test', EDITORIAL_PROVIDER: 'openai',
  });
  const { db, session, activeOrder, media } = await import('../src/store.mjs');
  const { day, captureDraft, episodeReady, deliverDue, listen, rateEpisode, stats, referral, redeemGift, getLink, sendPreviewBackup } =
    await import('../src/lifecycle.mjs');
  const { handleLink } = await import('../src/listen-links.mjs');
  const { receiveTestimonial } = await import('../src/testimonials.mjs');
  let time = Date.now();
  const emails = [];
  t.mock.method(Date, 'now', () => time);
  t.mock.method(globalThis, 'fetch', async (url, options) => {
    assert.equal(url, 'https://api.resend.com/emails');
    emails.push(JSON.parse(options.body));
    return new Response('{}');
  });
  t.after(async () => {
    await db.close();
    await rm(dir, { recursive: true, force: true });
  });
  const profile = { email: process.env.PODFORME_TEST_EMAIL || 'alice@example.org', topics: ['history'], focusPrompt: 'How did cities learn to keep time?' };
  const content = { name: 'Timekeepers', title: 'When clocks disagreed', topics: ['History'],
    description: 'A story about clocks and trains.', script: 'Every town kept its own time. A train could arrive before it left. Railway schedules changed everything.' };
  const addSession = async (id, email, ref = '') => {
    await db.prepare('INSERT INTO sessions(id,profile,created,updated,step,variant,attribution) VALUES(?,?,?,?,?,?,?)')
      .run(id, JSON.stringify({ ...profile, email }), '2027-01-01', '2027-01-01', 'checkout', 'A', JSON.stringify({ ref }));
    await db.prepare("INSERT INTO previews(id,session_id,rev,status,content,duration,created) VALUES(?,?,0,'ready',?,36,?)")
      .run(id + '-preview', id, JSON.stringify({ ...content, episodes: [content] }), '2027-01-01');
    return await session(id);
  };
  const s = await addSession('owner', profile.email);
  const addEpisode = async id => {
    await db.prepare("INSERT INTO episodes(id,session_id,day,created,status,content,duration) VALUES(?,?,?,?,'ready',?,36)")
      .run(id, s.id, id, '2027-01-01', JSON.stringify(content));
    return await db.prepare('SELECT * FROM episodes WHERE id=?').get(id);
  };
  const render = id => execFileSync('ffmpeg', ['-loglevel', 'error', '-f', 'lavfi', '-i', 'sine=duration=36', join(media, id + '.mp3')]);
  const duration = async (file, data) => {
    const path = join(dir, file);
    await writeFile(path, Buffer.from(data, 'base64'));
    return Number(execFileSync('ffprobe', ['-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', path]));
  };
  await captureDraft(s, true);
  await captureDraft(s, true);
  await captureDraft(await addSession('quiet', 'quiet@example.org'), false);
  assert.equal((await db.prepare('SELECT count(*) AS n FROM mail_queue').get()).n, 3);
  time += 59 * 60_000;
  await deliverDue();
  assert.equal(emails.length, 0);
  time += 60_000;
  await deliverDue();
  assert.equal(emails[0].subject, 'Your History Session 1 is saved');
  assert.equal(emails[0].html, undefined);
  render('owner-preview');
  time += day - 60 * 60_000;
  await deliverDue();
  assert.match(emails[1].text, /How did cities learn to keep time/);
  assert.equal(emails[1].text.match(/•/g).length, 3);
  assert.ok(Math.abs(await duration('teaser.mp3', emails[1].attachments[0].content) - 30) < 0.1);

  await db.prepare("INSERT INTO orders(id,session_id,price_id,amount,created,status,expires,email,subscription) VALUES(?,?,?,999,?,'active',?,?,'sub')")
    .run('order', s.id, 'price_month', time, time + 30 * day, profile.email);
  const first = await addEpisode('first');
  render(first.id);
  await episodeReady(s, first.id);
  await episodeReady(s, first.id);
  await deliverDue();
  assert.equal(emails.length, 3);
  assert.equal((await db.prepare("SELECT status FROM mail_queue WHERE kind='resume'").get()).status, 'skipped');
  const welcome = emails[2];
  assert.match(welcome.text, /Play Session 1/);
  const urls = welcome.text.match(/\/listen\/[a-f0-9]{64}/g).slice(1, 4);
  urls.push(welcome.text.match(/\/listen\/[a-f0-9]{64}/)[0]);
  assert.equal((await getLink(urls[0].split('/').pop())).kind, 'play');
  const visit = async (path, method = 'GET', headers = {}) => {
    const response = { headers: {}, setHeader(key, value) { this.headers[key] = value; },
      writeHead(status, headers) { this.status = status; Object.assign(this.headers, headers); },
      end(body) { this.body = body; } };
    await handleLink({ method, headers }, response, path, (key, value) => key + '=' + value);
    return response;
  };
  await sendPreviewBackup(s, 'owner-preview');
  const backup = emails.pop();
  assert.deepEqual(backup.to, [profile.email]);
  const backupPath = new URL(backup.text.split('\n').at(-1)).pathname;
  assert.match((await visit(backupPath)).body, /Your free preview/);
  assert.equal((await visit(backupPath, 'POST')).status, 404);
  const unpaid = await session('quiet');
  await sendPreviewBackup(unpaid, 'quiet-preview');
  const offerPath = new URL(emails.pop().text.split('\n').at(-1)).pathname;
  const previewPage = await visit(offerPath);
  assert.match(previewPage.body, /\$120 per year/);
  assert.equal(previewPage.headers['Set-Cookie'], undefined);
  const sameOrigin = { origin: 'https://example.org' };
  assert.equal((await visit(offerPath, 'POST', { origin: 'https://other.example' })).status, 404);
  assert.equal((await visit(offerPath, 'POST', { ...sameOrigin, cookie: 'pf_login=other' })).headers['Set-Cookie'], undefined);
  const resumed = await visit(offerPath, 'POST', sameOrigin);
  assert.equal(resumed.headers.Location, '/offer');
  assert.equal(resumed.headers['Set-Cookie'], 'pf_session=quiet');
  await db.prepare('UPDATE sessions SET rev=rev+1 WHERE id=?').run(unpaid.id);
  assert.equal((await visit(offerPath, 'POST', sameOrigin)).status, 404);
  assert.equal((await visit(backupPath, 'POST', sameOrigin)).status, 404);
  assert.equal((await visit(urls[0])).status, 200);
  assert.equal((await visit(urls[0], 'POST')).headers.Location, '/today?episode=first');
  assert.equal((await visit(urls[0], 'POST')).status, 404);
  await visit(urls[1]);
  assert.equal((await stats(s.id)).useful, 0);
  await visit(urls[1], 'POST');
  assert.equal((await stats(s.id)).useful, 1);
  assert.match((await visit(urls[3])).body, /<enclosure/);
  await listen(first, 4);
  time += 4 * day / 24;
  await deliverDue();
  assert.equal(emails.length, 3);
  time += 2 * day;
  const second = await addEpisode('second');
  await db.prepare('UPDATE episodes SET position=duration WHERE id=?').run(second.id);
  assert.equal((await stats(s.id)).finished, 0);
  await episodeReady(s, second.id, { title: content.title, value: 'more', direction: 'go deeper with a concrete case study' });
  await deliverDue();
  assert.match(emails[3].text, /concrete case study/);
  time += 3 * day;
  await deliverDue();
  assert.equal(emails.length, 4);
  await rateEpisode(s, second, 'more');
  time += day / 24;
  await deliverDue();
  assert.match(emails[4].text, /mental model/);
  assert.match(emails[4].reply_to, /note-.*@inbox.example.org/);
  const event = Buffer.from(JSON.stringify({ type: 'email.received', data: { email_id: 'mail', to: [emails[4].reply_to], from: profile.email } }));
  const timestamp = String(Math.floor(time / 1000));
  const signature = createHmac('sha256', 'test').update('evt.' + timestamp + '.').update(event).digest('base64');
  const headers = { 'svix-id': 'evt', 'svix-timestamp': timestamp, 'svix-signature': 'v1,' + signature };
  assert.equal(await receiveTestimonial(event, {}), 401);
  const clip = execFileSync('ffmpeg', ['-loglevel', 'error', '-f', 'lavfi', '-i', 'sine=duration=12', '-f', 'mp3', 'pipe:1']);
  const mock = t.mock.method(globalThis, 'fetch', async url => url.startsWith('https://api.resend.com/') ?
    Response.json({ data: [{ content_type: 'audio/mpeg', size: clip.length, download_url: 'https://example.org/clip' }] }) : new Response(clip));
  assert.equal(await receiveTestimonial(event, headers), 200);
  assert.equal(await receiveTestimonial(event, headers), 200);
  assert.equal((await db.prepare('SELECT count(*) n FROM testimonials WHERE approved=0').get()).n, 1);
  const { handleWall } = await import('../src/public-share.mjs');
  const wall = async path => {
    const res = { setHeader() {}, writeHead(status) { this.status = status; }, end(body) { this.body = body; } };
    await handleWall({ method: 'GET', headers: {} }, res, path);
    return res;
  };
  assert.match((await wall('/wall')).body, /No public notes/);
  const token = 'a'.repeat(64);
  await db.prepare('INSERT INTO testimonial_publications VALUES(?,?,?)').run(s.id, token, time);
  assert.match((await wall('/wall')).body, new RegExp(token));
  assert.equal((await wall('/wall/' + token)).status, 200);
  await db.prepare('DELETE FROM testimonial_publications WHERE owner=?').run(s.id);
  assert.equal((await wall('/wall/' + token)).status, 404);
  mock.mock.restore();
  time += 2 * day;
  await deliverDue();
  assert.match(emails[5].text, /Share clip/);
  const shareLink = emails[5].text.match(/\/listen\/[a-f0-9]{64}/)[0];
  assert.equal((await visit(shareLink, 'POST')).headers.Location, '/today?share=1&episode=second');

  time += 7 * day;
  render(second.id);
  await deliverDue();
  assert.equal(emails[6].attachments[0].filename, 'learning-stack.png');
  assert.ok(Math.abs(await duration('card.mp4', emails[6].attachments[1].content) - 20) < 0.1);
  const share = emails[6].text.match(/\/listen\/[a-f0-9]{64}/)[0];
  const code = (await db.prepare('SELECT code FROM learning_cards').get()).code;
  assert.equal((await visit('/stack/' + code)).status, 404);
  await visit(share, 'POST');
  assert.equal((await visit('/stack/' + code)).status, 200);
  time += 7 * day;
  await deliverDue();
  assert.match(emails[7].text, /annual billing/);
  const gift = await referral(s.id);
  assert.match(emails[7].text, /Share clip/);
  const guest = await addSession('guest', 'guest@example.org', gift.code);
  await redeemGift(guest);
  assert.equal((await activeOrder(guest.id)).expires, time + 14 * day);
  await assert.rejects(async () => await redeemGift(await addSession('other', 'other@example.org', gift.code)));
  time += 14 * day;
  assert.equal(await activeOrder(guest.id), null);
  assert.equal(emails.length, 8);
  const forgotten = await addSession('forgotten', 'forgotten@example.org');
  await captureDraft(forgotten, true);
  time += 60 * 60_000;
  await deliverDue();
  const stop = emails.at(-1).text.match(/Stop follow-ups\nhttps:\/\/example.org(\/listen\/[a-f0-9]{64})/)[1];
  await visit(stop);
  assert.equal((await db.prepare('SELECT stopped FROM delivery WHERE session_id=?').get(forgotten.id)).stopped, 0);
  await visit(stop, 'POST');
  time += 3 * day;
  await deliverDue();
  await deliverDue();
  assert.equal(emails.length, 9);
  const opted = await addSession('opted', 'opted@example.org');
  await captureDraft(opted, false);
  assert.equal((await db.prepare('SELECT count(*) AS n FROM mail_queue WHERE session_id=?').get(opted.id)).n, 0);
  await captureDraft(opted, true);
  assert.equal((await db.prepare("SELECT count(*) AS n FROM mail_queue WHERE session_id=? AND status='pending'").get(opted.id)).n, 3);
  await captureDraft(opted, false);
  assert.equal((await db.prepare("SELECT count(*) AS n FROM mail_queue WHERE session_id=? AND status='skipped'").get(opted.id)).n, 3);
  await captureDraft(opted, true);
  assert.equal((await db.prepare("SELECT count(*) AS n FROM mail_queue WHERE session_id=? AND status='pending'").get(opted.id)).n, 3);

});
