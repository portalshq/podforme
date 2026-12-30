const target = 50000;
const start = Date.parse('2027-01-01T05:00:00Z');
const end = Date.parse('2027-01-08T05:00:00Z');

export async function launchTotals(db) {
  const { net, annual } = await db.prepare(`
    SELECT coalesce(sum(collected-refunded),0) AS net,
      count(DISTINCT CASE WHEN annual=1 AND collected>refunded THEN order_id END) AS annual
    FROM launch_payments
  `).get();
  return {
    target_cents: target,
    collected_after_refunds_cents: net,
    annual_buyers: annual,
    remaining_cents: Math.max(0, target - net),
  };
}

export async function sprintReport(db) {
  // Only explicitly tagged cold outreach counts as stranger validation.
  const cohort = `CASE
    WHEN json_extract(s.attribution,'$.source') IN ('cold_dm','newsletter','community','show_hn','creator') THEN 'cold'
    WHEN json_extract(s.attribution,'$.source') IN ('warm','portals','founder_email') THEN 'warm'
    ELSE 'unknown' END`;
  const payments = await db.prepare(`
    SELECT ${cohort} AS cohort, sum(l.collected-l.refunded) AS net,
      count(DISTINCT CASE WHEN l.annual=1 AND l.collected>l.refunded THEN o.session_id END) AS annual
    FROM launch_payments l JOIN orders o ON o.id=l.order_id JOIN sessions s ON s.id=o.session_id
    WHERE l.received>=? AND l.received<? GROUP BY cohort
  `).all(start, end);
  const net = payments.reduce((sum, row) => sum + row.net, 0);
  const cold = payments.find(row => row.cohort === 'cold')?.net || 0;
  const listening = await db.prepare(`
    WITH numbered AS (
      SELECT e.session_id, row_number() OVER (PARTITION BY e.session_id ORDER BY e.day) AS number,
        l.finished_at
      FROM episodes e JOIN sessions s ON s.id=e.session_id
      LEFT JOIN launch_listens l ON l.episode_id=e.id
      WHERE ${cohort}='cold' AND s.created>=? AND s.created<?
        AND NOT EXISTS (SELECT 1 FROM mail_queue m WHERE m.session_id=s.id AND m.kind='nudge' AND m.status='sent')
    ), streaks AS (
      SELECT session_id,
        count(CASE WHEN number<=3 THEN 1 END) AS first_three,
        count(*) AS first_four FROM numbered
      WHERE number<=4 AND finished_at>=? AND finished_at<? GROUP BY session_id
    )
    SELECT count(CASE WHEN first_three=3 THEN 1 END) AS cold_episode_3,
      count(CASE WHEN first_four=4 THEN 1 END) AS cold_episode_4
    FROM streaks
  `).get(new Date(start).toISOString(), new Date(end).toISOString(), start, end);
  return {
    window: 'Jan 1–7, 2027 America/New_York', target_cents: target,
    collected_after_refunds_cents: net, remaining_cents: Math.max(0, target - net),
    annual_buyers: payments.reduce((sum, row) => sum + row.annual, 0),
    payments, cold_target_reached: cold >= target,
    ...listening, cold_retention_target_reached: listening.cold_episode_4 >= 5,
  };
}

export async function launchSources(db) {
  return db.prepare(`
    SELECT coalesce(nullif(json_extract(s.attribution,'$.source'),''),'direct') AS source,
      coalesce(json_extract(s.attribution,'$.campaign'),'') AS campaign,
      count(DISTINCT s.id) AS starts,
      count(DISTINCT p.session_id) AS previews,
      count(DISTINCT CASE WHEN o.stripe_id IS NOT NULL THEN s.id END) AS checkouts,
      count(DISTINCT CASE WHEN l.annual=1 AND l.collected>l.refunded THEN s.id END) AS annual_buyers,
      coalesce(sum(l.collected-l.refunded),0) AS collected_after_refunds_cents
    FROM sessions s
    LEFT JOIN (SELECT DISTINCT session_id FROM previews WHERE status='ready') p ON p.session_id=s.id
    LEFT JOIN orders o ON o.session_id=s.id
    LEFT JOIN launch_payments l ON l.order_id=o.id
    WHERE s.started=1 OR l.invoice IS NOT NULL
    GROUP BY source, campaign
    ORDER BY annual_buyers DESC, collected_after_refunds_cents DESC, starts DESC
  `).all();
}
