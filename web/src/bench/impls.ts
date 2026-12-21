/**
 * The FFTs the Benchmark tab races, behind one small adapter each.
 *
 * Every adapter converts the input to its library's own layout once, in
 * `prepare`, so the timed `run` is the transform alone:
 *  - fftlab (mine): split-complex Float64Array, in place. `run` first copies
 *    the input into the work arrays, which costs about what writing a separate
 *    output array costs the out-of-place libraries.
 *  - fft.js: interleaved [re, im, ...] plain arrays (float64), out of place,
 *    powers of two only.
 *  - KissFFT (WebAssembly build of the C library, float32): interleaved
 *    float32 arrays in the module's heap, out of place.
 *
 * Real transforms: fft.js and KissFFT write bins 0..N/2 only; mine also fills
 * the mirrored upper half (measured at about 3 % of the STFT's time in Phase 5).
 */

import FFT from 'fft.js';
import { createPlan, type Kind } from '../fft/plan';

export type Precision = 'float64' | 'float32';

export interface Prepared {
  /** One transform of the prepared input. */
  run(): void;
  /** The last result: all N bins (complex) or bins 0..N/2 (real). */
  output(): { re: Float64Array; im: Float64Array };
  dispose(): void;
}

export interface Impl {
  id: string;
  label: string;
  precision: Precision;
  kind: Kind;
  supports(n: number): boolean;
  /** Set up a length-n transform of (re, im); im is ignored for real transforms. */
  prepare(n: number, re: Float64Array, im: Float64Array): Prepared;
}

const isPow2 = (n: number): boolean => n >= 4 && (n & (n - 1)) === 0;
const bins = (n: number, kind: Kind): number => (kind === 'complex' ? n : (n >> 1) + 1);

function splitInterleaved(
  data: ArrayLike<number>,
  count: number,
): { re: Float64Array; im: Float64Array } {
  const re = new Float64Array(count);
  const im = new Float64Array(count);
  for (let k = 0; k < count; k++) {
    re[k] = data[2 * k] ?? NaN;
    im[k] = data[2 * k + 1] ?? NaN;
  }
  return { re, im };
}

function mine(kind: Kind): Impl {
  return {
    id: `fftlab-${kind}`,
    label: 'fftlab (mine)',
    precision: 'float64',
    kind,
    supports: (n) => n >= 1,
    prepare(n, re, im) {
      const plan = createPlan(n, { kind });
      const wr = new Float64Array(n);
      const wi = new Float64Array(n);
      return {
        run() {
          wr.set(re);
          if (kind === 'complex') wi.set(im);
          plan.forward(wr, wi);
        },
        output: () => ({ re: wr.slice(0, bins(n, kind)), im: wi.slice(0, bins(n, kind)) }),
        dispose() {},
      };
    },
  };
}

function fftJs(kind: Kind): Impl {
  return {
    id: `fftjs-${kind}`,
    label: 'fft.js',
    precision: 'float64',
    kind,
    supports: isPow2,
    prepare(n, re, im) {
      const f = new FFT(n);
      const out = f.createComplexArray();
      if (kind === 'real') {
        const input = Array.from(re);
        return {
          run: () => f.realTransform(out, input),
          output: () => splitInterleaved(out, bins(n, kind)),
          dispose() {},
        };
      }
      const input = f.createComplexArray();
      for (let k = 0; k < n; k++) {
        input[2 * k] = re[k];
        input[2 * k + 1] = im[k];
      }
      return {
        run: () => f.transform(out, input),
        output: () => splitInterleaved(out, n),
        dispose() {},
      };
    },
  };
}

/** The parts of the Emscripten module that the KissFFT adapters use. */
export interface KissModule {
  HEAPF32: Float32Array;
  _malloc(bytes: number): number;
  _free(ptr: number): void;
  _kiss_fft_alloc(nfft: number, inverse: boolean, mem: number, lenmem: number): number;
  _kiss_fft(cfg: number, fin: number, fout: number): void;
  _kiss_fftr_alloc(nfft: number, inverse: boolean, mem: number, lenmem: number): number;
  _kiss_fftr(cfg: number, timedata: number, freqdata: number): void;
}

function kiss(m: KissModule, kind: Kind): Impl {
  return {
    id: `kissfft-${kind}`,
    label: 'KissFFT (WASM)',
    precision: 'float32',
    kind,
    // KissFFT's real transform needs even N.
    supports: (n) => n >= 2 && (kind === 'complex' || n % 2 === 0),
    prepare(n, re, im) {
      const count = bins(n, kind);
      const cfg =
        kind === 'complex' ? m._kiss_fft_alloc(n, false, 0, 0) : m._kiss_fftr_alloc(n, false, 0, 0);
      const inPtr = m._malloc(kind === 'complex' ? 8 * n : 4 * n);
      const outPtr = m._malloc(8 * count);
      if (!cfg || !inPtr || !outPtr) throw new Error(`KissFFT could not allocate N=${n}`);
      // Read HEAPF32 only after the mallocs: growing the heap replaces the view.
      const heap = m.HEAPF32;
      const base = inPtr >> 2;
      for (let k = 0; k < n; k++) {
        if (kind === 'complex') {
          heap[base + 2 * k] = re[k] ?? NaN;
          heap[base + 2 * k + 1] = im[k] ?? NaN;
        } else {
          heap[base + k] = re[k] ?? NaN;
        }
      }
      return {
        run:
          kind === 'complex'
            ? () => m._kiss_fft(cfg, inPtr, outPtr)
            : () => m._kiss_fftr(cfg, inPtr, outPtr),
        output: () =>
          splitInterleaved(m.HEAPF32.subarray(outPtr >> 2, (outPtr >> 2) + 2 * count), count),
        dispose() {
          m._free(outPtr);
          m._free(inPtr);
          m._free(cfg);
        },
      };
    },
  };
}

/** All contenders for one transform kind; KissFFT only if its module loaded. */
export function impls(kind: Kind, kissModule: KissModule | null): Impl[] {
  const list = [mine(kind), fftJs(kind)];
  if (kissModule) list.push(kiss(kissModule, kind));
  return list;
}
