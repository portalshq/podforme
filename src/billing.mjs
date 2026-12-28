import Stripe from 'stripe';
import { armReferrals } from './referral-events.mjs';
import { stopDraft } from './lifecycle.mjs';
import { randomUUID } from 'node:crypto';
import { db, hash, record, session, transaction, orderFor, activeOrder } from './store.mjs';
import { enqueueEpisode, processQueue, generationAvailable } from './jobs.mjs';

const {
  STRIPE_ACCOUNT_ID,
  STRIPE_SECRET_KEY,
  STRIPE_PRICE_ID,
  STRIPE_ANNUAL_PRICE_ID,
  STRIPE_WEBHOOK_SECRET,
  APP_ORIGIN,
  RESEND_API_KEY,
  RESEND_FROM,
} = process.env;
const stripe = STRIPE_SECRET_KEY
  ? new Stripe(STRIPE_SECRET_KEY, { timeout: 20000, maxNetworkRetries: 1 })
  : null;
const origin = APP_ORIGIN ? new URL(APP_ORIGIN).origin : '';
const annualPrice = 12000;
const monthlyPrice = 1500;
const live = STRIPE_SECRET_KEY?.includes('_live_');

const configured = !!(
  !process.env.VERCEL &&
  generationAvailable &&
  stripe &&
  STRIPE_ACCOUNT_ID &&
  (STRIPE_ANNUAL_PRICE_ID || STRIPE_PRICE_ID) &&
  STRIPE_WEBHOOK_SECRET &&
  RESEND_API_KEY &&
  RESEND_FROM &&
  (origin.startsWith('https://') || (!live && /^http:\/\/(127\.0\.0\.1|localhost)(:\d+)?$/.test(origin)))
);
export const offer = {
  ...(process.env.PODFORME_MOBILE_TEST === '1' ? { mobileTest: true } : {}),
  id: 'ny2027-annual',
  plan_key: 'personal_annual',
  price_cents: annualPrice,
  annual_cents: annualPrice,
  monthly_cents: monthlyPrice,
  monthly_available: !!STRIPE_PRICE_ID,
  currency: 'USD',
  cadence: 'year',
  available: configured && !!STRIPE_ANNUAL_PRICE_ID,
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
    item.recurring?.interval !== (expected.price_id === STRIPE_ANNUAL_PRICE_ID ? 'year' : 'month') ||
    item.recurring.interval_count !== 1
  )
    throw Error('The subscription price could not be verified.');
}

async function checkout(s, billing = 'annual') {
  if (!offer.available || (await activeOrder(s.id))?.price_id === 'gift') throw unavailable();
  if (!['annual', 'monthly'].includes(billing)) throw unavailable();
  const selectedPrice = billing === 'monthly' ? STRIPE_PRICE_ID : STRIPE_ANNUAL_PRICE_ID;
  const amount = billing === 'monthly' ? monthlyPrice : annualPrice;
  if (!selectedPrice) throw unavailable();
  const account = await stripe.accounts.retrieveCurrent();
  if (account.id !== STRIPE_ACCOUNT_ID || (live && !account.charges_enabled)) throw unavailable();
  const prior = await orderFor(s.id);
  if (prior?.subscription) throw Error('Sign in to manage your subscription.');
  if (prior?.price_id !== selectedPrice && prior?.status === 'creating') throw pending();
  if (prior?.stripe_id && ['open', 'processing'].includes(prior.status)) {
    const existing = await stripe.checkout.sessions.retrieve(prior.stripe_id);
    if (existing.status === 'open') {
      if (prior.price_id !== selectedPrice) throw pending();
      return { url: existing.url };
    }
    if (existing.status === 'complete') {
      await reconcileCheckout(prior, existing);
      return { url: origin + '/login' };
    }
  }

  const plan = await stripe.prices.retrieve(selectedPrice);
  checkPrice(plan, { price_id: selectedPrice, amount });
  if (!plan.active || plan.livemode !== live) throw unavailable();
  const attempt = await transaction(async () => {
    const current = await orderFor(s.id);
    if (current?.status === 'creating') return current;
    if (current?.id !== prior?.id) throw pending();
    const id = randomUUID();
    await db.prepare(
      "INSERT INTO orders(id,session_id,price_id,amount,created,status) VALUES(?,?,?,?,?,'creating')",
    ).run(id, s.id, selectedPrice, amount, Date.now());
    return await orderFor(s.id);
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
  await db.prepare("UPDATE orders SET stripe_id=?,status='open' WHERE id=? AND status='creating'").run(
    created.id,
    attempt.id,
  );
  return { url: created.url };
}

export async function beginCheckout(s, billing) {
  try {
    return await checkout(s, billing);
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
  const item = sub.items.data[0].price;
  if (STRIPE_ANNUAL_PRICE_ID && item.id === STRIPE_ANNUAL_PRICE_ID && order.price_id === STRIPE_PRICE_ID) {
    checkPrice(item, { price_id: STRIPE_ANNUAL_PRICE_ID, amount: offer.annual_cents });
  } else checkPrice(item, order);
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
  const s = await session(order.session_id);
  await transaction(async () => {
    const latest = await orderFor(s.id);
    if (latest?.id !== order.id) throw Error('The order does not match this show.');
    await db.prepare(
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
      await stopDraft(s.id);
      const item = sub.items.data[0].price;
      if (item.id !== latest.price_id)
        await db.prepare('UPDATE orders SET price_id=?,amount=? WHERE id=?').run(item.id, item.unit_amount, latest.id);
      if (!latest.paid_invoice) {
        await record(s, 'subscription_created', { plan_key: offer.plan_key }, 'server');
        const { ref } = JSON.parse(s.attribution);
        if (ref && await db.prepare('SELECT 1 FROM referrals WHERE code=?').get(ref))
          await record(s, 'referral_converted', { share_id: hash(ref) }, 'server');
      }
      else if (invoice.id !== latest.paid_invoice)
        await record(s, 'subscription_renewed', { plan_key: offer.plan_key }, 'server');
      if (invoice.id !== latest.paid_invoice)
        await record(s, 'payment_succeeded', { amount: invoice.amount_paid, currency: 'usd' }, 'server');
      await db.prepare("UPDATE sessions SET step='activation',updated=? WHERE id=?").run(
        new Date().toISOString(),
        s.id,
      );
    }
    await enqueueEpisode(s);
    if (status === 'canceled' && latest.status !== 'canceled')
      await record(s, 'subscription_cancelled', {}, 'server');
  });
  await armReferrals();
  await processQueue();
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
  const order = await orderFor(s.id);
  if (!configured || !id || id !== order?.stripe_id)
    throw Error('We couldn’t find this checkout. Please sign in with your payment email.');
  if (!await activeOrder(s.id)) await reconcileCheckout(order, await stripe.checkout.sessions.retrieve(id));
  if (!await activeOrder(s.id)) throw pending();
}

export async function cancellationFor(s, order) {
  if (order === undefined) order = await orderFor(s.id);
  if (!order?.subscription) return null;
  const feedback = await db.prepare('SELECT reason_code,note FROM cancellation_feedback WHERE session_id=?').get(s.id);
  const details = { reasonCode: feedback?.reason_code ?? null, note: feedback?.note ?? null };
  if (order.refund_id && order.refund_amount > 0)
    return { kind: 'refund', amount: order.refund_amount, ...details };
  if (order.status === 'canceled' || order.cancel_at) return { kind: 'canceled', ...details };
  return null;
}

export async function refreshCancellation(s) {
  const order = await orderFor(s.id);
  if (!configured || !order?.subscription) throw unavailable();
  await reconcile(order, order.subscription, order.email);
  const latest = await orderFor(s.id);
  let refund = null;
  if (latest.paid_invoice) {
    const refunds = await stripe.refunds.list({ invoice: latest.paid_invoice, limit: 100 });
    refund = refunds.data.find((item) =>
      ['pending', 'succeeded'].includes(item.status) && item.amount > 0 && item.currency === 'usd');
  }
  await db.prepare('UPDATE orders SET refund_id=?,refund_amount=? WHERE id=?').run(
    refund?.id ?? null,
    refund?.amount ?? null,
    latest.id,
  );
  const confirmation = await cancellationFor(s);
  if (!confirmation) throw Object.assign(Error('Your subscription is still active.'), { status: 409 });
  return confirmation;
}

export async function manageBilling(s, annual = false, cancel = false) {
  const order = await activeOrder(s.id);
  if (!configured || !order?.customer) throw unavailable();
  let flow_data;
  if (annual) {
    if (!STRIPE_ANNUAL_PRICE_ID || order.price_id !== STRIPE_PRICE_ID || order.cancel_at) throw unavailable();
    const [sub, plan] = await Promise.all([
      stripe.subscriptions.retrieve(order.subscription), stripe.prices.retrieve(STRIPE_ANNUAL_PRICE_ID),
    ]);
    verifySubscription(order, sub);
    checkPrice(plan, { price_id: STRIPE_ANNUAL_PRICE_ID, amount: offer.annual_cents });
    if (!plan.active || plan.livemode !== live || sub.items.data[0].price.product !== plan.product) throw unavailable();
    flow_data = {
      type: 'subscription_update_confirm',
      subscription_update_confirm: {
        subscription: sub.id,
        items: [{ id: sub.items.data[0].id, price: plan.id, quantity: 1 }],
      },
    };
  }
  if (cancel) {
    if (order.cancel_at) return { url: origin + '/subscription/confirmation' };
    flow_data = {
      type: 'subscription_cancel',
      subscription_cancel: { subscription: order.subscription },
    };
  }
  const portal = await stripe.billingPortal.sessions.create({
    customer: order.customer,
    ...(flow_data ? { flow_data } : {}),
    return_url: origin + (cancel ? '/subscription/confirmation' : '/today'),
  });
  return { url: portal.url };
}

export async function handleWebhook(raw, signature) {
  if (!STRIPE_WEBHOOK_SECRET) throw unavailable();
  const event = Stripe.webhooks.constructEvent(raw, signature, STRIPE_WEBHOOK_SECRET);
  if (!configured) throw unavailable();
  if (event.livemode !== live || (event.account && event.account !== STRIPE_ACCOUNT_ID))
    throw Error('Incorrect payment account or mode.');
  if (await db.prepare('SELECT 1 FROM webhook_events WHERE id=?').get(event.id)) return;
  const object = event.data.object;
  if (event.type === 'checkout.session.async_payment_failed') {
    await db.prepare("UPDATE orders SET status='failed' WHERE stripe_id=? AND status IN ('open','processing') AND subscription IS NULL").run(object.id);
  } else if (['checkout.session.completed', 'checkout.session.async_payment_succeeded'].includes(event.type)) {
    const order = await db.prepare('SELECT * FROM orders WHERE stripe_id=?').get(object.id);
    if (order && object.payment_status === 'paid')
      await reconcileCheckout(order, await stripe.checkout.sessions.retrieve(object.id));
    else if (order && event.type === 'checkout.session.completed')
      await db.prepare("UPDATE orders SET status='processing' WHERE id=? AND status='open'").run(order.id);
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
    const order = id && await db.prepare('SELECT * FROM orders WHERE subscription=?').get(id);
    if (order) await reconcile(order, id, order.email);
  }
  await db.prepare('INSERT OR IGNORE INTO webhook_events(id,received) VALUES(?,?)').run(event.id, Date.now());
}

export async function refreshSubscriptions() {
  if (!configured) return;
  const old = await db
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
