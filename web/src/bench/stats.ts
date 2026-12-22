/**
 * Timing for the in-browser benchmark, following python/benchmarks/bench.py:
 * warm up, batch enough calls per run that one run is long compared with the
 * clock's resolution, then take the median over runs.
 *
 * Browsers coarsen performance.now() (to 100 µs or more on a page without
 * cross-origin isolation, which GitHub Pages cannot enable), so a single
 * 50 µs FFT can't be timed on its own: only a batch of them can.
 */

export interface TimingOptions {
  /** Warm-up calls before calibration (lets the JIT compile the hot loops). */
  warmup: number;
  /** Target length of one run, in ms. */
  minRunMs: number;
  /** Runs per measurement when the budget allows. */
  runs: number;
  /** Fewest runs accepted when a single run is slow. */
  minRuns: number;
  /** Rough total time allowed for one measurement, in ms. */
  budgetMs: number;
}

export const DEFAULT_TIMING: TimingOptions = {
  warmup: 3,
  minRunMs: 20,
  runs: 30,
  minRuns: 5,
  budgetMs: 2000,
};

export interface Timing {
  /** Median time of one call, in ms. */
  msPerCall: number;
  /** Calls per run. */
  inner: number;
  /** Runs taken (fewer than options.runs when the budget ran out). */
  runs: number;
}

export function median(values: readonly number[]): number {
  if (values.length === 0) throw new RangeError('median of an empty list');
  const s = [...values].sort((a, b) => a - b);
  const mid = s.length >> 1;
  const hi = s[mid] ?? NaN;
  return s.length % 2 ? hi : ((s[mid - 1] ?? NaN) + hi) / 2;
}

/**
 * Within-run spread of a benchmark file: per row, median sample / fastest sample - 1, read at
 * the median row and the 90th-percentile row (same indexing as docs/BENCHMARKS.md's figures).
 * Null when no row records its fastest sample.
 */
export function withinRunSpread(
  rows: ReadonlyArray<{ exec_ns_median: number; exec_ns_min?: number }>,
): { median: number; p90: number } | null {
  const s = rows
    .filter((r) => r.exec_ns_min !== undefined && r.exec_ns_min > 0)
    .map((r) => r.exec_ns_median / (r.exec_ns_min ?? NaN) - 1)
    .sort((a, b) => a - b);
  if (s.length === 0) return null;
  return { median: s[s.length >> 1] ?? NaN, p90: s[Math.floor(0.9 * s.length)] ?? NaN };
}

/** Time `fn` with `now()` (ms): median ms per call over calibrated batches. */
export function measure(
  fn: () => void,
  options: TimingOptions = DEFAULT_TIMING,
  now: () => number = () => performance.now(),
): Timing {
  for (let i = 0; i < options.warmup; i++) fn();
  // Double the batch until one batch lasts minRunMs.
  let inner = 1;
  let batchMs = timeBatch(fn, inner, now);
  while (batchMs < options.minRunMs) {
    inner *= 2;
    batchMs = timeBatch(fn, inner, now);
  }
  const affordable = Math.floor(options.budgetMs / Math.max(batchMs, 1e-9));
  const runs = Math.max(options.minRuns, Math.min(options.runs, affordable));
  const samples: number[] = [];
  for (let r = 0; r < runs; r++) samples.push(timeBatch(fn, inner, now) / inner);
  return { msPerCall: median(samples), inner, runs };
}

function timeBatch(fn: () => void, inner: number, now: () => number): number {
  const t0 = now();
  for (let i = 0; i < inner; i++) fn();
  return now() - t0;
}

/** Smallest step performance.now() shows here, in ms (the timer's resolution). */
export function clockResolution(now: () => number = () => performance.now()): number {
  let best = Infinity;
  for (let i = 0; i < 5; i++) {
    const t0 = now();
    let t1 = now();
    while (t1 === t0) t1 = now();
    best = Math.min(best, t1 - t0);
  }
  return best;
}

/**
 * Throughput by the usual FFT convention: 5 N log2 N flops for a complex
 * transform, half that for a real one, divided by the time (MFLOPS).
 */
export function mflops(n: number, msPerCall: number, kind: 'complex' | 'real'): number {
  const flops = (kind === 'complex' ? 5 : 2.5) * n * Math.log2(n);
  return flops / (msPerCall * 1e3);
}

export interface Speedup {
  impl: string;
  /** How many sizes both libraries ran. */
  sizes: number;
  /** Their time over mine: above 1 means mine is faster. */
  median: number;
  best: { n: number; ratio: number };
}

/** My speed against each other library, over the sizes both were timed at. */
export function speedups(
  results: ReadonlyArray<{ impl: string; n: number; msPerCall: number; ok: boolean }>,
  mine: string,
): Speedup[] {
  const valid = results.filter((r) => r.ok);
  const own = new Map(valid.filter((r) => r.impl === mine).map((r) => [r.n, r.msPerCall]));
  const out: Speedup[] = [];
  for (const impl of new Set(valid.map((r) => r.impl))) {
    if (impl === mine) continue;
    const ratios = valid.flatMap((r) => {
      const ms = own.get(r.n);
      return r.impl === impl && ms ? [{ n: r.n, ratio: r.msPerCall / ms }] : [];
    });
    const best = ratios.reduce<Speedup['best'] | null>(
      (a, b) => (a && a.ratio >= b.ratio ? a : b),
      null,
    );
    if (best)
      out.push({ impl, sizes: ratios.length, median: median(ratios.map((r) => r.ratio)), best });
  }
  return out;
}

/** ||a - b|| / max(||b||, 1) over the whole complex vector (the project's error measure). */
export function relativeError(
  a: { re: Float64Array; im: Float64Array },
  b: { re: Float64Array; im: Float64Array },
): number {
  if (a.re.length !== b.re.length) return Infinity;
  let num = 0;
  let den = 0;
  for (let i = 0; i < a.re.length; i++) {
    const br = b.re[i] ?? NaN;
    const bi = b.im[i] ?? NaN;
    num += ((a.re[i] ?? NaN) - br) ** 2 + ((a.im[i] ?? NaN) - bi) ** 2;
    den += br * br + bi * bi;
  }
  return Math.sqrt(num) / Math.max(Math.sqrt(den), 1);
}
