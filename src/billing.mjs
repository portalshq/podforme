import Stripe from 'stripe';
import { randomUUID } from 'node:crypto';
import { db, record, session, transaction, orderFor, activeOrder } from './store.mjs';
import { enqueueEpisode, processQueue, generationAvailable } from './jobs.mjs';

const {
  STRIPE_ACCOUNT_ID,
  STRIPE_SECRET_KEY,
  STRIPE_PRICE_ID,
  STRIPE_WEBHOOK_SECRET,
  APP_ORIGIN,
  RESEND_API_KEY,
  RESEND_FROM,
} = process.env;
const stripe = STRIPE_SECRET_KEY
  ? new Stripe(STRIPE_SECRET_KEY, { timeout: 20000, maxNetworkRetries: 1 })
  : null;
const origin = APP_ORIGIN ? new URL(APP_ORIGIN).origin : '';
const price = Number(process.env.PLAN_PRICE_CENTS || 999);
const live = STRIPE_SECRET_KEY?.includes('_live_');
if (!Number.isInteger(price) || price < 100 || price > 99999) throw Error('Invalid monthly price.');
const configured = !!(
  !process.env.VERCEL &&
  generationAvailable &&
  stripe &&
  STRIPE_ACCOUNT_ID &&
  STRIPE_PRICE_ID &&
  STRIPE_WEBHOOK_SECRET &&
  RESEND_API_KEY &&
  RESEND_FROM &&
  (origin.startsWith('https://') || (!live && /^http:\/\/(127\.0\.0\.1|localhost)(:\d+)?$/.test(origin)))
);
export const offer = {
  ...(process.env.PODFORME_MOBILE_TEST === '1' ? { mobileTest: true } : {}),
  id: 'ny2027-monthly',
  plan_key: 'personal_monthly',
  price_cents: price,
  annual_cents: 12000,
  annual_compare_cents: 18000,
  monthly_cents: 1500,
  addons: {
    transcripts: { annual_cents: 3600, annual_compare_cents: 4800, monthly_cents: 400 },
    weekend: { annual_cents: 4800, annual_compare_cents: 6000, monthly_cents: 500 },
  },
  currency: 'USD',
  cadence: 'month',
  available: configured,
};
const unavailable = () =>
  Object.assign(Error('Checkout is temporarily unavailable. Your show is saved.'), { status: 503 });
const pending = () =>
  Object.assign(Error('We’re still confirming payment. Please try again shortly.'), { status: 409 });

function checkPrice(item, expected) {
  if (
    !item ||
    item.id !== expected.price_id ||
    item.unit_amount !== expected.amount ||
    item.currency !== 'usd' ||
    item.recurring?.interval !== 'month' ||
    item.recurring.interval_count !== 1
  )
    throw Error('The subscription price could not be verified.');
}

async function checkout(s) {
  if (!configured) throw unavailable();
  const account = await stripe.accounts.retrieveCurrent();
  if (account.id !== STRIPE_ACCOUNT_ID || (live && !account.charges_enabled)) throw unavailable();
  const prior = orderFor(s.id);
  if (prior?.subscription) throw Error('Sign in to manage your subscription.');
  if (prior?.stripe_id && ['open', 'processing'].includes(prior.status)) {
    const existing = await stripe.checkout.sessions.retrieve(prior.stripe_id);
    if (existing.status === 'open') return { url: existing.url };
    if (existing.status === 'complete') {
      await reconcileCheckout(prior, existing);
      return { url: origin + '/login' };
    }
  }

  const plan = await stripe.prices.retrieve(STRIPE_PRICE_ID);
  checkPrice(plan, { price_id: STRIPE_PRICE_ID, amount: price });
  if (!plan.active || plan.livemode !== live) throw unavailable();
  const attempt = transaction(() => {
    const current = orderFor(s.id);
    if (current?.status === 'creating') return current;
    if (current?.id !== prior?.id) throw pending();
    const id = randomUUID();
    db.prepare(
      "INSERT INTO orders(id,session_id,price_id,amount,created,status) VALUES(?,?,?,?,?,'creating')",
    ).run(id, s.id, STRIPE_PRICE_ID, price, Date.now());
    return orderFor(s.id);
  });
  const savedProfile = JSON.parse(s.profile || '{}');
  const metadata = { product: 'podforme', attempt: attempt.id, account: STRIPE_ACCOUNT_ID };
  const created = await stripe.checkout.sessions.create(
    {
      mode: 'subscription',
      client_reference_id: attempt.id,
      ...(savedProfile.email ? { customer_email: savedProfile.email } : {}),
      line_items: [{ price: attempt.price_id, quantity: 1 }],
      metadata,
      subscription_data: { metadata, billing_mode: { type: 'flexible' } },
      integration_identifier:
        'podforme_' +
        attempt.id
          .replace(/[^a-f]/g, '')
          .padEnd(8, 'a')
          .slice(0, 8),
      adaptive_pricing: { enabled: false },
      success_url: origin + '/checkout/return?session_id={CHECKOUT_SESSION_ID}',
      cancel_url: origin + '/offer',
    },
    { idempotencyKey: 'podforme-checkout-' + attempt.id },
  );
  db.prepare("UPDATE orders SET stripe_id=?,status='open' WHERE id=? AND status='creating'").run(
    created.id,
    attempt.id,
  );
  return { url: created.url };
}

export async function beginCheckout(s) {
  try {
    return await checkout(s);
  } catch (error) {
    throw error.status ? error : unavailable();
  }
}

function verifySubscription(order, sub) {
  if (
    sub.metadata?.account !== STRIPE_ACCOUNT_ID ||
    sub.metadata?.product !== 'podforme' ||
    sub.metadata.attempt !== order.id ||
    sub.livemode !== live ||
    (order.customer && order.customer !== sub.customer) ||
    (order.subscription && order.subscription !== sub.id) ||
    sub.items.data.length !== 1 ||
    sub.items.data[0].quantity !== 1
  )
    throw Error('The subscription does not match this show.');
  checkPrice(sub.items.data[0].price, order);
}

async function reconcile(order, subscriptionId, email) {
  const sub = await stripe.subscriptions.retrieve(subscriptionId, { expand: ['latest_invoice'] });
  verifySubscription(order, sub);
  const invoice = sub.latest_invoice;
  const paid =
    invoice?.status === 'paid' &&
    invoice.amount_paid > 0 &&
    invoice.currency === 'usd' &&
    invoice.customer === sub.customer;
  const expires = sub.items.data[0].current_period_end * 1000;
  const status =
    sub.status === 'active' && paid && expires > Date.now()
      ? 'active'
      : sub.status === 'canceled'
        ? 'canceled'
        : 'pending';
  const cancelAt = sub.cancel_at ? sub.cancel_at * 1000 : sub.cancel_at_period_end ? expires : null;
  const s = session(order.session_id);
  transaction(() => {
    const latest = orderFor(s.id);
    if (latest?.id !== order.id) throw Error('The order does not match this show.');
    db.prepare(
      `UPDATE orders SET subscription=?,customer=?,email=COALESCE(email,?),status=?,expires=?,cancel_at=?,
      verified=?,paid_invoice=? WHERE id=?`,
    ).run(
      sub.id,
      sub.customer,
      email,
      status,
      expires,
      cancelAt,
      Date.now(),
      paid ? invoice.id : latest.paid_invoice,
      order.id,
    );
    if (status === 'active') {
      if (!latest.paid_invoice) record(s, 'subscription_created', { plan_key: offer.plan_key }, 'server');
      else if (invoice.id !== latest.paid_invoice)
        record(s, 'subscription_renewed', { plan_key: offer.plan_key }, 'server');
      if (invoice.id !== latest.paid_invoice)
        record(s, 'payment_succeeded', { amount: invoice.amount_paid, currency: 'usd' }, 'server');
      db.prepare("UPDATE sessions SET step='activation',updated=? WHERE id=?").run(
        new Date().toISOString(),
        s.id,
      );
    }
    enqueueEpisode(s);
    if (status === 'canceled' && latest.status !== 'canceled')
      record(s, 'subscription_cancelled', {}, 'server');
  });
  processQueue();
}

async function reconcileCheckout(order, checkout) {
  if (order.status === 'failed')
    throw Object.assign(Error('Your payment failed. Please try checking out again.'), { status: 409 });
  if (
    checkout.metadata?.account !== STRIPE_ACCOUNT_ID ||
    checkout.metadata?.product !== 'podforme' ||
    checkout.client_reference_id !== order.id ||
    checkout.metadata?.attempt !== order.id ||
    checkout.id !== order.stripe_id ||
    checkout.mode !== 'subscription' ||
    checkout.status !== 'complete' ||
    checkout.payment_status !== 'paid' ||
    checkout.livemode !== live ||
    checkout.currency !== 'usd' ||
    checkout.amount_subtotal !== order.amount ||
    !checkout.customer_details?.email ||
    !checkout.subscription ||
    !checkout.customer
  )
    throw pending();
  await reconcile(
    { ...order, customer: checkout.customer },
    checkout.subscription,
    checkout.customer_details.email.trim().toLowerCase(),
  );
}

export async function confirmCheckout(s, id) {
  const order = orderFor(s.id);
  if (!configured || !id || id !== order?.stripe_id)
    throw Error('We couldn’t find this checkout. Please sign in with your payment email.');
  if (!activeOrder(s.id)) await reconcileCheckout(order, await stripe.checkout.sessions.retrieve(id));
  if (!activeOrder(s.id)) throw pending();
}

export async function manageBilling(s) {
  const order = activeOrder(s.id);
  if (!configured || !order) throw unavailable();
  const portal = await stripe.billingPortal.sessions.create({
    customer: order.customer,
    return_url: origin + '/today',
  });
  return { url: portal.url };
}

export async function handleWebhook(raw, signature) {
  if (!STRIPE_WEBHOOK_SECRET) throw unavailable();
  const event = Stripe.webhooks.constructEvent(raw, signature, STRIPE_WEBHOOK_SECRET);
  if (!configured) throw unavailable();
  if (event.livemode !== live || (event.account && event.account !== STRIPE_ACCOUNT_ID))
    throw Error('Incorrect payment account or mode.');
  if (db.prepare('SELECT 1 FROM webhook_events WHERE id=?').get(event.id)) return;
  const object = event.data.object;
  if (event.type === 'checkout.session.async_payment_failed') {
    db.prepare("UPDATE orders SET status='failed' WHERE stripe_id=? AND status IN ('open','processing') AND subscription IS NULL").run(object.id);
  } else if (['checkout.session.completed', 'checkout.session.async_payment_succeeded'].includes(event.type)) {
    const order = db.prepare('SELECT * FROM orders WHERE stripe_id=?').get(object.id);
    if (order && object.payment_status === 'paid')
      await reconcileCheckout(order, await stripe.checkout.sessions.retrieve(object.id));
    else if (order && event.type === 'checkout.session.completed')
      db.prepare("UPDATE orders SET status='processing' WHERE id=? AND status='open'").run(order.id);
  } else if (
    [
      'invoice.paid',
      'invoice.payment_failed',
      'customer.subscription.updated',
      'customer.subscription.deleted',
    ].includes(event.type)
  ) {
    const id =
      object.object === 'subscription' ? object.id : object.parent?.subscription_details?.subscription;
    const order = id && db.prepare('SELECT * FROM orders WHERE subscription=?').get(id);
    if (order) await reconcile(order, id, order.email);
  }
  db.prepare('INSERT OR IGNORE INTO webhook_events(id,received) VALUES(?,?)').run(event.id, Date.now());
}

export async function refreshSubscriptions() {
  if (!configured) return;
  const old = db
    .prepare(
      `SELECT * FROM orders WHERE subscription IS NOT NULL AND verified<?
       AND (status='pending' OR (status='active' AND expires<=?))
       ORDER BY verified LIMIT 20`,
    )
    .all(Date.now() - 3600000, Date.now() + 3600000);
  for (const order of old) {
    try {
      await reconcile(order, order.subscription, order.email);
    } catch {
      console.error('PodForMe could not refresh subscription status.');
    }
  }
}
