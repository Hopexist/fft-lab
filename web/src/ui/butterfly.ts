/**
 * The wiring of an iterative radix-2 decimation-in-time FFT, as data, for the
 * Explainer's butterfly diagram. It follows the loops of src/fft/radix2.ts:
 * reorder the input into bit-reversed order, then log2(N) stages; stage s
 * works on blocks of size L = 2^(s+1), and each butterfly combines the pair
 * (top, bottom = top + L/2) with the twiddle W_L^j = exp(-2*pi*i*j/L):
 *
 *     a' = a + W b,    b' = a - W b
 */

export interface Butterfly {
  top: number;
  bottom: number;
  /** Twiddle W_size^k. */
  k: number;
  size: number;
}

/** i with its lowest `bits` bits reversed. */
export function bitReverse(i: number, bits: number): number {
  let r = 0;
  for (let b = 0; b < bits; b++) r |= ((i >>> b) & 1) << (bits - 1 - b);
  return r;
}

/** The butterflies of each stage, stage 0 first. */
export function butterflyStages(n: number): Butterfly[][] {
  if (!Number.isInteger(Math.log2(n)) || n < 2) {
    throw new RangeError(`radix-2 needs a power of 2, got ${n}`);
  }
  const stages: Butterfly[][] = [];
  for (let half = 1; half < n; half *= 2) {
    const size = 2 * half;
    const stage: Butterfly[] = [];
    for (let start = 0; start < n; start += size) {
      for (let j = 0; j < half; j++)
        stage.push({ top: start + j, bottom: start + j + half, k: j, size });
    }
    stages.push(stage);
  }
  return stages;
}

/** The FFT computed by walking those stages (the diagram's arithmetic, used to test it). */
export function runButterflies(
  re: ArrayLike<number>,
  im: ArrayLike<number>,
): { re: Float64Array; im: Float64Array } {
  const n = re.length;
  const bits = Math.log2(n);
  const outRe = new Float64Array(n);
  const outIm = new Float64Array(n);
  for (let i = 0; i < n; i++) {
    const src = bitReverse(i, bits);
    outRe[i] = re[src] ?? NaN;
    outIm[i] = im[src] ?? NaN;
  }
  for (const stage of butterflyStages(n)) {
    for (const { top, bottom, k, size } of stage) {
      const wr = Math.cos((2 * Math.PI * k) / size);
      const wi = -Math.sin((2 * Math.PI * k) / size);
      const br = outRe[bottom] ?? NaN;
      const bi = outIm[bottom] ?? NaN;
      const tr = wr * br - wi * bi;
      const ti = wr * bi + wi * br;
      const ar = outRe[top] ?? NaN;
      const ai = outIm[top] ?? NaN;
      outRe[top] = ar + tr;
      outIm[top] = ai + ti;
      outRe[bottom] = ar - tr;
      outIm[bottom] = ai - ti;
    }
  }
  return { re: outRe, im: outIm };
}

/** Reduce W_size^k to lowest terms, e.g. W_8^2 -> W_4^1, for display. */
export function reducedTwiddle(k: number, size: number): { k: number; size: number } {
  if (k === 0) return { k: 0, size: 1 };
  let a = k;
  let b = size;
  while (b) [a, b] = [b, a % b];
  return { k: k / a, size: size / a };
}
