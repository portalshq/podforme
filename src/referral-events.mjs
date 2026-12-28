import { db } from './store.mjs';

const key = process.env.PODFORME_SEGMENT_WRITE_KEY;
const tenant = process.env.PORTALS_TENANT_ID;
const enabled = !!(key && tenant && !process.env.VERCEL && process.env.PODFORME_MOBILE_TEST !== '1');

await db.exec(`
  CREATE TABLE IF NOT EXISTS referral_outbox(
    event_id TEXT PRIMARY KEY REFERENCES events(id) ON DELETE CASCADE,
    due INTEGER, attempts INTEGER DEFAULT 0, status TEXT DEFAULT 'pending'
  );
  CREATE INDEX IF NOT EXISTS referral_due ON referral_outbox(due) WHERE status='pending';
  CREATE TRIGGER IF NOT EXISTS referral_event AFTER INSERT ON events
    WHEN NEW.name IN ('custom.referral_arrived','custom.gift_redeemed','custom.referral_converted')
    BEGIN INSERT INTO referral_outbox(event_id,due) VALUES(NEW.id,unixepoch()*1000); END;
`);

const next = db.prepare(`SELECT e.id,e.name,e.occurred,e.properties,o.due,o.attempts
  FROM referral_outbox o JOIN events e ON e.id=o.event_id JOIN sessions s ON s.id=e.session_id
  WHERE o.status='pending' AND s.consent=1 ORDER BY o.due LIMIT 1`);
let timer;
let running = false;

export async function armReferrals() {
  if (!enabled || running) return;
  clearTimeout(timer);
  const event = await next.get();
  if (!event) return;
  timer = setTimeout(sendReferral, Math.max(0, event.due - Date.now()));
  timer.unref();
}

async function sendReferral() {
  const event = await next.get();
  if (!event || event.due > Date.now()) return armReferrals();
  running = true;
  try {
    const { funnel_session_id, share_id } = JSON.parse(event.properties);
    const response = await fetch('https://api.segment.io/v1/track', {
      method: 'POST', signal: AbortSignal.timeout(10_000),
      headers: { authorization: 'Basic ' + Buffer.from(key + ':').toString('base64'), 'content-type': 'application/json' },
      body: JSON.stringify({
        messageId: event.id, event: event.name, timestamp: event.occurred, anonymousId: funnel_session_id,
        properties: { share_id, portals_event_id: event.id, portals_app_id: 'podforme',
          portals_tenant_id: tenant, portals_schema_version: 1, portals_provenance: 'server' },
      }),
    });
    if (response.status === 429 || response.status >= 500) throw Error('Temporary ingestion failure');
    await db.prepare('UPDATE referral_outbox SET status=? WHERE event_id=?').run(response.ok ? 'sent' : 'failed', event.id);
  } catch {
    await db.prepare('UPDATE referral_outbox SET attempts=attempts+1,due=?,status=? WHERE event_id=?')
      .run(Date.now() + 60_000 * 2 ** event.attempts, event.attempts >= 5 ? 'failed' : 'pending', event.id);
  } finally {
    running = false;
    await armReferrals();
  }
}
