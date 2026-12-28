const dollars = new Intl.NumberFormat('en-US', {
  style: 'currency', currency: 'USD', minimumFractionDigits: 0,
});

export function formatMoney(cents) {
  return dollars.format(cents / 100);
}

export function planPrices(offer) {
  const { annual_cents: annual, monthly_cents: monthly } = offer;
  const savings = monthly * 12 - annual;
  const months = savings / monthly;
  return {
    annual, monthly, savings,
    freeMonths: Number.isInteger(months) ? months : null,
    monthlyEquivalent: formatMoney(annual / 12),
    weeklyEquivalent: formatMoney(annual / 52),
  };
}

export function planCards(offer, selected) {
  const prices = planPrices(offer);
  const card = (plan, content) => {
    if (!selected) return '<div class="plan-card">' + content + '</div>';
    const disabled = plan === 'monthly' && !offer.monthly_available;
    return `<button type="button" class="plan-card" data-act="checkout-plan" data-value="${plan}"
      aria-pressed="${selected === plan}" ${disabled ? 'disabled' : ''}>${content}</button>`;
  };
  const savings = prices.savings > 0 ? `<span class="price-saving">Save ${formatMoney(prices.savings)}${prices.freeMonths
    ? ' (' + prices.freeMonths + ' months free)' : ''}</span>` : '';
  return `<div class="plan-grid subscription-plans" role="group" aria-label="Billing frequency">
    ${card('annual', `<strong class="plan-price">${prices.monthlyEquivalent}/mo</strong>
      <span class="body">Billed ${formatMoney(prices.annual)} once per year</span>
      ${savings}<span class="body meta">About ${prices.weeklyEquivalent}/week</span>`)}
    ${card('monthly', `<strong class="plan-price">${formatMoney(prices.monthly)}/mo</strong>
      <span class="body">Billed monthly</span>${selected && !offer.monthly_available ? '<span class="body meta">Unavailable</span>' : ''}`)}
  </div>`;
}

export function planTerms(offer) {
  return 'Cancel anytime · ' + offer.refund_days + '-day refund guarantee';
}
