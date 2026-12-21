import { describe, expect, it } from 'vitest';
import {
  axisTicks,
  extent,
  formatMflops,
  formatMs,
  formatSize,
  scaleOf,
  type Axis,
  type Series,
} from '../src/ui/chart';

const pow2: Axis = { label: '', log: true, ticks: 'pow2', format: String };
const dec: Axis = { label: '', log: true, ticks: 'decimal', format: String };
const lin: Axis = { label: '', log: false, ticks: 'decimal', format: String };

describe('chart maths', () => {
  it('scaleOf maps linear and log domains', () => {
    const l = scaleOf([0, 10], [100, 200], false);
    expect([l(0), l(5), l(10)]).toEqual([100, 150, 200]);
    const g = scaleOf([1, 100], [0, 200], true);
    expect(g(10)).toBeCloseTo(100, 12);
    expect(scaleOf([5, 5], [0, 10], true)(5)).toBe(0); // degenerate domain stays finite
  });

  it('pow2 ticks thin out to about 7', () => {
    expect(axisTicks(64, 65536, pow2)).toEqual([64, 256, 1024, 4096, 16384, 65536]);
    expect(axisTicks(60, 300, pow2)).toEqual([64, 128, 256]);
  });

  it('decimal log ticks: 1-2-5 over two decades, powers of 10 beyond', () => {
    expect(axisTicks(1, 100, dec)).toEqual([1, 2, 5, 10, 20, 50, 100]);
    expect(axisTicks(1e-4, 1e3, dec)).toEqual([1e-4, 1e-3, 1e-2, 0.1, 1, 10, 100, 1000]);
    expect(axisTicks(0, 10, lin)).toEqual([0, 2, 4, 6, 8, 10]);
  });

  it('extent pads log axes and skips non-positive values', () => {
    const s: Series[] = [
      {
        id: 'a',
        label: 'a',
        color: '',
        points: [
          [64, 0.02],
          [1024, 0],
          [4096, 3],
        ],
      },
    ];
    expect(extent(s, 1, dec)).toEqual([0.01, 10]);
    const [lo, hi] = extent(s, 0, pow2) ?? [0, 0];
    expect(lo).toBeLessThan(64);
    expect(hi).toBeGreaterThan(4096);
    expect(extent([], 0, pow2)).toBeNull();
  });

  it('formats sizes, times and MFLOPS', () => {
    expect([64, 1024, 65536, 2 ** 20, 1000, 1500].map(formatSize)).toEqual([
      '64',
      '1k',
      '64k',
      '1M',
      '1,000',
      '1,500',
    ]);
    expect([2.5e-4, 0.0123, 3.456, 850, 1234].map(formatMs)).toEqual([
      '250 ns',
      '12 µs',
      '3.5 ms',
      '850 ms',
      '1.2 s',
    ]);
    expect([0.53, 12.3, 3456].map(formatMflops)).toEqual(['0.53', '12', '3.5k']);
  });
});
