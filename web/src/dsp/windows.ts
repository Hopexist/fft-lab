/**
 * Window functions, matching python/fftlab/windows.py (and scipy.signal.get_window).
 *
 * Hann, Hamming and Blackman are generalized cosine windows
 *     w[k] = sum_j (-1)^j a_j cos(2*pi*j*k / M),  k = 0..n-1
 * with M = n (periodic, the STFT choice: Hann at 50 % overlap sums to a constant)
 * or M = n - 1 (symmetric, for filter design). Wider main lobe buys lower side lobes:
 * rectangular < Hann/Hamming < Blackman.
 */

export const WINDOW_NAMES = ['hann', 'hamming', 'blackman', 'rectangular'] as const;
export type WindowName = (typeof WINDOW_NAMES)[number];

const COSINE_COEFFS: Record<Exclude<WindowName, 'rectangular'>, readonly number[]> = {
  hann: [0.5, 0.5],
  hamming: [0.54, 0.46],
  blackman: [0.42, 0.5, 0.08],
};

export function getWindow(name: WindowName, n: number, periodic = true): Float64Array {
  if (!Number.isInteger(n) || n < 1) throw new RangeError(`window length must be >= 1, got ${n}`);
  if (!WINDOW_NAMES.includes(name)) throw new RangeError(`unknown window ${String(name)}`);
  const w = new Float64Array(n).fill(1);
  if (name === 'rectangular' || n === 1) return w;
  const coeffs = COSINE_COEFFS[name];
  const m = periodic ? n : n - 1;
  for (let k = 0; k < n; k++) {
    const phase = (2 * Math.PI * k) / m;
    let sum = 0;
    coeffs.forEach((a, j) => {
      sum += (j % 2 === 0 ? a : -a) * Math.cos(j * phase);
    });
    w[k] = sum;
  }
  return w;
}
