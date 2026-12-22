/** Shared plan interface and the small in-place helpers every plan uses. */

export type Kind = 'complex' | 'real';

/**
 * An FFT plan of one fixed length: tables and scratch buffers built once,
 * then `forward` / `inverse` run in place on caller-owned split-complex arrays
 * (`re[k] + i*im[k]`) of exactly length `n`, allocating nothing.
 *
 * Conventions match numpy.fft: forward is unscaled with exp(-2*pi*i*k*n/N);
 * inverse uses exp(+...) and scales by 1/N.
 */
export interface FFTPlan {
  readonly n: number;
  readonly kind: Kind;
  /** The planner's choice, e.g. "N=1500 → [4, 3, 5, 5, 5]". */
  readonly description: string;
  forward(re: Float64Array, im: Float64Array): void;
  inverse(re: Float64Array, im: Float64Array): void;
}

export function checkLengths(re: Float64Array, im: Float64Array, n: number): void {
  if (re.length !== n || im.length !== n) {
    throw new RangeError(`expected re and im of length ${n}, got ${re.length} and ${im.length}`);
  }
}

export function checkSize(n: number): void {
  if (!Number.isInteger(n) || n < 1) {
    throw new RangeError(`FFT length must be an integer >= 1, got ${n}`);
  }
}

/** im = -im: conjugation, so inverse(x) = conj(forward(conj(x))) / N. */
export function conjugateKernel(im: Float64Array): void {
  for (let i = 0; i < im.length; i++) im[i] = -im[i]!;
}

/** (re, im) = conj(re, im) * scale. */
export function conjugateScaleKernel(re: Float64Array, im: Float64Array, scale: number): void {
  for (let i = 0; i < re.length; i++) {
    re[i] = re[i]! * scale;
    im[i] = -im[i]! * scale;
  }
}

// Per octant o of the angle: does cos come from sin(phi)? And the signs of cos and sin.
const SWAP = [false, true, true, false, false, true, true, false];
const COS_SIGN = [1, 1, -1, -1, -1, -1, 1, 1];
const SIN_SIGN = [1, 1, 1, 1, -1, -1, -1, -1];

/**
 * re[i] = cos(2πk/n), im[i] = -sin(2πk/n): the twiddle W_n^k for an integer k.
 *
 * Math.cos(2πk/n) would round the angle first, and that error grows with the angle (up to
 * 6-10 eps in the twiddle). Instead, 8k = o*n + r is split exactly in integers: the angle
 * is (π/4)(o + r/n), so the part inside octant o, phi = (π/4)·r/n (or (π/4)(n-r)/n in odd
 * octants), lies in [0, π/4] and is the only thing rounded. cos/sin of every other angle
 * follow from c = cos(phi), s = sin(phi) by symmetry. Same method as python/fftlab/twiddles.py.
 */
export function twiddle(k: number, n: number, re: Float64Array, im: Float64Array, i: number): void {
  const a = ((k % n) + n) % n;
  const o = Math.floor((8 * a) / n); // exact for n < 2^40: 8a/n is never within an ulp of an integer from below
  const r = 8 * a - o * n;
  const num = o % 2 === 0 ? r : n - r;
  const phi = (Math.PI * num) / (4 * n);
  // At phi = π/4 exactly, cos and sin of the rounded π/4 differ by an ulp; both are √½.
  const c = num === n ? Math.SQRT1_2 : Math.cos(phi);
  const s = num === n ? Math.SQRT1_2 : Math.sin(phi);
  const swap = SWAP[o]!;
  re[i] = COS_SIGN[o]! * (swap ? s : c);
  im[i] = -SIN_SIGN[o]! * (swap ? c : s);
}
