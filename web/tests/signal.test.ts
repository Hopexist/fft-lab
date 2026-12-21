import { describe, expect, it } from 'vitest';
import { WINDOW_NAMES } from '../src/dsp/windows';
import { amplitudeSpectrumDb, synthesize } from '../src/ui/signal';

const FS = 1000;
const N = 256;
const BIN = FS / N;

describe('signal builder', () => {
  it('a tone on a bin reads 20 log10(A) through every window', () => {
    const x = synthesize([{ freq: 32 * BIN, amp: 0.5 }], 0, N, FS);
    for (const w of WINDOW_NAMES) {
      expect(amplitudeSpectrumDb(x, w).db[32], w).toBeCloseTo(20 * Math.log10(0.5), 9);
    }
  });

  it('DC is not doubled', () => {
    const x = new Float64Array(N).fill(0.25);
    expect(amplitudeSpectrumDb(x, 'hann').db[0]).toBeCloseTo(20 * Math.log10(0.25), 9);
  });

  it('the default demo: leakage buries the -50 dB tone unless windowed', () => {
    const x = synthesize(
      [
        { freq: 126.9, amp: 1 },
        { freq: 175, amp: 10 ** (-50 / 20) },
      ],
      0,
      N,
      FS,
    );
    const rect = amplitudeSpectrumDb(x, 'rectangular').db;
    const hann = amplitudeSpectrumDb(x, 'hann').db;
    const quiet = Math.round(175 / BIN); // bin 45
    // Hann: the quiet tone stands well above its surroundings, near -50 dB (minus scalloping).
    expect(hann[quiet]).toBeGreaterThan(-52);
    expect(hann[quiet]).toBeLessThan(-49);
    expect((hann[quiet] ?? 0) - (hann[quiet - 3] ?? 0)).toBeGreaterThan(15);
    // Rectangular: the loud tone's leakage there is louder than the quiet tone itself.
    expect(rect[quiet - 3]).toBeGreaterThan(-35);
    expect((rect[quiet] ?? 0) - (rect[quiet - 3] ?? 0)).toBeLessThan(6);
  });

  it('tones snapped to bins leak nothing, even with no window', () => {
    const snap = (f: number): number => Math.round(f / BIN) * BIN;
    const x = synthesize(
      [
        { freq: snap(126.9), amp: 1 },
        { freq: snap(175), amp: 10 ** (-50 / 20) },
      ],
      0,
      N,
      FS,
    );
    const db = amplitudeSpectrumDb(x, 'rectangular').db;
    const [loud, quiet] = [Math.round(126.9 / BIN), Math.round(175 / BIN)];
    expect(db[loud]).toBeCloseTo(0, 9);
    expect(db[quiet]).toBeCloseTo(-50, 9);
    const rest = Array.from(db).filter((_, k) => k !== loud && k !== quiet);
    expect(Math.max(...rest)).toBeLessThan(-100); // only rounding noise is left
  });

  it('noise is seeded and scales with its level', () => {
    const a = synthesize([], 0.1, 64, FS);
    const b = synthesize([], 0.2, 64, FS);
    expect(Array.from(b)).toEqual(Array.from(a, (v) => 2 * v));
    expect(Array.from(synthesize([], 0, 8, FS))).toEqual(new Array(8).fill(0));
    const big = synthesize([], 1, 20000, FS);
    const sd = Math.sqrt(big.reduce((s, v) => s + v * v, 0) / big.length);
    expect(sd).toBeGreaterThan(0.97);
    expect(sd).toBeLessThan(1.03);
  });

  it('floors silence', () => {
    expect(Math.min(...amplitudeSpectrumDb(new Float64Array(N), 'hann', -120).db)).toBe(-120);
  });
});
