/**
 * Mixed-radix Cooley-Tukey FFT for any N (Stockham autosort), split-complex.
 *
 * The state before each stage is an array A of shape (L, r), L * r = N:
 *
 *     A[k, j] = length-L DFT of the strided subsequence x[j], x[j + r], x[j + 2r], ...
 *
 * It starts at L = 1, r = N and ends at L = N, r = 1. A radix-p stage merges p
 * subsequences: with r' = r / p and output index k + L*t,
 *
 *     A'[k + L*t, j'] = sum_s W_p^(s*t) * ( W_(pL)^(s*k) * A[k, j' + r'*s] )
 *                       \- butterfly -/   \------------ twiddle ------------/
 *
 * Reading A[k, s*r' + j'] and writing A'[(k + L*t)*r' + j'] into a second
 * buffer sorts the output as it goes, so no digit-reversal pass is needed.
 * Stages ping-pong between the caller's arrays and one scratch pair owned by
 * the plan; an odd stage count ends with one copy back. Butterflies for
 * p = 2, 3, 4, 5 are written out; other primes use a p x p DFT matrix.
 * Same algorithm and stage order as python/fftlab/mixed_radix.py.
 */

import {
  checkLengths,
  conjugateKernel,
  conjugateScaleKernel,
  type FFTPlan,
  type Kind,
} from './util';

interface Stage {
  readonly p: number;
  readonly L: number;
  /** r' = r / p: output stride, the length of each new subsequence block. */
  readonly m: number;
  /** W_(pL)^(s*k) at index k*p + s. */
  readonly twRe: Float64Array;
  readonly twIm: Float64Array;
  /** W_p^(t*s) at index t*p + s, for radices without a hand-written butterfly. */
  readonly dftRe: Float64Array | null;
  readonly dftIm: Float64Array | null;
}

const SQRT3_2 = Math.sqrt(3) / 2;
const C1 = Math.cos((2 * Math.PI) / 5);
const C2 = Math.cos((4 * Math.PI) / 5);
const S1 = Math.sin((2 * Math.PI) / 5);
const S2 = Math.sin((4 * Math.PI) / 5);

export class StockhamPlan implements FFTPlan {
  readonly kind: Kind = 'complex';
  readonly description: string;
  private readonly stages: readonly Stage[];
  private readonly bufRe: Float64Array;
  private readonly bufIm: Float64Array;
  /** Twiddled inputs for the generic butterfly, length = largest generic radix. */
  private readonly tmpRe: Float64Array;
  private readonly tmpIm: Float64Array;

  constructor(
    readonly n: number,
    readonly radices: readonly number[],
  ) {
    if (radices.reduce((a, b) => a * b, 1) !== n) {
      throw new RangeError(`radices [${radices.join(', ')}] do not multiply to ${n}`);
    }
    this.description = `N=${n} → [${radices.join(', ')}]`;
    const stages: Stage[] = [];
    let L = 1;
    let r = n;
    let maxGeneric = 0;
    for (const p of radices) {
      r /= p;
      const size = p * L;
      const twRe = new Float64Array(L * p);
      const twIm = new Float64Array(L * p);
      for (let k = 0; k < L; k++) {
        for (let s = 0; s < p; s++) {
          // (s*k) mod size keeps the angle small, so large products don't lose phase.
          const theta = (2 * Math.PI * ((s * k) % size)) / size;
          twRe[k * p + s] = Math.cos(theta);
          twIm[k * p + s] = -Math.sin(theta);
        }
      }
      let dftRe: Float64Array | null = null;
      let dftIm: Float64Array | null = null;
      if (p > 5) {
        maxGeneric = Math.max(maxGeneric, p);
        dftRe = new Float64Array(p * p);
        dftIm = new Float64Array(p * p);
        for (let t = 0; t < p; t++) {
          for (let s = 0; s < p; s++) {
            const theta = (2 * Math.PI * ((t * s) % p)) / p;
            dftRe[t * p + s] = Math.cos(theta);
            dftIm[t * p + s] = -Math.sin(theta);
          }
        }
      }
      stages.push({ p, L, m: r, twRe, twIm, dftRe, dftIm });
      L = size;
    }
    this.stages = stages;
    this.bufRe = new Float64Array(n);
    this.bufIm = new Float64Array(n);
    this.tmpRe = new Float64Array(maxGeneric);
    this.tmpIm = new Float64Array(maxGeneric);
  }

  forward(re: Float64Array, im: Float64Array): void {
    checkLengths(re, im, this.n);
    stockhamKernel(this.stages, re, im, this.bufRe, this.bufIm, this.tmpRe, this.tmpIm);
  }

  inverse(re: Float64Array, im: Float64Array): void {
    checkLengths(re, im, this.n);
    conjugateKernel(im);
    stockhamKernel(this.stages, re, im, this.bufRe, this.bufIm, this.tmpRe, this.tmpIm);
    conjugateScaleKernel(re, im, 1 / this.n);
  }
}

function stockhamKernel(
  stages: readonly Stage[],
  re: Float64Array,
  im: Float64Array,
  bufRe: Float64Array,
  bufIm: Float64Array,
  tmpRe: Float64Array,
  tmpIm: Float64Array,
): void {
  let sr = re;
  let si = im;
  let dr = bufRe;
  let di = bufIm;
  for (let i = 0; i < stages.length; i++) {
    const st = stages[i]!;
    switch (st.p) {
      case 2:
        radix2StageKernel(st, sr, si, dr, di);
        break;
      case 3:
        radix3StageKernel(st, sr, si, dr, di);
        break;
      case 4:
        radix4StageKernel(st, sr, si, dr, di);
        break;
      case 5:
        radix5StageKernel(st, sr, si, dr, di);
        break;
      default:
        genericStageKernel(st, sr, si, dr, di, tmpRe, tmpIm);
    }
    const tr = sr;
    sr = dr;
    dr = tr;
    const ti = si;
    si = di;
    di = ti;
  }
  if (sr !== re) {
    re.set(sr);
    im.set(si);
  }
}

// Each stage kernel: for every block k < L and offset j < m, load the p inputs
// src[k*p*m + s*m + j], multiply by twiddle W_(pL)^(s*k), butterfly, and store
// output t at dst[(k + L*t)*m + j].

function radix2StageKernel(
  st: Stage,
  sr: Float64Array,
  si: Float64Array,
  dr: Float64Array,
  di: Float64Array,
): void {
  const { L, m, twRe, twIm } = st;
  const Lm = L * m;
  for (let k = 0; k < L; k++) {
    const w1r = twRe[k * 2 + 1]!;
    const w1i = twIm[k * 2 + 1]!;
    for (let j = 0; j < m; j++) {
      const a = k * 2 * m + j;
      const o = k * m + j;
      const x0r = sr[a]!;
      const x0i = si[a]!;
      const yr = sr[a + m]!;
      const yi = si[a + m]!;
      const x1r = yr * w1r - yi * w1i;
      const x1i = yr * w1i + yi * w1r;
      dr[o] = x0r + x1r;
      di[o] = x0i + x1i;
      dr[o + Lm] = x0r - x1r;
      di[o + Lm] = x0i - x1i;
    }
  }
}

function radix3StageKernel(
  st: Stage,
  sr: Float64Array,
  si: Float64Array,
  dr: Float64Array,
  di: Float64Array,
): void {
  const { L, m, twRe, twIm } = st;
  const Lm = L * m;
  for (let k = 0; k < L; k++) {
    const w1r = twRe[k * 3 + 1]!;
    const w1i = twIm[k * 3 + 1]!;
    const w2r = twRe[k * 3 + 2]!;
    const w2i = twIm[k * 3 + 2]!;
    for (let j = 0; j < m; j++) {
      const a = k * 3 * m + j;
      const o = k * m + j;
      const x0r = sr[a]!;
      const x0i = si[a]!;
      let yr = sr[a + m]!;
      let yi = si[a + m]!;
      const x1r = yr * w1r - yi * w1i;
      const x1i = yr * w1i + yi * w1r;
      yr = sr[a + 2 * m]!;
      yi = si[a + 2 * m]!;
      const x2r = yr * w2r - yi * w2i;
      const x2i = yr * w2i + yi * w2r;
      // W_3 = -1/2 - i*sqrt(3)/2 and W_3^2 is its conjugate.
      const sumr = x1r + x2r;
      const sumi = x1i + x2i;
      const midr = x0r - 0.5 * sumr;
      const midi = x0i - 0.5 * sumi;
      // rot = -i * sqrt(3)/2 * (x1 - x2)
      const rotr = SQRT3_2 * (x1i - x2i);
      const roti = -SQRT3_2 * (x1r - x2r);
      dr[o] = x0r + sumr;
      di[o] = x0i + sumi;
      dr[o + Lm] = midr + rotr;
      di[o + Lm] = midi + roti;
      dr[o + 2 * Lm] = midr - rotr;
      di[o + 2 * Lm] = midi - roti;
    }
  }
}

function radix4StageKernel(
  st: Stage,
  sr: Float64Array,
  si: Float64Array,
  dr: Float64Array,
  di: Float64Array,
): void {
  const { L, m, twRe, twIm } = st;
  const Lm = L * m;
  for (let k = 0; k < L; k++) {
    const w1r = twRe[k * 4 + 1]!;
    const w1i = twIm[k * 4 + 1]!;
    const w2r = twRe[k * 4 + 2]!;
    const w2i = twIm[k * 4 + 2]!;
    const w3r = twRe[k * 4 + 3]!;
    const w3i = twIm[k * 4 + 3]!;
    for (let j = 0; j < m; j++) {
      const a = k * 4 * m + j;
      const o = k * m + j;
      const x0r = sr[a]!;
      const x0i = si[a]!;
      let yr = sr[a + m]!;
      let yi = si[a + m]!;
      const x1r = yr * w1r - yi * w1i;
      const x1i = yr * w1i + yi * w1r;
      yr = sr[a + 2 * m]!;
      yi = si[a + 2 * m]!;
      const x2r = yr * w2r - yi * w2i;
      const x2i = yr * w2i + yi * w2r;
      yr = sr[a + 3 * m]!;
      yi = si[a + 3 * m]!;
      const x3r = yr * w3r - yi * w3i;
      const x3i = yr * w3i + yi * w3r;
      const a0r = x0r + x2r;
      const a0i = x0i + x2i;
      const a1r = x0r - x2r;
      const a1i = x0i - x2i;
      const c0r = x1r + x3r;
      const c0i = x1i + x3i;
      // c1 = W_4 * (x1 - x3) = -i * (x1 - x3)
      const c1r = x1i - x3i;
      const c1i = -(x1r - x3r);
      dr[o] = a0r + c0r;
      di[o] = a0i + c0i;
      dr[o + Lm] = a1r + c1r;
      di[o + Lm] = a1i + c1i;
      dr[o + 2 * Lm] = a0r - c0r;
      di[o + 2 * Lm] = a0i - c0i;
      dr[o + 3 * Lm] = a1r - c1r;
      di[o + 3 * Lm] = a1i - c1i;
    }
  }
}

function radix5StageKernel(
  st: Stage,
  sr: Float64Array,
  si: Float64Array,
  dr: Float64Array,
  di: Float64Array,
): void {
  const { L, m, twRe, twIm } = st;
  const Lm = L * m;
  for (let k = 0; k < L; k++) {
    const b = k * 5;
    const w1r = twRe[b + 1]!;
    const w1i = twIm[b + 1]!;
    const w2r = twRe[b + 2]!;
    const w2i = twIm[b + 2]!;
    const w3r = twRe[b + 3]!;
    const w3i = twIm[b + 3]!;
    const w4r = twRe[b + 4]!;
    const w4i = twIm[b + 4]!;
    for (let j = 0; j < m; j++) {
      const a = k * 5 * m + j;
      const o = k * m + j;
      const x0r = sr[a]!;
      const x0i = si[a]!;
      let yr = sr[a + m]!;
      let yi = si[a + m]!;
      const x1r = yr * w1r - yi * w1i;
      const x1i = yr * w1i + yi * w1r;
      yr = sr[a + 2 * m]!;
      yi = si[a + 2 * m]!;
      const x2r = yr * w2r - yi * w2i;
      const x2i = yr * w2i + yi * w2r;
      yr = sr[a + 3 * m]!;
      yi = si[a + 3 * m]!;
      const x3r = yr * w3r - yi * w3i;
      const x3i = yr * w3i + yi * w3r;
      yr = sr[a + 4 * m]!;
      yi = si[a + 4 * m]!;
      const x4r = yr * w4r - yi * w4i;
      const x4i = yr * w4i + yi * w4r;
      // W^4 = conj(W) and W^3 = conj(W^2): outputs t and 5-t share a real part.
      const a1r = x1r + x4r;
      const a1i = x1i + x4i;
      const a2r = x2r + x3r;
      const a2i = x2i + x3i;
      const d1r = x1r - x4r;
      const d1i = x1i - x4i;
      const d2r = x2r - x3r;
      const d2i = x2i - x3i;
      const r1r = x0r + C1 * a1r + C2 * a2r;
      const r1i = x0i + C1 * a1i + C2 * a2i;
      const r2r = x0r + C2 * a1r + C1 * a2r;
      const r2i = x0i + C2 * a1i + C1 * a2i;
      // i1 = i * (S1*d1 + S2*d2), i2 = i * (S2*d1 - S1*d2); i*z = (-z.im, z.re)
      const i1r = -(S1 * d1i + S2 * d2i);
      const i1i = S1 * d1r + S2 * d2r;
      const i2r = -(S2 * d1i - S1 * d2i);
      const i2i = S2 * d1r - S1 * d2r;
      dr[o] = x0r + a1r + a2r;
      di[o] = x0i + a1i + a2i;
      dr[o + Lm] = r1r - i1r;
      di[o + Lm] = r1i - i1i;
      dr[o + 4 * Lm] = r1r + i1r;
      di[o + 4 * Lm] = r1i + i1i;
      dr[o + 2 * Lm] = r2r - i2r;
      di[o + 2 * Lm] = r2i - i2i;
      dr[o + 3 * Lm] = r2r + i2r;
      di[o + 3 * Lm] = r2i + i2i;
    }
  }
}

function genericStageKernel(
  st: Stage,
  sr: Float64Array,
  si: Float64Array,
  dr: Float64Array,
  di: Float64Array,
  tmpRe: Float64Array,
  tmpIm: Float64Array,
): void {
  const { p, L, m, twRe, twIm } = st;
  const dftRe = st.dftRe!;
  const dftIm = st.dftIm!;
  const Lm = L * m;
  for (let k = 0; k < L; k++) {
    for (let j = 0; j < m; j++) {
      const a = k * p * m + j;
      for (let s = 0; s < p; s++) {
        const yr = sr[a + s * m]!;
        const yi = si[a + s * m]!;
        const wr = twRe[k * p + s]!;
        const wi = twIm[k * p + s]!;
        tmpRe[s] = yr * wr - yi * wi;
        tmpIm[s] = yr * wi + yi * wr;
      }
      const o = k * m + j;
      for (let t = 0; t < p; t++) {
        let accR = 0;
        let accI = 0;
        for (let s = 0; s < p; s++) {
          const wr = dftRe[t * p + s]!;
          const wi = dftIm[t * p + s]!;
          const xr = tmpRe[s]!;
          const xi = tmpIm[s]!;
          accR += xr * wr - xi * wi;
          accI += xr * wi + xi * wr;
        }
        dr[o + t * Lm] = accR;
        di[o + t * Lm] = accI;
      }
    }
  }
}
