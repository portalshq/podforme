import test from 'node:test';
import assert from 'node:assert/strict';
import { checkoutPresentation, checkoutReturnOrigin, checkoutSessionResult } from '../src/checkout-presentation.mjs';

test('only matching publishable keys enable embedded checkout', () => {
  assert.equal(checkoutPresentation('rk_test_secret', 'pk_test_example'), 'pk_test_example');
  assert.equal(checkoutPresentation('sk_live_secret', 'pk_live_example'), 'pk_live_example');
  assert.equal(checkoutPresentation('sk_live_secret', 'pk_test_example'), '');
  assert.equal(checkoutPresentation('sk_test_secret', 'sk_test_secret'), '');
  assert.equal(checkoutPresentation('sk_test_secret', ''), '');
});

test('checkout responses support both Elements and existing hosted sessions', () => {
  assert.deepEqual(checkoutSessionResult({ ui_mode: 'elements', client_secret: 'secret' }, 'pk_test_example'),
    { clientSecret: 'secret', publishableKey: 'pk_test_example' });
  assert.deepEqual(checkoutSessionResult({ ui_mode: 'hosted_page', url: 'https://checkout.stripe.com/example' }, ''),
    { url: 'https://checkout.stripe.com/example' });
  assert.equal(checkoutSessionResult({ ui_mode: 'elements', client_secret: 'secret' }, ''), null);
});

test('only local test checkout returns to the request host', () => {
  const configured = 'https://example.org';
  assert.equal(checkoutReturnOrigin(configured, 'localhost:5173', false), 'http://localhost:5173');
  assert.equal(checkoutReturnOrigin(configured, '127.0.0.1:5173', false), 'http://127.0.0.1:5173');
  assert.equal(checkoutReturnOrigin(configured, 'localhost:5173', true), configured);
  for (const host of ['localhost.evil.example', 'localhost:5173@evil.example', 'example.org'])
    assert.equal(checkoutReturnOrigin(configured, host, false), configured);
});
