import { randomUUID } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import Stripe from 'stripe';
import { DeleteObjectCommand, S3Client } from '@aws-sdk/client-s3';
import {
  AudioFile, S3AudioStorage, createAudioProviderRegistryFromEnv, createGoogleCloudTokenProvider,
} from '@portalshq/capability-audio';

const env = process.env;
const origin = 'https://podforme.com';
const accountId = 'acct_1Ur5aPPGmsvjoFBC';
const events = [
  'checkout.session.completed', 'checkout.session.async_payment_succeeded',
  'checkout.session.async_payment_failed', 'invoice.paid', 'invoice.payment_failed',
  'customer.subscription.updated', 'customer.subscription.deleted',
];

async function check(name, run) {
  try {
    await run();
    console.log('OK', name);
  } catch (error) {
    process.exitCode = 1;
    console.error('CHECK', name, error.code || error.name);
  }
}

function requireConfig(condition, code) {
  if (!condition) throw Object.assign(Error(), { code });
}

await check('Production origin', () => {
  requireConfig(env.APP_ORIGIN === origin && env.PODFORME_MOBILE_TEST !== '1', 'ExpectedPodForMeOrigin');
});

await check('Stripe live subscription', async () => {
  requireConfig(env.STRIPE_ACCOUNT_ID === accountId, 'ExpectedPodForMeLiveAccount');
  requireConfig(/^(rk|sk)_live_/.test(env.STRIPE_SECRET_KEY || ''), 'MissingLiveKey');
  requireConfig(env.STRIPE_PRICE_ID, 'MissingPrice');
  const stripe = new Stripe(env.STRIPE_SECRET_KEY, { timeout: 15000, maxNetworkRetries: 1 });
  const account = await stripe.accounts.retrieveCurrent();
  requireConfig(account.id === accountId && account.charges_enabled, 'AccountNotReady');
  const price = await stripe.prices.retrieve(env.STRIPE_PRICE_ID);
  requireConfig(price.active && price.livemode && price.currency === 'usd' &&
    price.unit_amount === Number(env.PLAN_PRICE_CENTS || 999) &&
    price.recurring?.interval === 'month' && price.recurring.interval_count === 1, 'IncorrectMonthlyPrice');
});

await check('Stripe webhook', async () => {
  requireConfig(env.STRIPE_ACCOUNT_ID === accountId, 'ExpectedPodForMeLiveAccount');
  requireConfig(env.STRIPE_WEBHOOK_SECRET?.startsWith('whsec_'), 'MissingSigningSecret');
  requireConfig(/^(rk|sk)_live_/.test(env.STRIPE_SECRET_KEY || ''), 'MissingLiveKey');
  const stripe = new Stripe(env.STRIPE_SECRET_KEY, { timeout: 15000, maxNetworkRetries: 1 });
  const endpoints = await stripe.webhookEndpoints.list({ limit: 100 });
  const endpoint = endpoints.data.find(item => item.url === origin + '/api/webhooks/stripe' &&
    item.livemode && item.status === 'enabled');
  requireConfig(endpoint && events.every(event => endpoint.enabled_events.includes(event) ||
    endpoint.enabled_events.includes('*')), 'MissingEndpointOrEvents');
});

await check('Private S3 audio', async () => {
  const bucket = env.AUDIO_S3_BUCKET;
  const endpoint = env.AUDIO_S3_ENDPOINT;
  const region = env.AUDIO_S3_REGION || env.AWS_REGION || (endpoint ? 'auto' : undefined);
  requireConfig(bucket && region, 'MissingBucketOrRegion');
  const client = new S3Client({ region, endpoint, forcePathStyle: !!endpoint });
  const storage = new S3AudioStorage({ bucket, region, client });
  const key = 'podforme/private/healthcheck/' + randomUUID() + '/audio.mp3';
  const audio = new AudioFile({
    bytes: readFileSync(new URL('../public/media/railway-time.mp3', import.meta.url)),
    contentType: 'audio/mpeg', extension: 'mp3',
  });
  await storage.put({ key, audio });
  try {
    requireConfig((await storage.get(key)).sha256 === audio.sha256, 'AudioMismatch');
  } finally {
    await client.send(new DeleteObjectCommand({ Bucket: bucket, Key: key }));
    client.destroy();
  }
});

await check('Speech and audio tools', () => {
  createAudioProviderRegistryFromEnv(env);
  execFileSync(env.FFMPEG_PATH || 'ffmpeg', ['-version'], { stdio: 'ignore' });
  execFileSync(env.FFPROBE_PATH || 'ffprobe', ['-version'], { stdio: 'ignore' });
});
await check('Editorial provider', async () => {
  if (env.EDITORIAL_PROVIDER === 'vertex') {
    requireConfig(env.GOOGLE_CLOUD_PROJECT, 'MissingGoogleProject');
    await createGoogleCloudTokenProvider()();
  } else requireConfig(env.OPENAI_API_KEY, 'MissingEditorialKey');
});
await check('Resend sender', async () => {
  requireConfig(env.RESEND_API_KEY && env.RESEND_FROM, 'MissingSenderOrKey');
  const domain = env.RESEND_FROM.split('@').at(-1).replace(/>$/, '').trim().toLowerCase();
  const result = await fetch('https://api.resend.com/domains', {
    headers: { authorization: 'Bearer ' + env.RESEND_API_KEY },
    signal: AbortSignal.timeout(12000),
  });
  requireConfig(result.ok, 'DomainReadAccessRequired');
  const { data } = await result.json();
  requireConfig(data.some(item => item.name === domain && item.status === 'verified'), 'SenderNotVerified');
});
