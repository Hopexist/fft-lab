/**
 * How loud each frequency band is at one moment of the clip, for the header's
 * live effects. It transforms the clip's own samples with my FFT, so what moves
 * is measured from the audio and no browser analyser is involved.
 */

import { getWindow } from '../dsp/windows';
import { createPlan } from '../fft/plan';

const N = 2048;
const LOW_HZ = 60;
const FLOOR_DB = -70;

const plan = createPlan(N, { kind: 'real' });
const taper = getWindow('hann', N);
const gain = 2 / taper.reduce((a, b) => a + b, 0); // a full-scale sine reads 0 dB
const re = new Float64Array(N);
const im = new Float64Array(N);

/** Edge i of `count` bands spaced evenly in log frequency from 60 Hz to Nyquist. */
export function bandEdge(i: number, count: number, sampleRate: number): number {
  return LOW_HZ * (sampleRate / 2 / LOW_HZ) ** (i / count);
}

/** Fill `out` with each band's peak level at time t: 0 at -70 dB or below, 1 at full scale. */
export function bandLevels(
  samples: Float32Array,
  sampleRate: number,
  t: number,
  out: Float32Array,
): void {
  const start = Math.round(t * sampleRate) - N / 2;
  for (let i = 0; i < N; i++) re[i] = (samples[start + i] ?? 0) * (taper[i] ?? 0);
  plan.forward(re, im);
  for (let b = 0; b < out.length; b++) {
    const lo = Math.round((bandEdge(b, out.length, sampleRate) * N) / sampleRate);
    const hi = Math.round((bandEdge(b + 1, out.length, sampleRate) * N) / sampleRate);
    let peak = 0;
    for (let k = lo; k <= Math.max(lo, hi - 1); k++)
      peak = Math.max(peak, Math.hypot(re[k] ?? 0, im[k] ?? 0));
    const db = 20 * Math.log10(peak * gain || 1e-9);
    out[b] = Math.min(1, Math.max(0, 1 - db / FLOOR_DB));
  }
}
