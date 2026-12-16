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
