import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { spectrogramDb, stft, stftShape } from '../src/dsp/stft';
import { getWindow, type WindowName } from '../src/dsp/windows';
import { relErr } from './helpers';

interface StftFixture {
  tolerance: number;
  windows: { name: WindowName; n: number; periodic: boolean; w: number[] }[];
  cases: {
    frameLen: number;
    hop: number;
    window: WindowName;
    center: boolean;
    x: number[];
    re: number[];
    im: number[];
    frames: number;
    db: number[];
  }[];
}

const fixture = JSON.parse(
  readFileSync(new URL('./fixtures/stft.json', import.meta.url), 'utf8'),
) as StftFixture;
const zeros = (n: number): Float64Array => new Float64Array(n);

describe('windows match python/fftlab', () => {
  it.each(fixture.windows)('$name n=$n periodic=$periodic', ({ name, n, periodic, w }) => {
    expect(relErr(getWindow(name, n, periodic), zeros(n), w, zeros(n))).toBeLessThan(1e-12);
  });

  it('rejects bad input', () => {
    expect(() => getWindow('hann', 0)).toThrow(RangeError);
    expect(() => getWindow('kaiser' as WindowName, 8)).toThrow(RangeError);
  });
});

describe('STFT matches python/fftlab', () => {
  it.each(fixture.cases)(
    'frameLen=$frameLen hop=$hop $window center=$center',
    ({ x, frameLen, hop, window, center, re, im, frames, db }) => {
      const opts = { frameLen, hop, window, center };
      const out = stft(x, opts);
      expect(out.frames).toBe(frames);
      expect(out.bins).toBe(Math.floor(frameLen / 2) + 1);
      expect(relErr(out.re, out.im, re, im)).toBeLessThan(fixture.tolerance);

      const progress: number[] = [];
      const spec = spectrogramDb(x, { ...opts, onProgress: (f) => progress.push(f) });
      expect(spec.db.length).toBe(db.length);
      let worst = 0;
      spec.db.forEach((v, i) => (worst = Math.max(worst, Math.abs(v - (db[i] ?? NaN)))));
      expect(worst).toBeLessThan(1e-4); // Float32 storage: ~1e-7 relative of up to 120 dB
      expect(progress.at(-1)).toBe(1);
    },
  );
});

describe('STFT shape and validation', () => {
  it('defaults: hop = frameLen/2, centred', () => {
    expect(stftShape(1000, { frameLen: 256 })).toEqual({
      frames: 1 + Math.ceil(1000 / 128),
      bins: 129,
    });
  });

  it('silence gives floorDb everywhere, not NaN (peak 0 falls back to ref 1, as in Python)', () => {
    const { db } = spectrogramDb(new Float64Array(500), { frameLen: 64, floorDb: -90 });
    expect(db.every((v) => Math.abs(v + 90) < 1e-4)).toBe(true);
  });

  it.each([
    [{ frameLen: 0 }],
    [{ frameLen: 64, hop: 0 }],
    [{ frameLen: 64, hop: 65 }],
    [{ frameLen: 64, hop: 1.5 }],
  ])('rejects %o', (opts) => {
    expect(() => stftShape(100, opts)).toThrow(RangeError);
  });

  it('rejects an empty signal and a non-negative floor', () => {
    expect(() => stftShape(0, { frameLen: 64 })).toThrow(RangeError);
    expect(() => spectrogramDb([1, 2, 3], { frameLen: 4, floorDb: 0 })).toThrow(RangeError);
  });
});
