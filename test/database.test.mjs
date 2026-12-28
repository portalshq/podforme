import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

test('database transactions isolate concurrent requests, roll back and persist committed data', async t => {
  const dir = await mkdtemp(join(tmpdir(), 'podforme-db-'));
  const url = process.env.TURSO_TEST_DATABASE_URL;
  if (url && !/^libsql:\/\/127\.0\.0\.1:\d+\?tls=0$/.test(url))
    throw Error('Use a disposable local libSQL server for integration tests.');
  process.env.TURSO_DATABASE_URL = url || '';
  process.env.DATA_DIR = dir;
  const { openDatabase } = await import('../src/database.mjs');
  let db = openDatabase();
  t.after(async () => {
    await db.close();
    await rm(dir, { recursive: true, force: true });
  });

  await db.exec('CREATE TABLE IF NOT EXISTS transaction_probe(id TEXT PRIMARY KEY, payload BLOB)');
  const insert = db.prepare('INSERT INTO transaction_probe VALUES(?,?)');
  const data = Buffer.from([0, 1, 255]);
  const started = Promise.withResolvers();
  const release = Promise.withResolvers();
  let scheduled = false;
  const failed = db.transaction(async () => {
    await insert.run('aborted', data);
    db.afterCommit(() => { scheduled = true; });
    started.resolve();
    await release.promise;
    throw Error('rollback');
  });
  await started.promise;
  const outside = db.prepare("SELECT id FROM transaction_probe WHERE id='aborted'").get();
  release.resolve();
  await assert.rejects(failed, /rollback/);
  assert.equal(await outside, undefined);
  assert.equal(scheduled, false);

  await db.transaction(async () => {
    await insert.run('saved', data);
    db.afterCommit(() => { scheduled = true; });
  });
  assert.equal(scheduled, true);
  await db.close();
  db = openDatabase();
  const row = await db.prepare("SELECT payload FROM transaction_probe WHERE id='saved'").get();
  assert.deepEqual(Buffer.from(row.payload), data);
  await db.prepare("DELETE FROM transaction_probe WHERE id='saved'").run();
});
