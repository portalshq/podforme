import test from 'node:test';
import assert from 'node:assert/strict';
import { resolvePublicSources } from '../src/source-urls.mjs';

test('saved Vertex citations show the publisher destination', async (t) => {
  t.mock.method(globalThis, 'fetch', async (url, options) => {
    assert.equal(options.redirect, 'manual');
    assert.equal(new URL(url).hostname, 'vertexaisearch.cloud.google.com');
    return new Response(null, { status: 302, headers: { location: 'https://publisher.example/article' } });
  });
  const sources = await resolvePublicSources({ sources: [
    { title: 'Publisher', url: 'https://vertexaisearch.cloud.google.com/grounding-api-redirect/test' },
    { title: 'Direct', url: 'https://other.example/story' },
    { title: 'Google', url: 'https://www.google.com/search?q=test' },
  ] });
  assert.deepEqual(sources.map(source => source.url), [
    'https://publisher.example/article', 'https://other.example/story',
  ]);
});
