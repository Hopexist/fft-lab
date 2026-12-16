import { expect, test } from 'vitest';
import config from '../vite.config';

test('site is served from the GitHub Pages repo path', () => {
  expect(config.base).toBe('/fft-lab/');
});
