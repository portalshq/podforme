import { randomBytes } from 'node:crypto';
import { statSync } from 'node:fs';
import { join } from 'node:path';
import { activeOrder, currentPreview, db, hash, media, orderFor, publicSources, record, session, transaction } from './store.mjs';
import { getLink, day, escape, markOpened, redeemGift, rateEpisode, enabled } from './lifecycle.mjs';
import { enqueueEpisode, processQueue } from './jobs.mjs';
import { newDevice, verifiedDevice } from './advocacy.mjs';
import { manageBilling, offer } from './billing.mjs';

const origin = process.env.APP_ORIGIN ? new URL(process.env.APP_ORIGIN).origin : '';
const page = (res, title, content, meta = '') => {
  res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
  res.end(`<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
    <title>${escape(title)} · PodForMe</title>${meta}
    <style>body{background:#f4f7fc;color:#0d2040;font:17px/1.5 system-ui;margin:8vh auto;width:min(90%,32rem)}
    h1{font-size:1.75rem;line-height:1.2}button,a{color:#1547ab;font:inherit}button{border:0;background:#1547ab;color:white;padding:.8em 1.4em;border-radius:.6em;cursor:pointer}video{width:100%;border-radius:1rem}</style>
    <main><strong>PodForMe</strong><h1>${escape(title)}</h1>${content}</main></html>`);
};

function missing(res) {
  res.writeHead(404, { 'Content-Type': 'text/plain' });
  res.end('This link is unavailable or has expired.');
}

function redirect(res, location) {
  res.writeHead(303, { Location: location });
  res.end();
}

async function feed(req, res, s, path, episodeId, audio) {
  const episodes = await db.prepare(`SELECT e.*, a.size FROM episodes e
    LEFT JOIN audio_renditions a ON a.id=e.id AND a.owner=e.session_id
    WHERE e.session_id=? AND e.status='ready' ORDER BY e.day DESC`).all(s.id);
  if (episodeId) {
    const episode = episodes.find(e => e.id === episodeId);
    if (!episode) return missing(res);
    if (req.method === 'GET') await record(s, 'private_feed_audio_requested', { media_id: episode.id }, 'server');
    return audio(req, res, episode, s.id);
  }
  if (req.method === 'GET') await record(s, 'private_feed_requested', {}, 'server');
  const show = JSON.parse((await currentPreview(s)).content);
  const items = episodes.map(ep => {
    const content = JSON.parse(ep.content);
    const { title, description } = content;
    const sources = publicSources(content).slice(0, 4).map(source => source.title + ' ' + source.url);
    const notes = [description, content.actionPrompt, ...sources].filter(Boolean).join('\n\n');
    const size = ep.size ?? statSync(join(media, ep.id + '.mp3')).size;
    return `<item><title>${escape(title)}</title><description>${escape(notes)}</description>
      <guid isPermaLink="false">${ep.id}</guid><pubDate>${new Date(ep.created).toUTCString()}</pubDate>
      <enclosure url="${origin + path + '/' + ep.id}" length="${size}" type="audio/mpeg"/>
      <itunes:duration>${Math.round(ep.duration)}</itunes:duration></item>`;
  });
  res.writeHead(200, { 'Content-Type': 'application/rss+xml; charset=utf-8' });
  res.end(`<?xml version="1.0" encoding="UTF-8"?><rss version="2.0" xmlns:itunes="http://www.itunes.com/dtds/podcast-1.0.dtd">
    <channel><title>${escape(show.name)}</title><description>${escape(show.description)}</description>
    <link>${origin}/today</link><itunes:block>Yes</itunes:block>${items.join('')}</channel></rss>`);
}

async function card(req, res, card, privatePath, part) {
  if (!card || card.expires < Date.now()) return missing(res);
  const path = privatePath || '/stack/' + card.code;
  if (part === 'image' || part === 'video') {
    res.writeHead(200, { 'Content-Type': part === 'image' ? 'image/png' : 'video/mp4' });
    return res.end(Buffer.from(card[part]));
  }
  if (privatePath && req.method === 'POST') {
    await transaction(async () => {
      const update = await db.prepare('UPDATE learning_cards SET published=1 WHERE code=? AND published=0').run(card.code);
      if (update.changes) await record(await session(card.session_id), 'public_share_requested', { source_product: 'podforme' }, 'server');
    });
    return redirect(res, path);
  }
  const link = origin + '/stack/' + card.code;
  const share = encodeURIComponent(link);
  const content = `<video controls playsinline poster="${path}/image" src="${path}/video"></video>
    <p><a download="learning-stack.png" href="${path}/image">Save card</a> · <a download="learning-stack.mp4" href="${path}/video">Save video</a></p>`;
  if (privatePath && !card.published) return page(res, 'My Audio Coaching Stack',
    content + '<form method="post"><p>Anyone with the link will be able to see this card and play your clip.</p><button>Publish to share</button></form>');
  const ref = await db.prepare('SELECT code FROM campaign_links WHERE sender=? UNION ALL SELECT code FROM referrals WHERE sender=? LIMIT 1').get(card.session_id, card.session_id);
  const actions = privatePath ? `<p><a href="https://www.linkedin.com/sharing/share-offsite/?url=${share}">LinkedIn</a> ·
    <a href="https://twitter.com/intent/tweet?url=${share}">X</a> · <a href="https://wa.me/?text=${share}">WhatsApp</a></p>` :
    `<a href="/start?utm_source=learning_stack&amp;ref=${ref.code}">Create your own audio coach</a>`;
  return page(res, 'My Audio Coaching Stack', content + actions,
    `<meta property="og:title" content="My Audio Coaching Stack"><meta property="og:image" content="${link}/image">`);
}

export async function handleLink(req, res, path, cookie, audio) {
  res.setHeader('Cache-Control', 'private, no-store');
  res.setHeader('Referrer-Policy', 'no-referrer');
  res.setHeader('X-Robots-Tag', 'noindex, nofollow');
  res.setHeader('Content-Security-Policy', "default-src 'none'; style-src 'unsafe-inline'; img-src 'self'; media-src 'self'; form-action 'self'; frame-ancestors 'none'");
  const [, section, token, part, extra] = path.split('/');
  if (extra || !/^[a-f0-9]{64}$/.test(token) || !['GET', 'HEAD', 'POST'].includes(req.method)) return missing(res);
  if (req.method === 'POST' && req.headers.origin && req.headers.origin !== origin) return missing(res);
  if (section === 'stack') {
    if (!enabled || req.method === 'POST') return missing(res);
    return card(req, res, await db.prepare('SELECT * FROM learning_cards WHERE code=? AND published=1').get(token), null, part);
  }
  const link = await getLink(token);
  if (!link || (!enabled && !['preview', 'preview-offer'].includes(link.kind))) return missing(res);
  const s = await session(link.session_id);
  if (!s) return missing(res);
  const order = await activeOrder(s.id);
  const { kind } = link;
  if (kind === 'preview' || kind === 'preview-offer') {
    const preview = await db.prepare("SELECT * FROM previews WHERE id=? AND session_id=? AND status='ready'").get(link.episode, s.id);
    if (!preview) return missing(res);
    if (part === 'audio' && req.method !== 'POST') return audio(req, res, preview, s.id);
    if (part) return missing(res);
    const canResume = kind === 'preview-offer' && offer.available && s.step === 'checkout' &&
      !order && !(await orderFor(s.id))?.subscription && (await currentPreview(s))?.id === preview.id;
    if (req.method === 'POST') {
      if (!canResume || req.headers.origin !== origin) return missing(res);
      if (/(?:^|;\s*)pf_login=/.test(req.headers.cookie || '')) {
        return page(res, 'Access your coach', '<p>Use a private window to keep your current account signed in.</p>');
      }
      res.setHeader('Set-Cookie', cookie('pf_session', s.id));
      return redirect(res, '/offer');
    }
    const action = canResume
      ? '<form method="post"><p>Annual plan · $' + offer.annual_cents / 100 + ' per year</p><button>Review my coach and plans</button></form>'
      : order ? '<p><a href="/login">Sign in to listen</a></p>' : '';
    return page(res, 'Your free preview', '<audio controls src="/listen/' + token + '/audio"></audio>' + action);
  }
  if (kind === 'feed' && order && req.method !== 'POST') return feed(req, res, s, '/listen/' + token, part, audio);
  if (kind === 'share' && order)
    return card(req, res, await db.prepare('SELECT * FROM learning_cards WHERE session_id=?').get(s.id), '/listen/' + token, part);
  if (part || kind === 'note' || (!order && !['stop', 'resume', 'gift', 'pass'].includes(kind))) return missing(res);
  const labels = { more: 'Mark Useful', less: 'Less like this', play: 'Start session', resume: 'Resume session',
    stop: 'Stop follow-ups', annual: 'Review annual billing', pass: 'Build my coach', gift: 'Activate my gift', referral: 'Share a clip' };
  const clicked = req.method === 'GET' && req.headers['sec-fetch-user'] === '?1' && ['play', 'resume'].includes(kind);
  if (!clicked && req.method !== 'POST')
    return page(res, labels[kind], '<form method="post"><button>' + labels[kind] + '</button></form>');
  if (kind === 'stop') {
    await db.prepare('UPDATE delivery SET stopped=1 WHERE email=(SELECT email FROM delivery WHERE session_id=?)').run(s.id);
    return page(res, 'Follow-ups stopped', '<p>You’ll still receive essential account emails.</p>');
  }
  if (kind === 'pass') {
    res.setHeader('Set-Cookie', [cookie('pf_session', s.id), cookie('pf_login', '', 0)]);
    return redirect(res, '/start');
  }
  if (kind === 'resume') {
    if (order || (await orderFor(s.id))?.subscription) return redirect(res, '/login');
    res.setHeader('Set-Cookie', [cookie('pf_session', s.id), cookie('pf_login', '', 0)]);
    return redirect(res, '/offer');
  }
  if (kind === 'referral') {
    const login = randomBytes(32).toString('hex');
    await transaction(async () => {
      if (!(await db.prepare('DELETE FROM mail_links WHERE digest=?').run(link.digest)).changes) throw Error('Link already used.');
      await db.prepare('INSERT INTO logins VALUES(?,?,?)').run(hash(login), s.id, Date.now() + 30 * day);
    });
    res.setHeader('Set-Cookie', [cookie('pf_login', login), cookie('pf_session', '', 0)]);
    return redirect(res, '/today?share=1' + (link.episode ? '&episode=' + encodeURIComponent(link.episode) : ''));
  }
  if (kind === 'annual') {
    const portal = await manageBilling(s, true);
    return redirect(res, portal.url);
  }
  if (kind === 'more' || kind === 'less') {
    const episode = await db.prepare("SELECT * FROM episodes WHERE id=? AND session_id=? AND status='ready'").get(link.episode, s.id);
    if (!episode) return missing(res);
    await transaction(async () => {
      await db.prepare('DELETE FROM mail_links WHERE digest=?').run(link.digest);
      await rateEpisode(s, episode, kind);
    });
    return page(res, 'Thanks for the feedback', '<p>We’ll use this when planning your next episode.</p>');
  }
  const login = randomBytes(32).toString('hex');
  const currentDevice = req.headers.cookie?.match(/(?:^|; *)pf_device=([^;]+)/)?.[1];
  const device = verifiedDevice(currentDevice) ? currentDevice : newDevice();
  await transaction(async () => {
    if (!(await db.prepare('DELETE FROM mail_links WHERE digest=?').run(link.digest)).changes) throw Error('Link already used.');
    if (kind === 'play') await markOpened(link.episode);
    if (kind === 'gift') {
      await redeemGift(s, verifiedDevice(device));
      await enqueueEpisode(s);
    }
    await db.prepare('INSERT INTO logins VALUES(?,?,?)').run(hash(login), s.id, Date.now() + 30 * day);
    await record(s, 'email_player_opened', { kind }, 'server');
  });
  if (kind === 'gift') await processQueue();
  res.setHeader('Set-Cookie', [cookie('pf_login', login), cookie('pf_session', '', 0),
    cookie('pf_device', device, 365 * 86400)]);
  return redirect(res, kind === 'gift' ? '/today' : '/today?episode=' + link.episode);
}
