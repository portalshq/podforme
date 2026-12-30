import test from 'node:test';
import assert from 'node:assert/strict';
import { logGenerationFailure, serviceFetch, serviceResponseDetails } from '../src/service-response.mjs';

test('logs provider errors without request data and leaves the response readable', async () => {
  const logs = [];
  const original = console.error;
  console.error = line => logs.push(JSON.parse(line));
  try {
    const response = await serviceFetch('google-cloud', 'speech', 'https://example.test', {
      headers: { authorization: 'Bearer secret' }, body: 'private listener prompt',
    }, async () => new Response(JSON.stringify({ error: {
      code: 403, status: 'PERMISSION_DENIED', message: 'Contact person@example.org at https://example.test/?token=secret',
      details: [{ reason: 'SERVICE_DISABLED' }],
    } }), { status: 403, headers: { 'x-request-id': 'req-1' } }));
    assert.equal(response.status, 403);
    assert.equal((await response.json()).error.code, 403);
    assert.equal(logs[0].error.reason, 'SERVICE_DISABLED');
    assert.equal(logs[0].requestId, 'req-1');
    assert.doesNotMatch(JSON.stringify(logs), /person@example.org|token=secret|private listener prompt|Bearer secret/);
  } finally { console.error = original; }
});

test('logs network and generation failures without validation documents', async () => {
  const logs = [];
  const original = console.error;
  console.error = line => logs.push(JSON.parse(line));
  try {
    await assert.rejects(serviceFetch('openai', 'editorial.write', 'https://example.test', {}, async () => {
      throw Object.assign(new Error('connection failed'), { code: 'ENOTFOUND' });
    }));
    logGenerationFailure('preview', 'write', Object.assign(new Error('private document'), { name: 'ZodError' }));
    assert.equal(logs[0].error.code, 'ENOTFOUND');
    assert.equal(logs[1].stage, 'write');
    assert.doesNotMatch(JSON.stringify(logs), /private document/);
    assert.deepEqual(serviceResponseDetails('<html>unstructured body</html>'), {});
  } finally { console.error = original; }
});
