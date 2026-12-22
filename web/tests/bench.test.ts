import { createRequire } from 'node:module';
import { describe, expect, it } from 'vitest';
import { impls, type KissModule } from '../src/bench/impls';
import {
  measure,
  median,
  mflops,
  relativeError,
  speedups,
  withinRunSpread,
} from '../src/bench/stats';
import { naiveDft } from './helpers';

// The worker loads KissFFT's ES module build; under Node only the CommonJS build runs.
const loadKiss = createRequire(import.meta.url)(
  'kissfft-wasm/lib/kissfft.cjs',
) as () => Promise<KissModule>;
const kiss = await loadKiss();

describe('speedups', () => {
  const row = (impl: string, n: number, msPerCall: number, ok = true) => ({
    impl,
    n,
    msPerCall,
    ok,
  });

  it('takes the median and best ratio over the sizes both libraries ran', () => {
    const results = [
      ...[row('mine', 64, 1), row('mine', 256, 2), row('mine', 1024, 4), row('mine', 1009, 9)],
      ...[row('other', 64, 3), row('other', 256, 1), row('other', 1024, 8)],
    ];
    expect(speedups(results, 'mine')).toEqual([
      { impl: 'other', sizes: 3, median: 2, best: { n: 64, ratio: 3 } },
    ]);
  });

  it('leaves out results that failed their accuracy check, and libraries with none left', () => {
    const results = [
      row('mine', 64, 1),
      row('mine', 256, 1),
      row('a', 64, 9, false),
      row('a', 256, 2),
    ];
    expect(speedups([...results, row('b', 64, 5, false)], 'mine')).toEqual([
      { impl: 'a', sizes: 1, median: 2, best: { n: 256, ratio: 2 } },
    ]);
  });
});

describe('bench stats', () => {
  it('median', () => {
    expect(median([3, 1, 2])).toBe(2);
    expect(median([4, 1, 3, 2])).toBe(2.5);
    expect(() => median([])).toThrow();
  });

  it('batches fast calls until a run lasts minRunMs', () => {
    let clock = 0;
    const t = measure(
      () => (clock += 0.3),
      undefined,
      () => clock,
    );
    expect(t.inner).toBe(128); // 64 calls = 19.2 ms < 20 ms, 128 calls = 38.4 ms
    expect(t.runs).toBe(30);
    expect(t.msPerCall).toBeCloseTo(0.3, 12);
  });

  it('takes fewer runs when one call is slow', () => {
    let clock = 0;
    const t = measure(
      () => (clock += 500),
      undefined,
      () => clock,
    );
    expect(t).toEqual({ msPerCall: 500, inner: 1, runs: 5 });
  });

  it('mflops uses 5 N log2 N (complex) and half that (real)', () => {
    expect(mflops(1024, 1, 'complex')).toBeCloseTo(51.2, 12);
    expect(mflops(1024, 1, 'real')).toBeCloseTo(25.6, 12);
  });

  it('relativeError', () => {
    const a = { re: Float64Array.of(3, 0), im: Float64Array.of(4, 0) };
    const b = { re: Float64Array.of(0, 0), im: Float64Array.of(0, 0) };
    expect(relativeError(a, b)).toBe(5); // divisor floored at 1
    expect(relativeError(a, a)).toBe(0);
    expect(relativeError(a, { re: new Float64Array(1), im: new Float64Array(1) })).toBe(Infinity);
  });
});

describe('bench adapters', () => {
  const sizes = [8, 64, 1000, 1009, 1024];
  for (const kind of ['complex', 'real'] as const) {
    for (const impl of impls(kind, kiss)) {
      it(`${impl.id} matches the naive DFT`, () => {
        for (const n of sizes) {
          if (!impl.supports(n)) continue;
          const re = Float64Array.from({ length: n }, (_, i) => Math.sin(i * 1.3) + (i % 7) / 7);
          const im = Float64Array.from({ length: n }, (_, i) => Math.cos(i * 0.7));
          const p = impl.prepare(n, re, im);
          p.run();
          p.run(); // repeated runs must not drift: inputs are not overwritten
          const got = p.output();
          p.dispose();
          const want = naiveDft(re, kind === 'complex' ? im : new Float64Array(n));
          const count = got.re.length;
          expect(count).toBe(kind === 'complex' ? n : (n >> 1) + 1);
          const err = relativeError(got, {
            re: want.re.slice(0, count),
            im: want.im.slice(0, count),
          });
          expect(err, `N=${n}`).toBeLessThan(impl.precision === 'float32' ? 1e-5 : 1e-11);
        }
      });
    }
  }

  it('supports() reflects each library', () => {
    const [mineC, fftjsC, kissC] = impls('complex', kiss);
    const [, fftjsR, kissR] = impls('real', kiss);
    expect([mineC?.supports(1009), fftjsC?.supports(1000), fftjsC?.supports(1024)]).toEqual([
      true,
      false,
      true,
    ]);
    expect([kissC?.supports(1009), kissR?.supports(1009), kissR?.supports(1000)]).toEqual([
      true,
      false,
      true,
    ]);
    expect(fftjsR?.supports(2)).toBe(false);
    expect(impls('complex', null).map((i) => i.id)).toEqual(['fftlab-complex', 'fftjs-complex']);
  });
});

describe('withinRunSpread', () => {
  it('reads median/min - 1 at the median and 90th-percentile rows', () => {
    // spreads 0%, 10%, ..., 90% in shuffled order
    const rows = [3, 9, 0, 5, 1, 7, 2, 8, 4, 6].map((k) => ({
      exec_ns_median: 100 * (1 + k / 10),
      exec_ns_min: 100,
    }));
    const s = withinRunSpread(rows);
    expect(s?.median).toBeCloseTo(0.5, 12);
    expect(s?.p90).toBeCloseTo(0.9, 12);
  });

  it('is null for files without fastest samples', () => {
    expect(withinRunSpread([{ exec_ns_median: 5 }])).toBeNull();
  });
});
