import test from 'node:test';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

test('serverless generation resumes checkpoints and retries a transient failure', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'podforme-stages-'));
  try {
    await promisify(execFile)(process.execPath, ['--experimental-test-module-mocks', 'test/fixtures/generation-worker.mjs'], {
      env: { ...process.env, DATA_DIR: directory, TURSO_DATABASE_URL: '', VERCEL: '1',
        EDITORIAL_PROVIDER: '', OPENAI_API_KEY: 'test', AUDIO_SPEECH_PROVIDER: '',
        AUDIO_S3_BUCKET: '', LIFECYCLE_EMAILS: '0', NODE_ENV: 'test' },
    });
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});
