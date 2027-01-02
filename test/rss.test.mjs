import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createServer } from 'node:net';
import { spawn, execFileSync } from 'node:child_process';
import { once } from 'node:events';

test('private RSS serves only the subscriber’s ready episodes and playable enclosures', async t => {
  const dir = await mkdtemp(join(tmpdir(), 'podforme-rss-'));
  const probe = createServer();
  probe.listen(0, '127.0.0.1');
  await once(probe, 'listening');
  const port = probe.address().port;
  await new Promise(resolve => probe.close(resolve));
  const origin = 'http://127.0.0.1:' + port;
  Object.assign(process.env, { DATA_DIR: dir, TURSO_DATABASE_URL: '', APP_ORIGIN: 'https://podforme.example' });
  const { db, hash, media } = await import('../src/store.mjs');
  let child;
  t.after(async () => {
    if (child && child.exitCode === null) { child.kill(); await once(child, 'exit'); }
    await db.close();
    await rm(dir, { recursive: true, force: true });
  });
  for (const id of ['alice', 'bob']) {
    await db.prepare('INSERT INTO sessions(id,created,updated,profile,step,variant,attribution) VALUES(?,?,?, ?,?,?,?)')
      .run(id, '2027-01-01', '2027-01-01', '{}', 'today', 'A', '{}');
    await db.prepare("INSERT INTO previews(id,session_id,rev,status,content,created) VALUES(?,?,0,'ready',?,?)")
      .run(id + '-preview', id, JSON.stringify({ name: 'Ideas & clocks', description: 'A < B' }), '2027-01-01');
    await db.prepare("INSERT INTO episodes(id,session_id,day,created,status,content,duration) VALUES(?,?,?,?,'ready',?,36)")
      .run(id + '-episode', id, '2027-01-01', '2027-01-01', JSON.stringify({ title: id + ' & time', description: 'Notes < here' }));
    await writeFile(join(media, id + '-episode.mp3'), Buffer.from('sample audio bytes'));
  }
  await db.prepare("INSERT INTO orders(id,session_id,price_id,amount,created,status,expires,email,subscription) VALUES('order','alice','price',999,?,'active',?,'alice@example.org','sub')")
    .run(Date.now(), Date.now() + 86400000);
  const token = 'a'.repeat(64);
  await db.prepare("INSERT INTO mail_links VALUES(?,?,'feed',NULL,?)").run(hash(token), 'alice', Date.now() + 86400000);
  child = spawn(process.execPath, ['src/server.mjs'], {
    cwd: process.cwd(),
    env: { ...process.env, PORT: String(port), HOST: '127.0.0.1', VERCEL: '', PODFORME_MOBILE_TEST: '0', LIFECYCLE_EMAILS: '1', RESEND_API_KEY: 'fixture', RESEND_FROM: 'test@example.org' },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  await Promise.race([
    once(child.stdout, 'data'),
    once(child, 'exit').then(([code]) => { throw Error('Server exited: ' + code); }),
    new Promise((_, reject) => setTimeout(() => reject(Error('Server startup timed out')), 10000).unref()),
  ]);
  const url = origin + '/listen/' + token;
  const response = await fetch(url);
  assert.equal(response.status, 200);
  assert.match(response.headers.get('content-type'), /application\/rss\+xml/);
  assert.match(response.headers.get('cache-control'), /no-store/);
  const xml = await response.text();
  const parsed = JSON.parse(execFileSync('/usr/bin/python3', ['-c', `
import sys, json, xml.etree.ElementTree as ET
root = ET.fromstring(sys.stdin.read())
channel = root.find('channel')
print(json.dumps({'title': channel.findtext('title'), 'items': [
 {'title': i.findtext('title'), 'guid': i.findtext('guid'), 'enclosure': i.find('enclosure').attrib}
 for i in channel.findall('item')]}))
`], { input: xml, encoding: 'utf8' }));
  assert.equal(parsed.title, 'Ideas & clocks');
  assert.equal(parsed.items.length, 1);
  assert.equal(parsed.items[0].guid, 'alice-episode');
  const enclosure = parsed.items[0].enclosure;
  assert.equal(enclosure.url, 'https://podforme.example/listen/' + token + '/alice-episode');
  const audio = await fetch(enclosure.url.replace('https://podforme.example', origin), { headers: { Range: 'bytes=0-5' } });
  assert.equal(audio.status, 206);
  assert.equal(audio.headers.get('content-type'), 'audio/mpeg');
  assert.equal(await audio.text(), 'sample');
  assert.equal((await fetch(url + '/bob-episode')).status, 404);
  assert.equal((await fetch(origin + '/listen/' + 'b'.repeat(64))).status, 404);
});
