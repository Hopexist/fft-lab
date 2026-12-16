/**
 * Public FFT API: cached plans plus copying convenience functions.
 *
 * ```ts
 * const plan = createPlan(1500);            // or createPlan(n, { kind: 'real' })
 * plan.forward(re, im);                     // in place, unscaled
 * plan.inverse(re, im);                     // in place, scaled by 1/N
 * ```
 *
 * **Difference from Python.** `fftlab` plans expose `execute(x)`, which returns
 * a new array and never touches its input. Here `forward` / `inverse` overwrite
 * the caller's `re` / `im` (both exactly length N) and allocate nothing once
 * the plan exists, which is what a per-frame STFT loop needs. The convenience
 * functions `fft`, `ifft`, `rfft` and `irfft` behave like Python's: they copy
 * their input, never modify it, and return new arrays.
 *
 * Routing (same as Python): the planner factors N into radices 4, 2, 3, 5,
 * then other primes, and uses Stockham mixed-radix, or Bluestein when the
 * largest prime factor exceeds the threshold (13 by default). Real plans wrap
 * a cached complex plan of length N/2 (even N) or N (odd N); see realFft.ts
 * for their in-place layout.
 *
 * Plans hold scratch buffers, so a plan is not reentrant. JavaScript is
 * single-threaded and each Worker loads its own copy of this module (and so
 * its own cache), so that only matters if a plan is called from inside its
 * own forward/inverse, which never happens here.
 */

import { BluesteinPlan } from './bluestein';
import { StockhamPlan } from './mixedRadix';
import { DEFAULT_BLUESTEIN_THRESHOLD, planSpec } from './planner';
import { RealPlan } from './realFft';
import { checkSize, type FFTPlan, type Kind } from './util';

export type { FFTPlan, Kind } from './util';

export interface PlanOptions {
  kind?: Kind;
  bluesteinThreshold?: number;
}

export const PLAN_CACHE_SIZE = 64;
const cache = new Map<string, FFTPlan>();

/** Return the (cached) plan for a length-n transform. */
export function createPlan(n: number, options: PlanOptions = {}): FFTPlan {
  const kind = options.kind ?? 'complex';
  const threshold = options.bluesteinThreshold ?? DEFAULT_BLUESTEIN_THRESHOLD;
  checkSize(n);
  if (kind !== 'complex' && kind !== 'real') {
    throw new RangeError(`kind must be 'complex' or 'real', got ${String(kind)}`);
  }
  const key = `${kind}:${n}:${threshold}`;
  const hit = cache.get(key);
  if (hit) {
    cache.delete(key); // re-insert: Map iteration order is the LRU order
    cache.set(key, hit);
    return hit;
  }
  const plan = buildPlan(n, kind, threshold);
  cache.set(key, plan);
  if (cache.size > PLAN_CACHE_SIZE) cache.delete(cache.keys().next().value!);
  return plan;
}

function buildPlan(n: number, kind: Kind, threshold: number): FFTPlan {
  if (kind === 'real') {
    const inner = createPlan(n % 2 === 0 ? n / 2 : n, { bluesteinThreshold: threshold });
    return new RealPlan(n, inner);
  }
  const spec = planSpec(n, threshold);
  return spec.bluesteinSize === null ? new StockhamPlan(n, spec.radices) : new BluesteinPlan(n);
}

export function clearPlanCache(): void {
  cache.clear();
}

export function planCacheSize(): number {
  return cache.size;
}

export interface Complex {
  re: Float64Array;
  im: Float64Array;
}

function copyPair(re: ArrayLike<number>, im: ArrayLike<number> | undefined): Complex {
  if (im !== undefined && im.length !== re.length) {
    throw new RangeError(`re and im lengths differ: ${re.length} vs ${im.length}`);
  }
  return {
    re: Float64Array.from(re),
    im: im === undefined ? new Float64Array(re.length) : Float64Array.from(im),
  };
}

/** Forward FFT of any length N >= 1. `im` defaults to zeros. Inputs are not modified. */
export function fft(re: ArrayLike<number>, im?: ArrayLike<number>): Complex {
  const out = copyPair(re, im);
  createPlan(out.re.length).forward(out.re, out.im);
  return out;
}

/** Inverse FFT, scaled by 1/N. Inputs are not modified. */
export function ifft(re: ArrayLike<number>, im?: ArrayLike<number>): Complex {
  const out = copyPair(re, im);
  createPlan(out.re.length).inverse(out.re, out.im);
  return out;
}

/** FFT of a real signal: bins 0..N/2 (numpy.fft.rfft layout). The input is not modified. */
export function rfft(x: ArrayLike<number>): Complex {
  const n = x.length;
  const plan = createPlan(n, { kind: 'real' });
  const re = Float64Array.from(x);
  const im = new Float64Array(n);
  plan.forward(re, im);
  const bins = Math.floor(n / 2) + 1;
  return { re: re.slice(0, bins), im: im.slice(0, bins) };
}

/**
 * Inverse of rfft, returning n real samples (default 2*(bins - 1)). Like
 * numpy.fft.irfft, extra bins are dropped and missing ones zero-filled.
 */
export function irfft(re: ArrayLike<number>, im: ArrayLike<number>, n?: number): Float64Array {
  if (im.length !== re.length) {
    throw new RangeError(`re and im lengths differ: ${re.length} vs ${im.length}`);
  }
  const len = n ?? 2 * (re.length - 1);
  const plan = createPlan(len, { kind: 'real' });
  const outRe = new Float64Array(len);
  const outIm = new Float64Array(len);
  const bins = Math.min(re.length, Math.floor(len / 2) + 1);
  for (let k = 0; k < bins; k++) {
    outRe[k] = re[k]!;
    outIm[k] = im[k]!;
  }
  plan.inverse(outRe, outIm);
  return outRe;
}
