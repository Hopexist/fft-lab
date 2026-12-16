import { beforeEach, describe, expect, it } from 'vitest';
import {
  PLAN_CACHE_SIZE,
  clearPlanCache,
  createPlan,
  fft,
  ifft,
  irfft,
  planCacheSize,
  rfft,
} from '../src/fft/plan';
import { Radix2Plan } from '../src/fft/radix2';
import { naiveDft, randomVec, relErr } from './helpers';

const TOL = 1e-10;

describe('convenience functions', () => {
  it('fft/ifft do not modify their input and accept plain arrays', () => {
    const re = Array.from(randomVec(360, 1));
    const im = Array.from(randomVec(360, 2));
    const before = [re.slice(), im.slice()];
    const out = fft(re, im);
    expect([re, im]).toEqual(before);
    const ref = naiveDft(re, im);
    expect(relErr(out.re, out.im, ref.re, ref.im)).toBeLessThan(TOL);
    const outRe = out.re.slice();
    const back = ifft(out.re, out.im);
    expect(out.re).toEqual(outRe);
    expect(relErr(back.re, back.im, re, im)).toBeLessThan(TOL);
  });

  it('fft defaults im to zeros', () => {
    const x = randomVec(97, 3);
    const a = fft(x);
    const b = fft(x, new Float64Array(97));
    expect(a).toEqual(b);
  });

  it.each([1, 2, 7, 360, 1009])('rfft returns n//2+1 bins and leaves x alone, n=%i', (n) => {
    const x = randomVec(n, n);
    const copy = x.slice();
    const out = rfft(x);
    expect(x).toEqual(copy);
    const bins = Math.floor(n / 2) + 1;
    const ref = naiveDft(x, new Float64Array(n));
    expect(out.re.length).toBe(bins);
    expect(relErr(out.re, out.im, ref.re.subarray(0, bins), ref.im.subarray(0, bins))).toBeLessThan(
      TOL,
    );
    const spec = { re: out.re.slice(), im: out.im.slice() };
    const back = irfft(out.re, out.im, n);
    expect(out).toEqual(spec);
    expect(relErr(back, new Float64Array(n), x, new Float64Array(n))).toBeLessThan(TOL);
  });

  it('irfft defaults to n = 2*(bins-1)', () => {
    const x = randomVec(64, 9);
    const { re, im } = rfft(x);
    expect(irfft(re, im).length).toBe(64);
  });

  it('irfft ignores the imaginary part of the DC and Nyquist bins (numpy semantics)', () => {
    const x = randomVec(16, 10);
    const { re, im } = rfft(x);
    const im2 = im.slice();
    im2[0] = 5;
    im2[8] = -3;
    expect(relErr(irfft(re, im2), new Float64Array(16), x, new Float64Array(16))).toBeLessThan(TOL);
  });

  it('irfft zero-fills missing bins and drops extra ones', () => {
    const x = randomVec(16, 11);
    const { re, im } = rfft(x); // 9 bins
    const short = irfft(re.subarray(0, 5), im.subarray(0, 5), 16);
    const padRe = new Float64Array(9);
    const padIm = new Float64Array(9);
    padRe.set(re.subarray(0, 5));
    padIm.set(im.subarray(0, 5));
    expect(short).toEqual(irfft(padRe, padIm, 16));
    expect(irfft(re, im, 8)).toEqual(irfft(re.subarray(0, 5), im.subarray(0, 5), 8));
  });
});

describe('validation', () => {
  it.each([0, -4, 2.5, NaN])('createPlan rejects n=%s', (n) => {
    expect(() => createPlan(n)).toThrow(RangeError);
  });

  it('rejects an unknown kind', () => {
    expect(() => createPlan(8, { kind: 'hermitian' as 'real' })).toThrow(RangeError);
  });

  it('forward/inverse reject arrays of the wrong length', () => {
    const plan = createPlan(8);
    expect(() => plan.forward(new Float64Array(8), new Float64Array(7))).toThrow(RangeError);
    expect(() => plan.inverse(new Float64Array(9), new Float64Array(9))).toThrow(RangeError);
    expect(() =>
      createPlan(8, { kind: 'real' }).forward(new Float64Array(4), new Float64Array(8)),
    ).toThrow(RangeError);
  });

  it('fft rejects mismatched re/im', () => {
    expect(() => fft([1, 2], [1])).toThrow(RangeError);
    expect(() => irfft([1, 2], [1])).toThrow(RangeError);
  });

  it('Radix2Plan rejects non-powers of 2', () => {
    expect(() => new Radix2Plan(12)).toThrow(RangeError);
  });
});

describe('plan cache', () => {
  beforeEach(clearPlanCache);

  it('returns the same plan for the same key and a new one per kind/threshold', () => {
    const a = createPlan(1000);
    expect(createPlan(1000)).toBe(a);
    expect(createPlan(1000, { kind: 'real' })).not.toBe(a);
    expect(createPlan(1000, { bluesteinThreshold: 3 })).not.toBe(a);
  });

  it('describes the planner route', () => {
    expect(createPlan(1500).description).toBe('N=1500 → [4, 3, 5, 5, 5]');
    expect(createPlan(1009).description).toBe('N=1009 → Bluestein(M=2048)');
    expect(createPlan(1000, { kind: 'real' }).description).toBe(
      `N=1000 real, via ${createPlan(500).description}`,
    );
  });

  it('clearPlanCache empties it', () => {
    createPlan(16);
    expect(planCacheSize()).toBeGreaterThan(0);
    clearPlanCache();
    expect(planCacheSize()).toBe(0);
  });

  it('evicts the least recently used plan', () => {
    const plans = new Map<number, unknown>();
    for (let n = 1; n <= PLAN_CACHE_SIZE; n++) plans.set(n, createPlan(n));
    createPlan(1); // touch: 2 is now the oldest
    createPlan(PLAN_CACHE_SIZE + 1); // evicts 2
    expect(planCacheSize()).toBe(PLAN_CACHE_SIZE);
    expect(createPlan(1)).toBe(plans.get(1));
    expect(createPlan(3)).toBe(plans.get(3));
    expect(createPlan(2)).not.toBe(plans.get(2));
  });
});
