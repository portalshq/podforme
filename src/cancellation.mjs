import { SESSION_COMPLETION_RATIO } from './listening-policy.mjs';
export const CANCELLATION_REASONS = [
  { code: 'not_listening_enough', label: 'Not listening enough' },
  { code: 'too_generic_or_shallow', label: 'Too generic or shallow' },
  { code: 'wrong_tone_or_voice', label: 'Wrong tone or voice' },
  { code: 'missing_topics_i_care_about', label: 'Missing topics I care about' },
  { code: 'too_expensive', label: 'Too expensive' },
  { code: 'just_trying_it_out', label: 'Just trying it out' },
];

const cancellationReasonCodes = new Set(CANCELLATION_REASONS.map(({ code }) => code));

function validReasonCode(reasonCode) {
  if (typeof reasonCode !== 'string' || !cancellationReasonCodes.has(reasonCode))
    throw Error('Invalid cancellation reason.');
  return reasonCode;
}

function normalizedNote(note) {
  if (note === undefined || note === null) return null;
  if (typeof note !== 'string') throw Error('Invalid cancellation note.');
  const trimmed = note.trim();
  if (trimmed.length > 500) throw Error('Keep your note to 500 characters or fewer.');
  return trimmed || null;
}

export async function saveCancellationReason({
  db,
  sessionId,
  order,
  outcome,
  annualPriceId,
  reasonCode,
  at = Date.now(),
}) {
  const validReason = validReasonCode(reasonCode);
  const engagement = await db.prepare(
    `SELECT count(CASE WHEN e.position>=e.duration*${SESSION_COMPLETION_RATIO} OR c.episode_id IS NOT NULL THEN 1 END) AS completed,
      count(CASE WHEN e.feedback='more' THEN 1 END) AS useful,
      count(CASE WHEN e.feedback='less' THEN 1 END) AS skips
     FROM episodes e LEFT JOIN episode_completions c ON c.episode_id=e.id
     WHERE e.session_id=? AND e.status='ready'`,
  ).get(sessionId);
  const reactions = engagement.useful + engagement.skips;
  const timestamp = new Date(at).toISOString();
  await db.prepare(
    `INSERT INTO cancellation_feedback(
      session_id,outcome,reason_code,plan,days_active,episodes_completed,useful_skip_ratio,created,updated
    ) VALUES(?,?,?,?,?,?,?,?,?)
    ON CONFLICT(session_id) DO UPDATE SET
      outcome=excluded.outcome,reason_code=excluded.reason_code,plan=excluded.plan,
      days_active=excluded.days_active,episodes_completed=excluded.episodes_completed,
      useful_skip_ratio=excluded.useful_skip_ratio,updated=excluded.updated`,
  ).run(
    sessionId,
    outcome,
    validReason,
    order.price_id === annualPriceId ? 'annual' : 'monthly',
    Math.max(0, Math.floor((at - order.created) / 86400000)),
    engagement.completed,
    reactions ? engagement.useful / reactions : 0,
    timestamp,
    timestamp,
  );
  return await db.prepare('SELECT * FROM cancellation_feedback WHERE session_id=?').get(sessionId);
}

export async function saveCancellationNote({ db, sessionId, note, at = Date.now() }) {
  const cleanNote = normalizedNote(note);
  const saved = await db.prepare(
    'UPDATE cancellation_feedback SET note=?,updated=? WHERE session_id=?',
  ).run(cleanNote, new Date(at).toISOString(), sessionId);
  if (!saved.changes) throw Error('Choose a cancellation reason before adding a note.');
  return await db.prepare('SELECT * FROM cancellation_feedback WHERE session_id=?').get(sessionId);
}

export function flagRefundReasons(rows) {
  const total = rows.reduce((sum, { responses }) => sum + responses, 0);
  if (!total) return [];
  return rows.map((row) => {
    const refundShare = Math.round((1000 * row.responses) / total) / 10;
    return { ...row, refund_share: refundShare, generation_review: refundShare > 10 };
  });
}
