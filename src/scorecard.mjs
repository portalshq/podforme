import { DatabaseSync } from 'node:sqlite';
import { resolve } from 'node:path';
const db = new DatabaseSync(resolve(process.env.DATA_DIR || 'data', 'podforme.sqlite'), { readOnly: true });
const scalar = (query, ...params) => db.prepare(query).get(...params).n;
const sessions = scalar('SELECT count(*) n FROM sessions');
const starts = scalar('SELECT count(*) n FROM sessions WHERE started=1');
const previews = scalar(
  "SELECT count(DISTINCT session_id) n FROM previews WHERE status='ready' AND json_type(content,'$.episodes')='array'",
);
const checkouts = scalar('SELECT count(DISTINCT session_id) n FROM orders WHERE stripe_id IS NOT NULL');
const paid = scalar('SELECT count(DISTINCT session_id) n FROM orders WHERE paid_invoice IS NOT NULL');
const consent = scalar('SELECT count(*) n FROM sessions WHERE consent=1');
const events = db
  .prepare(
    'SELECT name,count(DISTINCT session_id) unique_sessions,count(*) events FROM events GROUP BY name ORDER BY name',
  )
  .all();
const bySource = db
  .prepare(
    "SELECT coalesce(nullif(json_extract(s.attribution,'$.source'),''),'direct') source,count(DISTINCT s.id) sessions,count(DISTINCT CASE WHEN s.started=1 THEN s.id END) starts,count(DISTINCT CASE WHEN o.paid_invoice IS NOT NULL THEN s.id END) paid FROM sessions s LEFT JOIN orders o ON o.session_id=s.id GROUP BY source",
  )
  .all();
const rate = (a, b) => (b ? ((100 * a) / b).toFixed(1) + '%' : 'n/a');
console.log(
  JSON.stringify(
    {
      note: 'Operational totals and consented behavioral events.',
      sessions,
      starts,
      previews,
      checkout_sessions: checkouts,
      consent,
      session_start_rate: rate(starts, sessions),
      preview_ready_per_start: rate(previews, starts),
      checkout_per_preview: rate(checkouts, previews),
      paid_per_session: rate(paid, sessions),
      verified_paid: paid,
      bySource,
      events,
    },
    null,
    2,
  ),
);
