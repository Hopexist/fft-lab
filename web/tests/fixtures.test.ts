import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { createPlan } from '../src/fft/plan';
import { describe as describeSpec, planSpec } from '../src/fft/planner';
import { relErr } from './helpers';

interface Fixture<I> {
  tolerance: number;
  cases: { n: number; route?: string; input: I; output: { re: number[]; im: number[] } }[];
}

function load<I>(name: string): Fixture<I> {
  return JSON.parse(
    readFileSync(new URL(`./fixtures/${name}`, import.meta.url), 'utf8'),
  ) as Fixture<I>;
}

const complex = load<{ re: number[]; im: number[] }>('complex.json');
const real = load<{ x: number[] }>('real.json');

describe('complex fixtures from python/fftlab', () => {
  it.each(complex.cases)('n=$n', ({ n, route, input, output }) => {
    expect(describeSpec(planSpec(n))).toBe(route);
    const plan = createPlan(n);
    const re = Float64Array.from(input.re);
    const im = Float64Array.from(input.im);
    plan.forward(re, im);
    expect(relErr(re, im, output.re, output.im)).toBeLessThan(complex.tolerance);
    plan.inverse(re, im);
    expect(relErr(re, im, input.re, input.im)).toBeLessThan(complex.tolerance);
  });
});

describe('real fixtures from python/fftlab', () => {
  it.each(real.cases)('n=$n', ({ n, input, output }) => {
    const plan = createPlan(n, { kind: 'real' });
    const re = Float64Array.from(input.x);
    const im = new Float64Array(n);
    plan.forward(re, im);
    const bins = output.re.length;
    expect(relErr(re.subarray(0, bins), im.subarray(0, bins), output.re, output.im)).toBeLessThan(
      real.tolerance,
    );
    plan.inverse(re, im);
    expect(relErr(re, im, input.x, new Float64Array(n))).toBeLessThan(real.tolerance);
  });
});
