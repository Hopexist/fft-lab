import { describe, expect, it } from 'vitest';
import { twiddle } from '../src/fft/util';

const EPS = 2 ** -53;

function roots(ks: number[], n: number): { re: Float64Array; im: Float64Array } {
  const re = new Float64Array(ks.length);
  const im = new Float64Array(ks.length);
  ks.forEach((k, i) => twiddle(k, n, re, im, i));
  return { re, im };
}

const range = (n: number): number[] => Array.from({ length: n }, (_, i) => i);

describe('twiddle', () => {
  it.each([1, 3, 5, 8, 12, 1000, 1024, 4096, 2 * 65537])('is close to Math.cos/sin, n=%i', (n) => {
    const { re, im } = roots(range(n), n);
    for (let k = 0; k < n; k++) {
      const theta = (2 * Math.PI * k) / n;
      expect(Math.abs((re[k] ?? NaN) - Math.cos(theta))).toBeLessThan(16 * EPS);
      expect(Math.abs((im[k] ?? NaN) + Math.sin(theta))).toBeLessThan(16 * EPS);
    }
  });

  it.each([8, 1000, 4096])('keeps the symmetries bit-exact, n=%i', (n) => {
    const w = roots(range(n), n);
    const mirror = roots(
      range(n).map((k) => n - k),
      n,
    );
    const half = roots(
      range(n).map((k) => k + n / 2),
      n,
    );
    // === so that +0 and -0 count as equal; everything else must match bit for bit
    const same = (a: Float64Array, b: Float64Array, sign: number): boolean =>
      a.every((v, k) => v === sign * (b[k] ?? NaN));
    expect(same(mirror.re, w.re, 1)).toBe(true); // W^(n-k) = conj(W^k)
    expect(same(mirror.im, w.im, -1)).toBe(true);
    expect(same(half.re, w.re, -1)).toBe(true); // W^(k+n/2) = -W^k
    expect(same(half.im, w.im, -1)).toBe(true);
  });

  it('is exact on the axes and reduces negative k', () => {
    const { re, im } = roots([0, 1, 2, 3, -1, 7], 4);
    expect([...re].map((v) => v + 0)).toEqual([1, 0, -1, 0, 0, 0]);
    expect([...im].map((v) => v + 0)).toEqual([0, -1, 0, 1, 1, 1]);
  });
});
