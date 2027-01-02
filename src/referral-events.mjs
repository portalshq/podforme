import { db } from './store.mjs';

export async function findShare(code) {
  return await db.prepare(`SELECT c.*, e.content FROM share_clips c JOIN episodes e ON e.id=c.episode
    WHERE c.code=?`).get(code);
}
