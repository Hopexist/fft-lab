import { describe, expect, it } from 'vitest';
import { BluesteinPlan } from '../src/fft/bluestein';
import { createPlan, type FFTPlan } from '../src/fft/plan';
import { Radix2Plan } from '../src/fft/radix2';
import { naiveDft, randomVec, relErr } from './helpers';

const TOL = 1e-10;
const SIZES = Array.from({ length: 256 }, (_, i) => i + 1);
const POW2 = SIZES.filter((n) => (n & (n - 1)) === 0);

function checkAgainstNaive(plan: FFTPlan, n: number): void {
  const xr = randomVec(n, n);
  const xi = randomVec(n, n + 1000);
  const ref = naiveDft(xr, xi);
  const re = xr.slice();
  const im = xi.slice();
  plan.forward(re, im);
  expect(relErr(re, im, ref.re, ref.im)).toBeLessThan(TOL);
  plan.inverse(re, im);
  expect(relErr(re, im, xr, xi)).toBeLessThan(TOL);
}

describe('every complex algorithm matches the naive DFT for N = 1..256', () => {
  it.each(SIZES)('default route, n=%i', (n) => checkAgainstNaive(createPlan(n), n));
  it.each(SIZES)('Stockham only, n=%i', (n) =>
    checkAgainstNaive(createPlan(n, { bluesteinThreshold: Infinity }), n),
  );
  it.each(SIZES)('Bluestein, n=%i', (n) => checkAgainstNaive(new BluesteinPlan(n), n));
  it.each(POW2)('radix-2, n=%i', (n) => checkAgainstNaive(new Radix2Plan(n), n));
});

describe('real plan matches the naive DFT for N = 1..256', () => {
  it.each(SIZES)('n=%i', (n) => {
    const x = randomVec(n, 7 * n);
    const zeros = new Float64Array(n);
    const ref = naiveDft(x, zeros);
    const plan = createPlan(n, { kind: 'real' });
    const re = x.slice();
    const im = new Float64Array(n);
    plan.forward(re, im); // full spectrum, mirror included
    expect(relErr(re, im, ref.re, ref.im)).toBeLessThan(TOL);
    plan.inverse(re, im);
    expect(relErr(re, im, x, zeros)).toBeLessThan(TOL);
  });
});

describe('signal properties', () => {
  const n = 1000;

  it('impulse transforms to all ones', () => {
    const re = new Float64Array(n);
    const im = new Float64Array(n);
    re[0] = 1;
    createPlan(n).forward(re, im);
    expect(relErr(re, im, new Float64Array(n).fill(1), new Float64Array(n))).toBeLessThan(TOL);
  });

  it('DC puts all energy in bin 0', () => {
    const re = new Float64Array(n).fill(1);
    const im = new Float64Array(n);
    createPlan(n).forward(re, im);
    const want = new Float64Array(n);
    want[0] = n;
    expect(relErr(re, im, want, new Float64Array(n))).toBeLessThan(TOL);
  });

  it('a cosine at bin 37 lands in bins 37 and N-37', () => {
    const re = Float64Array.from({ length: n }, (_, j) => Math.cos((2 * Math.PI * 37 * j) / n));
    const im = new Float64Array(n);
    createPlan(n).forward(re, im);
    const want = new Float64Array(n);
    want[37] = n / 2;
    want[n - 37] = n / 2;
    expect(relErr(re, im, want, new Float64Array(n))).toBeLessThan(TOL);
  });

  it.each([1024, 1009, 4800])('Parseval holds, n=%i', (len) => {
    const xr = randomVec(len, 1);
    const xi = randomVec(len, 2);
    const re = xr.slice();
    const im = xi.slice();
    createPlan(len).forward(re, im);
    let et = 0;
    let ef = 0;
    for (let i = 0; i < len; i++) {
      et += (xr[i] ?? NaN) ** 2 + (xi[i] ?? NaN) ** 2;
      ef += (re[i] ?? NaN) ** 2 + (im[i] ?? NaN) ** 2;
    }
    expect(Math.abs(ef / len - et) / et).toBeLessThan(TOL);
  });

  it.each([65536, 8191, 4800])('round trip at larger n=%i', (len) => {
    const xr = randomVec(len, 3);
    const xi = randomVec(len, 4);
    const re = xr.slice();
    const im = xi.slice();
    const plan = createPlan(len);
    plan.forward(re, im);
    plan.inverse(re, im);
    expect(relErr(re, im, xr, xi)).toBeLessThan(TOL);
  });

  it('repeated execution gives identical results (scratch is reset)', () => {
    const plan = createPlan(1009);
    const a = { re: randomVec(1009, 5), im: randomVec(1009, 6) };
    const b = { re: a.re.slice(), im: a.im.slice() };
    plan.forward(a.re, a.im);
    plan.forward(new Float64Array(1009).fill(3), new Float64Array(1009)); // dirty the scratch
    plan.forward(b.re, b.im);
    expect(b.re).toEqual(a.re);
    expect(b.im).toEqual(a.im);
  });
});
