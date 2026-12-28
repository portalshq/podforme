import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vitest/config';
import viteConfig from './vite.config.js';

export default defineConfig({
  ...viteConfig,
  root: fileURLToPath(new URL('.', import.meta.url)),
  test: {
    include: ['test/**/*.vitest.mjs'],
    coverage: {
      provider: 'v8',
      reportsDirectory: '.coverage',
      include: ['src/cancellation.mjs', 'public/confirmation.js'],
      thresholds: {
        statements: 95,
        branches: 95,
        functions: 95,
        lines: 95,
      },
    },
  },
});
