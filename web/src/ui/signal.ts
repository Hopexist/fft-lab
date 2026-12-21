/**
 * Signal builder maths for the Explainer: a sum of sinusoids plus seeded
 * Gaussian noise, and its amplitude spectrum in dB through a chosen window.
 *
 * Scaling: X_k is multiplied by 2 / sum(w) (1 / sum(w) at DC and Nyquist),
 * so a sine of amplitude A that sits exactly on a bin reads 20 log10(A) dB
 * whatever the window. Off a bin centre its peak drops (scalloping) and its
 * energy spreads into neighbouring bins (leakage); windows trade a wider
 * main lobe for much lower far sidelobes.
 */

import { getWindow, type WindowName } from '../dsp/windows';
import { rfft } from '../fft/plan';

export interface Tone {
  freq: number;
  amp: number;
}

/** Uniform [0, 1) generator from a 32-bit seed (mulberry32). */
function mulberry32(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 2 ** 32;
  };
}

/**
 * n samples at rate fs of sum(amp * sin(2 pi f t)) plus Gaussian noise with
 * standard deviation `noise`. The noise pattern depends only on the seed, so
 * moving a slider rescales it instead of redrawing it.
 */
export function synthesize(
  tones: readonly Tone[],
  noise: number,
  n: number,
  fs: number,
  seed = 1,
): Float64Array {
  const x = new Float64Array(n);
  const rand = mulberry32(seed);
  for (let i = 0; i < n; i++) {
    const t = i / fs;
    let v = 0;
    for (const { freq, amp } of tones) v += amp * Math.sin(2 * Math.PI * freq * t);
    // Box-Muller: two uniforms -> one standard normal.
    const u = 1 - rand();
    const gauss = Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * rand());
    x[i] = v + noise * gauss;
  }
  return x;
}

/** The windowed signal and its amplitude spectrum in dB (bins 0..n/2), floored at floorDb. */
export function amplitudeSpectrumDb(
  x: Float64Array,
  window: WindowName,
  floorDb = -120,
): { windowed: Float64Array; db: Float64Array } {
  const n = x.length;
  const w = getWindow(window, n);
  const windowed = x.map((v, i) => v * (w[i] ?? 0));
  const { re, im } = rfft(windowed);
  const gain = w.reduce((a, b) => a + b, 0);
  const db = new Float64Array(re.length);
  for (let k = 0; k < re.length; k++) {
    const edge = k === 0 || (n % 2 === 0 && k === n / 2);
    const amp = (Math.hypot(re[k] ?? 0, im[k] ?? 0) * (edge ? 1 : 2)) / gain;
    db[k] = Math.max(floorDb, 20 * Math.log10(amp || 1e-300));
  }
  return { windowed, db };
}
