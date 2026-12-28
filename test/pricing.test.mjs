import test from 'node:test';
import assert from 'node:assert/strict';
import { planCards, planPrices, planTerms } from '../public/pricing.js';
import { annualPrice, monthlyPrice, refundDays } from '../src/catalog.mjs';

test('pricing and checkout display the same amounts and derive the savings from the offer', () => {
  const offer = { annual_cents: annualPrice, monthly_cents: monthlyPrice, refund_days: refundDays, monthly_available: true };
  const publicCards = planCards(offer);
  const checkout = planCards(offer, 'annual');
  for (const label of ['$10/mo', 'Billed $120 once per year', 'Save $60 (4 months free)', '$15/mo', 'About $2.31/week']) {
    assert.ok(publicCards.includes(label));
    assert.ok(checkout.includes(label));
  }
  assert.equal(planTerms(offer), 'Cancel anytime · 14-day refund guarantee');
  assert.match(checkout, /data-value="annual"\s+aria-pressed="true"/);
  assert.equal(planPrices({ ...offer, annual_cents: 13500 }).freeMonths, 3);
  assert.doesNotMatch(planCards({ ...offer, annual_cents: 12500 }), /months free/);
  assert.doesNotMatch(planCards({ ...offer, annual_cents: 18000 }), /Save/);
});
