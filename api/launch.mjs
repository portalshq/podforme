import '../src/vercel-runtime.mjs';
import { handleSchedule } from '@vercel/schedules';

export const POST = handleSchedule(async () => {
  const { db, hash } = await import('../src/store.mjs');
  const { drainAnalytics } = await import('../src/analytics.mjs');
  await drainAnalytics(db, hash);
  if (process.env.PODFORME_SCHEDULED !== '1') return;
  const { reconcileLaunch, refreshSubscriptions, checkoutHealth, offer } = await import('../src/billing.mjs');
  const { schedule } = await import('../src/jobs.mjs');
  const { drainMail, enabled } = await import('../src/lifecycle.mjs');
  const { processAdvocacy } = await import('../src/advocacy.mjs');
  const { launchTotals, launchSources, sprintReport } = await import('../src/launch-totals.mjs');
  const { checkoutReadiness } = await import('../src/checkout-readiness.mjs');
  const { generationAvailable } = await import('../src/jobs.mjs');
  const failures = [];
  for (const task of [reconcileLaunch, refreshSubscriptions, schedule, drainMail, processAdvocacy]) {
    try {
      await task();
    } catch {
      failures.push(task.name);
    }
  }
  console.log('PodForMe launch', JSON.stringify({
    checkout: offer.available, mail: enabled, failures, ...await launchTotals(db),
    checkout_missing: checkoutReadiness(process.env, generationAvailable).missing,
    checkout_health: await checkoutHealth(),
    sprint: await sprintReport(db),
    sources: (await launchSources(db)).slice(0, 10),
  }));
  if (failures.length) throw Error('Launch tasks failed: ' + failures.join(', '));
});
