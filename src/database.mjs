import { AsyncLocalStorage } from 'node:async_hooks';
import { DatabaseSync } from 'node:sqlite';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

export const root = resolve(fileURLToPath(new URL('../', import.meta.url)));
const directory = process.env.DATA_DIR;
const remoteDirectory = directory?.startsWith('libsql://');
const url = process.env.TURSO_DATABASE_URL || (remoteDirectory ? directory : null);
export const data = resolve((remoteDirectory ? null : directory) || join(root, 'data'));
const remote = !!url;
if (remote && !url.startsWith('libsql://')) throw Error('TURSO_DATABASE_URL must start with libsql://');
if (remoteDirectory && process.env.TURSO_DATABASE_URL && directory !== url)
  throw Error('Use a local DATA_DIR with TURSO_DATABASE_URL, or set only DATA_DIR to a libSQL URL.');
const { createClient } = remote ? await import('@libsql/client/http') : {};

export function openDatabase({ readOnly = false } = {}) {
  const client = url && createClient({ url, authToken: process.env.TURSO_AUTH_TOKEN });
  const local = client ? null : new DatabaseSync(join(data, 'podforme.sqlite'), { readOnly });
  if (local && !readOnly) local.exec('PRAGMA journal_mode=WAL; PRAGMA busy_timeout=5000; PRAGMA foreign_keys=ON;');

  const scope = new AsyncLocalStorage();
  let pending = Promise.resolve();

  // Keep unrelated requests outside an open SQLite transaction across await points.
  function dispatch(work) {
    const transaction = scope.getStore();
    if (transaction?.active) return work(transaction.connection);
    if (client) return work(client);
    const result = pending.then(() => work(local));
    pending = result.catch(() => {});
    return result;
  }

  function prepare(sql) {
    const statement = local?.prepare(sql);
    async function execute(method, args) {
      return dispatch(async connection => {
        if (statement) return statement[method](...args);
        const result = await connection.execute({ sql, args });
        if (method === 'get') return result.rows[0];
        if (method === 'all') return result.rows;
        return { changes: result.rowsAffected, lastInsertRowid: result.lastInsertRowid };
      });
    }
    return {
      get: (...args) => execute('get', args),
      all: (...args) => execute('all', args),
      run: (...args) => execute('run', args),
    };
  }

  async function transaction(work) {
    if (scope.getStore()?.active) throw Error('Nested database transaction');
    return dispatch(async connection => {
      const tx = client ? await connection.transaction('write') : null;
      if (local) local.exec('BEGIN IMMEDIATE');
      const context = { active: true, connection: tx || local, callbacks: new Set() };
      let result;
      try {
        result = await scope.run(context, work);
        if (tx) await tx.commit();
        else local.exec('COMMIT');
      } catch (error) {
        if (tx && !tx.closed) await tx.rollback();
        if (local) local.exec('ROLLBACK');
        throw error;
      } finally {
        context.active = false;
        tx?.close();
      }
      for (const callback of context.callbacks) runCallback(callback);
      return result;
    });
  }

  function runCallback(callback) {
    void Promise.resolve().then(callback).catch(() => console.error('Could not schedule background work.'));
  }

  function afterCommit(callback) {
    const context = scope.getStore();
    if (context?.active) context.callbacks.add(callback);
    else runCallback(callback);
  }

  return {
    prepare, transaction, afterCommit,
    exec: sql => dispatch(connection => {
      if (local) return local.exec(sql);
      return connection === client ? client.executeMultiple(sql) : connection.execute(sql);
    }),
    close: () => dispatch(connection => connection.close()),
  };
}
