import { cp } from 'node:fs/promises';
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
    outDir: resolve(projectRoot, 'dist'),
    emptyOutDir: true,
  },
};
