import { createHmac, timingSafeEqual } from 'node:crypto';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { db, record, session, transaction } from './store.mjs';
import { enabled, getLink } from './lifecycle.mjs';

const run = promisify(execFile);
const maxBytes = 12 * 1024 * 1024;

function verified(raw, headers) {
  const secret = process.env.RESEND_WEBHOOK_SECRET;
  const id = headers['svix-id'];
  const timestamp = headers['svix-timestamp'];
  if (!secret?.startsWith('whsec_') || !id || !/^\d+$/.test(timestamp) ||
      Math.abs(Date.now() / 1000 - Number(timestamp)) > 300) return false;
  const signature = createHmac('sha256', Buffer.from(secret.slice(6), 'base64'))
    .update(id + '.' + timestamp + '.').update(raw).digest();
  return (headers['svix-signature'] || '').split(' ').some(value => {
    if (!value.startsWith('v1,')) return false;
    const candidate = Buffer.from(value.slice(3), 'base64');
    return candidate.length === signature.length && timingSafeEqual(candidate, signature);
  });
}

async function duration(bytes) {
  const directory = await mkdtemp(join(tmpdir(), 'podforme-note-'));
  try {
    const file = join(directory, 'note');
    await writeFile(file, bytes);
    const { stdout } = await run(process.env.FFPROBE_PATH || 'ffprobe', [
      '-v', 'error', '-protocol_whitelist', 'file', '-format_whitelist', 'mov,mp3,ogg,wav,webm,matroska',
      '-show_entries', 'format=duration:stream=codec_type', '-of', 'json', file,
    ], { timeout: 10_000, maxBuffer: 64 * 1024 });
    const result = JSON.parse(stdout);
    return result.streams.some(stream => ['audio', 'video'].includes(stream.codec_type)) ? Number(result.format.duration) : 0;
  } catch {
    return 0;
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
}

export async function receiveTestimonial(raw, headers) {
  if (!enabled || !process.env.TESTIMONIAL_DOMAIN || !verified(raw, headers)) return 401;
  const event = JSON.parse(raw);
  if (event.type !== 'email.received') return 200;
  const { email_id, to, from } = event.data;
  const recipient = to.find(address => address.endsWith('@' + process.env.TESTIMONIAL_DOMAIN));
  const token = recipient?.match(/^note-([a-f0-9]{48})@/)?.[1];
  const link = token && await getLink(token);
  if (link?.kind !== 'note') return 200;
  const delivery = await db.prepare('SELECT email FROM delivery WHERE session_id=?').get(link.session_id);
  const sender = from.match(/<([^>]+)>/)?.[1] || from;
  if (sender.toLowerCase() !== delivery?.email || await db.prepare('SELECT 1 FROM testimonials WHERE session_id=?').get(link.session_id)) return 200;
  const response = await fetch('https://api.resend.com/emails/receiving/' + encodeURIComponent(email_id) + '/attachments', {
    headers: { authorization: 'Bearer ' + process.env.RESEND_API_KEY },
    signal: AbortSignal.timeout(10_000),
  });
  if (!response.ok) return 503;
  const { data } = await response.json();
  const item = data.find(file => /^(audio|video)\//.test(file.content_type) && file.size > 0 && file.size <= maxBytes);
  if (!item?.download_url?.startsWith('https://')) return 200;
  const download = await fetch(item.download_url, { signal: AbortSignal.timeout(20_000) });
  if (!download.ok) return 503;
  const chunks = [];
  let size = 0;
  for await (const chunk of download.body) {
    size += chunk.length;
    if (size > maxBytes) return 200;
    chunks.push(chunk);
  }
  const bytes = Buffer.concat(chunks);
  const seconds = await duration(bytes);
  if (!(seconds > 0 && seconds <= 15.5)) return 200;
  await transaction(async () => {
    const saved = await db.prepare('INSERT OR IGNORE INTO testimonials(session_id,received,message_id,media,mime) VALUES(?,?,?,?,?)')
      .run(link.session_id, Date.now(), email_id, bytes, item.content_type);
    if (saved.changes) await record(await session(link.session_id), 'weekend_deep_dives_unlocked', {}, 'server');
  });
  return 200;
}
