import { defineConfig } from 'vitest/config';

export default defineConfig({
  base: '/fft-lab/', // GitHub Pages serves the site from /<repo name>/
  test: {
    include: ['tests/**/*.test.ts'],
    environment: 'node',
  },
});
