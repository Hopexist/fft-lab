import { describe, expect, it } from 'vitest';
import { bitReverse, butterflyStages, reducedTwiddle, runButterflies } from '../src/ui/butterfly';
import { naiveDft, relErr } from './helpers';

describe('butterfly diagram data', () => {
  it('bit reversal', () => {
    expect([0, 1, 2, 3, 4, 5, 6, 7].map((i) => bitReverse(i, 3))).toEqual([0, 4, 2, 6, 1, 5, 3, 7]);
  });

  it('each stage pairs every row exactly once, L/2 apart', () => {
    for (const n of [2, 8, 16]) {
      const stages = butterflyStages(n);
      expect(stages).toHaveLength(Math.log2(n));
      stages.forEach((stage, s) => {
        const rows = stage.flatMap((b) => [b.top, b.bottom]).sort((a, b) => a - b);
        expect(rows).toEqual([...Array(n).keys()]);
        for (const b of stage) {
          expect(b.size).toBe(2 ** (s + 1));
          expect(b.bottom - b.top).toBe(b.size / 2);
          expect(b.k).toBe(b.top % (b.size / 2));
        }
      });
    }
    expect(() => butterflyStages(12)).toThrow();
  });

  it('walking the drawn butterflies computes the DFT', () => {
    for (const n of [2, 8, 16, 64]) {
      const re = Array.from({ length: n }, (_, i) => Math.sin(i * 0.9) + i / n);
      const im = Array.from({ length: n }, (_, i) => Math.cos(i * 0.4));
      const got = runButterflies(re, im);
      const want = naiveDft(re, im);
      expect(relErr(got.re, got.im, want.re, want.im)).toBeLessThan(1e-12);
    }
  });

  it('reduces twiddles to lowest terms', () => {
    expect(reducedTwiddle(2, 8)).toEqual({ k: 1, size: 4 });
    expect(reducedTwiddle(3, 8)).toEqual({ k: 3, size: 8 });
    expect(reducedTwiddle(0, 16)).toEqual({ k: 0, size: 1 });
  });
});
