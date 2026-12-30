export function checkoutPresentation(secretKey, publicKey) {
  const mode = /^(sk|rk)_live_/.test(secretKey || '') ? 'live' : 'test';
  return new RegExp('^pk_' + mode + '_[A-Za-z0-9]+$').test(publicKey || '') ? publicKey : '';
}

export function checkoutReturnOrigin(configuredOrigin, requestHost, live) {
  // Local test checkout must return to the same host that owns the session cookie.
  if (!live && /^(localhost|127\.0\.0\.1)(:\d{1,5})?$/.test(requestHost || ''))
    return 'http://' + requestHost;
  return configuredOrigin;
}

export function checkoutSessionResult(checkout, publishableKey) {
  if (checkout.ui_mode === 'elements' && checkout.client_secret && publishableKey)
    return { clientSecret: checkout.client_secret, publishableKey };
  if (checkout.url) return { url: checkout.url };
  return null;
}
