import { cp } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const projectRoot = resolve(fileURLToPath(new URL('.', import.meta.url)));
const publicRoot = resolve(projectRoot, 'public');

export default {
  root: publicRoot,
  publicDir: false,
  appType: 'spa',
  server: {
    allowedHosts: true,
  },
  plugins: [
    {
      name: 'podforme-api',
      apply: 'serve',
      async configureServer(server) {
        const envFile = resolve(projectRoot, '.env.local');
        if (existsSync(envFile)) process.loadEnvFile(envFile);
        const { handleRequest } = await import('./src/server.mjs');
        const { schedule } = await import('./src/jobs.mjs');
        const { armMail } = await import('./src/lifecycle.mjs');
        const { armAdvocacy } = await import('./src/advocacy.mjs');
        const { scheduleAnalytics } = await import('./src/analytics.mjs');
        const { db, hash } = await import('./src/store.mjs');
        server.middlewares.use((req, res, next) => {
          const path = (req.url || '').split('?')[0];
          if (path === '/api' || path.startsWith('/api/') || path === '/sample' ||
              path.startsWith('/listen/') || path.startsWith('/stack/') ||
              path.startsWith('/c/') || path === '/wall' || path.startsWith('/wall/')) {
            void handleRequest(req, res);
            return;
          }
          next();
        });
        // The app server starts these tasks itself when Vite runs as middleware.
        if (!server.config.server.middlewareMode) {
          await schedule();
          await armMail();
          scheduleAnalytics(db, hash);
          await armAdvocacy();
        }
      },
    },
    {
      name: 'podforme-source-modules',
      configureServer(server) {
        server.watcher.add(resolve(projectRoot, 'src'));
        server.watcher.add(publicRoot);
      },
      resolveId(id) {
        const path = id.split('?')[0];
        if (path === '/editorial.mjs') return resolve(projectRoot, 'src/editorial.mjs');
        if (path.startsWith('/src/')) return resolve(projectRoot, path.slice(1));
      },
    },
    {
      name: 'podforme-copy-media',
      apply: 'build',
      async closeBundle() {
        await cp(resolve(publicRoot, 'media'), resolve(projectRoot, 'dist/media'), {
          recursive: true,
        });
      },
    },
  ],
  build: {
    rolldownOptions: {
      input: [resolve(publicRoot, 'index.html'), resolve(publicRoot, 'interviews.html')],
    },
    outDir: resolve(projectRoot, 'dist'),
    emptyOutDir: true,
  },
};
