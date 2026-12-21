import { defineConfig } from 'vitest/config';

export default defineConfig({
  base: '/fft-lab/', // GitHub Pages serves the site from /<repo name>/
  worker: { format: 'es' }, // module workers, so the benchmark worker can load kissfft's .wasm
  test: {
    include: ['tests/**/*.test.ts'],
    environment: 'node',
  },
});
