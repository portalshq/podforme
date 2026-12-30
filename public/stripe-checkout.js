let stripeScript;

function loadStripe() {
  if (window.Stripe) return Promise.resolve(window.Stripe);
  if (!stripeScript) {
    stripeScript = new Promise((resolve, reject) => {
      const script = document.createElement('script');
      script.src = 'https://js.stripe.com/endive/stripe.js';
      script.onload = () => window.Stripe ? resolve(window.Stripe) : reject(Error('Payment form could not load.'));
      script.onerror = () => reject(Error('Payment form could not load.'));
      document.head.append(script);
    }).catch(error => {
      stripeScript = undefined;
      throw error;
    });
  }
  return stripeScript;
}

export async function mountStripeCheckout({ container, button, clientSecret, publishableKey, onError }) {
  const Stripe = await loadStripe();
  if (!container.isConnected) return () => {};
  const checkout = Stripe(publishableKey).initCheckoutElementsSdk({
    clientSecret,
    elementsOptions: { appearance: { theme: 'night' } },
  });
  const loaded = await checkout.loadActions();
  if (loaded.type !== 'success') throw Error(loaded.error?.message || 'Payment form could not load.');
  if (!container.isConnected) return () => {};
  const { actions } = loaded;
  container.innerHTML = `<div class="wallet-section">
    <div data-express-checkout></div>
    <p class="body meta wallet-divider" hidden>Or pay by card</p>
  </div>
  <div data-payment-element></div>
  <p class="body meta" data-payment-total></p>
  <p class="body" role="alert" data-payment-error></p>`;
  const walletSection = container.querySelector('.wallet-section');
  const divider = container.querySelector('.wallet-divider');
  const error = container.querySelector('[data-payment-error]');
  const total = container.querySelector('[data-payment-total]');
  const update = session => {
    button.disabled = !session.canConfirm;
    total.textContent = 'Total due today · ' + session.total.total.amount;
  };
  update(actions.getSession());
  checkout.on('change', update);
  let confirming = false;
  async function confirm(event) {
    if (confirming) return;
    confirming = true;
    button.disabled = true;
    error.textContent = '';
    try {
      const result = await actions.confirm(event ? { expressCheckoutConfirmEvent: event } : {});
      if (result.type === 'error') throw Error(result.error.message);
    } catch (problem) {
      error.textContent = problem.message || 'Payment could not be completed. Please try again.';
      onError?.(error.textContent);
    } finally {
      confirming = false;
      if (container.isConnected) button.disabled = !actions.getSession().canConfirm;
    }
  }
  const express = checkout.createExpressCheckoutElement({
    paymentMethodOrder: ['apple_pay', 'google_pay', 'link'],
    paymentMethods: { applePay: 'auto', googlePay: 'auto', link: 'auto' },
    layout: { overflow: 'never' },
  });
  const payment = checkout.createPaymentElement({ layout: 'tabs' });
  express.on('ready', ({ availablePaymentMethods }) => {
    const available = !!availablePaymentMethods && Object.values(availablePaymentMethods).some(Boolean);
    walletSection.hidden = !available;
    divider.hidden = !available;
  });
  express.on('confirm', event => { void confirm(event); });
  express.mount(container.querySelector('[data-express-checkout]'));
  payment.mount(container.querySelector('[data-payment-element]'));
  const click = event => { event.preventDefault(); event.stopPropagation(); void confirm(); };
  button.addEventListener('click', click);
  return () => {
    button.removeEventListener('click', click);
    express.destroy();
    payment.destroy();
  };
}
