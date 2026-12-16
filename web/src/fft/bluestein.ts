/**
 * Bluestein's algorithm (chirp-z): an N-point DFT for any N via a
 * power-of-2 convolution.
 *
 * The identity n*k = (n^2 + k^2 - (k - n)^2) / 2 turns the DFT kernel into
 * chirps. With c[n] = exp(-i*pi*n^2/N):
 *
 *     X[k] = c[k] * sum_n (x[n] c[n]) * conj(c[k - n])
 *
 * a linear convolution of a[n] = x[n] c[n] with b[m] = conj(c[m]) over lags
 * -(N-1)..(N-1). Zero-padding to M >= 2N - 1 (a power of 2) and wrapping the
 * negative lags to the end (b[M - m] = b[m]) makes the circular convolution
 * equal the linear one, so radix-2 does it: a * b = ifft_M(fft_M(a) fft_M(b)).
 * fft_M(b) is computed once in the constructor. Same as python/fftlab/bluestein.py.
 */

import { bluesteinSize } from './planner';
import { Radix2Plan } from './radix2';
import {
  checkLengths,
  conjugateKernel,
  conjugateScaleKernel,
  type FFTPlan,
  type Kind,
} from './util';

export class BluesteinPlan implements FFTPlan {
  readonly kind: Kind = 'complex';
  readonly description: string;
  readonly m: number;
  private readonly radix2: Radix2Plan;
  private readonly chirpRe: Float64Array;
  private readonly chirpIm: Float64Array;
  private readonly kernelRe: Float64Array;
  private readonly kernelIm: Float64Array;
  private readonly workRe: Float64Array;
  private readonly workIm: Float64Array;

  constructor(readonly n: number) {
    if (!Number.isInteger(n) || n < 1 || n > 2 ** 26) {
      // shortcut: n^2 must stay exact in float64 for the chirp phase; tile it if N > 2^26 is ever needed.
      throw new RangeError(`Bluestein length must be an integer in 1..2^26, got ${n}`);
    }
    this.m = bluesteinSize(n);
    this.description = `N=${n} → Bluestein(M=${this.m})`;
    this.radix2 = new Radix2Plan(this.m);
    this.chirpRe = new Float64Array(n);
    this.chirpIm = new Float64Array(n);
    for (let k = 0; k < n; k++) {
      // c[k] has period 2N in k^2, so reduce first: k^2 itself loses phase precision.
      const theta = (Math.PI * ((k * k) % (2 * n))) / n;
      this.chirpRe[k] = Math.cos(theta);
      this.chirpIm[k] = -Math.sin(theta);
    }
    this.kernelRe = new Float64Array(this.m);
    this.kernelIm = new Float64Array(this.m);
    for (let k = 0; k < n; k++) {
      this.kernelRe[k] = this.chirpRe[k]!;
      this.kernelIm[k] = -this.chirpIm[k]!;
      if (k > 0) {
        this.kernelRe[this.m - k] = this.chirpRe[k]!;
        this.kernelIm[this.m - k] = -this.chirpIm[k]!;
      }
    }
    this.radix2.forward(this.kernelRe, this.kernelIm);
    this.workRe = new Float64Array(this.m);
    this.workIm = new Float64Array(this.m);
  }

  forward(re: Float64Array, im: Float64Array): void {
    checkLengths(re, im, this.n);
    this.chirpKernel(re, im);
  }

  inverse(re: Float64Array, im: Float64Array): void {
    checkLengths(re, im, this.n);
    conjugateKernel(im);
    this.chirpKernel(re, im);
    conjugateScaleKernel(re, im, 1 / this.n);
  }

  private chirpKernel(re: Float64Array, im: Float64Array): void {
    const { n, chirpRe, chirpIm, kernelRe, kernelIm, workRe, workIm } = this;
    workRe.fill(0);
    workIm.fill(0);
    for (let k = 0; k < n; k++) {
      const cr = chirpRe[k]!;
      const ci = chirpIm[k]!;
      const xr = re[k]!;
      const xi = im[k]!;
      workRe[k] = xr * cr - xi * ci;
      workIm[k] = xr * ci + xi * cr;
    }
    this.radix2.forward(workRe, workIm);
    for (let k = 0; k < this.m; k++) {
      const ar = workRe[k]!;
      const ai = workIm[k]!;
      const br = kernelRe[k]!;
      const bi = kernelIm[k]!;
      workRe[k] = ar * br - ai * bi;
      workIm[k] = ar * bi + ai * br;
    }
    this.radix2.inverse(workRe, workIm);
    for (let k = 0; k < n; k++) {
      const cr = chirpRe[k]!;
      const ci = chirpIm[k]!;
      const yr = workRe[k]!;
      const yi = workIm[k]!;
      re[k] = yr * cr - yi * ci;
      im[k] = yr * ci + yi * cr;
    }
  }
}
