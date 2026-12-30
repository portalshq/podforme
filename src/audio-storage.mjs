import { DeleteObjectCommand, GetObjectCommand, S3Client } from '@aws-sdk/client-s3';
import { S3AudioStorage } from '@portalshq/capability-audio';
import { awsCredentialsProvider } from '@vercel/oidc-aws-credentials-provider';
import { Readable } from 'node:stream';
import { db, hash, transaction } from './store.mjs';

const bucket = process.env.AUDIO_S3_BUCKET;
const endpoint = process.env.AUDIO_S3_ENDPOINT;
const region = process.env.AUDIO_S3_REGION || process.env.AWS_REGION || (endpoint ? 'auto' : undefined);
const databaseAudio = !!(process.env.VERCEL && process.env.TURSO_DATABASE_URL && !bucket);
const s3Enabled = !!bucket;
export const durableAudio = s3Enabled || databaseAudio;
const chunkSize = 256 * 1024;
if (s3Enabled && !region) throw Error('Set AUDIO_S3_REGION for the audio bucket.');

const roleArn = process.env.AWS_ROLE_ARN;
const credentials = process.env.VERCEL && roleArn
  ? awsCredentialsProvider({ roleArn, clientConfig: { region } })
  : undefined;
const client = s3Enabled ? new S3Client({ region, endpoint, forcePathStyle: !!endpoint, credentials }) : null;
const storage = client ? new S3AudioStorage({ bucket, region, client }) : null;
const lookup = db.prepare('SELECT * FROM audio_renditions WHERE id=? AND owner=?');

export async function recording(id, owner) {
  const item = await lookup.get(id, owner);
  if (item?.bucket === 'database') return item;
  if (item && (!client || item.bucket !== bucket))
    throw Object.assign(Error('Audio storage is unavailable.'), { status: 503 });
  return item;
}

export async function saveRecording(job, audio) {
  const key = 'podforme/private/' + hash(job.session_id).slice(0, 32) + '/' + job.id + '/audio.mp3';
  if (databaseAudio) {
    await transaction(async () => {
      await db.prepare('INSERT INTO audio_renditions VALUES(?,?,?,?,?,?)')
        .run(job.id, job.session_id, key, 'database', audio.byteLength, audio.sha256);
      const bytes = Buffer.from(audio.bytes);
      for (let offset = 0; offset < bytes.length; offset += chunkSize)
        await db.prepare('INSERT INTO recording_chunks VALUES(?,?,?)')
          .run(job.id, offset, bytes.subarray(offset, offset + chunkSize));
    });
    return;
  }
  await storage.put({ key, audio });
  try {
    await db.prepare('INSERT INTO audio_renditions VALUES(?,?,?,?,?,?)')
      .run(job.id, job.session_id, key, bucket, audio.byteLength, audio.sha256);
  } catch (error) {
    await client.send(new DeleteObjectCommand({ Bucket: bucket, Key: key }));
    throw error;
  }
}

export async function openRecording(item, start, end) {
  if (item.bucket === 'database') {
    const rows = await db.prepare(`SELECT offset,bytes FROM recording_chunks
      WHERE id=? AND offset<=? AND offset+?>? ORDER BY offset`).all(item.id, end, chunkSize, start);
    const bytes = Buffer.concat(rows.map(row => Buffer.from(row.bytes)));
    const slice = bytes.subarray(start % chunkSize, start % chunkSize + end - start + 1);
    if (slice.length !== end - start + 1 || rows.some((row, i) => row.offset !== (Math.floor(start / chunkSize) + i) * chunkSize))
      throw Error('Incomplete recording.');
    return Readable.from([slice]);
  }
  const result = await client.send(new GetObjectCommand({
    Bucket: bucket,
    Key: item.object_key,
    Range: 'bytes=' + start + '-' + end,
  }));
  if (result.Metadata?.sha256 !== item.sha256 || result.ContentLength !== end - start + 1) {
    result.Body?.destroy();
    throw Error('Invalid recording.');
  }
  return result.Body;
}

export async function removeRecording(id, owner) {
  const item = await recording(id, owner);
  if (!item) return;
  if (item.bucket !== 'database') await client.send(new DeleteObjectCommand({ Bucket: bucket, Key: item.object_key }));
  await db.prepare('DELETE FROM audio_renditions WHERE id=? AND owner=?').run(id, owner);
}
