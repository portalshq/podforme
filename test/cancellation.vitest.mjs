import { beforeEach, describe, expect, it } from 'vitest';
import { DatabaseSync } from 'node:sqlite';
import {
  CANCELLATION_REASONS,
  flagRefundReasons,
  saveCancellationNote,
  saveCancellationReason,
} from '../src/cancellation.mjs';
import { confirmationContent, confirmationReply } from '../public/confirmation.js';

const at = Date.UTC(2027, 0, 11, 12);
const order = {
  created: at - 3.5 * 86400000,
  price_id: 'price_month',
};

function database() {
  const db = new DatabaseSync(':memory:');
  db.exec(`
    CREATE TABLE episodes(
      id TEXT PRIMARY KEY, session_id TEXT NOT NULL, status TEXT NOT NULL,
      duration REAL, position REAL NOT NULL DEFAULT 0, feedback TEXT
    );
    CREATE TABLE episode_completions(episode_id TEXT PRIMARY KEY);
    CREATE TABLE cancellation_feedback(
      session_id TEXT PRIMARY KEY, outcome TEXT NOT NULL, reason_code TEXT NOT NULL,
      note TEXT, plan TEXT NOT NULL, days_active INTEGER NOT NULL,
      episodes_completed INTEGER NOT NULL, useful_skip_ratio REAL NOT NULL,
      created TEXT NOT NULL, updated TEXT NOT NULL
    );
  `);
  return db;
}

function addEpisode(db, id, feedback, completed) {
  db.prepare(
    "INSERT INTO episodes(id,session_id,status,duration,position,feedback) VALUES(?,'listener','ready',100,?,?)",
  ).run(id, completed ? 90 : 0, feedback);
}

function saveReason(db, overrides = {}) {
  return saveCancellationReason({
    db,
    sessionId: 'listener',
    order,
    outcome: 'canceled',
    annualPriceId: 'price_year',
    reasonCode: 'too_generic_or_shallow',
    at,
    ...overrides,
  });
}

describe('cancellation confirmation UI', () => {
  it('renders the exact cancellation banner, prompt, and six single-tap choices', () => {
    const html = confirmationContent({ kind: 'canceled', reasonCode: null, note: null });
    expect(html).toContain("Canceled — you won't be charged again.");
    expect(html).toContain('Optional: one tap helps us make PodForMe sharper for the next listener.');
    expect(html).not.toContain('Thanks — logged.');
    expect(html).not.toContain('Want to add a quick note? (optional)');
    expect(CANCELLATION_REASONS.map(({ label }) => label)).toEqual([
      'Not listening enough',
      'Too generic or shallow',
      'Wrong tone or voice',
      'Missing topics I care about',
      'Too expensive',
      'Just trying it out',
    ]);
    expect(CANCELLATION_REASONS.map(({ code }) => code)).toEqual([
      'not_listening_enough',
      'too_generic_or_shallow',
      'wrong_tone_or_voice',
      'missing_topics_i_care_about',
      'too_expensive',
      'just_trying_it_out',
    ]);
    for (const { code, label } of CANCELLATION_REASONS) {
      expect(html).toContain(`data-act="cancellation-reason" data-value="${code}"`);
      expect(html).toContain(`>${label}</button>`);
    }
  });

  it('renders refund amounts in USD without converting whole-dollar amounts', () => {
    expect(confirmationContent({ kind: 'refund', amount: 12000, reasonCode: null, note: null })).toContain(
      'Refund started — $120 returns to your card in 5–10 business days.',
    );
    expect(confirmationContent({ kind: 'refund', amount: 999, reasonCode: null, note: null })).toContain(
      'Refund started — $9.99 returns to your card in 5–10 business days.',
    );
  });

  it('replaces only the prompt after a reason and escapes a saved note', () => {
    const html = confirmationReply({ reasonCode: 'too_expensive', note: '<img src=x onerror=alert(1)>' });
    expect(html).toContain('Thanks — logged.');
    expect(html).toContain('placeholder="Want to add a quick note? (optional)"');
    expect(confirmationReply({ reasonCode: 'too_expensive', note: null })).toContain('>Send</button>');
    expect(html).toContain('&lt;img src=x onerror=alert(1)&gt;');
    expect(html).not.toContain('value="<img');
    expect(html).toContain('readonly');
    expect(html).toContain('>Sent</button>');
    expect(confirmationReply({ reasonCode: null, note: null })).not.toContain('Thanks — logged.');
  });
});

describe('cancellation feedback analytics', () => {
  let db;
  beforeEach(() => {
    db = database();
    addEpisode(db, 'first', 'more', true);
    addEpisode(db, 'second', 'less', false);
    addEpisode(db, 'third', 'more', false);
    db.prepare('INSERT INTO episode_completions VALUES(?)').run('second');
  });

  it('stores server-derived metrics and updates one record without losing the note', async () => {
    const first = await saveReason(db);
    expect(first).toMatchObject({
      session_id: 'listener',
      outcome: 'canceled',
      reason_code: 'too_generic_or_shallow',
      plan: 'monthly',
      days_active: 3,
      episodes_completed: 2,
      useful_skip_ratio: 2 / 3,
      note: null,
    });
    expect(first.created).toBe(new Date(at).toISOString());
    await saveCancellationNote({ db, sessionId: 'listener', note: '  More concrete examples, please.  ', at: at + 1 });
    const updated = await saveReason(db, {
      order: { ...order, price_id: 'price_year' },
      outcome: 'refund',
      reasonCode: 'not_listening_enough',
      at: at + 86400000,
    });
    expect(updated).toMatchObject({
      outcome: 'refund',
      reason_code: 'not_listening_enough',
      note: 'More concrete examples, please.',
      plan: 'annual',
      days_active: 4,
    });
    expect(updated.created).toBe(first.created);
    expect(db.prepare('SELECT count(*) AS count FROM cancellation_feedback').get().count).toBe(1);
  });

  it('uses zero for no ratings and clamps future order timestamps to zero days', async () => {
    const emptyDb = database();
    const saved = await saveReason(emptyDb, { order: { ...order, created: at + 1000 } });
    expect(saved.days_active).toBe(0);
    expect(saved.episodes_completed).toBe(0);
    expect(saved.useful_skip_ratio).toBe(0);
  });

  it('validates reasons and normalizes optional notes at the trust boundary', async () => {
    await expect(saveReason(db, { reasonCode: 'other' })).rejects.toThrow('Invalid cancellation reason.');
    await expect(saveReason(db, { reasonCode: 42 })).rejects.toThrow('Invalid cancellation reason.');
    await expect(saveCancellationNote({ db, sessionId: 'listener', note: undefined, at })).rejects.toThrow(
      'Choose a cancellation reason before adding a note.',
    );
    await saveReason(db);
    expect((await saveCancellationNote({ db, sessionId: 'listener', note: '   ', at })).note).toBeNull();
    await expect(saveCancellationNote({ db, sessionId: 'listener', note: 42, at })).rejects.toThrow('Invalid cancellation note.');
    await expect(saveCancellationNote({ db, sessionId: 'listener', note: 'x'.repeat(501), at })).rejects.toThrow(
      'Keep your note to 500 characters or fewer.',
    );
  });
});

describe('refund reason review threshold', () => {
  it('flags only reasons representing more than ten percent of refunds', () => {
    expect(flagRefundReasons([
      { reason_code: 'too_generic_or_shallow', responses: 2 },
      { reason_code: 'too_expensive', responses: 1 },
      { reason_code: 'just_trying_it_out', responses: 17 },
    ])).toEqual([
      { reason_code: 'too_generic_or_shallow', responses: 2, refund_share: 10, generation_review: false },
      { reason_code: 'too_expensive', responses: 1, refund_share: 5, generation_review: false },
      { reason_code: 'just_trying_it_out', responses: 17, refund_share: 85, generation_review: true },
    ]);
    expect(flagRefundReasons([{ reason_code: 'wrong_tone_or_voice', responses: 1 }])[0]).toMatchObject({
      refund_share: 100,
      generation_review: true,
    });
    expect(flagRefundReasons([])).toEqual([]);
  });
});
