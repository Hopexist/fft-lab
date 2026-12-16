/**
 * Decide how to compute an N-point FFT: which radices, or Bluestein.
 *
 * Mirrors python/fftlab/planner.py exactly (the shared fixtures check that the
 * descriptions agree). Radix order: 4 first (one radix-4 butterfly does the
 * work of two radix-2 stages with fewer multiplies), then the remaining 2,
 * then 3, 5, then larger primes. If the largest prime factor exceeds the
 * threshold, a generic radix-p butterfly (O(p) per output) costs more than
 * Bluestein's power-of-2 convolution, so the whole transform goes there.
 */

import { checkSize } from './util';

export const DEFAULT_BLUESTEIN_THRESHOLD = 13;

export interface PlanSpec {
  readonly n: number;
  readonly radices: readonly number[];
  /** Power-of-2 convolution length M if routed to Bluestein, else null. */
  readonly bluesteinSize: number | null;
}

/** Split n into radices: as many 4s as possible, then 2, 3, 5, then other primes. */
export function factorize(n: number): number[] {
  checkSize(n);
  const factors: number[] = [];
  for (const r of [4, 2, 3, 5]) {
    while (n % r === 0) {
      factors.push(r);
      n /= r;
    }
  }
  for (let p = 7; p * p <= n; p += 2) {
    while (n % p === 0) {
      factors.push(p);
      n /= p;
    }
  }
  if (n > 1) factors.push(n);
  return factors;
}

/** Smallest power of 2 >= 2n - 1: the linear convolution length Bluestein needs. */
export function bluesteinSize(n: number): number {
  let m = 1;
  while (m < 2 * n - 1) m *= 2;
  return m;
}

export function planSpec(n: number, bluesteinThreshold = DEFAULT_BLUESTEIN_THRESHOLD): PlanSpec {
  const radices = factorize(n);
  const largestPrime = Math.max(1, ...radices.map((r) => (r === 4 ? 2 : r)));
  return {
    n,
    radices,
    bluesteinSize: largestPrime > bluesteinThreshold ? bluesteinSize(n) : null,
  };
}

/** Same text as Python's repr(fftlab.planner.plan(n)). */
export function describe(spec: PlanSpec): string {
  return spec.bluesteinSize === null
    ? `N=${spec.n} → [${spec.radices.join(', ')}]`
    : `N=${spec.n} → Bluestein(M=${spec.bluesteinSize})`;
}
