/** Test-only helpers: an O(N^2) reference DFT, the shared error measure and seeded inputs. */

export function naiveDft(
  re: ArrayLike<number>,
  im: ArrayLike<number>,
  sign = -1,
): { re: Float64Array; im: Float64Array } {
  const n = re.length;
  const outRe = new Float64Array(n);
  const outIm = new Float64Array(n);
  for (let k = 0; k < n; k++) {
    let sr = 0;
    let si = 0;
    for (let j = 0; j < n; j++) {
      // (j*k) mod n keeps the angle small, so cos/sin stay accurate for large n
      const theta = (sign * 2 * Math.PI * ((j * k) % n)) / n;
      const c = Math.cos(theta);
      const s = Math.sin(theta);
      sr += (re[j] ?? NaN) * c - (im[j] ?? NaN) * s;
      si += (re[j] ?? NaN) * s + (im[j] ?? NaN) * c;
    }
    outRe[k] = sr;
    outIm[k] = si;
  }
  return { re: outRe, im: outIm };
}

/** ||a - b|| / max(||b||, 1) over the whole complex vector, as in python/tests. */
export function relErr(
  aRe: ArrayLike<number>,
  aIm: ArrayLike<number>,
  bRe: ArrayLike<number>,
  bIm: ArrayLike<number>,
): number {
  if (aRe.length !== bRe.length) throw new Error(`length ${aRe.length} vs ${bRe.length}`);
  let num = 0;
  let den = 0;
  for (let i = 0; i < aRe.length; i++) {
    const dr = (aRe[i] ?? NaN) - (bRe[i] ?? NaN);
    const di = (aIm[i] ?? NaN) - (bIm[i] ?? NaN);
    num += dr * dr + di * di;
    den += (bRe[i] ?? NaN) * (bRe[i] ?? NaN) + (bIm[i] ?? NaN) * (bIm[i] ?? NaN);
  }
  return Math.sqrt(num) / Math.max(Math.sqrt(den), 1);
}

/** Deterministic uniform values in [-1, 1) (mulberry32). */
export function randomVec(n: number, seed: number): Float64Array {
  let a = seed >>> 0;
  const out = new Float64Array(n);
  for (let i = 0; i < n; i++) {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    out[i] = (((t ^ (t >>> 14)) >>> 0) / 4294967296) * 2 - 1;
  }
  return out;
}
