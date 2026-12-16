import { describe, expect, it } from 'vitest';
import {
  binAt,
  colorize,
  colormapLut,
  colormapLut32,
  COLORMAPS,
  formatClock,
  formatHz,
  frameAt,
  freqAt,
  linearTicks,
  logMinFreq,
  logTicks,
  poolToPixels,
  yOfFreq,
  type Geometry,
} from '../src/ui/scale';

const geom = (over: Partial<Geometry> = {}): Geometry => ({
  sampleRate: 22050,
  frameLen: 2048,
  hop: 512,
  frames: 260,
  bins: 1025,
  duration: 6,
  scale: 'linear',
  ...over,
});

describe('colormaps', () => {
  it.each(COLORMAPS)('%s has 256 opaque entries running dark to light', (name) => {
    const lut = colormapLut(name);
    expect(lut.length).toBe(1024);
    const lum = (i: number): number =>
      (lut[4 * i] ?? 0) + (lut[4 * i + 1] ?? 0) + (lut[4 * i + 2] ?? 0);
    expect(lum(255)).toBeGreaterThan(lum(0));
    for (let i = 0; i < 256; i++) expect(lut[4 * i + 3]).toBe(255);
  });

  it('viridis endpoints match matplotlib', () => {
    const lut = colormapLut('viridis');
    expect([...lut.slice(0, 3)]).toEqual([68, 1, 84]);
    expect([...lut.slice(1020, 1023)]).toEqual([253, 231, 37]);
  });

  it('colorize clips to the dB range', () => {
    const out = new Uint8ClampedArray(12);
    colorize(
      Float32Array.from([-200, -50, 10]),
      colormapLut32('grayscale'),
      -100,
      0,
      new Uint32Array(out.buffer),
    );
    expect(out[0]).toBe(0);
    expect(Math.abs((out[4] ?? NaN) - 127.5)).toBeLessThanOrEqual(0.5);
    expect(out[8]).toBe(255);
  });
});

describe('pixel mapping', () => {
  it('linear axis: top is Nyquist, bottom is 0 Hz, and yOfFreq inverts freqAt', () => {
    const g = geom();
    expect(freqAt(g, 0)).toBe(11025);
    expect(freqAt(g, 1)).toBe(0);
    expect(yOfFreq(g, freqAt(g, 0.3))).toBeCloseTo(0.3, 12);
  });

  it('log axis spans logMinFreq..Nyquist and is evenly spaced per decade', () => {
    const g = geom({ scale: 'log' });
    expect(freqAt(g, 1)).toBeCloseTo(logMinFreq(g), 9);
    expect(freqAt(g, 0)).toBeCloseTo(11025, 9);
    expect(yOfFreq(g, 100) - yOfFreq(g, 1000)).toBeCloseTo(
      yOfFreq(g, 1000) - yOfFreq(g, 10000),
      12,
    );
  });

  it('frameAt and binAt round to the nearest index and clamp', () => {
    const g = geom();
    expect(frameAt(g, 512 / 22050)).toBe(1);
    expect(frameAt(g, -1)).toBe(0);
    expect(frameAt(g, 1e9)).toBe(g.frames - 1);
    expect(binAt(g, 22050 / 2048)).toBe(1);
    expect(binAt(g, 1e9)).toBe(g.bins - 1);
  });
});

describe('poolToPixels', () => {
  it("equals a brute-force max over each pixel's frames and bins", () => {
    const g = geom({
      frames: 37,
      bins: 29,
      frameLen: 56,
      hop: 7,
      sampleRate: 100,
      duration: 2.5,
      scale: 'log',
    });
    const db = Float32Array.from(
      { length: g.frames * g.bins },
      (_, i) => Math.sin(i * 12.9898) * 50,
    );
    const w = 11;
    const h = 13;
    const px = poolToPixels(db, g, w, h);
    for (let c = 0; c < w; c++) {
      const m0 = frameAt(g, (c * g.duration) / w);
      const m1 = Math.max(m0, frameAt(g, ((c + 1) * g.duration) / w) - 1);
      for (let r = 0; r < h; r++) {
        const a = binAt(g, freqAt(g, r / h));
        const b = binAt(g, freqAt(g, (r + 1) / h));
        let best = -Infinity;
        for (let m = m0; m <= m1; m++)
          for (let k = Math.min(a, b); k <= Math.max(a, b); k++)
            best = Math.max(best, db[m * g.bins + k] ?? NaN);
        expect(px[r * w + c]).toBe(best);
      }
    }
  });

  it('keeps a one-bin, one-frame peak visible when zoomed out', () => {
    const g = geom();
    const db = new Float32Array(g.frames * g.bins).fill(-100);
    const m = 130;
    const k = binAt(g, 5000);
    db[m * g.bins + k] = 0;
    const w = 50;
    const h = 40;
    const px = poolToPixels(db, g, w, h);
    expect(Math.max(...px)).toBe(0);
    const i = px.indexOf(0);
    const col = i % w;
    const row = Math.floor(i / w);
    expect(Math.abs((col + 0.5) / w - (m * g.hop) / g.sampleRate / g.duration)).toBeLessThan(1 / w);
    expect(Math.abs((row + 0.5) / h - yOfFreq(g, 5000))).toBeLessThan(1 / h);
  });

  it('upsamples by repeating the nearest value when pixels outnumber data', () => {
    const g = geom({ frames: 2, bins: 2, frameLen: 2, hop: 1, sampleRate: 2, duration: 1 });
    const px = poolToPixels(Float32Array.from([-1, -2, -3, -4]), g, 8, 8);
    expect(px.every(Number.isFinite)).toBe(true);
    expect(new Set(px).size).toBeLessThanOrEqual(4);
  });
});

describe('ticks and labels', () => {
  it('linear ticks are round and inside the range', () => {
    expect(linearTicks(0, 11025, 5)).toEqual([0, 2000, 4000, 6000, 8000, 10000]);
    expect(linearTicks(0, 6, 6)).toEqual([0, 1, 2, 3, 4, 5, 6]);
    expect(linearTicks(5, 5, 4)).toEqual([]);
  });

  it('log ticks are 1-2-5 per decade', () => {
    expect(logTicks(20, 11025)).toEqual([20, 50, 100, 200, 500, 1000, 2000, 5000, 10000]);
  });

  it('formats', () => {
    expect(formatHz(440)).toBe('440 Hz');
    expect(formatHz(4312)).toBe('4.3 kHz');
    expect(formatHz(12000)).toBe('12 kHz');
    expect(formatClock(2.41)).toBe('0:02.4');
    expect(formatClock(185.04)).toBe('3:05.0');
  });
});
