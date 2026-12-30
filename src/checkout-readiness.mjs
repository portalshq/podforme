export function checkoutReadiness(env, generationAvailable) {
  const live = /^(rk|sk)_live_/.test(env.STRIPE_SECRET_KEY || '');
  const origin = env.APP_ORIGIN || '';
  const checks = {
    scheduler: !env.VERCEL || (env.PODFORME_SCHEDULED === '1' && live),
    generation: !!generationAvailable,
    stripe_key: !!env.STRIPE_SECRET_KEY,
    stripe_account: !!env.STRIPE_ACCOUNT_ID,
    annual_price: !!env.STRIPE_ANNUAL_PRICE_ID,
    webhook: !!env.STRIPE_WEBHOOK_SECRET,
    email: !!(env.RESEND_API_KEY && env.RESEND_FROM),
    origin: origin.startsWith('https://') || (!live && /^http:\/\/(127\.0\.0\.1|localhost)(:\d+)?$/.test(origin)),
  };
  return { available: Object.values(checks).every(Boolean), missing: Object.keys(checks).filter(key => !checks[key]) };
}
