import { mock } from 'node:test';
import assert from 'node:assert/strict';

let account = { id: 'acct_fixture', charges_enabled: true };
let price = { id: 'price_annual', active: true, livemode: true, currency: 'usd',
  unit_amount: 12000, recurring: { interval: 'year', interval_count: 1 } };
let failure;
mock.module('stripe', { defaultExport: class {
  accounts = { retrieveCurrent: async () => { if (failure) throw failure; return account; } };
  prices = { retrieve: async () => price };
} });
const { checkoutHealth } = await import('../../src/billing.mjs');
assert.deepEqual(await checkoutHealth(), { available: true });
account = { ...account, id: 'acct_other' };
assert.equal((await checkoutHealth()).reason, 'account_mismatch');
account = { id: 'acct_fixture', charges_enabled: false };
assert.equal((await checkoutHealth()).reason, 'charges_disabled');
account.charges_enabled = true;
price = { ...price, unit_amount: 1 };
assert.equal((await checkoutHealth()).reason, 'year_price_mismatch');
failure = Object.assign(Error('Sensitive provider message'), { type: 'StripeAuthenticationError', statusCode: 401 });
assert.deepEqual(await checkoutHealth(), {
  available: false, reason: 'stripe_request_failed', stage: 'account',
  type: 'StripeAuthenticationError', code: undefined, parameter: undefined, httpStatus: 401, requestId: undefined,
});
