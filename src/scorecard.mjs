import { openDatabase } from './database.mjs';
import { launchTotals, launchSources, sprintReport } from './launch-totals.mjs';
import { flagRefundReasons } from './cancellation.mjs';
const db = openDatabase({ readOnly: true });
const hasLedger = await db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='launch_payments'").get();
const scalar = async (query, ...params) => (await db.prepare(query).get(...params)).n;
const sessions = await scalar('SELECT count(*) n FROM sessions');
const starts = await scalar('SELECT count(*) n FROM sessions WHERE started=1');
const previews = await scalar(
  "SELECT count(DISTINCT session_id) n FROM previews WHERE status='ready' AND json_type(content,'$.episodes')='array'",
);
const checkouts = await scalar('SELECT count(DISTINCT session_id) n FROM orders WHERE stripe_id IS NOT NULL');
const paid = await scalar('SELECT count(DISTINCT session_id) n FROM orders WHERE paid_invoice IS NOT NULL');
const revenue = await db.prepare(`SELECT
  coalesce(sum(CASE WHEN name='custom.payment_succeeded' THEN json_extract(properties,'$.amount') ELSE 0 END),0) AS collected,
  count(DISTINCT CASE WHEN name='custom.offer_viewed' THEN session_id END) AS viewers
  FROM events`).get();
const consent = await scalar('SELECT count(*) n FROM sessions WHERE consent=1');
const events = await db
  .prepare(
    'SELECT name,count(DISTINCT session_id) unique_sessions,count(*) events FROM events GROUP BY name ORDER BY name',
  )
  .all();
const refundReasons = await db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='cancellation_feedback'").get()
  ? flagRefundReasons(await db.prepare(
      `SELECT cf.reason_code,count(*) AS responses
       FROM cancellation_feedback cf
       LEFT JOIN orders o ON o.session_id=cf.session_id AND o.subscription IS NOT NULL
       WHERE cf.outcome='refund' OR (o.refund_id IS NOT NULL AND o.refund_amount>0)
       GROUP BY cf.reason_code ORDER BY cf.reason_code`,
    ).all())
  : [];
const bySource = await db
  .prepare(
    "SELECT coalesce(nullif(json_extract(s.attribution,'$.source'),''),'direct') source,count(DISTINCT s.id) sessions,count(DISTINCT CASE WHEN s.started=1 THEN s.id END) starts,count(DISTINCT CASE WHEN o.paid_invoice IS NOT NULL THEN s.id END) paid FROM sessions s LEFT JOIN orders o ON o.session_id=s.id GROUP BY source",
  )
  .all();
const rate = (a, b) => (b ? ((100 * a) / b).toFixed(1) + '%' : 'n/a');
console.log(
  JSON.stringify(
    {
      note: 'Gross payments include renewals. Offer views cover consenting sessions only.',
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
      gross_subscription_revenue_cents: revenue.collected,
      launch: hasLedger ? await launchTotals(db) : null,
      sprint: hasLedger && await scalar("SELECT count(*) n FROM sqlite_master WHERE name='launch_listens'") ? await sprintReport(db) : null,
      launch_sources: hasLedger ? await launchSources(db) : [],
      revenue_per_session_cents: sessions ? Math.round(revenue.collected / sessions) : null,
      revenue_per_offer_viewer_cents: revenue.viewers ? Math.round(revenue.collected / revenue.viewers) : null,
      bySource,
      refund_reasons: refundReasons,
      generation_review_reasons: refundReasons.filter(({ generation_review }) => generation_review).map(({ reason_code }) => reason_code),
      events,
    },
    null,
    2,
  ),
);

await db.close();
