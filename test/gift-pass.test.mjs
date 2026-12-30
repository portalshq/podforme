import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import Stripe from 'stripe';

test('Gift Pass checkout requires a verified payment and grants the purchased term once', async t => {
  const dir = await mkdtemp(join(tmpdir(), 'podforme-pass-'));
  Object.assign(process.env, {
    DATA_DIR: dir, TURSO_DATABASE_URL: '', LIFECYCLE_EMAILS: '1', APP_ORIGIN: 'https://example.org',
    RESEND_API_KEY: 'test', RESEND_FROM: 'hello@example.org', OPENAI_API_KEY: 'test',
    STRIPE_ACCOUNT_ID: 'acct', STRIPE_SECRET_KEY: 'fixture', STRIPE_WEBHOOK_SECRET: 'test',
    STRIPE_ANNUAL_PRICE_ID: 'year',
  });
  const stripe = new Stripe('fixture');
  const { db, session, transaction, activeOrder } = await import('../src/store.mjs');
  const { beginGiftPass, handleWebhook, offer } = await import('../src/billing.mjs');
  const { redeemGift, deliverDue } = await import('../src/lifecycle.mjs');
  t.after(async () => { await db.close(); await rm(dir, { recursive: true, force: true }); });
  const messages = [];
  t.mock.method(globalThis, 'fetch', async (url, options) => {
    assert.equal(url, 'https://api.resend.com/emails');
    messages.push(JSON.parse(options.body));
    return new Response('{}');
  });
  let checkout;
  t.mock.method(Object.getPrototypeOf(stripe.accounts), 'retrieveCurrent', async () => ({ id: 'acct' }));
  t.mock.method(Object.getPrototypeOf(stripe.checkout.sessions), 'create', async input => {
    assert.deepEqual(input.managed_payments, { enabled: false });
    assert.deepEqual(input.adaptive_pricing, { enabled: false });
    const amount = input.line_items[0].price_data.unit_amount;
    checkout = { ...input, id: 'cs_' + input.client_reference_id, status: 'complete', livemode: false,
      currency: 'usd', amount_total: amount, amount_subtotal: amount, url: 'https://checkout.example.org/' };
    return checkout;
  });
  t.mock.method(Object.getPrototypeOf(stripe.checkout.sessions), 'retrieve', async () => checkout);
  const webhook = async (type, status) => {
    checkout.payment_status = status;
    const payload = JSON.stringify({ id: checkout.id + type, type, livemode: false, data: { object: checkout } });
    const signature = Stripe.webhooks.generateTestHeaderString({ payload, secret: 'test' });
    await handleWebhook(Buffer.from(payload), signature);
  };
  await assert.rejects(() => beginGiftPass(1, 'friend@example.org'));
  assert.deepEqual(offer.passes, [{ months: 3, cents: 4500 }, { months: 12, cents: 12000 }]);
  for (const { months, cents } of offer.passes) {
    const email = 'friend' + months + '@example.org';
    await beginGiftPass(months, email);
    assert.equal(checkout.mode, 'payment');
    assert.equal(checkout.amount_total, cents);
    await webhook('checkout.session.completed', 'unpaid');
    assert.equal((await db.prepare('SELECT status FROM gift_passes WHERE checkout_id=?').get(checkout.id)).status, 'open');
    checkout.amount_total--;
    await assert.rejects(() => webhook('checkout.session.async_payment_succeeded', 'paid'));
    checkout.amount_total++;
    await webhook('checkout.session.async_payment_succeeded', 'paid');
    await webhook('checkout.session.async_payment_succeeded', 'paid');
    const jobs = await db.prepare("SELECT * FROM mail_queue WHERE kind='pass' AND status='pending'").all();
    assert.equal(jobs.length, 1);
    await deliverDue();
    assert.deepEqual(messages.at(-1).to, [email]);
    const guest = await session(jobs[0].session_id);
    await transaction(() => redeemGift(guest));
    await assert.rejects(() => transaction(() => redeemGift(guest)));
    const order = await activeOrder(guest.id);
    assert.equal(order.price_id, 'gift');
    assert.ok(Math.abs((order.expires - Date.now()) / 86400000 - months * 30.5) <= 2);
  }
});
