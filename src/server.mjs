import http from 'node:http';
import { armReferrals } from './referral-events.mjs';
import { pathToFileURL } from 'node:url';
import { armMail, captureDraft, enabled, giftFor, inviteGift, listen, rateEpisode } from './lifecycle.mjs';
import { handleLink } from './listen-links.mjs';
import { receiveTestimonial } from './testimonials.mjs';
import { isIP } from 'node:net';
import { pipeline } from 'node:stream/promises';
import { recording, openRecording, removeRecording } from './audio-storage.mjs';
import { randomBytes, randomUUID } from 'node:crypto';
import { statSync, createReadStream, existsSync, unlinkSync } from 'node:fs';
import { join, resolve, extname } from 'node:path';
import { DEFAULT_PROFILE, FUNNEL_STEPS, normalizeTimeZone, validateProfile } from './editorial.mjs';
import { generateTasteConcepts } from './program.mjs';
import {
  db,
  root,
  media,
  now,
  session,
  hash,
  record,
  transaction,
  publicShow,
  publicSources,
  currentPreview,
  setState,
  orderFor,
  activeOrder,
} from './store.mjs';
import {
  offer,
  beginCheckout,
  confirmCheckout,
  handleWebhook,
  manageBilling,
  refreshSubscriptions,
  cancellationFor,
  refreshCancellation,
} from './billing.mjs';
import { generatePreview, generationAvailable, libraryFor, processQueue, schedule, updateShowTopics } from './jobs.mjs';
import { authenticate, authenticated, logout, requestCode } from './login.mjs';
import { saveCancellationNote, saveCancellationReason } from './cancellation.mjs';

const cookieName = 'pf_session';
const loginCookie = 'pf_login';
const mobileTest = process.env.PODFORME_MOBILE_TEST === '1';
const invite = process.env.PODFORME_TEST_INVITE;
if (mobileTest && (!invite || !process.env.DATA_DIR || process.env.STRIPE_SECRET_KEY !== 'sk_test_mobile'))
  throw Error('Use the isolated mobile test launcher.');
const secure = process.env.SECURE_COOKIE === '1' || process.env.APP_ORIGIN?.startsWith('https://');
function cookie(name, value, age = 2592000) {
  return name + '=' + value + '; HttpOnly; SameSite=Lax; Path=/; Max-Age=' + age + (secure ? '; Secure' : '');
}
const steps = ['landing', ...FUNNEL_STEPS];
const editableSteps = steps.slice(0, steps.indexOf('generate'));
const safeCampaign = (v) => (typeof v === 'string' && /^[a-zA-Z0-9_.-]{1,80}$/.test(v) ? v : '');
function json(res, status, value, extra = {}) {
  res.writeHead(status, {
    'content-type': 'application/json; charset=utf-8',
    'cache-control': 'no-store',
    ...extra,
  });
  res.end(JSON.stringify(value));
}
async function getSession(res, url, cookies) {
  const id = cookies[cookieName];
  let s = id && /^[a-f0-9]{64}$/.test(id) ? await session(id) : null;
  if (!s) {
    const id = randomBytes(32).toString('hex'),
      created = now();
    const attribution = {
      source: safeCampaign(url.searchParams.get('utm_source')),
      medium: safeCampaign(url.searchParams.get('utm_medium')),
      campaign: safeCampaign(url.searchParams.get('utm_campaign')),
      ref: safeCampaign(url.searchParams.get('ref')),
    };
    const variant = 'A';
    await db.prepare(
      'INSERT INTO sessions(id,created,updated,profile,step,variant,attribution) VALUES(?,?,?,?,?,?,?)',
    ).run(
      id,
      created,
      created,
      JSON.stringify(DEFAULT_PROFILE),
      'landing',
      variant,
      JSON.stringify(attribution),
    );
    s = await db.prepare('SELECT * FROM sessions WHERE id=?').get(id);
    if (attribution.ref && await db.prepare('SELECT 1 FROM referrals WHERE code=?').get(attribution.ref))
      await record(s, 'referral_arrived', { share_id: hash(attribution.ref), source_product: 'podforme' }, 'server');
    res.setHeader('Set-Cookie', cookie(cookieName, id));
  }
  return s;
}
const browserEventNames = new Set([
  'page_viewed',
  'cta_activated',
  'funnel_viewed',
  'funnel_started',
  'funnel_step_viewed',
  'funnel_step_completed',
  'funnel_step_back',
  'funnel_validation_failed',
  'funnel_resume',
  'funnel_completed',
  'proof_viewed',
  'preview_viewed',
  'preview_played',
  'preview_listening_milestone',
  'media_started',
  'media_engaged',
  'media_progress',
  'media_ended',
  'episode_completed',
  'checkout_started',
  'offer_viewed',
]);
async function sessionView(s, account) {
  const [pv, order] = await Promise.all([currentPreview(s), orderFor(s.id)]);
  const active = await activeOrder(s.id, order);
  const { conceptOptions, ...profile } = { ...DEFAULT_PROFILE, ...JSON.parse(s.profile) };
  profile.timezone = normalizeTimeZone(profile.timezone);
  let step = s.step;
  let preview = null;
  let library = null;
  if (pv) {
    const content = JSON.parse(pv.content);
    const legacy = content.ideas && !content.episodes;
    if (legacy && !order) {
      // Earlier local previews contain template copy and no provider-generated show.
      return {
        profile: DEFAULT_PROFILE,
        started: false,
        step: 'landing',
        locked: false,
        revision: s.rev,
        variant: s.variant,
        consent: !!s.consent,
        offer,
        preview: null,
        library: null,
        legacy: true,
      };
    }
    const status = legacy ? 'failed' : pv.status;
    const ready = status === 'ready';
    preview = {
      id: pv.id,
      status,
      duration: ready ? pv.duration : null,
      stage: content.script ? 2 : content.plan ? 1 : 0,
      error: legacy ? 'Create a new recording with your saved choices.' : pv.error,
      content: ready ? publicShow(content) : null,
      sources: status === 'failed' ? [] : publicSources(content),
      audio: ready ? '/api/audio/' + pv.id : null,
    };
    if (!ready) step = 'generate';
    else if (account && active) {
      step = 'activation';
      library = await libraryFor(s, active);
    } else if (order?.subscription) step = 'login';
    else step = 'checkout';
  } else if (!editableSteps.includes(step)) step = 'email';
  if (!pv && !profile.conceptGuide) {
    profile.concepts = [];
    if (step === 'email') step = 'tasteTest';
  }
  return {
    profile,
    ...(step === 'tasteTest' && conceptOptions ? { conceptOptions } : {}),
    started: !!s.started,
    step,
    editableSteps,
    locked: !!pv,
    revision: s.rev,
    variant: s.variant,
    consent: !!s.consent,
    offer,
    preview,
    library,
    cancellation: await cancellationFor(s, order),
    paymentEmail: order?.email || active?.email || null,
    followups: enabled,
    gift: !order && !active && !!await giftFor(s),
  };
}

async function body(req, raw = false) {
  const chunks = [];
  let size = 0;
  for await (const chunk of req) {
    size += chunk.length;
    if (size > (raw ? 1024 * 1024 : 16000)) throw Error('Request too large');
    chunks.push(chunk);
  }
  const data = Buffer.concat(chunks);
  return raw ? data : JSON.parse(data.toString() || '{}');
}
// function conflict(s) {
//   const view = sessionView(s);
//   const error = view.locked
//     ? 'Your answers are locked for this show.'
//     : 'Your preferences changed. Please review your saved answers.';
//   return Object.assign(Error(error), { status: 409, state: view });
// }

async function profileConflict(current) {
  const state = await sessionView(current);
  const message = state.locked
    ? 'Your answers are locked for this show.'
    : 'Your preferences changed. Review your saved answers.';
  return Object.assign(Error(message), { status: 409, state });
}

async function editableSession(id, revision) {
  const current = await session(id);
  if (!current) throw Error('This session has ended. Reload to start again.');
  if (await currentPreview(current) || (revision !== undefined && current.rev !== revision))
    throw await profileConflict(current);
  return current;
}

const pendingTasteTests = new Map();
async function tasteTest(req, s, revision) {
  const current = await editableSession(s.id, revision);
  const view = await sessionView(current);
  if (view.step !== 'tasteTest') throw Error('Finish your preferences before choosing episode ideas.');
  if (view.conceptOptions) return view.conceptOptions;

  const key = current.id + ':' + current.rev;
  if (pendingTasteTests.has(key)) return pendingTasteTests.get(key);
  if (!allowRequest(req, 'taste-test', 6))
    throw Object.assign(Error('Please wait a minute before trying again.'), { status: 429 });
  const profile = validateProfile(view.profile, true);
  const request = generateTasteConcepts(profile)
    .catch(() => {
      throw Object.assign(Error('We couldn’t create your episode ideas. Your answers are saved.'), { status: 503 });
    })
    .then(concepts => transaction(async () => {
      const latest = await editableSession(current.id, current.rev);
      const saved = JSON.parse(latest.profile);
      if (saved.conceptOptions) return saved.conceptOptions;
      const conceptOptions = concepts.map(concept => ({ id: randomUUID(), ...concept }));
      await db.prepare('UPDATE sessions SET profile=?, updated=? WHERE id=?').run(
        JSON.stringify({ ...saved, conceptOptions }), now(), latest.id,
      );
      return conceptOptions;
    }))
    .finally(() => pendingTasteTests.delete(key));
  pendingTasteTests.set(key, request);
  return request;
}

async function audio(req, res, pv, owner) {
  const item = await recording(pv.id, owner);
  const path = join(media, pv.id + '.mp3');
  if (!item && !existsSync(path)) {
    res.writeHead(404);
    return res.end();
  }
  const size = item?.size ?? statSync(path).size,
    raw = req.headers.range;
  let start = 0,
    end = size - 1,
    code = 200;
  if (raw) {
    const m = /^bytes=(\d*)-(\d*)$/.exec(raw);
    if (!m || (!m[1] && !m[2])) {
      res.writeHead(416, { 'Content-Range': 'bytes */' + size });
      return res.end();
    }
    if (!m[1]) {
      start = Math.max(0, size - Number(m[2]));
    } else {
      start = Number(m[1]);
      end = m[2] ? Math.min(end, Number(m[2])) : end;
    }
    if (start < 0 || start >= size || end < start) {
      res.writeHead(416, { 'Content-Range': 'bytes */' + size });
      return res.end();
    }
    code = 206;
  }
  const source = item ? await openRecording(item, start, end) : createReadStream(path, { start, end });
  res.writeHead(code, {
    'content-type': 'audio/mpeg',
    'accept-ranges': 'bytes',
    'content-length': end - start + 1,
    'cache-control': 'private, no-store',
    ...(code === 206 ? { 'content-range': 'bytes ' + start + '-' + end + '/' + size } : {}),
  });
  await pipeline(source, res);
}
const type = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.webp': 'image/webp',
  '.mp3': 'audio/mpeg',
  '.woff2': 'font/woff2',
  '.txt': 'text/plain; charset=utf-8',
};
const recentRequests = new Map();
function clientAddress(req) {
  const peer = req.socket.remoteAddress;
  if (process.env.TRUST_LOOPBACK_PROXY === '1' && (peer === '127.0.0.1' || peer === '::1')) {
    const address = req.headers['x-real-ip'];
    if (isIP(address)) return address;
  }
  return peer || 'unknown';
}

function allowRequest(req, kind, limit) {
  const key = kind + ':' + clientAddress(req),
    at = Date.now();
  const hits = (recentRequests.get(key) || []).filter((t) => at - t < 60000);
  if (hits.length >= limit) return false;
  hits.push(at);
  recentRequests.set(key, hits);
  if (recentRequests.size > 1000)
    for (const [k, v] of recentRequests) if (v.at(-1) < at - 60000) recentRequests.delete(k);
  return true;
}
function securityHeaders(res, { viteDev = false } = {}) {
  const styleSrc = viteDev ? "style-src 'self' 'unsafe-inline'" : "style-src 'self'";
  const connectSrc = viteDev ? "connect-src 'self' ws: wss:" : "connect-src 'self'";
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  res.setHeader('X-Frame-Options', 'DENY');
  res.setHeader(
    'Content-Security-Policy',
    `default-src 'self'; img-src 'self' data:; ${styleSrc}; script-src 'self'; media-src 'self'; ${connectSrc}; frame-ancestors 'none'; base-uri 'self'; form-action 'self'`,
  );
}
export async function handleRequest(req, res) {
  securityHeaders(res);
  const url = new URL(req.url, 'http://localhost');
  const path = url.pathname;
  try {
    if (mobileTest) {
      res.setHeader('Referrer-Policy', 'no-referrer');
      res.setHeader('Cache-Control', 'no-store');
      if (path === '/' && url.searchParams.get('invite') === invite) {
        res.setHeader('Set-Cookie', cookie('pf_test', invite, 86400));
        res.writeHead(303, { Location: '/' });
        return res.end();
      }
      if (!req.headers.cookie?.split(/;\s*/).includes('pf_test=' + invite)) {
        res.writeHead(403, { 'content-type': 'text/plain; charset=utf-8' });
        return res.end('Open the private PodForMe mobile test link again.');
      }
    }
    if (path.startsWith('/listen/') || path.startsWith('/stack/'))
      return await handleLink(req, res, path, cookie, audio);
    if (path === '/api/webhooks/resend' && req.method === 'POST') {
      const raw = await body(req, true);
      return json(res, await receiveTestimonial(raw, req.headers), {});
    }
    if (path === '/api/webhooks/stripe' && req.method === 'POST') {
      if (!req.headers['stripe-signature'])
        return json(res, 400, { error: 'Unable to verify this event.' });
      const raw = await body(req, true);
      try {
        await handleWebhook(raw, req.headers['stripe-signature']);
      } catch (error) {
        return json(res, error.type === 'StripeSignatureVerificationError' ? 400 : 503, {
          error: 'Unable to verify this event.',
        });
      }
      return json(res, 200, { received: true });
    }
    if (path.startsWith('/api/')) {
      if (req.method !== 'GET' && req.method !== 'POST')
        return json(res, 405, { error: 'Method not allowed' });
      if (req.method === 'POST') {
        const origin = req.headers.origin;
        if (origin && new URL(origin).host !== req.headers.host)
          return json(res, 403, { error: 'Cross-origin request rejected' });
        if (!/^application\/json(?:;|$)/i.test(req.headers['content-type'] || ''))
          return json(res, 415, { error: 'JSON required' });
      }
      const cookies = Object.fromEntries(
        (req.headers.cookie || '').split(';').map((item) => item.trim().split('=')),
      );
      const cancellationRequest = ['/api/cancellation/confirmation', '/api/cancellation/feedback'].includes(path);
      const account = await authenticated(cookies[loginCookie], cancellationRequest);
      const s = account || await getSession(res, url, cookies);
      if (path === '/api/logout' && req.method === 'POST') {
        await logout(cookies[loginCookie]);
        res.setHeader('Set-Cookie', [cookie(loginCookie, '', 0), cookie(cookieName, '', 0)]);
        return json(res, 200, { ok: true });
      }
      if (path === '/api/login/request' && req.method === 'POST') {
        if (!allowRequest(req, 'login', 12))
          return json(res, 429, { error: 'Please wait a minute before requesting another code.' });
        const b = await body(req);
        const testCode = await requestCode(b.email, s.id);
        return json(res, 200, { ok: true, testCode });
      }
      if (path === '/api/login/verify' && req.method === 'POST') {
        if (!allowRequest(req, 'verify', 20))
          return json(res, 429, { error: 'Please wait before trying again.' });
        const b = await body(req);
        const login = await authenticate(b.email, b.code);
        res.setHeader('Set-Cookie', [cookie(loginCookie, login.token), cookie(cookieName, '', 0)]);
        return json(res, 200, await sessionView(login.account, login.account));
      }
      if (path === '/api/session' && req.method === 'GET') return json(res, 200, await sessionView(s, account));
      if (path === '/api/taste-test' && req.method === 'POST') {
        const { revision } = await body(req);
        const conceptOptions = await tasteTest(req, s, revision);
        return json(res, 200, { conceptOptions });
      }
      if (path === '/api/profile' && req.method === 'POST') {
        const b = await body(req);
        const saved = await transaction(async () => {
          const latest = await editableSession(s.id, b.revision);
          // if (currentPreview(latest) || b.revision !== latest.rev) throw conflict(latest);
          if (!editableSteps.includes(b.step)) throw Error('Invalid questionnaire step');
          return await setState(latest, b.profile, b.step);
        });
        return json(res, 200, await sessionView(saved));
      }
      if (path === '/api/start' && req.method === 'POST') {
        if (await currentPreview(s) && (await sessionView(s, account)).legacy) {
          const fresh = await getSession(res, url, {});
          await db.prepare("UPDATE sessions SET step=?,started=1,updated=? WHERE id=?").run(
            FUNNEL_STEPS[0],
            now(),
            fresh.id,
          );
          return json(res, 200, await sessionView(await session(fresh.id)));
        }
        if (!await currentPreview(s) && s.step === 'landing') {
          await db.prepare(
            "UPDATE sessions SET step=?,started=1,updated=? WHERE id=? AND step='landing'",
          ).run(FUNNEL_STEPS[0], now(), s.id);
        }
        return json(res, 200, await sessionView(await session(s.id), account));
      }
      if (path === '/api/consent' && req.method === 'POST') {
        const b = await body(req);
        await db.prepare('UPDATE sessions SET consent=? WHERE id=?').run(b.enabled === true ? 1 : 0, s.id);
        await armReferrals();
        return json(res, 200, { consent: b.enabled === true });
      }
      if (path === '/api/event' && req.method === 'POST') {
        const b = await body(req);
        if (!browserEventNames.has(b.name)) throw Error('Unknown browser event');
        const p = {};
        if (typeof b.step_id === 'string' && steps.includes(b.step_id)) {
          p.step_id = b.step_id;
          p.step_index = steps.indexOf(b.step_id);
          p.elapsed_ms = Math.min(86400000, Math.max(0, Number(b.elapsed_ms) || 0));
        }
        if (typeof b.media_id === 'string' && /^[a-z0-9_.:-]{1,80}$/.test(b.media_id))
          p.media_id = b.media_id;
        if (
          b.preview_id &&
          await db.prepare('SELECT 1 FROM previews WHERE session_id=? AND id=?').get(s.id, b.preview_id)
        )
          p.preview_id = b.preview_id;
        if (typeof b.milestone === 'string' && /^[a-z0-9_.:-]{1,40}$/.test(b.milestone))
          p.milestone = b.milestone;
        if (Number.isFinite(b.listened_ms)) p.listened_ms = Math.min(180000, Math.max(0, b.listened_ms));
        if (b.name === 'offer_viewed') {
          p.plan_key = offer.plan_key;
          p.offer_id = offer.id;
        }
        if (b.name === 'proof_viewed') p.proof_id = 'editorial_sample';
        await record(s, b.name, p);
        return json(res, 200, { ok: true });
      }
      if (path === '/api/preview' && req.method === 'POST') {
        const b = await body(req);
        const latest = await transaction(async () => {
          const current = await session(s.id);
          if (!current) throw Error('This session has ended. Reload to start again.');
          const existing = await currentPreview(current);
          if (existing && existing.status !== 'failed' && !JSON.parse(existing.content).ideas) return current;
          // if (!existing && b.revision !== undefined && b.revision !== current.rev) throw conflict(current);
          if (!existing && b.revision !== undefined && b.revision !== current.rev) throw await profileConflict(current);
          if (!allowRequest(req, 'preview', 6))
            throw Object.assign(Error('Please wait a minute before trying again.'), { status: 429 });
          if (existing && JSON.parse(existing.content).ideas) {
            await db.prepare("UPDATE previews SET status='failed',content='{}' WHERE id=?").run(existing.id);
            await db.prepare("UPDATE sessions SET step='generate' WHERE id=?").run(current.id);
          }
          const profile = existing ? JSON.parse(current.profile) : (b.profile ?? JSON.parse(current.profile));
          if (!generationAvailable && !existing) return await setState(current, profile, 'email');
          await generatePreview(current, profile);
          const saved = await session(current.id);
          await captureDraft(saved, b.followups === true);
          return saved;
        });
        if (!await currentPreview(latest))
          return json(res, 503, {
            error: 'Show creation is temporarily unavailable. Your answers are saved.',
            state: await sessionView(latest),
          });
        await processQueue();
        return json(res, 202, await sessionView(latest, account));
      }
      if (path === '/api/offer' && req.method === 'POST') {
        const pv = await currentPreview(s);
        if (pv?.status !== 'ready' || !JSON.parse(pv.content).episodes)
          throw Error('Create your preview first.');
        if (!(await orderFor(s.id))?.subscription)
          await db.prepare("UPDATE sessions SET step='checkout',updated=? WHERE id=?").run(now(), s.id);
        return json(res, 200, await sessionView(await session(s.id), account));
      }
      if (path === '/api/gift' && req.method === 'POST') {
        if (!allowRequest(req, 'gift', 3) || (await currentPreview(s))?.status !== 'ready')
          return json(res, 429, { error: 'Please try again later.' });
        return json(res, 202, await inviteGift(s));
      }
      if (path === '/api/checkout' && req.method === 'POST') {
        if ((await currentPreview(s))?.status !== 'ready' || s.step !== 'checkout')
          throw Error('Open your offer first.');
        if (!allowRequest(req, 'checkout', 8))
          return json(res, 429, { error: 'Please wait a minute before trying again.' });
        const { billing } = await body(req);
        return json(res, 200, await beginCheckout(s, billing));
      }
      if (path === '/api/checkout/confirm' && req.method === 'POST') {
        const { id } = await body(req);
        await confirmCheckout(s, id);
        return json(res, 200, await sessionView(await session(s.id), account));
      }
      if (path === '/api/billing' && req.method === 'POST') {
        if (!account) return json(res, 401, { error: 'Sign in to manage your subscription.' });
        return json(res, 200, await manageBilling(s));
      }
      if (path === '/api/billing/cancel' && req.method === 'POST') {
        if (!account) return json(res, 401, { error: 'Sign in to manage your subscription.' });
        return json(res, 200, await manageBilling(s, false, true));
      }
      if (path === '/api/cancellation/confirmation' && req.method === 'POST') {
        if (!account) return json(res, 401, { error: 'Sign in to view your subscription confirmation.' });
        await refreshCancellation(s);
        return json(res, 200, await sessionView(await session(s.id), account));
      }
      if (path === '/api/cancellation/feedback' && req.method === 'POST') {
        if (!account) return json(res, 401, { error: 'Sign in to share cancellation feedback.' });
        const confirmation = await cancellationFor(s);
        if (!confirmation)
          return json(res, 409, { error: 'Your subscription does not have a cancellation confirmation yet.' });
        const b = await body(req);
        if (!b || typeof b !== 'object' || Array.isArray(b)) throw Error('Invalid cancellation feedback.');
        let saved;
        if (Object.hasOwn(b, 'reason_code')) {
          saved = await saveCancellationReason({
            db,
            sessionId: s.id,
            order: await orderFor(s.id),
            outcome: confirmation.kind,
            annualPriceId: process.env.STRIPE_ANNUAL_PRICE_ID,
            reasonCode: b.reason_code,
          });
        } else if (Object.hasOwn(b, 'note')) {
          saved = await saveCancellationNote({ db, sessionId: s.id, note: b.note });
        } else throw Error('Choose a cancellation reason or add a note.');
        console.info('[podforme:cancellation] feedback recorded', {
          session: hash(s.id).slice(0, 16),
          outcome: saved.outcome,
          reasonCode: saved.reason_code,
          hasNote: !!saved.note,
        });
        return json(res, 200, { reason_code: saved.reason_code, note: saved.note });
      }
      if (path === '/api/topics' && req.method === 'POST') {
        if (!account || !await activeOrder(s.id)) return json(res, 401, { error: 'Sign in to edit your show.' });
        const changes = await body(req);
        await transaction(() => updateShowTopics(s, changes));
        return json(res, 200, await sessionView(s, account));
      }
      if (['/api/feedback', '/api/progress', '/api/episodes/retry'].includes(path) && req.method === 'POST') {
        if (!account) return json(res, 401, { error: 'Sign in to open your show.' });
        const b = await body(req);
        if (path === '/api/episodes/retry') {
          if (!allowRequest(req, 'episode', 3))
            return json(res, 429, { error: 'Please wait a minute before trying again.' });
          await db.prepare(
            "UPDATE episodes SET status='generating',error=NULL WHERE id=(SELECT id FROM episodes WHERE session_id=? ORDER BY day DESC LIMIT 1) AND status='failed'",
          ).run(s.id);
          await processQueue();
          return json(res, 200, await sessionView(s, account));
        }
        const episode = await db
          .prepare("SELECT * FROM episodes WHERE session_id=? AND id=? AND status='ready'")
          .get(s.id, b.id);
        if (!episode) return json(res, 404, { error: 'Episode unavailable.' });
        if (path === '/api/progress') {
          if (!Number.isFinite(b.seconds) || b.seconds < 0) throw Error('Invalid playback position.');
          const finished = episode.duration > 0 && b.seconds >= episode.duration * 0.9;
          await transaction(async () => {
            await db.prepare('UPDATE episodes SET position=? WHERE id=?').run(
              Math.min(b.seconds, episode.duration),
              episode.id,
            );
            await listen(episode, b.playedSeconds);
            if (finished) await db.prepare('INSERT OR IGNORE INTO episode_completions VALUES(?)').run(episode.id);
          });
          return json(res, 200, { ok: true, finished });
        }
        if (!['more', 'less', 'save'].includes(b.value)) throw Error('Invalid feedback.');
        const saved = b.value === 'save' ? !episode.saved : !!episode.saved;
        const feedback =
          b.value === 'save' ? episode.feedback : episode.feedback === b.value ? null : b.value;
        if (b.value === 'save') {
          await db.prepare('UPDATE episodes SET saved=? WHERE id=?').run(Number(saved), episode.id);
          await record(s, 'feedback_submitted', { value: b.value });
        } else await rateEpisode(s, episode, feedback);
        return json(res, 200, { feedback, saved });
      }
      if (path === '/api/delete' && req.method === 'POST') {
        if (await orderFor(s.id) || await activeOrder(s.id))
          return json(res, 409, { error: 'Manage your subscription before deleting this account.' });
        const pvs = await db.prepare('SELECT id FROM previews WHERE session_id=?').all(s.id);
        for (const preview of pvs) await removeRecording(preview.id, s.id);
        if (await orderFor(s.id) || await activeOrder(s.id)) return json(res, 409, { error: 'Manage your subscription before deleting this account.' });
        await transaction(async () => {
          if (await orderFor(s.id) || await activeOrder(s.id))
            throw Object.assign(Error('Manage your subscription before deleting this account.'), { status: 409 });
          for (const tbl of ['events', 'previews'])
            await db.prepare('DELETE FROM ' + tbl + ' WHERE session_id=?').run(s.id);
          if (await db.prepare("SELECT 1 FROM sqlite_master WHERE name='leads'").get())
            await db.prepare('DELETE FROM leads WHERE session_id=?').run(s.id);
          await db.prepare('DELETE FROM sessions WHERE id=?').run(s.id);
        });
        for (const p of pvs)
          for (const ext of ['.mp3', '.txt', '.aiff'])
            try {
              unlinkSync(join(media, p.id + ext));
            } catch {}
        res.setHeader('Set-Cookie', cookieName + '=; HttpOnly; SameSite=Lax; Path=/; Max-Age=0');
        return json(res, 200, { ok: true });
      }
      if (path.startsWith('/api/audio/') && req.method === 'GET') {
        const id = path.slice(11),
          pv = await db
            .prepare("SELECT * FROM previews WHERE id=? AND session_id=? AND status='ready'")
            .get(id, s.id);
        if (pv && JSON.parse(pv.content).episodes) return await audio(req, res, pv, s.id);
        const episode =
          account &&
          await db.prepare("SELECT id FROM episodes WHERE id=? AND session_id=? AND status='ready'").get(id, s.id);
        if (!episode) return json(res, 404, { error: 'Audio unavailable' });
        return await audio(req, res, episode, s.id);
      }
      return json(res, 404, { error: 'Not found' });
    }
    if (path === '/sample') {
      res.writeHead(302, { Location: '/#sample' });
      return res.end();
    }
    const file =
      path === '/editorial.mjs' || path === '/src/cancellation.mjs'
        ? join(root, path === '/editorial.mjs' ? 'src/editorial.mjs' : 'src/cancellation.mjs')
        : path === '/' ||
            [
              '/start',
              '/preview',
              '/offer',
              '/today',
              '/login',
              '/checkout/return',
              '/subscription/confirmation',
              '/privacy',
              '/thanks',
              '/activation',
              '/results',
              '/checkout',
            ].includes(path)
          ? join(root, 'public/index.html')
          : resolve(root, 'public', '.' + path);
    if (!file.startsWith(root + '/public/') &&
      ![join(root, 'src/editorial.mjs'), join(root, 'src/cancellation.mjs')].includes(file))
      return json(res, 404, { error: 'Not found' });
    if (!existsSync(file) || !statSync(file).isFile()) return json(res, 404, { error: 'Not found' });
    res.writeHead(200, {
      'content-type': type[extname(file)] || 'application/octet-stream',
      'cache-control': ['.html', '.js', '.mjs', '.css'].includes(extname(file))
        ? 'no-store'
        : 'public, max-age=3600',
    });
    createReadStream(file).pipe(res);
  } catch (e) {
    if (res.headersSent || res.destroyed) return res.destroy();
    const message = e.type?.startsWith('Stripe')
      ? 'Payment verification is temporarily unavailable.'
      : e.message;
    json(res, e.status || 400, { error: message || 'Request failed', state: e.state });
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  const host = process.env.HOST || '127.0.0.1';
  const port = Number(process.env.PORT || 5173);
  const viteDev = process.argv.includes('--dev');
  let vite = null;
  const server = http.createServer((req, res) => {
    const path = (req.url || '').split('?')[0];
    const apiRequest = path === '/api' || path.startsWith('/api/');
    if (vite && !apiRequest && path !== '/sample' && !path.startsWith('/listen/') && !path.startsWith('/stack/')) {
      securityHeaders(res, { viteDev: true });
      vite.middlewares(req, res, () => void handleRequest(req, res));
    } else {
      void handleRequest(req, res);
    }
  });
  if (viteDev) {
    const { createServer: createViteServer } = await import('vite');
    vite = await createViteServer({
      configFile: join(root, 'vite.config.js'),
      configLoader: 'native',
      server: { middlewareMode: true, ws: { server } },
      appType: 'spa',
    });
  }
  await schedule();
  await armMail();
  await armReferrals();
  server.listen(port, host, () =>
    console.log(
      'PodForMe available at http://' + host + ':' + port + (vite ? ' with Vite middleware' : ''),
    ),
  );
  if (offer.available && !mobileTest) setInterval(() => {
    void refreshSubscriptions().catch(() => console.error('Could not refresh subscriptions.'));
  }, 300000).unref();
}
