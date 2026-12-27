import { spawn } from 'node:child_process';
import { existsSync, watch } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const projectRoot = resolve(fileURLToPath(new URL('..', import.meta.url)));
const srcRoot = resolve(projectRoot, 'src');
const serverEntry = resolve(srcRoot, 'server.mjs');
const sharedClientModule = resolve(srcRoot, 'editorial.mjs');
const envFile = resolve(projectRoot, '.env.local');
if (existsSync(envFile)) process.loadEnvFile(envFile);

let child = null;
let restartTimer = null;
let restartInProgress = false;
let restartPending = false;
let isStopping = false;

function startServer() {
  const childProcess = spawn(process.execPath, [serverEntry, '--dev'], {
    cwd: projectRoot,
    env: process.env,
    stdio: 'inherit',
  });
  child = childProcess;
  childProcess.once('exit', (code, signal) => {
    if (child === childProcess) child = null;
    if (restartInProgress) {
      restartInProgress = false;
      startServer();
      if (restartPending) {
        restartPending = false;
        scheduleRestart();
      }
    } else if (!isStopping && code && code !== 0) {
      console.error(`Server exited with ${signal || 'code ' + code}. Waiting for file changes.`);
    }
  });
}

function scheduleRestart() {
  if (isStopping) return;
  if (restartTimer) clearTimeout(restartTimer);
  restartTimer = setTimeout(() => {
    restartTimer = null;
    if (isStopping) return;
    if (!child) return startServer();
    if (restartInProgress) {
      restartPending = true;
      return;
    }
    restartInProgress = true;
    child.kill('SIGTERM');
  }, 120);
}

function shutdown(signal) {
  isStopping = true;
  if (restartTimer) clearTimeout(restartTimer);
  if (child) child.kill(signal);
  process.exit(0);
}

process.on('SIGINT', () => shutdown('SIGINT'));
process.on('SIGTERM', () => shutdown('SIGTERM'));

const watcher = watch(srcRoot, { recursive: true }, (event, filename) => {
  if (!filename || resolve(srcRoot, filename) === sharedClientModule) return;
  scheduleRestart();
});
watcher.on('error', (error) => {
  console.error('Dev file watcher error:', error.message);
  shutdown('SIGTERM');
});

startServer();
