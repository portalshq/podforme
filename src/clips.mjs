import { spawn } from 'node:child_process';
import { createWriteStream } from 'node:fs';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pipeline } from 'node:stream/promises';
import { media } from './store.mjs';
import { recording, openRecording } from './audio-storage.mjs';

async function render(args, cwd) {
  const child = spawn(process.env.FFMPEG_PATH || 'ffmpeg', ['-hide_banner', '-loglevel', 'error', '-nostdin', ...args], {
    cwd, stdio: ['ignore', 'ignore', 'ignore'], timeout: 45_000,
  });
  const done = new Promise((resolve, reject) => {
    child.once('error', reject);
    child.once('close', code => code === 0 ? resolve() : reject(Error('Could not render listening clip')));
  });
  await done;
}

export async function makeClip(episode, length) {
  const item = await recording(episode.id, episode.session_id);
  const directory = await mkdtemp(join(tmpdir(), 'podforme-clip-'));
  try {
    const input = item ? join(directory, 'source.mp3') : join(media, episode.id + '.mp3');
    if (item) await pipeline(await openRecording(item, 0, item.size - 1), createWriteStream(input));
    await render(['-i', input, '-t', String(length), '-vn', '-codec:a', 'libmp3lame',
      '-b:a', '96k', 'clip.mp3'], directory);
    return await readFile(join(directory, 'clip.mp3'));
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
}

function wrap(text, limit) {
  const lines = [];
  for (const word of text.split(/\s+/)) {
    if (!lines.length || lines.at(-1).length + word.length + 1 > limit) lines.push(word);
    else lines[lines.length - 1] += ' ' + word;
  }
  return lines.slice(0, 4).join('\n');
}

export async function learningCard(episode, referral) {
  const { title, topics, script } = JSON.parse(episode.content);
  const directory = await mkdtemp(join(tmpdir(), 'podforme-card-'));
  try {
    const quote = script.match(/^[^.!?]+[.!?]/)?.[0] || script;
    const fields = [
      ['brand', 'P O D F O R M E', 32, 85, '0x8bb5ff'],
      ['heading', 'My 2027 Learning Stack', 66, 182, 'white'],
      ['topics', wrap(topics.join('   /   '), 41), 36, 312, '0x8bb5ff'],
      ['title', wrap(title, 30), 51, 469, 'white'],
      ['quote', wrap(quote, 44), 34, 740, '0xdce8ff'],
      ['url', new URL(referral).hostname, 32, 990, '0x8bb5ff'],
    ];
    const filters = [];
    for (const [name, text, size, y, color] of fields) {
      await writeFile(join(directory, name), text);
      filters.push('drawtext=textfile=' + name + ':expansion=none:fontcolor=' + color +
        ':fontsize=' + size + ':x=80:y=' + y + ':line_spacing=12');
    }
    const audio = await makeClip(episode, 20);
    await writeFile(join(directory, 'excerpt.mp3'), audio);
    await render(['-f', 'lavfi', '-i', 'color=c=0x0b1934:s=1080x1080', '-vf', filters.join(','),
      '-frames:v', '1', '-threads', '1', 'card.png'], directory);
    await render(['-loop', '1', '-framerate', '15', '-i', 'card.png', '-i', 'excerpt.mp3',
      '-filter_complex', '[1:a]showwaves=s=920x76:mode=cline:rate=15:colors=0x639aff[wave];[0:v][wave]overlay=80:905:shortest=1',
      '-t', '20', '-c:v', 'libx264', '-threads', '2', '-preset', 'veryfast', '-pix_fmt', 'yuv420p',
      '-c:a', 'aac', '-movflags', '+faststart', 'clip.mp4'], directory);
    return { image: await readFile(join(directory, 'card.png')), video: await readFile(join(directory, 'clip.mp4')) };
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
}
