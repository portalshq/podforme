import { clientEventNames } from './analytics-events.mjs';
import { utmKeys, safeUtm, scheduleAnalytics } from './analytics.mjs';
import { SESSION_COMPLETION_RATIO } from './listening-policy.mjs';
import { smsEnabled, verifyPhone } from './recovery-sms.mjs';
import { advocatePreferences, armAdvocacy, bindDevice, createShare, invitation, shareStats, newDevice, verifiedDevice } from './advocacy.mjs';
import { handlePublicShare, handleWall, publishEpisode } from './public-share.mjs';
import http from 'node:http';
import { findShare } from './referral-events.mjs';
import { pathToFileURL } from 'node:url';
import { armMail, captureDraft, enabled, engagementChanged, giftFor, inviteGift, listen, previewEmail, rateEpisode, scheduleRecoveryTexts } from './lifecycle.mjs';
import { handleLink } from './listen-links.mjs';
import { receiveTestimonial } from './testimonials.mjs';
import { isIP } from 'node:net';
import { pipeline } from 'node:stream/promises';
import { recording, openRecording, removeRecording } from './audio-storage.mjs';
import { randomBytes, randomUUID } from 'node:crypto';
import { statSync, createReadStream, existsSync, unlinkSync } from 'node:fs';
import { join, resolve, extname } from 'node:path';
import { DEFAULT_PROFILE, FUNNEL_STEPS, fallbackTasteConcepts, normalizeTimeZone, resolveGoalParam, validateProfile } from './editorial.mjs';
import { generateTasteConcepts } from './program.mjs';
import { resolvePublicSources } from './source-urls.mjs';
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
  currentPreview,
  setState,
  orderFor,
  activeOrder,
} from './store.mjs';
import {
  offer,
  offerFor,
  beginCheckout,
  expireOpenCheckout,
  beginGiftPass,
  confirmCheckout,
  handleWebhook,
  manageBilling,
  refreshSubscriptions,
  reconcileLaunch,
  cancellationFor,
  refreshCancellation,
} from './billing.mjs';
import { generatePreview, generationAvailable, generationProgress, libraryFor, processQueue, schedule, showTopics, updateShowTopics } from './jobs.mjs';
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
  const ref = safeCampaign(url.searchParams.get('ref'));
  const incoming = Object.fromEntries(utmKeys.map(key => [key, safeUtm(url.searchParams.get('utm_' + key))]));
  const { source } = incoming;
  if (s && Object.values(incoming).some(Boolean) && !s.started && !JSON.parse(s.attribution).source && !JSON.parse(s.attribution).pass) {
    const attribution = { ...JSON.parse(s.attribution),
      ...Object.fromEntries(Object.entries(incoming).filter(([, value]) => value)) };
    await db.prepare('UPDATE sessions SET attribution=? WHERE id=? AND started=0').run(JSON.stringify(attribution), s.id);
    s = await session(s.id);
  }
  if (s && ref && !s.started && !JSON.parse(s.attribution).ref && !JSON.parse(s.attribution).pass && await invitation(ref)) {
    await db.prepare('UPDATE sessions SET attribution=? WHERE id=?').run(
      JSON.stringify({ ...JSON.parse(s.attribution), ref, source: 'shared_clip' }), s.id);
    s = await session(s.id);
    await record(s, 'referral_arrived', { share_id: hash(ref), source_product: 'podforme' }, 'server');
  }
  if (!s) {
    const id = randomBytes(32).toString('hex'),
      created = now();
    const attribution = {
      ...incoming,
      ref: safeCampaign(url.searchParams.get('ref')),
    };
    const variant = 'A';
    await db.prepare(
      'INSERT INTO sessions(id,created,updated,profile,step,variant,attribution,consent) VALUES(?,?,?,?,?,?,?,?)',
    ).run(
      id,
      created,
      created,
      JSON.stringify(DEFAULT_PROFILE),
      'landing',
      variant,
      JSON.stringify(attribution),
      Number(cookies.pf_analytics !== 'off'),
    );
    s = await db.prepare('SELECT * FROM sessions WHERE id=?').get(id);
    if (attribution.ref && await invitation(attribution.ref))
      await record(s, 'referral_arrived', { share_id: hash(attribution.ref), source_product: 'podforme' }, 'server');
    res.appendHeader('Set-Cookie', cookie(cookieName, id));
  }
  return s;
}
const browserEventNames = new Set(clientEventNames);

async function sessionView(s, account) {
  const [pv, order] = await Promise.all([currentPreview(s), orderFor(s.id)]);
  const active = await activeOrder(s.id, order);
  const gift = !order && !active && await giftFor(s);
  const ref = JSON.parse(s.attribution).ref;
  const clip = !order && !active && ref && await findShare(ref);
  const sharedClip = clip && (await activeOrder(clip.sender))?.subscription
    ? { title: clip.title, name: clip.first_name, show: clip.show_name, audio: '/c/' + clip.code + '/audio' } : null;
  const gifted = account && !order?.subscription && await db.prepare(
    'SELECT 1 FROM referral_claims WHERE recipient=? UNION ALL SELECT 1 FROM gift_passes WHERE recipient=?'
  ).get(s.id, s.id);
  const { conceptOptions, ...profile } = { ...DEFAULT_PROFILE, ...JSON.parse(s.profile) };
  profile.goal = resolveGoalParam(profile.goal) || profile.goal;
  profile.timezone = normalizeTimeZone(profile.timezone);
  let step = s.step === 'frustrations' ? 'taste' : s.step;
  const pricing = account ? await offerFor(s.id) : offer;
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
    const progress = status === 'generating' ? await generationProgress(pv.id) : null;
    const nextStage = content.script ? 'narration' : content.research ? 'write' : content.plan ? 'research' : 'enhance';
    preview = {
      id: pv.id,
      status,
      duration: ready ? pv.duration : null,
      generation: ready ? null : {
        stage: progress?.stage || nextStage,
        started: progress?.started || Date.parse(pv.created),
        retryAt: progress?.retryAt || 0,
      },
      error: legacy ? 'Create a new recording with your saved choices.' : pv.error,
      content: ready ? publicShow(content) : null,
      sources: ready ? await resolvePublicSources(content) : [],
      audio: ready ? '/api/audio/' + pv.id : null,
    };
    if (!ready) step = 'generate';
    else if (account && active) {
      step = 'activation';
      library = await libraryFor(s, active);
      library.advocacy = { ...await shareStats(s.id), available: enabled && !!active.subscription };
      const note = await db.prepare(`SELECT p.token FROM testimonials t LEFT JOIN testimonial_publications p
        ON p.owner=t.session_id WHERE t.session_id=?`).get(s.id);
      library.testimonial = note ? { published: !!note.token } : null;
    } else if (gifted) step = 'checkout';
    else if (account && order?.status === 'canceled' &&
      await db.prepare('SELECT 1 FROM founding_advocates WHERE owner=?').get(s.id)) step = 'checkout';
    else if (order?.subscription) step = 'login';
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
    canEditOffer: step === 'checkout' && !account && !active && !order?.subscription &&
      !['creating', 'processing'].includes(order?.status),
    editingOffer: !pv && !!await db.prepare('SELECT 1 FROM offer_edits WHERE session_id=?').get(s.id),
    revision: s.rev,
    variant: s.variant,
    consent: !!s.consent,
    offer: pricing,
    canUpgrade: !!(account && active?.subscription && !active.cancel_at && pricing.monthly_available &&
      active.amount === pricing.monthly_cents && active.price_id !== process.env.STRIPE_ANNUAL_PRICE_ID),
    ...(account ? { publicOffer: offer } : {}),
    preview,
    library,
    cancellation: await cancellationFor(s, order),
    paymentEmail: order?.email || active?.email || null,
    giftConversion: !!gifted,
    reactivation: !!(account && !active && await db.prepare('SELECT 1 FROM founding_advocates WHERE owner=?').get(s.id)),
    followups: enabled,
    recoverySms: enabled && smsEnabled,
    smsVerified: enabled && smsEnabled && !!await db.prepare('SELECT 1 FROM recovery_sms WHERE session_id=?').get(s.id),
    previewEmail,
    followupOptIn: !!(await db.prepare('SELECT 1 FROM delivery WHERE session_id=? AND email=? AND opted_in=1 AND stopped=0').get(s.id, profile.email)),
    gift: !!gift,
    passMonths: gift?.months || null,
    sharedClip,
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

async function profileConflict(current) {
  const state = await sessionView(current);
  const message = state.locked
    ? 'Your answers are locked.'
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

async function editOffer(s, revision, restore) {
  if (s.rev !== revision) throw await profileConflict(s);
  const order = await orderFor(s.id);
  if (!restore && order?.status === 'open') await expireOpenCheckout(order);
  return transaction(async () => {
    const current = await session(s.id);
    if (!current || current.rev !== revision || await activeOrder(s.id) ||
        await db.prepare("SELECT 1 FROM orders WHERE session_id=? AND (subscription IS NOT NULL OR status IN ('creating','open','processing'))").get(s.id))
      throw Object.assign(Error('Your offer has changed. Reload to continue.'), { status: 409 });
    const preview = await currentPreview(current);
    if (restore) {
      const original = await db.prepare('SELECT * FROM offer_edits WHERE session_id=?').get(s.id);
      if (!original || preview) throw await profileConflict(current);
      await db.prepare('UPDATE previews SET rev=? WHERE session_id=? AND id=?')
        .run(current.rev + 1, s.id, original.preview_id);
      await db.prepare("UPDATE sessions SET profile=?,step='checkout',rev=rev+1,updated=? WHERE id=?")
        .run(original.profile, now(), s.id);
      await db.prepare('DELETE FROM offer_edits WHERE session_id=?').run(s.id);
    } else {
      if (current.step !== 'checkout' || preview?.status !== 'ready') throw await profileConflict(current);
      await db.prepare('INSERT INTO offer_edits(session_id,preview_id,profile) VALUES(?,?,?)')
        .run(s.id, preview.id, current.profile);
      const draft = JSON.parse(current.profile);
      // The next set of ideas must reflect the edited answers.
      delete draft.conceptGuide;
      delete draft.conceptOptions;
      draft.concepts = [];
      await db.prepare("UPDATE sessions SET profile=?,step='topics',rev=rev+1,updated=? WHERE id=?")
        .run(JSON.stringify(draft), now(), s.id);
    }
    return await session(s.id);
  });
}

const pendingTasteTests = new Map();

async function tasteOptions(req, profile, revision) {
  const started = performance.now();
  const signal = AbortSignal.timeout(10000);
  try {
    if (!allowRequest(req, 'taste-test', 6)) {
      console.warn('Taste test fallback', { reason: 'request limit', status: 429 });
      return fallbackTasteConcepts(profile.topics, revision);
    }
    // The deadline also covers token acquisition and local model startup.
    const deadline = new Promise((_, reject) => {
      signal.addEventListener('abort', () => reject(signal.reason), { once: true });
    });
    const concepts = await Promise.race([generateTasteConcepts(profile, signal), deadline]);
    return concepts.map(concept => ({ id: randomUUID(), ...concept }));
  } catch (error) {
    console.warn('Taste test fallback', {
      elapsedMs: Math.round(performance.now() - started),
      reason: signal.aborted ? 'timeout' : error?.name,
      status: error?.status,
      code: error?.code,
    });
    return fallbackTasteConcepts(profile.topics, revision);
  }
}

async function tasteTest(req, s, revision) {
  const current = await editableSession(s.id, revision);
  const view = await sessionView(current);
  if (view.step !== 'tasteTest') throw Error('Finish your preferences before choosing episode ideas.');
  if (view.conceptOptions) return view.conceptOptions;

  const key = current.id + ':' + current.rev;
  if (pendingTasteTests.has(key)) return pendingTasteTests.get(key);
  const profile = validateProfile(view.profile, true);
  const request = tasteOptions(req, profile, current.rev)
    .then(conceptOptions => transaction(async () => {
      const latest = await editableSession(current.id, current.rev);
      const saved = JSON.parse(latest.profile);
      if (saved.conceptOptions) return saved.conceptOptions;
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
  if (process.env.VERCEL === '1') {
    const address = req.headers['x-real-ip'];
    if (isIP(address)) return address;
  }
  const peer = req.socket?.remoteAddress;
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
  const connectSrc = "connect-src 'self' https://api.stripe.com https://*.stripe.com https://link.com https://*.link.com" +
    (viteDev ? " ws: wss:" : "");
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  res.setHeader('X-Frame-Options', 'DENY');
  res.setHeader(
    'Content-Security-Policy',
    `default-src 'self'; img-src 'self' data: https://*.stripe.com https://*.link.com; ${styleSrc}; script-src 'self' https://js.stripe.com https://*.js.stripe.com; frame-src https://js.stripe.com https://*.js.stripe.com https://hooks.stripe.com https://link.com https://*.link.com; media-src 'self'; ${connectSrc}; frame-ancestors 'none'; base-uri 'self'; form-action 'self' https://*.stripe.com`,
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
    if (path === '/wall' || path.startsWith('/wall/')) return await handleWall(req, res, path);
    if (path.startsWith('/c/')) return await handlePublicShare(req, res, path);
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
      if (enabled && !verifiedDevice(cookies.pf_device)) {
        cookies.pf_device = newDevice();
        res.appendHeader('Set-Cookie', cookie('pf_device', cookies.pf_device, 365 * 86400));
      }
      const cancellationRequest = ['/api/cancellation/confirmation', '/api/cancellation/feedback'].includes(path);
      const returningRequest = ['/api/session', '/api/checkout', '/api/checkout/confirm', '/api/offer',
        '/api/consent', '/api/event'].includes(path);
      const account = await authenticated(cookies[loginCookie], cancellationRequest, returningRequest);
      const s = account || await getSession(res, url, cookies);
      if (path === '/api/logout' && req.method === 'POST') {
        await record(s, 'logout_completed', {}, 'server');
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
        let login;
        try {
          login = await authenticate(b.email, b.code);
        } catch (error) {
          await record(s, 'auth_result', { outcome: 'failed' }, 'server');
          throw error;
        }
        await record(login.account, 'auth_result', { outcome: 'succeeded' }, 'server');
        if (enabled) await bindDevice(login.account.id, verifiedDevice(cookies.pf_device));
        res.setHeader('Set-Cookie', [cookie(loginCookie, login.token), cookie(cookieName, '', 0)]);
        return json(res, 200, await sessionView(login.account, login.account));
      }
      if (path === '/api/session' && req.method === 'GET') {
        if (account && enabled) await bindDevice(account.id, verifiedDevice(cookies.pf_device));
        if (process.env.VERCEL) {
          const preview = await currentPreview(s);
          if (preview?.status === 'generating') await processQueue({ previewId: preview.id, drain: true });
        }
        return json(res, 200, await sessionView(s, account));
      }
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
          const saved = await setState(latest, b.profile, b.step);
          if (!latest.started && b.step === 'topics' && b.profile.goal) {
            await db.prepare('UPDATE sessions SET started=1 WHERE id=?').run(latest.id);
            saved.started = 1;
          }
          if (b.step === 'email' && typeof b.followups === 'boolean') await captureDraft(saved, b.followups);
          return saved;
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
        if (typeof b?.enabled !== 'boolean') throw Error('Choose whether to allow analytics.');
        await db.prepare('UPDATE sessions SET consent=? WHERE id=?').run(Number(b.enabled), s.id);
        res.appendHeader('Set-Cookie', cookie('pf_analytics', 'off', b.enabled ? 0 : 365 * 86400));
        if (b.enabled) scheduleAnalytics(db, hash);
        return json(res, 200, { consent: b.enabled });
      }
      if (path === '/api/event' && req.method === 'POST') {
        const b = await body(req);
        if (!browserEventNames.has(b.name)) throw Error('Unknown browser event');
        const p = {};
        const stepIndex = steps.indexOf(b.step_id);
        if (stepIndex >= 0 || ['checkout', 'activation', 'confirmation', 'login', 'privacy', 'pricing', 'terms'].includes(b.step_id)) {
          p.step_id = b.step_id;
          if (stepIndex >= 0) p.step_index = stepIndex;
          p.elapsed_ms = Math.min(86400000, Math.max(0, Number(b.elapsed_ms) || 0));
        }
        if (b.name === 'cta_activated' && typeof b.cta_id === 'string' && /^[a-z-]{1,40}$/.test(b.cta_id))
          p.cta_id = b.cta_id;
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
        if (b.name === 'offer_viewed' || b.name === 'checkout_started') {
          p.plan_key = b.billing === 'monthly' ? 'personal_monthly' : offer.plan_key;
          p.offer_id = offer.id;
        }
        if (b.name === 'proof_viewed') p.proof_id = 'editorial_sample';
        await record(s, b.name, p);
        return json(res, 200, { ok: true });
      }
      if (path === '/api/recovery-sms' && req.method === 'POST') {
        if (!enabled || !smsEnabled || !allowRequest(req, 'recovery-sms', 5))
          return json(res, 429, { error: 'Text reminders are unavailable right now.' });
        const { phone, code, consent } = await body(req);
        const profile = JSON.parse(s.profile);
        if (s.step !== 'email' || !profile.email || !profile.conceptGuide?.length || consent !== true)
          throw Error('Save your email and choose text reminders first.');
        const verified = await verifyPhone(phone, code);
        if (verified) await transaction(async () => {
          const current = await editableSession(s.id, s.rev);
          if (current.step !== 'email') throw Error('Return to your email step to confirm text reminders.');
          await scheduleRecoveryTexts(current, phone);
        });
        return json(res, 200, { verified });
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
            error: 'Personalization is temporarily unavailable. Your answers are saved.',
            state: await sessionView(latest),
          });
        const preview = await currentPreview(latest);
        if (preview?.status === 'generating') await processQueue({ previewId: preview.id, drain: true });
        return json(res, 202, await sessionView(latest, account));
      }
      if (path === '/api/show/name' && req.method === 'POST') {
        if (!account || !await activeOrder(s.id))
          return json(res, 401, { error: 'Sign in to rename your coach.' });
        const { name } = await body(req);
        if (typeof name !== 'string' || !name.trim() || name.trim().length > 60 || /[\x00-\x1f\x7f]/.test(name))
          throw Error('Enter a title of up to 60 characters.');
        await transaction(async () => {
          const preview = await currentPreview(s);
          if (preview?.status !== 'ready') throw Error('Your coach is still being prepared.');
          const content = JSON.parse(preview.content);
          content.name = name.trim();
          await db.prepare('UPDATE previews SET content=? WHERE id=? AND session_id=?')
            .run(JSON.stringify(content), preview.id, s.id);
        });
        return json(res, 200, { name: name.trim() });
      }
      if (path === '/api/offer/edit' && req.method === 'POST') {
        const { revision, restore } = await body(req);
        const updated = await editOffer(s, revision, restore === true);
        return json(res, 200, await sessionView(updated));
      }
      if (path === '/api/offer' && req.method === 'POST') {
        const pv = await currentPreview(s);
        if (pv?.status !== 'ready' || !JSON.parse(pv.content).episodes)
          throw Error('Create your preview first.');
        if (!(await orderFor(s.id))?.subscription)
          await db.prepare("UPDATE sessions SET step='checkout',updated=? WHERE id=?").run(now(), s.id);
        return json(res, 200, await sessionView(await session(s.id), account));
      }
      if (path === '/api/gift-pass' && req.method === 'POST') {
        if (!enabled || !allowRequest(req, 'gift-pass', 5)) return json(res, 503, { error: 'Gift Pass checkout is temporarily unavailable.' });
        const { months, email } = await body(req);
        return json(res, 200, await beginGiftPass(months, email));
      }
      if (path === '/api/gift/subscribe' && req.method === 'POST') {
        if (!account || (await activeOrder(s.id))?.price_id !== 'gift')
          return json(res, 401, { error: 'Sign in to subscribe.' });
        const view = await sessionView(s, account);
        return json(res, 200, { ...view, step: 'checkout', library: null, gift: false, giftConversion: true });
      }
      if (path === '/api/gift' && req.method === 'POST') {
        if (!allowRequest(req, 'gift', 3) || (await currentPreview(s))?.status !== 'ready')
          return json(res, 429, { error: 'Please try again later.' });
        return json(res, 202, await inviteGift(s));
      }
      if (path === '/api/checkout' && req.method === 'POST') {
        const giftConversion = !!(account && await db.prepare(`SELECT 1 FROM (SELECT recipient FROM referral_claims UNION ALL SELECT recipient FROM gift_passes WHERE status='redeemed') WHERE recipient=?
          AND NOT EXISTS (SELECT 1 FROM orders WHERE session_id=? AND subscription IS NOT NULL)`).get(s.id, s.id));
        const reactivation = !!(account && !await activeOrder(s.id) &&
          await db.prepare('SELECT 1 FROM founding_advocates WHERE owner=?').get(s.id));
        if (!account && (await giftFor(s) || JSON.parse(s.attribution).pass)) throw Error('Activate your gift to continue.');
        if ((await currentPreview(s))?.status !== 'ready' || (s.step !== 'checkout' && !reactivation && !giftConversion))
          throw Error('Open your offer first.');
        if (!allowRequest(req, 'checkout', 8))
          return json(res, 429, { error: 'Please wait a minute before trying again.' });
        const { billing, revision } = await body(req);
        if (revision !== undefined && revision !== s.rev) throw await profileConflict(s);
        try {
          const checkout = await beginCheckout(s, billing, reactivation, giftConversion, req.headers.host);
          await record(s, 'checkout_result', { outcome: 'succeeded', stage: 'created' }, 'server');
          return json(res, 200, checkout);
        } catch (error) {
          await record(s, 'checkout_result', { outcome: 'failed', stage: 'created' }, 'server');
          throw error;
        }
      }
      if (path === '/api/checkout/confirm' && req.method === 'POST') {
        const { id } = await body(req);
        try {
          await confirmCheckout(s, id);
          await record(s, 'checkout_result', { outcome: 'succeeded', stage: 'confirmed' }, 'server');
        } catch (error) {
          await record(s, 'checkout_result', { outcome: 'failed', stage: 'confirmed' }, 'server');
          throw error;
        }
        return json(res, 200, await sessionView(await session(s.id), account));
      }
      if (path === '/api/billing' && req.method === 'POST') {
        if (!account) return json(res, 401, { error: 'Sign in to manage your subscription.' });
        const portal = await manageBilling(s);
        await record(s, 'billing_portal_opened', {}, 'server');
        return json(res, 200, portal);
      }
      if (path === '/api/billing/annual' && req.method === 'POST') {
        if (!account) return json(res, 401, { error: 'Sign in to change your plan.' });
        const portal = await manageBilling(s, true);
        await record(s, 'billing_portal_opened', {}, 'server');
        return json(res, 200, portal);
      }
      if (path === '/api/billing/cancel' && req.method === 'POST') {
        if (!account) return json(res, 401, { error: 'Sign in to manage your subscription.' });
        const portal = await manageBilling(s, false, true);
        await record(s, 'billing_portal_opened', {}, 'server');
        return json(res, 200, portal);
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
        await record(s, 'cancellation_feedback_submitted', {
          outcome: saved.outcome, reason_code: saved.reason_code, has_note: !!saved.note,
        }, 'server');
        console.info('[podforme:cancellation] feedback recorded', {
          session: hash(s.id).slice(0, 16),
          outcome: saved.outcome,
          reasonCode: saved.reason_code,
          hasNote: !!saved.note,
        });
        return json(res, 200, { reason_code: saved.reason_code, note: saved.note });
      }
      if (path === '/api/testimonial/publication' && req.method === 'POST') {
        if (!account || !await db.prepare('SELECT 1 FROM testimonials WHERE session_id=?').get(s.id))
          return json(res, 401, { error: 'Sign in to manage your recording.' });
        const { publish } = await body(req);
        if (typeof publish !== 'boolean') throw Error('Choose whether to publish your recording.');
        if (publish) {
          await db.prepare('INSERT OR IGNORE INTO testimonial_publications(owner,token,published) VALUES(?,?,?)')
            .run(s.id, randomBytes(32).toString('hex'), Date.now());
        } else await db.prepare('DELETE FROM testimonial_publications WHERE owner=?').run(s.id);
        return json(res, 200, { published: publish });
      }
      if (path === '/api/advocate/preferences' && req.method === 'POST') {
        if (!account) return json(res, 401, { error: 'Sign in to update your access.' });
        await advocatePreferences(s.id, await body(req));
        return json(res, 200, await shareStats(s.id));
      }
      if (path === '/api/episode-share' && req.method === 'POST') {
        if (!account || !await activeOrder(s.id)) return json(res, 401, { error: 'Sign in to share this session.' });
        if (!allowRequest(req, 'share', 6)) return json(res, 429, { error: 'Please wait before trying again.' });
        const { episode } = await body(req);
        const share = await publishEpisode(s.id, episode);
        if (!share) return json(res, 404, { error: 'Episode unavailable.' });
        return json(res, 200, share);
      }
      if (path === '/api/share' && req.method === 'POST') {
        if (!account || !enabled || !(await activeOrder(s.id))?.subscription)
          return json(res, 401, { error: 'Sign in to share your coach.' });
        if (!allowRequest(req, 'share', 6)) return json(res, 429, { error: 'Please wait before trying again.' });
        const { episode } = await body(req);
        return json(res, 200, await createShare(s, episode, verifiedDevice(cookies.pf_device)));
      }
      if (path === '/api/topics' && req.method === 'POST') {
        if (!account || !await activeOrder(s.id)) return json(res, 401, { error: 'Sign in to edit your coach.' });
        const changes = await body(req);
        await transaction(() => updateShowTopics(s, changes));
        return json(res, 200, await sessionView(s, account));
      }
      if (['/api/feedback', '/api/progress', '/api/episodes/retry'].includes(path) && req.method === 'POST') {
        if (!account) return json(res, 401, { error: 'Sign in to access your coach.' });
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
          let finished = false;
          await transaction(async () => {
            await db.prepare('UPDATE episodes SET position=? WHERE id=?').run(
              Math.min(b.seconds, episode.duration),
              episode.id,
            );
            await listen(episode, b.playedSeconds);
            const listening = await db.prepare('SELECT seconds FROM listening WHERE episode_id=?').get(episode.id);
            finished = episode.duration > 0 && (listening?.seconds || 0) >= episode.duration * SESSION_COMPLETION_RATIO;
            if (finished) {
              const added = await db.prepare('INSERT OR IGNORE INTO episode_completions VALUES(?)').run(episode.id);
              if (added.changes) {
                await db.prepare('INSERT INTO launch_listens VALUES(?,?)').run(episode.id, Date.now());
                await record(s, 'episode_completed', { media_id: episode.id }, 'server');
              }
              await engagementChanged(s.id);
            }
          });
          return json(res, 200, { ok: true, finished, topics: finished ? await showTopics(s) : undefined, advocacy: { ...await shareStats(s.id), available: enabled && !!(await activeOrder(s.id))?.subscription } });
        }
        if (!['more', 'less', 'save'].includes(b.value)) throw Error('Invalid feedback.');
        const saved = b.value === 'save' ? !episode.saved : !!episode.saved;
        const feedback =
          b.value === 'save' ? episode.feedback : episode.feedback === b.value ? null : b.value;
        if (b.value === 'save') {
          await db.prepare('UPDATE episodes SET saved=? WHERE id=?').run(Number(saved), episode.id);
          await record(s, 'feedback_submitted', { value: b.value }, 'server');
        } else await transaction(() => rateEpisode(s, episode, feedback));
        return json(res, 200, { feedback, saved, advocacy: { ...await shareStats(s.id), available: enabled && !!(await activeOrder(s.id))?.subscription } });
      }
      if (path === '/api/delete' && req.method === 'POST') {
        if (await orderFor(s.id) || await activeOrder(s.id))
          return json(res, 409, { error: 'Manage your subscription before deleting this account.' });
        const pvs = await db.prepare(`SELECT id FROM previews WHERE session_id=?
          UNION ALL SELECT id FROM draft_teasers WHERE session_id=?`).all(s.id, s.id);
        for (const preview of pvs) await removeRecording(preview.id, s.id);
        if (await orderFor(s.id) || await activeOrder(s.id)) return json(res, 409, { error: 'Manage your subscription before deleting this account.' });
        await transaction(async () => {
          if (await orderFor(s.id) || await activeOrder(s.id))
            throw Object.assign(Error('Manage your subscription before deleting this account.'), { status: 409 });
          for (const preview of pvs) {
            await db.prepare('DELETE FROM generation_progress WHERE id=?').run(preview.id);
            await db.prepare('DELETE FROM generation_leases WHERE id=?').run(preview.id);
          }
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
      const mediaRoute = /^\/api\/(audio|transcript)\/([^/]+)$/.exec(path);
      if (mediaRoute && req.method === 'GET') {
        const [, kind, id] = mediaRoute;
        const preview = await db.prepare("SELECT * FROM previews WHERE id=? AND session_id=? AND status='ready'")
          .get(id, s.id);
        const fields = kind === 'audio' ? 'id' : 'id,content';
        const entry = preview || (account && await db.prepare(
          `SELECT ${fields} FROM episodes WHERE id=? AND session_id=? AND status='ready'`
        ).get(id, s.id));
        const content = entry?.content && JSON.parse(entry.content);
        if (!entry || (preview && !content?.episodes))
          return json(res, 404, { error: 'Session unavailable' });
        if (kind === 'audio') return await audio(req, res, entry, s.id);
        if (typeof content?.script !== 'string' || !content.script.trim())
          return json(res, 404, { error: 'Transcript unavailable' });
        return json(res, 200, { transcript: content.script });
      }
      return json(res, 404, { error: 'Not found' });
    }
    if (path === '/sample') {
      res.writeHead(302, { Location: '/#sample' });
      return res.end();
    }
    const file =
      path === '/editorial.mjs' || path === '/src/editorial.mjs' || path === '/src/cancellation.mjs'
        ? join(root, path === '/src/cancellation.mjs' ? 'src/cancellation.mjs' : 'src/editorial.mjs')
        : path === '/' ||
            [
              '/start',
              '/pricing',
              '/preview',
              '/offer',
              '/today',
              '/login',
              '/checkout/return',
              '/subscription/confirmation',
              '/privacy',
              '/terms',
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
  if (process.env.NODE_ENV === 'production' && !enabled)
    throw Error('Production requires LIFECYCLE_EMAILS=1, an HTTPS APP_ORIGIN, RESEND_API_KEY and RESEND_FROM on the persistent Node server.');

  const host = process.env.HOST || '127.0.0.1';
  const port = Number(process.env.PORT || 5173);
  const viteDev = process.argv.includes('--dev');
  let vite = null;
  const server = http.createServer((req, res) => {
    const path = (req.url || '').split('?')[0];
    const apiRequest = path === '/api' || path.startsWith('/api/');
    if (vite && !apiRequest && path !== '/sample' && !path.startsWith('/listen/') &&
        !path.startsWith('/stack/') && !path.startsWith('/c/') && path !== '/wall' && !path.startsWith('/wall/')) {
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
  scheduleAnalytics(db, hash);
  await armAdvocacy();
  if (enabled) console.log('Lifecycle email task started.');
  server.listen(port, host, () =>
    console.log(
      'PodForMe available at http://' + host + ':' + port + (vite ? ' with Vite middleware' : ''),
    ),
  );
  if (offer.available && !mobileTest) setInterval(() => {
    void refreshSubscriptions().catch(() => console.error('Could not refresh subscriptions.'));
    void reconcileLaunch().catch(() => console.error('Could not reconcile launch payments.'));
  }, 300000).unref();
}
