import { afterAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const { stripeClient } = vi.hoisted(() => ({
  stripeClient: {
    subscriptions: { retrieve: vi.fn(), cancel: vi.fn() },
    billingPortal: { sessions: { create: vi.fn() } },
    invoicePayments: { list: vi.fn() },
    refunds: { list: vi.fn(), create: vi.fn() },
  },
}));

vi.mock('stripe', () => ({
  default: class Stripe {
    constructor() {
      return stripeClient;
    }
  },
}));

const directory = mkdtempSync(join(tmpdir(), 'podforme-cancellation-billing-'));
Object.assign(process.env, {
  DATA_DIR: directory,
  TURSO_DATABASE_URL: '',
  APP_ORIGIN: 'http://127.0.0.1:5173',
  OPENAI_API_KEY: 'test',
  RESEND_API_KEY: 'test',
  RESEND_FROM: 'test@example.org',
  STRIPE_ACCOUNT_ID: 'acct_podforme',
  STRIPE_SECRET_KEY: 'sk_test_fixture',
  STRIPE_PRICE_ID: 'price_month',
  STRIPE_WEBHOOK_SECRET: 'test',
});

const { db, hash, orderFor, session } = await import('../src/store.mjs');
const { cancellationFor, manageBilling, refreshCancellation, reconcileLaunch } = await import('../src/billing.mjs');
const { launchTotals } = await import('../src/launch-totals.mjs');
const { authenticated } = await import('../src/login.mjs');
const { saveCancellationReason } = await import('../src/cancellation.mjs');

const currentPeriodEnd = Math.floor(Date.now() / 1000) + 86400;
const subscription = {
  id: 'sub_fixture',
  metadata: { account: 'acct_podforme', product: 'podforme', attempt: 'order_fixture' },
  livemode: false,
  customer: 'cus_fixture',
  status: 'canceled',
  items: {
    data: [{
      price: {
        id: 'price_month',
        unit_amount: 999,
        currency: 'usd',
        recurring: { interval: 'month', interval_count: 1 },
      },
      quantity: 1,
      current_period_end: currentPeriodEnd,
    }],
  },
  latest_invoice: {
    id: 'in_fixture',
    status: 'paid',
    amount_paid: 999,
    currency: 'usd',
    customer: 'cus_fixture',
  },
};

afterAll(async () => {
  await db.close();
  rmSync(directory, { recursive: true, force: true });
});

beforeEach(async () => {
  vi.clearAllMocks();
  await db.prepare("UPDATE orders SET status='active',cancel_at=NULL,refund_id=NULL,refund_amount=NULL,verified=NULL").run();
  await db.prepare('UPDATE cancellation_feedback SET reason_code=?,note=NULL').run('too_generic_or_shallow');
  stripeClient.subscriptions.retrieve.mockResolvedValue(subscription);
  stripeClient.billingPortal.sessions.create.mockImplementation(async ({ return_url }) => ({ url: return_url }));
  stripeClient.invoicePayments.list.mockReturnValue([{ payment: { type: 'payment_intent', payment_intent: 'pi_fixture' } }]);
  stripeClient.refunds.list.mockReturnValue([]);
});

await db.prepare(
  "INSERT INTO sessions(id,created,updated,profile,step,variant,attribution) VALUES('listener',?,?,?,'activation','A','{}')",
).run(new Date().toISOString(), new Date().toISOString(), JSON.stringify({ timezone: 'UTC', time: '07:00' }));
await db.prepare(
  `INSERT INTO orders(
    id,session_id,price_id,amount,created,status,expires,subscription,customer,email,paid_invoice
  ) VALUES('order_fixture','listener','price_month',999,?,'active',?,'sub_fixture','cus_fixture','listener@example.org','in_fixture')`,
).run(Date.now() - 86400000, Date.now() + 86400000);
await db.prepare(
  `INSERT INTO episodes(id,session_id,day,created,status,content,duration)
   VALUES('future','listener','9999-01-01',?,'ready','{}',60)`,
).run(new Date().toISOString());
await saveCancellationReason({
  db,
  sessionId: 'listener',
  order: await orderFor('listener'),
  outcome: 'canceled',
  annualPriceId: 'price_year',
  reasonCode: 'too_generic_or_shallow',
});

describe('Stripe cancellation confirmation', () => {
  it('opens only the cancellation portal flow and preserves the general portal return', async () => {
    const account = await session('listener');
    expect(await manageBilling(account, false, true)).toEqual({ url: 'http://127.0.0.1:5173/subscription/confirmation' });
    expect(stripeClient.billingPortal.sessions.create).toHaveBeenLastCalledWith({
      customer: 'cus_fixture',
      flow_data: {
        type: 'subscription_cancel',
        subscription_cancel: { subscription: 'sub_fixture' },
        after_completion: { type: 'redirect', redirect: { return_url: 'http://127.0.0.1:5173/subscription/confirmation' } },
      },
      return_url: 'http://127.0.0.1:5173/subscription/confirmation',
    });
    expect(await manageBilling(account)).toEqual({ url: 'http://127.0.0.1:5173/today' });
    expect(stripeClient.billingPortal.sessions.create).toHaveBeenLastCalledWith({
      customer: 'cus_fixture',
      return_url: 'http://127.0.0.1:5173/today',
    });
  });

  it('returns directly to an existing cancellation confirmation without creating another portal session', async () => {
    await db.prepare('UPDATE orders SET cancel_at=?').run(Date.now() + 86400000);
    expect(await manageBilling(await session('listener'), false, true)).toEqual({
      url: 'http://127.0.0.1:5173/subscription/confirmation',
    });
    expect(stripeClient.billingPortal.sessions.create).not.toHaveBeenCalled();
    expect(await cancellationFor(await session('listener'))).toMatchObject({ kind: 'canceled', reasonCode: 'too_generic_or_shallow' });
  });

  it('refreshes immediate cancellation and keeps the login scoped to confirmation endpoints', async () => {
    const confirmation = await refreshCancellation(await session('listener'));
    expect(confirmation).toMatchObject({ kind: 'canceled', reasonCode: 'too_generic_or_shallow', note: null });
    expect((await orderFor('listener')).status).toBe('canceled');
    await db.prepare('INSERT INTO logins(token_hash,session_id,expires) VALUES(?,?,?)').run(
      hash('login-token'),
      'listener',
      Date.now() + 86400000,
    );
    expect(await authenticated('login-token')).toBeUndefined();
    expect(await authenticated('login-token', true)).toMatchObject({ id: 'listener' });
  });

  it('shows a refund only when Stripe reports a pending or succeeded USD refund', async () => {
    stripeClient.refunds.list.mockReturnValue([
        { id: 're_failed', status: 'failed', amount: 999, currency: 'usd' },
        { id: 're_pending', status: 'pending', amount: 999, currency: 'usd' },
    ]);
    const confirmation = await refreshCancellation(await session('listener'));
    expect(confirmation).toMatchObject({ kind: 'refund', amount: 999 });
    expect(stripeClient.invoicePayments.list).toHaveBeenCalledWith({ invoice: 'in_fixture', status: 'paid', limit: 100 });
    expect(stripeClient.refunds.list).toHaveBeenCalledWith({ payment_intent: 'pi_fixture', limit: 100 });
    expect(await orderFor('listener')).toMatchObject({ refund_id: 're_pending', refund_amount: 999 });
  });

  const paidAt = Math.floor(Date.now() / 1000) - 86400;
  const eligible = {
    ...subscription,
    canceled_at: paidAt + 86400,
    cancellation_details: { reason: 'cancellation_requested' },
    latest_invoice: {
      ...subscription.latest_invoice,
      billing_reason: 'subscription_create',
      status_transitions: { paid_at: paidAt },
      parent: { subscription_details: { subscription: subscription.id } },
    },
  };

  it('refunds a verified first payment once, including a partial refund already issued', async () => {
    const partial = { id: 're_part', status: 'succeeded', currency: 'usd', amount: 200 };
    const balance = { ...partial, id: 're_balance', amount: 799 };
    stripeClient.subscriptions.retrieve.mockResolvedValue(eligible);
    stripeClient.invoicePayments.list.mockReturnValue([
      { amount_paid: 999, payment: { type: 'payment_intent', payment_intent: 'pi_fixture' } },
    ]);
    stripeClient.refunds.list.mockReturnValueOnce([partial]).mockReturnValue([partial, balance]);
    stripeClient.refunds.create.mockResolvedValue(balance);
    const account = await session('listener');
    expect(await refreshCancellation(account)).toMatchObject({ kind: 'refund', amount: 999 });
    await refreshCancellation(account);
    expect(stripeClient.refunds.create).toHaveBeenCalledTimes(1);
    expect(stripeClient.refunds.create).toHaveBeenCalledWith(
      expect.objectContaining({ amount: 799, payment_intent: 'pi_fixture' }),
      { idempotencyKey: 'podforme-guarantee-in_fixture-200' },
    );
  });

  it.each([
    { canceled_at: paidAt + 14 * 86400 + 1 },
    { cancellation_details: { reason: 'payment_failed' } },
    { latest_invoice: { ...eligible.latest_invoice, billing_reason: 'subscription_cycle' } },
    { latest_invoice: { ...eligible.latest_invoice, customer: 'another_customer' } },
  ])('does not automatically refund ineligible cancellations %#', async override => {
    stripeClient.subscriptions.retrieve.mockResolvedValue({ ...eligible, ...override });
    await refreshCancellation(await session('listener'));
    expect(stripeClient.refunds.create).not.toHaveBeenCalled();
  });

  it('honors a period-end cancellation at the 14-day boundary and ends access after refund', async () => {
    const refund = { id: 're_full', status: 'pending', amount: 999, currency: 'usd' };
    const scheduled = { ...eligible, status: 'active', cancel_at_period_end: true,
      canceled_at: paidAt + 14 * 86400 };
    stripeClient.subscriptions.retrieve.mockResolvedValue(scheduled);
    stripeClient.invoicePayments.list.mockReturnValue([
      { amount_paid: 999, payment: { type: 'payment_intent', payment_intent: 'pi_fixture' } },
    ]);
    stripeClient.refunds.list.mockReturnValueOnce([]).mockReturnValue([refund]);
    stripeClient.refunds.create.mockResolvedValue(refund);
    expect(await refreshCancellation(await session('listener'))).toMatchObject({ kind: 'refund', amount: 999 });
    expect(stripeClient.subscriptions.cancel).toHaveBeenCalledWith('sub_fixture', { prorate: false, invoice_now: false });
    expect((await orderFor('listener')).status).toBe('canceled');
  });

  it('rejects an unchanged subscription instead of displaying a false confirmation', async () => {
    stripeClient.subscriptions.retrieve.mockResolvedValue({ ...subscription, status: 'active' });
    await expect(refreshCancellation(await session('listener'))).rejects.toMatchObject({
      status: 409,
      message: 'Your subscription is still active.',
    });
    expect(await cancellationFor(await session('listener'))).toBeNull();
  });

  it('subtracts partial refunds once across repeated launch checks', async () => {
    await db.prepare('INSERT INTO launch_payments(invoice,order_id,collected,annual,received) VALUES(?,?,?,?,?)')
      .run('in_fixture', 'order_fixture', 999, 0, Date.now());
    stripeClient.invoicePayments.list.mockReturnValue([
      { payment: { type: 'payment_intent', payment_intent: 'pi_fixture' } },
      { payment: { type: 'charge', charge: 'ch_fixture' } },
    ]);
    stripeClient.refunds.list.mockReturnValue([
      { id: 're_partial', status: 'succeeded', amount: 200, currency: 'usd' },
      { id: 're_pending', status: 'pending', amount: 100, currency: 'usd' },
      { id: 're_failed', status: 'failed', amount: 699, currency: 'usd' },
    ]);
    await reconcileLaunch();
    await reconcileLaunch();
    expect(stripeClient.refunds.list).toHaveBeenCalledWith({ charge: 'ch_fixture', limit: 100 });
    expect(await launchTotals(db)).toMatchObject({ collected_after_refunds_cents: 699, remaining_cents: 49301 });
  });
});
