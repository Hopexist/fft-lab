/**
 * Checks that forward()/inverse() allocate nothing on the JS heap once a plan is built.
 *
 * Opt-in (FFT_GC_TEST=1), never in CI: v8's total_allocated_bytes only advances in chunks of
 * a few hundred KB, and V8 keeps re-tiering for a while after the first warm-up, so the check
 * needs many calls, a median, and a few attempts. It asserts that each plan *reaches* a
 * zero-allocation steady state. The always-on guarantee is the ESLint rule banning
 * new/array/object literals in forward, inverse and kernels.
 */
import { getHeapStatistics } from 'node:v8';
import { describe, expect, it } from 'vitest';
import { createPlan, type FFTPlan, type Kind } from '../src/fft/plan';
import { randomVec } from './helpers';

const CALLS = 50_000;
const ROUNDS = 5;
// One boxed double (HeapNumber) is 12-16 bytes, the smallest thing a hot loop could allocate.
const MAX_BYTES_PER_CALL = 8;

const ATTEMPTS = 3;

/** Best (lowest) median bytes per call over a few attempts, each after more warm-up. */
// Present at runtime (checked on Node 26) but not declared in @types/node 24.
const totalAllocated = (): number =>
  (getHeapStatistics() as unknown as { total_allocated_bytes: number }).total_allocated_bytes;

function bytesPerCall(step: () => void): number {
  let best = Infinity;
  for (let attempt = 0; attempt < ATTEMPTS && best >= MAX_BYTES_PER_CALL; attempt++) {
    for (let i = 0; i < CALLS; i++) step(); // warm-up: lets the JIT optimize the kernels
    const rounds: number[] = [];
    for (let r = 0; r < ROUNDS; r++) {
      const before = totalAllocated();
      for (let i = 0; i < CALLS; i++) step();
      rounds.push((totalAllocated() - before) / CALLS);
    }
    best = Math.min(best, rounds.sort((a, b) => a - b)[ROUNDS >> 1] ?? NaN);
  }
  return best;
}

function fwdInv(plan: FFTPlan, n: number): () => void {
  const re = randomVec(n, 1);
  const im = new Float64Array(n);
  return () => {
    plan.forward(re, im);
    plan.inverse(re, im);
  };
}

describe.skipIf(!process.env.FFT_GC_TEST)(
  'no allocation after warm-up',
  { timeout: 120_000 },
  () => {
    it('the measurement detects one small object per call', () => {
      expect(typeof totalAllocated()).toBe('number');
      let sink: unknown;
      const step = fwdInv(createPlan(64), 64);
      const leaky = (): void => {
        step();
        sink = { re: 1.5, im: 2.5 };
      };
      expect(bytesPerCall(leaky)).toBeGreaterThan(MAX_BYTES_PER_CALL);
      expect(sink).toBeDefined();
    });

    it.each([
      ['radix-4 Stockham', 256, 'complex'],
      ['mixed radix 2/3/4/5', 360, 'complex'],
      ['generic radix 7, 11', 77, 'complex'],
      ['Bluestein', 97, 'complex'],
      ['real, even', 512, 'real'],
      ['real, odd', 255, 'real'],
    ] as [string, number, Kind][])('%s, n=%i', (_name, n, kind) => {
      expect(bytesPerCall(fwdInv(createPlan(n, { kind }), n))).toBeLessThan(MAX_BYTES_PER_CALL);
    });
  },
);
