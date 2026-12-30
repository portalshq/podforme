import WebSocket from 'ws';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { rename, rm, mkdtemp, readFile, writeFile } from 'node:fs/promises';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { AudioFile, FFmpegAudioMixer, GoogleCloudAudioProvider, createAudioProviderRegistryFromEnv } from '@portalshq/capability-audio';
import { googleCloudTokenProvider } from './google-cloud.mjs';
import { saveRecording, durableAudio } from './audio-storage.mjs';
import { serviceFetch } from './service-response.mjs';
import { narrationInstructions } from './instructions.mjs';

const run = promisify(execFile);
function speechProvider() {
  if (!process.env.AUDIO_SPEECH_PROVIDER) return null;
  const fetchImpl = (url, options) => serviceFetch(process.env.AUDIO_SPEECH_PROVIDER, 'speech', url, options);
  if (process.env.AUDIO_SPEECH_PROVIDER === 'google-cloud' && process.env.VERCEL) {
    return new GoogleCloudAudioProvider({
      projectId: process.env.GOOGLE_CLOUD_PROJECT,
      defaultVoiceId: process.env.GOOGLE_CLOUD_TTS_VOICE,
      defaultLanguageCode: process.env.GOOGLE_CLOUD_TTS_LANGUAGE_CODE,
      tokenProvider: googleCloudTokenProvider(),
      fetchImpl,
    });
  }
  const providers = createAudioProviderRegistryFromEnv(process.env, { fetchImpl });
  return providers.get(providers.speechProvider);
}

const provider = speechProvider();

function speak(key, script, voice = 'marin') {
  return new Promise((resolve, reject) => {
    const model = process.env.OPENAI_VOICE_MODEL || 'gpt-realtime-2.1-mini';
    const ws = new WebSocket('wss://api.openai.com/v1/realtime?model=' + encodeURIComponent(model), {
      headers: { Authorization: 'Bearer ' + key },
      handshakeTimeout: 15000,
    });
    const chunks = [];
    const send = (event) => ws.send(JSON.stringify(event));
    const timeout = setTimeout(() => ws.terminate(), 150000);
    const fail = () => {
      clearTimeout(timeout);
      ws.terminate();
      reject(Error('The recording could not be completed.'));
    };
    ws.on('error', fail);
    ws.on('close', fail);
    ws.on('message', (data) => {
      const event = JSON.parse(data.toString());
      if (event.type === 'session.created') {
        send({
          type: 'session.update',
          session: {
            type: 'realtime',
            output_modalities: ['audio'],
            instructions:
              narrationInstructions,
            audio: {
              input: { turn_detection: null },
              output: { format: { type: 'audio/pcm', rate: 24000 }, voice },
            },
          },
        });
      } else if (event.type === 'session.updated') {
        send({
          type: 'response.create',
          response: {
            conversation: 'none',
            output_modalities: ['audio'],
            input: [{ type: 'message', role: 'user', content: [{ type: 'input_text', text: script }] }],
          },
        });
      } else if (event.type === 'response.output_audio.delta') {
        chunks.push(Buffer.from(event.delta, 'base64'));
      } else if (event.type === 'error') fail();
      else if (event.type === 'response.done') {
        if (event.response.status !== 'completed' || !chunks.length) return fail();
        clearTimeout(timeout);
        resolve(Buffer.concat(chunks));
        ws.close();
      }
    });
  });
}

function sections(script) {
  const parts = [];
  let current = '';
  for (const sentence of script.split(/(?<=[.!?])\s+/)) {
    if (current && Buffer.byteLength(current + ' ' + sentence) > 1800) {
      parts.push(current);
      current = '';
    }
    current += (current ? ' ' : '') + sentence;
  }
  if (current) parts.push(current);
  if (parts.some((text) => Buffer.byteLength(text) > 4500)) throw Error('The narration needs shorter sentences.');
  return parts;
}

function checkDuration(duration, expectedMinutes) {
  if (duration < 30 || (expectedMinutes && duration < expectedMinutes * 60 * 0.72))
    throw Error('The recording ended early.');
}

async function narrateWithProvider(script, job, expectedMinutes, output, voiceId) {
  const directory = await mkdtemp(join(tmpdir(), 'podforme-audio-'));
  try {
    const parts = sections(script);
    let next = 0;
    let failure;
    // Bound concurrent speech requests and retain their original order.
    await Promise.all(Array.from({ length: Math.min(3, parts.length) }, async () => {
      while (!failure && next < parts.length) {
        const index = next++;
        try {
          const { audio } = await provider.generateSpeech({
            text: parts[index], signal: AbortSignal.timeout(90000), ...(voiceId ? { voiceId } : {}),
          });
          await writeFile(join(directory, index + '.mp3'), audio.bytes);
        } catch (error) {
          failure ||= error;
        }
      }
    }));
    if (failure) throw failure;
    const files = parts.map((_, index) => 'file ' + index + '.mp3');
    await writeFile(join(directory, 'parts.txt'), files.join('\n'));
    await run(process.env.FFMPEG_PATH || 'ffmpeg', [
      '-nostdin', '-loglevel', 'error', '-f', 'concat', '-safe', '1', '-i', 'parts.txt',
      '-af', 'loudnorm=I=-16:TP=-1.5:LRA=9', '-ar', '24000', '-ac', '1',
      '-codec:a', 'libmp3lame', '-b:a', '80k', 'episode.mp3',
    ], { cwd: directory, timeout: 90000 });
    const audio = new AudioFile({
      bytes: await readFile(join(directory, 'episode.mp3')), contentType: 'audio/mpeg', extension: 'mp3',
    });
    const duration = await new FFmpegAudioMixer({ ffprobePath: process.env.FFPROBE_PATH }).probe(audio);
    checkDuration(duration, expectedMinutes);
    if (durableAudio) await saveRecording(job, audio);
    else {
      await writeFile(output + '.part', audio.bytes, { mode: 0o600 });
      await rename(output + '.part', output);
    }
    return duration;
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
}

export async function narrate(key, script, output, expectedMinutes, job, voiceId) {
  if (provider) return narrateWithProvider(script, job, expectedMinutes, output, voiceId);
  const audio = [];
  for (const section of sections(script)) audio.push(await speak(key, section, voiceId));
  const pcm = Buffer.concat(audio);
  const duration = pcm.length / 48000;
  checkDuration(duration, expectedMinutes);
  const temporary = output + '.part';
  try {
    const encoder = spawn(
      process.env.FFMPEG_PATH || 'ffmpeg',
      [
        '-nostdin',
        '-loglevel',
        'error',
        '-y',
        '-f',
        's16le',
        '-ar',
        '24000',
        '-ac',
        '1',
        '-i',
        'pipe:0',
        '-af',
        'loudnorm=I=-16:TP=-1.5:LRA=9',
        '-ar',
        '24000',
        '-codec:a',
        'libmp3lame',
        '-b:a',
        '80k',
        '-f',
        'mp3',
        temporary,
      ],
      { stdio: ['pipe', 'ignore', 'ignore'], timeout: 90000 },
    );
    encoder.stdin.on('error', () => {});
    encoder.stdin.end(pcm);
    const [status] = await once(encoder, 'close');
    if (status !== 0) throw Error('The audio encoder failed.');
    if (durableAudio) {
      const audio = new AudioFile({
        bytes: await readFile(temporary), contentType: 'audio/mpeg', extension: 'mp3',
      });
      await saveRecording(job, audio);
    } else {
      await rename(temporary, output);
    }
    return duration;
  } finally {
    await rm(temporary, { force: true });
  }
}
