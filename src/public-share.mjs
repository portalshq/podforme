import { randomBytes } from 'node:crypto';
import { activeOrder, db, publicSources } from './store.mjs';
import { makeClip } from './clips.mjs';
import { findShare } from './referral-events.mjs';
import { standardRate, rewardLimit } from './catalog.mjs';
import { escape } from './lifecycle.mjs';

export async function publishEpisode(owner, id) {
  if (typeof id !== 'string') return null;
  const episode = await db.prepare("SELECT * FROM episodes WHERE id=? AND session_id=? AND status='ready'").get(id, owner);
  if (!episode || episode.duration < 45) return null;
  const lookup = db.prepare('SELECT token FROM episode_shares WHERE episode_id=?');
  let share = await lookup.get(id);
  if (!share) {
    const audio = await makeClip(episode, 60);
    await db.prepare('INSERT OR IGNORE INTO episode_shares VALUES(?,?,?)').run(id, randomBytes(32).toString('hex'), audio);
    share = await lookup.get(id);
  }
  const origin = process.env.APP_ORIGIN ? new URL(process.env.APP_ORIGIN).origin : '';
  const sources = publicSources(JSON.parse(episode.content)).slice(0, 4);
  return { url: origin + '/c/' + share.token, sources };
}

function episodeCard(content, path) {
  const episode = JSON.parse(content);
  const { title, description, actionPrompt } = episode;
  const links = publicSources(episode).slice(0, 4).map(({ title, url }) =>
    `<li><a href="${escape(url)}" rel="noreferrer">${escape(title)}</a></li>`).join('');
  return `<h1>${escape(title)}</h1>
    <audio controls preload="metadata" src="${path}/audio"></audio>
    <p>${escape(description)}<br>${escape(actionPrompt || '')}</p>
    ${links ? '<ul>' + links + '</ul>' : ''}
    <p>${standardRate} · Ad-free · Private RSS</p>
    <a href="/start?utm_source=episode_clip">Build your own audio coach</a>`;
}

export async function handlePublicShare(req, res, path) {
  res.setHeader('Cache-Control', 'private, no-store');
  res.setHeader('Referrer-Policy', 'no-referrer');
  res.setHeader('Content-Security-Policy', "default-src 'none'; style-src 'unsafe-inline'; media-src 'self'; base-uri 'none'; frame-ancestors 'none'");
  const match = /^\/c\/([a-f0-9]{64})(\/audio)?$/.exec(path);
  const token = match && ['GET', 'HEAD'].includes(req.method) && match[1];
  const clip = token && await db.prepare(`SELECT e.session_id AS sender,e.content,s.audio FROM episode_shares s
    JOIN episodes e ON e.id=s.episode_id WHERE s.token=? AND e.status='ready'`).get(token);
  const share = clip || (token && await findShare(token));
  const access = share && await activeOrder(share.sender);
  if (!access || (!clip && !access.subscription)) {
    res.writeHead(404, { 'Content-Type': 'text/plain' });
    return res.end('This clip is unavailable.');
  }
  if (match[2]) {
    const bytes = Buffer.from(share.audio);
    const range = req.headers.range && /^bytes=(\d+)-(\d*)$/.exec(req.headers.range);
    if (req.headers.range && !range) {
      res.writeHead(416, { 'Content-Range': 'bytes */' + bytes.length });
      return res.end();
    }
    const start = range ? Number(range[1]) : 0;
    const end = range && range[2] ? Math.min(Number(range[2]), bytes.length - 1) : bytes.length - 1;
    if (start > end || start >= bytes.length) {
      res.writeHead(416, { 'Content-Range': 'bytes */' + bytes.length });
      return res.end();
    }
    res.writeHead(range ? 206 : 200, { 'Content-Type': 'audio/mpeg', 'Accept-Ranges': 'bytes',
      'Content-Length': end - start + 1, ...(range ? { 'Content-Range': 'bytes ' + start + '-' + end + '/' + bytes.length } : {}) });
    return res.end(req.method === 'HEAD' ? undefined : bytes.subarray(start, end + 1));
  }
  const name = share.first_name ? share.first_name + ' shared a coaching clip from ' + share.show_name + ' with you.' : 'A member shared a coaching clip from ' + share.show_name + ' with you.';
  res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
  return res.end(req.method === 'HEAD' ? undefined : `<!doctype html><html lang="en"><meta charset="utf-8">
    <meta name="viewport" content="width=device-width,initial-scale=1"><title>Shared coaching clip · PodForMe</title>
    <style>body{font:18px/1.5 system-ui;color:#102443;background:#f4f7fc;width:min(90%,34rem);margin:8vh auto}audio{width:100%}main>a{display:inline-block;background:#1547ab;color:white;padding:.8em 1.2em;border-radius:.6em;text-decoration:none}li{overflow-wrap:anywhere}</style>
    <main><strong>PodForMe</strong>${clip ? episodeCard(clip.content, path) : `<h1>${escape(name)}</h1><p>${escape(share.title)}</p>
    <p>Hear the coaching session I just finished—and build your own 14-day personal audio coach free.</p>
    <audio controls preload="none" src="${path}/audio"></audio>
    <p>Play it below, then build your own Curriculum of One free for 14 days. After that, it’s the same flat rate for everyone—${standardRate}. Cancel anytime. Your gift ends automatically.</p>
    <a href="/start?utm_source=shared_clip&amp;ref=${share.code}">Build my free coaching plan</a>
    <p>Finish two sessions or subscribe and you each get a free month. Limit of ${rewardLimit} free months per year. A unique email and verified device or payment method are required.</p>`}</main></html>`);
}

// Published notes are visible only while their owner has show access.
const wallAccess = `(EXISTS (SELECT 1 FROM orders o WHERE o.session_id=p.owner AND o.status='active' AND o.expires>?)
  OR ((EXISTS (SELECT 1 FROM referral_claims c WHERE c.recipient=p.owner AND c.gift_until>?) OR EXISTS (SELECT 1 FROM gift_passes g WHERE g.recipient=p.owner AND g.status='redeemed' AND g.expires>?))
    AND NOT EXISTS (SELECT 1 FROM orders o WHERE o.session_id=p.owner AND o.subscription IS NOT NULL)))`;

export async function handleWall(req, res, path) {
  res.setHeader('Cache-Control', 'private, no-store');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Content-Security-Policy', "default-src 'none'; style-src 'unsafe-inline'; media-src 'self'; frame-ancestors 'none'");
  if (!['GET', 'HEAD'].includes(req.method)) {
    res.writeHead(405);
    return res.end();
  }
  const match = /^\/wall\/([a-f0-9]{64})$/.exec(path);
  if (match) {
    const note = await db.prepare(`SELECT t.media,t.mime FROM testimonial_publications p
      JOIN testimonials t ON t.session_id=p.owner WHERE p.token=? AND ${wallAccess}`).get(match[1], Date.now(), Date.now(), Date.now());
    if (!note || !/^(audio|video)\/[a-zA-Z0-9.+-]+$/.test(note.mime)) {
      res.writeHead(404);
      return res.end();
    }
    const bytes = Buffer.from(note.media);
    const range = req.headers.range && /^bytes=(\d+)-(\d*)$/.exec(req.headers.range);
    const start = range ? Number(range[1]) : 0;
    const end = range && range[2] ? Math.min(Number(range[2]), bytes.length - 1) : bytes.length - 1;
    if ((req.headers.range && !range) || start > end || start >= bytes.length) {
      res.writeHead(416, { 'Content-Range': 'bytes */' + bytes.length });
      return res.end();
    }
    res.writeHead(range ? 206 : 200, { 'Content-Type': note.mime, 'Content-Length': end - start + 1,
      'Accept-Ranges': 'bytes', ...(range ? { 'Content-Range': 'bytes ' + start + '-' + end + '/' + bytes.length } : {}) });
    return res.end(req.method === 'HEAD' ? undefined : bytes.subarray(start, end + 1));
  }
  if (path !== '/wall') {
    res.writeHead(404);
    return res.end();
  }
  const notes = await db.prepare(`SELECT p.token,t.mime FROM testimonial_publications p
    JOIN testimonials t ON t.session_id=p.owner WHERE ${wallAccess} ORDER BY p.published DESC LIMIT 100`).all(Date.now(), Date.now(), Date.now());
  const clips = notes.filter(note => /^(audio|video)\/[a-zA-Z0-9.+-]+$/.test(note.mime)).map(note => {
    const tag = note.mime.startsWith('video/') ? 'video' : 'audio';
    return '<article><' + tag + ' controls preload="none" src="/wall/' + note.token + '"></' + tag + '></article>';
  }).join('');
  res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
  return res.end(req.method === 'HEAD' ? undefined : `<!doctype html><html lang="en"><meta charset="utf-8">
    <meta name="viewport" content="width=device-width,initial-scale=1"><title>Listener notes · PodForMe</title>
    <style>body{font:18px/1.5 system-ui;color:#102443;background:#f4f7fc;width:min(90%,40rem);margin:8vh auto}article{margin:1rem 0}video,audio{width:100%}</style>
    <main><a href="/">PodForMe</a><h1>Listener notes</h1>${clips || '<p>No public notes yet.</p>'}</main></html>`);
}
