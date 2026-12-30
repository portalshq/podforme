import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { checkoutReadiness } from '../src/checkout-readiness.mjs';

const production = {
  VERCEL: '1', PODFORME_SCHEDULED: '1', STRIPE_SECRET_KEY: 'sk_live_fixture',
  STRIPE_ACCOUNT_ID: 'acct_fixture', STRIPE_ANNUAL_PRICE_ID: 'price_annual',
  STRIPE_WEBHOOK_SECRET: 'whsec_fixture', RESEND_API_KEY: 'fixture',
  RESEND_FROM: 'hello@example.org', APP_ORIGIN: 'https://example.org',
};

test('production checkout identifies every missing dependency', () => {
  assert.deepEqual(checkoutReadiness(production, true), { available: true, missing: [] });
  for (const [variable, reason] of [
    ['PODFORME_SCHEDULED', 'scheduler'], ['STRIPE_SECRET_KEY', 'stripe_key'],
    ['STRIPE_ACCOUNT_ID', 'stripe_account'], ['STRIPE_ANNUAL_PRICE_ID', 'annual_price'],
    ['STRIPE_WEBHOOK_SECRET', 'webhook'], ['RESEND_API_KEY', 'email'],
    ['RESEND_FROM', 'email'], ['APP_ORIGIN', 'origin'],
  ]) {
    const result = checkoutReadiness({ ...production, [variable]: '' }, true);
    assert.equal(result.available, false, variable);
    assert.ok(result.missing.includes(reason), variable);
  }
  assert.deepEqual(checkoutReadiness(production, false).missing, ['generation']);
  assert.ok(checkoutReadiness({ ...production, STRIPE_SECRET_KEY: 'sk_test_fixture' }, true).missing.includes('scheduler'));
});

test('an unconfigured production checkout returns 503 before contacting Stripe', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'podforme-checkout-guard-'));
  try {
    const script = `
      import assert from 'node:assert/strict';
      globalThis.fetch = () => { throw Error('Unexpected network request'); };
      const { offer, beginCheckout } = await import('./src/billing.mjs');
      assert.equal(offer.available, false);
      await assert.rejects(() => beginCheckout({ id: 'test' }, 'annual'),
        error => error.status === 503 && /temporarily unavailable/.test(error.message));
    `;
    const result = spawnSync(process.execPath, ['--input-type=module', '-e', script], {
      encoding: 'utf8', timeout: 10000,
      env: { ...process.env, ...production, DATA_DIR: dir, TURSO_DATABASE_URL: '',
        STRIPE_WEBHOOK_SECRET: '', OPENAI_API_KEY: '', EDITORIAL_PROVIDER: '' },
    });
    assert.equal(result.status, 0, result.stderr);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('checkout health identifies account, price and authentication failures without exposing secrets', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'podforme-checkout-health-'));
  try {
    const result = spawnSync(process.execPath, ['--experimental-test-module-mocks', 'test/fixtures/checkout-health-worker.mjs'], {
      encoding: 'utf8', timeout: 10000,
      env: { ...process.env, ...production, VERCEL: '', DATA_DIR: dir, TURSO_DATABASE_URL: '',
        OPENAI_API_KEY: 'fixture', EDITORIAL_PROVIDER: '', STRIPE_SECRET_KEY: 'sk_live_fixture',
        STRIPE_ANNUAL_PRICE_ID: 'price_annual', STRIPE_PRICE_ID: '' },
    });
    assert.equal(result.status, 0, result.stderr);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});
