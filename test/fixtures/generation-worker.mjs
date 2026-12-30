import { mock } from 'node:test';
import assert from 'node:assert/strict';

const tasks = [];
let researchCalls = 0;
let writeCalls = 0;
let narrationCalls = 0;
mock.module('@vercel/functions', { namedExports: { waitUntil: work => tasks.push(work) } });
mock.module(new URL('../../src/program.mjs', import.meta.url).href, { namedExports: {
  preparePreviewPlan: () => ({ brief: 'brief', listener: { minutes: 5 } }),
  enhancePrompt: () => { throw Error('Unexpected enhancement request'); },
  researchProgram: async () => {
    if (++researchCalls === 1) throw Object.assign(Error('Temporary failure'), { status: 503 });
    return { sources: [] };
  },
  writeProgram: async () => { writeCalls++; return { script: 'A recorded preview.' }; },
} });
mock.module(new URL('../../src/narration.mjs', import.meta.url).href, { namedExports: {
  narrate: async () => { narrationCalls++; return 60; },
} });
const { db } = await import('../../src/store.mjs');
const { DEFAULT_PROFILE } = await import('../../src/editorial.mjs');
const { processQueue, generationProgress } = await import('../../src/jobs.mjs');
const profile = { ...DEFAULT_PROFILE, goal: 'learn', topics: ['writing'], depth: 'balanced',
  style: 'analytical', practical: 'action', duration: 5, routine: 'morning', time: '07:00',
  focusPrompt: 'How can I write a clearer decision memo?' };
await db.prepare('INSERT INTO sessions(id,created,updated,profile,step,variant,attribution) VALUES(?,?,?,?,?,?,?)')
  .run('session', new Date().toISOString(), new Date().toISOString(), JSON.stringify(profile), 'generate', 'a', '{}');
await db.prepare("INSERT INTO previews(id,session_id,rev,status,content,created) VALUES('preview','session',0,'generating','{}',?)")
  .run(new Date().toISOString());
async function tick() {
  await processQueue({ previewId: 'preview' });
  await Promise.all(tasks.splice(0));
  return await db.prepare("SELECT * FROM previews WHERE id='preview'").get();
}
let row = await tick();
assert.equal(row.status, 'generating');
assert.equal(JSON.parse(row.content).plan.brief, 'brief');
assert.ok((await generationProgress('preview')).retryAt > Date.now());
await db.prepare("UPDATE generation_progress SET retry_at=0 WHERE id='preview'").run();
row = await tick();
assert.ok(JSON.parse(row.content).research);
assert.equal(writeCalls, 0);
row = await tick();
assert.ok(JSON.parse(row.content).script);
assert.equal(narrationCalls, 0);
row = await tick();
assert.equal(row.status, 'ready');
assert.equal(row.duration, 60);
assert.equal(researchCalls, 2);
assert.equal(writeCalls, 1);
assert.equal(narrationCalls, 1);
assert.equal((await db.prepare("SELECT step FROM sessions WHERE id='session'").get()).step, 'checkout');
await db.prepare("INSERT INTO previews(id,session_id,rev,status,content,created) VALUES('second','session',1,'generating','{}',?)")
  .run(new Date().toISOString());
await processQueue({ previewId: 'second', drain: true });
await Promise.all(tasks.splice(0));
assert.equal((await db.prepare("SELECT status FROM previews WHERE id='second'").get()).status, 'ready');
assert.equal(researchCalls, 3);
assert.equal(writeCalls, 2);
assert.equal(narrationCalls, 2);
await db.close();
