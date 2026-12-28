// Isolated test process. No live billing or email credentials are used here.
import Stripe from 'stripe';
import { randomUUID } from 'node:crypto';
import { resolve } from 'node:path';

const env = process.env;
if (!env.PODFORME_TEST_INVITE || !env.DATA_DIR || env.DATA_DIR.startsWith('libsql://') || resolve(env.DATA_DIR) === resolve('data') ||
    !env.APP_ORIGIN?.endsWith('.ts.net:8445')) throw Error('Expected a private mobile test configuration.');

Object.assign(env, {
  TURSO_DATABASE_URL: '',
  PODFORME_MOBILE_TEST: '1',
  HOST: '127.0.0.1',
  STRIPE_SECRET_KEY: 'sk_test_mobile',
  STRIPE_ACCOUNT_ID: 'acct_mobile',
  STRIPE_ANNUAL_PRICE_ID: 'price_mobile',
  STRIPE_WEBHOOK_SECRET: randomUUID(),
  RESEND_API_KEY: 'mobile',
  RESEND_FROM: 'test@example.org',
});

const stripe = new Stripe(env.STRIPE_SECRET_KEY);
const price = {
  id: env.STRIPE_ANNUAL_PRICE_ID, active: true, livemode: false,
  unit_amount: 12000, currency: 'usd', recurring: { interval: 'year', interval_count: 1 },
};
const sessions = new Map();
const subscriptions = new Map();
const replace = (resource, name, fn) => { Object.getPrototypeOf(resource)[name] = fn; };
replace(stripe.accounts, 'retrieveCurrent', async () => ({ id: env.STRIPE_ACCOUNT_ID }));
replace(stripe.prices, 'retrieve', async () => price);
replace(stripe.checkout.sessions, 'create', async (input) => {
  const id = 'cs_test_' + randomUUID();
  const customer = 'cus_test_' + randomUUID();
  const subscription = 'sub_test_' + randomUUID();
  const url = input.success_url.replace('{CHECKOUT_SESSION_ID}', id);
  sessions.set(id, {
    ...input, id, url, customer, subscription, livemode: false, status: 'complete',
    payment_status: 'paid', currency: 'usd', amount_subtotal: price.unit_amount,
    customer_details: { email: 'listener-' + input.client_reference_id.slice(0, 8) + '@example.org' },
  });
  subscriptions.set(subscription, {
    id: subscription, metadata: input.subscription_data.metadata, customer, livemode: false,
    status: 'active', items: { data: [{
      price, quantity: 1, current_period_end: Math.floor(Date.now() / 1000) + 30 * 86400,
    }] },
    latest_invoice: { id: 'in_test_' + randomUUID(), customer, amount_paid: 12000, status: 'paid', currency: 'usd' },
  });
  return { id, url };
});
replace(stripe.checkout.sessions, 'retrieve', async id => sessions.get(id));
replace(stripe.subscriptions, 'retrieve', async id => subscriptions.get(id));
replace(stripe.billingPortal.sessions, 'create', async () => ({ url: env.APP_ORIGIN + '/today' }));
await import('../src/server.mjs');
