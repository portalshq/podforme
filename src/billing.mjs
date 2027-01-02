import { monthlyPrice, annualPrice, giftPasses, refundDays } from './catalog.mjs';
import { isValidEmail } from './editorial.mjs';

import { activateReferral, invitation } from './advocacy.mjs';
import Stripe from 'stripe';
import { stopDraft, queuePass } from './lifecycle.mjs';
import { randomUUID, randomInt } from 'node:crypto';
import { db, hash, record, session, transaction, orderFor, activeOrder } from './store.mjs';
import { enqueueEpisode, processQueue, generationAvailable } from './jobs.mjs';
import { checkoutReadiness } from './checkout-readiness.mjs';
import { checkoutPresentation, checkoutReturnOrigin, checkoutSessionResult } from './checkout-presentation.mjs';

const {
  STRIPE_ACCOUNT_ID,
  STRIPE_SECRET_KEY,
  STRIPE_PUBLISHABLE_KEY,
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
const live = STRIPE_SECRET_KEY?.includes('_live_');
const publishableKey = checkoutPresentation(STRIPE_SECRET_KEY, STRIPE_PUBLISHABLE_KEY);

function checkoutResult(checkout) {
  const result = checkoutSessionResult(checkout, publishableKey);
  if (!result) throw unavailable();
  return result;
}

const readiness = checkoutReadiness(process.env, generationAvailable);
// Existing monthly subscribers must retain access to billing management.
const configured = readiness.available ||
  (!!STRIPE_PRICE_ID && readiness.missing.length === 1 && readiness.missing[0] === 'annual_price');
export const offer = {
  ...(process.env.PODFORME_MOBILE_TEST === '1' ? { mobileTest: true } : {}),
  id: 'ny2027-annual',
  plan_key: 'personal_annual',
  price_cents: annualPrice,
  annual_cents: annualPrice,
  monthly_cents: monthlyPrice,
  monthly_available: !!STRIPE_PRICE_ID,
  passes: giftPasses,
  refund_days: refundDays,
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
    item.recurring?.interval !== (expected.interval || (expected.price_id === STRIPE_ANNUAL_PRICE_ID ? 'year' : 'month')) ||
    item.recurring.interval_count !== 1
  )
    throw Error('The subscription price could not be verified.');
}

function checkoutFailureDetails(error, stage) {
  const safeCode = value => typeof value === 'string' && /^[a-zA-Z0-9_.-]{1,100}$/.test(value) ? value : undefined;
  return {
    stage,
    type: safeCode(error?.type || error?.name),
    code: safeCode(error?.code),
    parameter: safeCode(error?.param),
    httpStatus: Number.isInteger(error?.statusCode) ? error.statusCode : undefined,
    requestId: safeCode(error?.requestId),
  };
}

// Read-only verification. Configuration presence alone cannot validate a
// Stripe account, its live prices, or its ability to accept charges.
export async function checkoutHealth() {
  if (!offer.available) return { available: false, reason: 'configuration', missing: readiness.missing };
  let stage = 'account';
  try {
    const account = await stripe.accounts.retrieveCurrent();
    if (account.id !== STRIPE_ACCOUNT_ID) return { available: false, reason: 'account_mismatch' };
    if (live && !account.charges_enabled) return { available: false, reason: 'charges_disabled' };
    for (const [priceId, amount, interval] of [
      [STRIPE_ANNUAL_PRICE_ID, annualPrice, 'year'],
      ...(STRIPE_PRICE_ID ? [[STRIPE_PRICE_ID, monthlyPrice, 'month']] : []),
    ]) {
      stage = interval + '_price';
      const price = await stripe.prices.retrieve(priceId);
      try {
        checkPrice(price, { price_id: priceId, amount, interval });
      } catch {
        return { available: false, reason: stage + '_mismatch' };
      }
      if (!price.active || price.livemode !== live) return { available: false, reason: stage + '_inactive_or_wrong_mode' };
    }
    return { available: true };
  } catch (error) {
    return { available: false, reason: 'stripe_request_failed', ...checkoutFailureDetails(error, stage) };
  }
}

export async function beginGiftPass(months, email) {
  const pass = giftPasses.find(item => item.months === months);
  if (!pass || typeof email !== 'string' || !isValidEmail(email.trim())) throw Error('Select a pass and enter a valid recipient email.');
  if (!configured || !origin.startsWith('https://')) throw unavailable();
  const account = await stripe.accounts.retrieveCurrent();
  if (account.id !== STRIPE_ACCOUNT_ID || (live && !account.charges_enabled)) throw unavailable();
  const id = randomUUID();
  const metadata = { product: 'podforme_gift_pass', attempt: id, account: STRIPE_ACCOUNT_ID };
  await db.prepare("INSERT INTO gift_passes(id,email,months,amount,status) VALUES(?,?,?,?,'creating')")
    .run(id, email.trim().toLowerCase(), months, pass.cents);
  const checkout = await stripe.checkout.sessions.create({
    mode: 'payment', client_reference_id: id, metadata,
    integration_identifier: 'giftpass_' + Array.from({ length: 8 }, () => String.fromCharCode(97 + randomInt(26))).join(''),
    managed_payments: { enabled: false },
    adaptive_pricing: { enabled: false },
    line_items: [{ quantity: 1, price_data: { currency: 'usd', unit_amount: pass.cents,
      product_data: { name: 'PodForMe ' + months + '-month Gift Pass' } } }],
    success_url: origin + '/pricing?gift=complete', cancel_url: origin + '/pricing',
  }, { idempotencyKey: 'podforme-pass-' + id });
  await db.prepare("UPDATE gift_passes SET checkout_id=?,status='open' WHERE id=? AND status='creating'").run(checkout.id, id);
  return { url: checkout.url };
}

async function fulfillGiftPass(checkout) {
  const pass = await db.prepare('SELECT * FROM gift_passes WHERE id=?').get(checkout.client_reference_id);
  if (!pass || checkout.id !== pass.checkout_id || checkout.metadata?.attempt !== pass.id ||
      checkout.metadata?.account !== STRIPE_ACCOUNT_ID || checkout.metadata?.product !== 'podforme_gift_pass' ||
      checkout.mode !== 'payment' || checkout.status !== 'complete' || checkout.payment_status !== 'paid' ||
      checkout.livemode !== live || checkout.currency !== 'usd' || checkout.amount_total !== pass.amount ||
      checkout.amount_subtotal !== pass.amount) throw Error('Gift Pass payment could not be verified.');
  await transaction(async () => {
    const changed = await db.prepare("UPDATE gift_passes SET status='paid' WHERE id=? AND status='open'").run(pass.id);
    if (!changed.changes) return;
    await queuePass(pass);
  });
}

async function lockedPrices(id) {
  return await db.prepare('SELECT * FROM founding_advocates WHERE owner=?').get(id);
}

export async function offerFor(id) {
  const lock = await lockedPrices(id);
  if (!lock) return offer;
  return { ...offer, annual_cents: lock.annual_amount, price_cents: lock.annual_amount,
    monthly_cents: lock.monthly_amount, monthly_available: !!lock.monthly_price };
}

async function checkout(s, billing = 'annual', reactivate = false, giftConversion = false, requestHost, diagnostic = {}) {
  diagnostic.stage = 'configuration';
  const returnOrigin = checkoutReturnOrigin(origin, requestHost, live);
  if (!offer.available || ((await activeOrder(s.id))?.price_id === 'gift' && !giftConversion)) throw unavailable();
  if (!['annual', 'monthly'].includes(billing)) throw unavailable();
  const lock = await lockedPrices(s.id);
  const selectedPrice = billing === 'monthly'
    ? (lock ? lock.monthly_price : STRIPE_PRICE_ID)
    : (lock ? lock.annual_price : STRIPE_ANNUAL_PRICE_ID);
  const amount = billing === 'monthly' ? lock?.monthly_amount ?? monthlyPrice : lock?.annual_amount ?? annualPrice;
  if (!selectedPrice) throw unavailable();
  diagnostic.stage = 'account';
  const account = await stripe.accounts.retrieveCurrent();
  if (account.id !== STRIPE_ACCOUNT_ID || (live && !account.charges_enabled)) throw unavailable();
  const prior = await orderFor(s.id);
  if (prior?.subscription && !(reactivate && lock && prior.status === 'canceled')) throw Error('Sign in to manage your subscription.');
  if (prior?.price_id !== selectedPrice && prior?.status === 'creating') throw pending();
  if (prior?.stripe_id && ['open', 'processing'].includes(prior.status)) {
    const existing = await stripe.checkout.sessions.retrieve(prior.stripe_id);
    if (existing.status === 'open') {
      if (prior.price_id === selectedPrice && existing.ui_mode !== 'elements' && existing.url)
        return checkoutResult(existing);
      // A buyer returning from Checkout may switch plans. Expire the old payment URL first.
      await expireOpenCheckout(prior, existing);
    }
    if (existing.status === 'complete') {
      await reconcileCheckout(prior, existing);
      return { url: origin + '/login' };
    }
  }

  diagnostic.stage = 'price';
  const plan = await stripe.prices.retrieve(selectedPrice);
  checkPrice(plan, { price_id: selectedPrice, amount, interval: billing === 'monthly' ? 'month' : 'year' });
  if (!plan.active || plan.livemode !== live) throw unavailable();
  const attempt = await transaction(async () => {
    // A buyer may have reopened the questionnaire while Stripe checked the price.
    const latest = await session(s.id);
    if (!latest || (s.rev !== undefined && latest.rev !== s.rev) ||
        (!reactivate && !giftConversion && latest.step !== 'checkout')) throw pending();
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
  const giftEmail = giftConversion ? (await db.prepare(
    'SELECT email FROM referral_claims WHERE recipient=? UNION ALL SELECT email FROM gift_passes WHERE recipient=?'
  ).get(s.id, s.id))?.email : null;
  const verifiedEmail = reactivate ? (await db.prepare(`SELECT email FROM orders WHERE session_id=?
    AND subscription IS NOT NULL AND email IS NOT NULL ORDER BY created DESC LIMIT 1`).get(s.id))?.email : null;
  const metadata = { product: 'podforme', attempt: attempt.id, account: STRIPE_ACCOUNT_ID };
  diagnostic.stage = 'create_session';
  const created = await stripe.checkout.sessions.create(
    {
      // Stripe Checkout surfaces eligible wallets and Link using the account's dynamic payment methods.
      mode: 'subscription',
      client_reference_id: attempt.id,
      ...((verifiedEmail || giftEmail || savedProfile.email) ? { customer_email: verifiedEmail || giftEmail || savedProfile.email } : {}),
      line_items: [{ price: attempt.price_id, quantity: 1 }],
      metadata,
      subscription_data: { metadata, billing_mode: { type: 'flexible' } },
      integration_identifier:
        'podforme_' +
        attempt.id
          .replace(/[^a-f]/g, '')
          .padEnd(8, 'a')
          .slice(0, 8),
      managed_payments: { enabled: false },
      adaptive_pricing: { enabled: false },
      ui_mode: 'hosted_page',
      success_url: returnOrigin + '/checkout/return?session_id={CHECKOUT_SESSION_ID}',
      cancel_url: returnOrigin + '/offer',
    },
    { idempotencyKey: 'podforme-checkout-' + attempt.id },
  );
  await db.prepare("UPDATE orders SET stripe_id=?,status='open' WHERE id=? AND status='creating'").run(
    created.id,
    attempt.id,
  );
  diagnostic.stage = 'session_response';
  return checkoutResult(created);
}

export async function beginCheckout(s, billing, reactivate = false, giftConversion = false, requestHost) {
  const diagnostic = {};
  try {
    return await checkout(s, billing, reactivate, giftConversion, requestHost, diagnostic);
  } catch (error) {
    console.error(JSON.stringify({ event: 'checkout.failed', ...checkoutFailureDetails(error, diagnostic.stage) }));
    throw error.status ? error : unavailable();
  }
}

export async function expireOpenCheckout(order, checkout) {
  if (!stripe || !order.stripe_id) throw pending();
  checkout ??= await stripe.checkout.sessions.retrieve(order.stripe_id);
  if (checkout.status === 'open') await stripe.checkout.sessions.expire(order.stripe_id);
  else if (checkout.status !== 'expired') throw pending();
  await db.prepare("UPDATE orders SET status='expired' WHERE id=? AND status='open' AND subscription IS NULL")
    .run(order.id);
}

function verifySubscription(order, sub, lock = null) {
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
  // Price changes are verified against the recorded order or the permitted annual upgrade.
  const annualId = lock?.annual_price || STRIPE_ANNUAL_PRICE_ID;
  const monthlyId = lock?.monthly_price || STRIPE_PRICE_ID;
  if (item.id === annualId && order.price_id === monthlyId) {
    checkPrice(item, { price_id: annualId, amount: lock?.annual_amount ?? offer.annual_cents, interval: 'year' });
  } else if (item.id === order.price_id) {
    const annual = item.recurring?.interval === 'year';
    checkPrice(item, { price_id: order.price_id, amount: order.amount, interval: annual ? 'year' : 'month' });
  } else throw Error('The subscription price does not match this show.');
}

async function reconcile(order, subscriptionId, email) {
  const sub = await stripe.subscriptions.retrieve(subscriptionId, { expand: ['latest_invoice', 'default_payment_method'] });
  verifySubscription(order, sub, await lockedPrices(order.session_id));
  const invoice = sub.latest_invoice;
  const paid =
    invoice?.status === 'paid' &&
    (invoice.amount_paid > 0 || (invoice.amount_due === 0 && invoice.total > 0 && invoice.starting_balance < 0)) &&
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
  const guarantee = (cancelAt || status === 'canceled') && qualifiesForRefund(order, sub);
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
    if (status === 'active' && !guarantee) {
      await stopDraft(s.id);
      const payment = sub.default_payment_method;
      const fingerprint = payment?.customer === sub.customer ? payment.card?.fingerprint : null;
      await activateReferral(s.id, fingerprint);
      const item = sub.items.data[0].price;
      if (item.id !== latest.price_id)
        await db.prepare('UPDATE orders SET price_id=?,amount=? WHERE id=?').run(item.id, item.unit_amount, latest.id);
      if (!latest.paid_invoice) {
        await record(s, 'subscription_created', { plan_key: item.recurring.interval === 'month' ? 'personal_monthly' : offer.plan_key }, 'server');
        const { ref } = JSON.parse(s.attribution);
        if (ref && await invitation(ref))
          await record(s, 'referral_converted', { share_id: hash(ref) }, 'server');
      }
      else if (invoice.id !== latest.paid_invoice)
        await record(s, 'subscription_renewed', { plan_key: offer.plan_key }, 'server');
      if (invoice.id !== latest.paid_invoice) {
        await db.prepare('INSERT OR IGNORE INTO launch_payments(invoice,order_id,collected,annual,received) VALUES(?,?,?,?,?)')
          .run(invoice.id, order.id, invoice.amount_paid, Number(item.recurring.interval === 'year'), Date.now());
        await record(s, 'payment_succeeded', { amount: invoice.amount_paid, currency: 'usd' }, 'server');
      }
      await db.prepare("UPDATE sessions SET step='activation',updated=? WHERE id=?").run(
        new Date().toISOString(),
        s.id,
      );
    }
    if (!guarantee) await enqueueEpisode(s);
    if (status === 'canceled' && latest.status !== 'canceled')
      await record(s, 'subscription_cancelled', {}, 'server');
  });
  if (guarantee) await refundFirstPayment(order, sub);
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
    !['paid', 'no_payment_required'].includes(checkout.payment_status) ||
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
  if (!(await activeOrder(s.id))?.subscription) await reconcileCheckout(order, await stripe.checkout.sessions.retrieve(id));
  if (!(await activeOrder(s.id))?.subscription) throw pending();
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

async function invoicePaymentReferences(invoice) {
  const references = [];
  const payments = stripe.invoicePayments.list({ invoice, status: 'paid', limit: 100 });
  for await (const { payment, amount_paid } of payments) {
    const type = payment.type;
    if (type !== 'payment_intent' && type !== 'charge') continue;
    const id = payment[type];
    if (!id) throw Error('Missing payment reference.');
    references.push({ reference: { [type]: typeof id === 'string' ? id : id.id }, amount_paid });
  }
  return references;
}

async function invoiceRefunds(invoice, payments = null) {
  const refunds = new Map();
  for (const { reference } of payments ?? await invoicePaymentReferences(invoice)) {
    const matches = stripe.refunds.list({ ...reference, limit: 100 });
    for await (const refund of matches) {
      if (refund.currency === 'usd' && refund.amount > 0 && ['pending', 'succeeded'].includes(refund.status))
        refunds.set(refund.id, refund);
    }
  }
  return [...refunds.values()];
}

// Only a verified customer cancellation of the original paid invoice qualifies.
// Stripe records the request time even for a cancellation scheduled for period end.
function qualifiesForRefund(order, sub) {
  const invoice = sub.latest_invoice;
  const paidAt = invoice?.status_transitions?.paid_at;
  const requested = sub.canceled_at;
  const reason = sub.cancellation_details?.reason;
  const requestedByCustomer = reason === 'cancellation_requested' || (!reason && sub.cancel_at_period_end);
  return requestedByCustomer && paidAt && requested >= paidAt && requested - paidAt <= refundDays * 86400 &&
    invoice.billing_reason === 'subscription_create' && invoice.status === 'paid' &&
    invoice.currency === 'usd' && invoice.customer === sub.customer &&
    invoice.parent?.subscription_details?.subscription === sub.id &&
    invoice.amount_paid > 0 && invoice.amount_paid === order.amount;
}

async function refundFirstPayment(order, sub) {
  const invoice = sub.latest_invoice;
  const payments = await invoicePaymentReferences(invoice.id);
  if (payments.length !== 1 || payments[0].amount_paid !== invoice.amount_paid)
    throw Error('The original payment needs manual review.');
  const existing = await invoiceRefunds(invoice.id, payments);
  const refunded = existing.reduce((total, item) => total + item.amount, 0);
  const remaining = invoice.amount_paid - refunded;
  if (remaining < 0) throw Error('The refund amount needs manual review.');
  let refund = existing[0];
  if (remaining) {
    refund = await stripe.refunds.create({
      ...payments[0].reference, amount: remaining, reason: 'requested_by_customer',
      metadata: { product: 'podforme', attempt: order.id, invoice: invoice.id },
    }, { idempotencyKey: 'podforme-guarantee-' + invoice.id + '-' + refunded });
    if (!['pending', 'succeeded'].includes(refund.status) || refund.amount !== remaining)
      throw Error('Stripe has not accepted the refund.');
  }
  if (sub.status !== 'canceled') {
    await stripe.subscriptions.cancel(sub.id, { prorate: false, invoice_now: false });
  }
  await transaction(async () => {
    await db.prepare("UPDATE orders SET status='canceled',cancel_at=NULL,refund_id=?,refund_amount=? WHERE id=?")
      .run(refund.id, invoice.amount_paid, order.id);
    await db.prepare('UPDATE launch_payments SET refunded=? WHERE invoice=?')
      .run(invoice.amount_paid, invoice.id);
    await enqueueEpisode(await session(order.session_id));
  });
}

export async function refreshCancellation(s) {
  const order = await orderFor(s.id);
  if (!configured || !order?.subscription) throw unavailable();
  await reconcile(order, order.subscription, order.email);
  const latest = await orderFor(s.id);
  const refunds = latest.paid_invoice ? await invoiceRefunds(latest.paid_invoice) : [];
  await db.prepare('UPDATE orders SET refund_id=?,refund_amount=? WHERE id=?').run(
    refunds[0]?.id ?? null,
    refunds.reduce((sum, refund) => sum + refund.amount, 0) || null,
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
    const lock = await lockedPrices(s.id);
    const monthlyId = lock?.monthly_price || STRIPE_PRICE_ID;
    const annualId = lock?.annual_price || STRIPE_ANNUAL_PRICE_ID;
    if (!annualId || order.price_id !== monthlyId || order.cancel_at) throw unavailable();
    const [sub, plan] = await Promise.all([
      stripe.subscriptions.retrieve(order.subscription), stripe.prices.retrieve(annualId),
    ]);
    verifySubscription(order, sub, lock);
    checkPrice(plan, { price_id: annualId, amount: lock?.annual_amount ?? offer.annual_cents, interval: 'year' });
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
      after_completion: { type: 'redirect', redirect: { return_url: origin + '/subscription/confirmation' } },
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
  if (object.metadata?.product === 'podforme_gift_pass' && event.type.startsWith('checkout.session.')) {
    if (event.type === 'checkout.session.async_payment_failed' || event.type === 'checkout.session.expired')
      await db.prepare("UPDATE gift_passes SET status='failed' WHERE checkout_id=? AND status='open'").run(object.id);
    else if (['checkout.session.completed', 'checkout.session.async_payment_succeeded'].includes(event.type) &&
        object.payment_status === 'paid') await fulfillGiftPass(await stripe.checkout.sessions.retrieve(object.id));
  } else if (event.type === 'checkout.session.async_payment_failed') {
    await db.prepare("UPDATE orders SET status='failed' WHERE stripe_id=? AND status IN ('open','processing') AND subscription IS NULL").run(object.id);
  } else if (['checkout.session.completed', 'checkout.session.async_payment_succeeded'].includes(event.type)) {
    const order = await db.prepare('SELECT * FROM orders WHERE stripe_id=?').get(object.id);
    if (order && ['paid', 'no_payment_required'].includes(object.payment_status))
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
    if (order && (await orderFor(order.session_id))?.id === order.id) await reconcile(order, id, order.email);
  }
  await db.prepare('INSERT OR IGNORE INTO webhook_events(id,received) VALUES(?,?)').run(event.id, Date.now());
}

export async function reconcileLaunch() {
  if (!configured) return;
  let failed = false;
  const attempts = await db.prepare(`SELECT * FROM orders WHERE status IN ('open','processing')
    AND stripe_id IS NOT NULL ORDER BY created LIMIT 20`).all();
  for (const attempt of attempts) {
    try {
      const checkout = await stripe.checkout.sessions.retrieve(attempt.stripe_id);
      if (checkout.status === 'complete' && checkout.payment_status === 'paid')
        await reconcileCheckout(attempt, checkout);
      else if (checkout.status === 'expired')
        await db.prepare("UPDATE orders SET status='expired' WHERE id=? AND status='open'").run(attempt.id);
    } catch {
      failed = true;
    }
  }
  const payments = await db.prepare(`SELECT p.invoice,p.collected,o.id,o.cancel_at,o.status,o.refund_id,o.subscription
    FROM launch_payments p JOIN orders o ON o.id=p.order_id
    WHERE p.collected>0 AND p.received>?`).all(Date.now() - 30 * 86400000);
  for (const { invoice, collected, id, cancel_at, status, refund_id, subscription } of payments) {
    try {
      // Recover a cancellation if the webhook was interrupted before Stripe accepted the refund.
      if (subscription && !refund_id && (cancel_at || status === 'canceled')) {
        const order = await db.prepare('SELECT * FROM orders WHERE id=? AND paid_invoice=?').get(id, invoice);
        if (order) {
          const sub = await stripe.subscriptions.retrieve(subscription, { expand: ['latest_invoice'] });
          verifySubscription(order, sub, await lockedPrices(order.session_id));
          if ((sub.cancel_at_period_end || sub.status === 'canceled') && qualifiesForRefund(order, sub))
            await refundFirstPayment(order, sub);
        }
      }
      const refunds = await invoiceRefunds(invoice);
      const amount = refunds.reduce((sum, refund) => sum + refund.amount, 0);
      await db.prepare('UPDATE launch_payments SET refunded=? WHERE invoice=?').run(Math.min(amount, collected), invoice);
    } catch {
      failed = true;
    }
  }
  if (failed) throw Error('Some launch payments need another reconciliation.');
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
