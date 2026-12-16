/**
 * Real-input FFT: an N-point real transform from one N/2-point complex FFT.
 *
 * For even N (h = N/2), pack z[m] = x[2m] + i*x[2m+1] and take Z = FFT_h(z).
 * Z = E + i*O, where E and O are the DFTs of the even and odd samples; their
 * spectra are Hermitian, so they separate again:
 *
 *     E[k] = (Z[k] + conj(Z[h-k])) / 2,   O[k] = (Z[k] - conj(Z[h-k])) / (2i)
 *     X[k] = E[k] + W_N^k O[k],           k = 0..h   (Z[h] means Z[0])
 *
 * The inverse runs those steps backwards. Odd N has no equal even/odd split,
 * so it uses a full N-point complex FFT (same answer, about twice the work).
 *
 * In-place layout: both arrays have length N. `forward` reads the signal from
 * `re` (`im` is ignored) and writes the full spectrum: bins 0..N/2 plus the
 * conjugate mirror X[N-k] = conj(X[k]) above N/2, so the result equals a
 * complex FFT of the same signal. The mirror costs an extra N/2 writes that
 * an STFT, which only needs bins 0..N/2, doesn't use. `inverse` reads bins
 * 0..N/2 only, ignores the imaginary parts of the DC and (even N) Nyquist
 * bins like numpy.fft.irfft, writes the signal into `re` and zeros `im`.
 */

import { checkLengths, type FFTPlan, type Kind } from './util';

export class RealPlan implements FFTPlan {
  readonly kind: Kind = 'real';
  readonly description: string;
  private readonly h: number;
  private readonly zRe: Float64Array;
  private readonly zIm: Float64Array;
  /** W_N^k for k = 0..N/2 (even N only). */
  private readonly twRe: Float64Array;
  private readonly twIm: Float64Array;

  /** `inner` must be a complex plan of length N/2 (even N) or N (odd N). */
  constructor(
    readonly n: number,
    private readonly inner: FFTPlan,
  ) {
    const expected = n % 2 === 0 ? n / 2 : n;
    if (inner.kind !== 'complex' || inner.n !== expected) {
      throw new RangeError(`real plan of length ${n} needs a complex plan of length ${expected}`);
    }
    this.description = `N=${n} real, via ${inner.description}`;
    const even = n % 2 === 0;
    this.h = even ? n / 2 : 0;
    this.zRe = new Float64Array(this.h);
    this.zIm = new Float64Array(this.h);
    this.twRe = new Float64Array(even ? this.h + 1 : 0);
    this.twIm = new Float64Array(even ? this.h + 1 : 0);
    for (let k = 0; even && k <= this.h; k++) {
      const theta = (2 * Math.PI * k) / n;
      this.twRe[k] = Math.cos(theta);
      this.twIm[k] = -Math.sin(theta);
    }
  }

  forward(re: Float64Array, im: Float64Array): void {
    checkLengths(re, im, this.n);
    const { n, h, zRe, zIm, twRe, twIm } = this;
    if (h === 0) {
      im.fill(0);
      this.inner.forward(re, im);
      return;
    }
    for (let j = 0; j < h; j++) {
      zRe[j] = re[2 * j]!;
      zIm[j] = re[2 * j + 1]!;
    }
    this.inner.forward(zRe, zIm);
    for (let k = 0; k <= h; k++) {
      const a = k % h;
      const b = (h - k) % h;
      const zr = zRe[a]!;
      const zi = zIm[a]!;
      const cr = zRe[b]!; // conj(Z[h-k]) = (cr, -ci)
      const ci = zIm[b]!;
      const er = (zr + cr) / 2;
      const ei = (zi - ci) / 2;
      // O = (Z[k] - conj(Z[h-k])) / (2i)
      const or = (zi + ci) / 2;
      const oi = -(zr - cr) / 2;
      const wr = twRe[k]!;
      const wi = twIm[k]!;
      re[k] = er + or * wr - oi * wi;
      im[k] = ei + or * wi + oi * wr;
    }
    for (let k = h + 1; k < n; k++) {
      re[k] = re[n - k]!;
      im[k] = -im[n - k]!;
    }
  }

  inverse(re: Float64Array, im: Float64Array): void {
    checkLengths(re, im, this.n);
    const { n, h, zRe, zIm, twRe, twIm } = this;
    if (h === 0) {
      im[0] = 0;
      for (let k = 1; k <= (n - 1) / 2; k++) {
        re[n - k] = re[k]!;
        im[n - k] = -im[k]!;
      }
      this.inner.inverse(re, im);
      im.fill(0);
      return;
    }
    for (let k = 0; k < h; k++) {
      // The DC and Nyquist bins of a real signal are real; drop their imaginary parts.
      const xr = re[k]!;
      const xi = k === 0 ? 0 : im[k]!;
      const mr = re[h - k]!; // X[k+h] = conj(X[h-k]) for a real signal
      const mi = k === 0 ? 0 : -im[h - k]!;
      const er = (xr + mr) / 2;
      const ei = (xi + mi) / 2;
      // O = (X[k] - X[k+h]) / 2 * conj(W_N^k)
      const dr = (xr - mr) / 2;
      const di = (xi - mi) / 2;
      const wr = twRe[k]!;
      const wi = -twIm[k]!;
      const or = dr * wr - di * wi;
      const oi = dr * wi + di * wr;
      // Z = E + i*O
      zRe[k] = er - oi;
      zIm[k] = ei + or;
    }
    this.inner.inverse(zRe, zIm);
    for (let j = 0; j < h; j++) {
      re[2 * j] = zRe[j]!;
      re[2 * j + 1] = zIm[j]!;
    }
    im.fill(0);
  }
}
