import test from 'node:test';
import assert from 'node:assert/strict';
import { validateProfile, DEFAULT_PROFILE, TOPICS, deviceTimeZone } from '../src/editorial.mjs';
const p = {
  ...DEFAULT_PROFILE,
  topics: ['artificial-intelligence', 'entrepreneurship'],
  goal: 'learn',
  frustrations: ['too-much', 'not-enough-time'],
  depth: 'balanced',
  style: 'analytical',
  practical: 'action',
  routine: 'morning',
  duration: 10,
  concepts: ['lesson', 'deep-dive'],
};
test('profile validation rejects invalid choices, custom subjects and missing listening preferences', () => {
  assert.ok(TOPICS.length >= 45);
  assert.deepEqual(validateProfile(p, true), p);
  assert.throws(() => validateProfile({ ...p, topics: '' }));
  for (const changes of [
    { topics: [] },
    { topics: TOPICS.slice(0, 4).map(t => t.id) },
    { topics: ['bogus'] },
    { topics: [], custom: 'Astronomy' },
    { time: '24:00' },
    { frustrations: [] },
    { concepts: [] },
    { routine: '' },
    { depth: '' },
  ])
    assert.throws(() => validateProfile({ ...p, ...changes }, true));
});

test('a new show accepts one to three topics', () => {
  for (const count of [1, 2, 3]) {
    const topics = TOPICS.slice(0, count).map(t => t.id);
    assert.deepEqual(validateProfile({ ...p, topics }, true).topics, topics);
  }
});

test('listening preferences accept missing and invalid device zones and retain valid zones', () => {
  for (const timezone of [undefined, null, '', 'invalid', 'Asia/Unknown', 3, 'x'.repeat(61)]) {
    assert.equal(validateProfile({ ...p, timezone }, true).timezone, 'UTC');
  }
  for (const timezone of ['America/New_York', 'Asia/Kathmandu', 'Pacific/Auckland', 'UTC']) {
    assert.equal(validateProfile({ ...p, timezone }, true).timezone, timezone);
  }
});

test('a browser unable to report its zone keeps the saved listening zone', (t) => {
  t.mock.method(Intl.DateTimeFormat.prototype, 'resolvedOptions', function () {
    throw Error('Unavailable');
  });
  assert.equal(deviceTimeZone(), 'UTC');
  assert.equal(deviceTimeZone('America/New_York'), 'America/New_York');
});
