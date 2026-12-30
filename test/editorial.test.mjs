import test from 'node:test';
import assert from 'node:assert/strict';
import {
  validateProfile,
  DEFAULT_PROFILE,
  TOPICS,
  PROGRESS_STEPS,
  PROMPT_MIN_LENGTH,
  deviceTimeZone,
  resolveGoalParam,
  isValidEmail,
} from '../src/editorial.mjs';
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
  time: '07:00',
  listenerName: 'Bryant’s Briefing',
  focusPrompt: 'Deciding whether to hire a sales lead or keep doing founder-led sales in Q2.',
  email: 'listener@example.org',
  alertPhone: '+1 555 234 5678',
  alertChannel: 'whatsapp',
};
test('profile validation rejects invalid choices, custom subjects, short prompts and missing listening preferences', () => {
  assert.ok(TOPICS.length >= 45);
  assert.deepEqual(validateProfile({ ...p, frustrations: [] }, true).frustrations, []);
  assert.deepEqual(PROGRESS_STEPS, [
    'motivation', 'topics', 'outcome', 'taste', 'schedule', 'focusPrompt', 'tasteTest', 'email', 'checkout',
  ]);
  assert.deepEqual(validateProfile(p, true), p);
  assert.throws(() => validateProfile({ ...p, topics: '' }));
  for (const changes of [
    { topics: [] },
    { topics: TOPICS.slice(0, 4).map(t => t.id) },
    { topics: ['bogus'] },
    { topics: [], custom: 'Astronomy' },
    { time: '24:00' },
    { duration: null },
    { time: '' },
    { focusPrompt: 'Too short' },
    { focusPrompt: 'x'.repeat(401) },
    { email: 'not-an-email' },
    { alertPhone: '123' },
    { routine: '' },
    { depth: '' },
  ])
    assert.throws(() => validateProfile({ ...p, ...changes }, true));
});

test('goal alias resolution maps paid ad query params cleanly', () => {
  assert.equal(resolveGoalParam('skill'), 'learn');
  assert.equal(resolveGoalParam('decisions'), 'decide');
  assert.equal(resolveGoalParam('informed'), 'ahead');
  assert.equal(resolveGoalParam('entertain'), 'inspire');
  assert.equal(resolveGoalParam('explore'), 'habits');
  assert.equal(resolveGoalParam('habits'), 'habits');
  assert.equal(resolveGoalParam('commute'), 'inspire');
  assert.equal(resolveGoalParam('career'), 'career');
  assert.equal(resolveGoalParam('unknown'), '');
  assert.equal(validateProfile({ ...p, goal: 'explore' }, true).goal, 'habits');
  assert.equal(validateProfile({ ...p, goal: 'inspire' }, true).goal, 'inspire');
  assert.equal(validateProfile({ ...p, goal: 'commute' }, true).goal, 'inspire');
  assert.equal(isValidEmail('maya@example.com'), true);
  assert.equal(isValidEmail('bad@'), false);
  assert.equal(PROMPT_MIN_LENGTH, 25);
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
