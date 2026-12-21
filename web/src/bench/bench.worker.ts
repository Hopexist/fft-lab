/**
 * Runs the live benchmark off the main thread. For each size, every library
 * transforms the same seeded random input; its output is checked against
 * mine before it is timed, so a broken adapter can't post a fast time. The
 * page stops a run by terminating this worker.
 */

import kissFactory from 'kissfft-wasm/lib/kissfft.mjs';
import kissWasmUrl from 'kissfft-wasm/lib/kissfft.wasm?url';
import type { Kind } from '../fft/plan';
import { impls, type KissModule, type Precision } from './impls';
import { clockResolution, measure, mflops, relativeError } from './stats';

export interface BenchRequest {
  kind: Kind;
  sizes: number[];
}

export interface ImplInfo {
  id: string;
  label: string;
  precision: Precision;
}

export type BenchResponse =
  | { type: 'start'; resolutionMs: number; impls: ImplInfo[]; kissError: string | null }
  | {
      type: 'result';
      impl: string;
      n: number;
      msPerCall: number;
      mflops: number;
      runs: number;
      inner: number;
      error: number;
      ok: boolean;
    }
  | { type: 'skip'; impl: string; n: number; reason: string }
  | { type: 'done' }
  | { type: 'error'; message: string };

/** Largest relative error accepted before timing, by the library's precision. */
const TOLERANCE: Record<Precision, number> = { float64: 1e-9, float32: 1e-4 };

const loadKiss = kissFactory as unknown as (options: {
  locateFile: () => string;
}) => Promise<KissModule>;
const kissReady = loadKiss({ locateFile: () => kissWasmUrl }).then(
  (module) => ({ module, error: null }),
  (err: unknown) => ({ module: null, error: err instanceof Error ? err.message : String(err) }),
);

function post(msg: BenchResponse): void {
  self.postMessage(msg);
}

/** Uniform values in [-1, 1) from a fixed seed (mulberry32), the same for every library. */
function randomInput(n: number, seed: number): Float64Array {
  const out = new Float64Array(n);
  let s = seed >>> 0;
  for (let i = 0; i < n; i++) {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    out[i] = (((t ^ (t >>> 14)) >>> 0) / 2 ** 32) * 2 - 1;
  }
  return out;
}

async function run({ kind, sizes }: BenchRequest): Promise<void> {
  const { module, error } = await kissReady;
  const list = impls(kind, module);
  post({
    type: 'start',
    resolutionMs: clockResolution(),
    impls: list.map(({ id, label, precision }) => ({ id, label, precision })),
    kissError: error,
  });
  for (const n of sizes) {
    const re = randomInput(n, n);
    const im = randomInput(n, n + 1);
    let reference: { re: Float64Array; im: Float64Array } | null = null; // mine, listed first
    for (const impl of list) {
      if (!impl.supports(n)) {
        const reason = impl.id.startsWith('fftjs') ? 'powers of 2 only' : 'even N only';
        post({ type: 'skip', impl: impl.id, n, reason });
        continue;
      }
      const prepared = impl.prepare(n, re, im);
      try {
        prepared.run();
        const out = prepared.output();
        reference ??= out;
        const err = relativeError(out, reference);
        const ok = err <= TOLERANCE[impl.precision];
        const t = measure(() => prepared.run());
        post({
          type: 'result',
          impl: impl.id,
          n,
          msPerCall: t.msPerCall,
          mflops: mflops(n, t.msPerCall, kind),
          runs: t.runs,
          inner: t.inner,
          error: err,
          ok,
        });
      } finally {
        prepared.dispose();
      }
    }
  }
  post({ type: 'done' });
}

self.onmessage = (e: MessageEvent<BenchRequest>) => {
  run(e.data).catch((err: unknown) => {
    post({ type: 'error', message: err instanceof Error ? err.message : String(err) });
  });
};
