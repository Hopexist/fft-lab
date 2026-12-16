/**
 * Iterative in-place radix-2 Cooley-Tukey FFT, decimation in time.
 *
 * Split the DFT into even and odd samples: with E, O the N/2-point DFTs of
 * x[2m] and x[2m+1] and the twiddle W_N^k = exp(-2*pi*i*k/N),
 *
 *     X[k]       = E[k] + W_N^k O[k]
 *     X[k + N/2] = E[k] - W_N^k O[k]         (the butterfly)
 *
 * Recursing to length 1 scrambles the input into bit-reversed order (index n
 * with its log2(N) bits reversed), so the iterative version first permutes
 * the input with swaps, then runs log2(N) stages of N/2 butterflies in place.
 *
 * In fftlab this is Bluestein's convolution engine and the teaching version;
 * the planner routes powers of 2 to Stockham, which benchmarked no slower.
 */

import {
  checkLengths,
  conjugateKernel,
  conjugateScaleKernel,
  type FFTPlan,
  type Kind,
} from './util';

export class Radix2Plan implements FFTPlan {
  readonly kind: Kind = 'complex';
  readonly description: string;
  private readonly twRe: Float64Array;
  private readonly twIm: Float64Array;
  private readonly bitrev: Uint32Array;

  constructor(readonly n: number) {
    if (!Number.isInteger(n) || n < 1 || (n & (n - 1)) !== 0 || n > 2 ** 30) {
      throw new RangeError(`radix-2 FFT needs a power-of-2 length, got ${n}`);
    }
    this.description = `N=${n} → radix-2`;
    // W_N^k for k < N/2. A stage with block size L uses W_L^j = W_N^(j*N/L): a strided read.
    this.twRe = new Float64Array(n / 2);
    this.twIm = new Float64Array(n / 2);
    for (let k = 0; k < n / 2; k++) {
      const theta = (2 * Math.PI * k) / n;
      this.twRe[k] = Math.cos(theta);
      this.twIm[k] = -Math.sin(theta);
    }
    const bits = Math.log2(n);
    this.bitrev = new Uint32Array(n);
    for (let i = 0; i < n; i++) {
      let r = 0;
      for (let b = 0; b < bits; b++) r |= ((i >>> b) & 1) << (bits - 1 - b);
      this.bitrev[i] = r;
    }
  }

  forward(re: Float64Array, im: Float64Array): void {
    checkLengths(re, im, this.n);
    radix2Kernel(re, im, this.n, this.bitrev, this.twRe, this.twIm);
  }

  inverse(re: Float64Array, im: Float64Array): void {
    checkLengths(re, im, this.n);
    conjugateKernel(im);
    radix2Kernel(re, im, this.n, this.bitrev, this.twRe, this.twIm);
    conjugateScaleKernel(re, im, 1 / this.n);
  }
}

function radix2Kernel(
  re: Float64Array,
  im: Float64Array,
  n: number,
  bitrev: Uint32Array,
  twRe: Float64Array,
  twIm: Float64Array,
): void {
  for (let i = 0; i < n; i++) {
    const j = bitrev[i]!;
    if (j > i) {
      const tr = re[i]!;
      re[i] = re[j]!;
      re[j] = tr;
      const ti = im[i]!;
      im[i] = im[j]!;
      im[j] = ti;
    }
  }
  for (let half = 1; half < n; half *= 2) {
    const size = 2 * half;
    const step = n / size;
    for (let start = 0; start < n; start += size) {
      for (let j = 0; j < half; j++) {
        const wr = twRe[j * step]!;
        const wi = twIm[j * step]!;
        const lo = start + j;
        const hi = lo + half;
        const xr = re[hi]!;
        const xi = im[hi]!;
        const tr = wr * xr - wi * xi;
        const ti = wr * xi + wi * xr;
        const ur = re[lo]!;
        const ui = im[lo]!;
        re[lo] = ur + tr;
        im[lo] = ui + ti;
        re[hi] = ur - tr;
        im[hi] = ui - ti;
      }
    }
  }
}
