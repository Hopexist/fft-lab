# Benchmarks

> One machine, one run: [`python/benchmarks/results/bench-20261222-002007.json`](../python/benchmarks/results/bench-20261222-002007.json). Within-run spread (median sample ÷ fastest sample) was 2.1% at the median row, 28% at the 90th percentile and 1.86× at the worst row. The Phase 3 run on the same machine ([`bench-20261206-072057.json`](../python/benchmarks/results/bench-20261206-072057.json)) had 1.5%, 11% and 1.88×. Two noisier runs from Dec 21, with other apps busy, are kept but not used: [`bench-20261221-224641.json`](../python/benchmarks/results/bench-20261221-224641.json) (9% / 40%) and [`bench-20261221-234517.json`](../python/benchmarks/results/bench-20261221-234517.json) (12.6% / 45%).
>
> **Run-to-run variation, measured for the first time.** numpy, scipy, FFTW and the pure-Python loops are unchanged since Dec 6. Across those 309 rows, the fastest sample of this run against Dec 6 has a median ratio of 1.01, and 85% of rows are within 10%. But 10% of rows moved by more than 20%, from 0.53× to 1.63×. The worst stretch is N = 512–1,024, where every library ran about 1.5× slower than on Dec 6. The fastest and median samples move together there, so within-run spread can't detect it. The cause is not traced. Read any single size's absolute time as good to about ±1.5×. Ratios between libraries within this run, and the ranges and medians over all 49 sizes, are the sturdier numbers.

## Summary

- **fftlab is a vectorized-NumPy FFT.** It is about **2.8–14× slower than `numpy.fft`** (median 5.7×) and **7–304× slower than FFTW**, with a median of **26× slower than FFTW** across all 49 sizes. The gap is largest at small N, where Python overhead dominates, and smallest at mid-to-large N.
- **The progression is the point.** Peak throughput on the complex FFT:

  | Implementation | Peak MFLOPS | vs. previous |
  |---|---:|---:|
  | Pure-Python loops (same radix-2 algorithm) | 49 | |
  | fftlab, NumPy-vectorized stages | 1,320 (954 radix-2) | ~19–27× |
  | `numpy.fft` (pocketfft) | 4,702 | ~3.6× |
  | `scipy.fft` (pocketfft) | 5,789 | ~1.2× |
  | FFTW 3 via pyFFTW | 21,386 | ~3.7× |

- **Planning cost is the reverse story.** An fftlab plan costs about as much as one transform (5.0 ms at 2¹⁶ in this run; 8–10 ms since the twiddle change described below the plan table). FFTW's `FFTW_MEASURE` planning costs 2.1 s at 2¹⁶ and 6.4 s at 2²⁰ (24 s for the real-input plan). FFTW then executes 1.7–32× faster than `numpy.fft`.

![Time vs N](img/bench_time.png)
![MFLOPS vs N](img/bench_mflops.png)

## Machine

| | |
|---|---|
| CPU | AMD Ryzen AI 9 HX 370 w/ Radeon 890M (24 logical CPUs), laptop |
| OS | Windows 11 |
| Python | CPython 3.12.10 |
| NumPy | 2.5.5, OpenBLAS 0.3.34 (scipy-openblas), SIMD baseline X86_V2, X86_V3 found |
| SciPy | 1.18.1 |
| pyFFTW | 0.15.1, 1 thread, `FFTW_MEASURE` |

The run took 364 s on AC power, in Windows' Best performance power mode, with background apps open but idle. CPU frequency was not pinned.

## Methodology

`python -m benchmarks.bench` ([source](../python/benchmarks/bench.py)):

- **Correctness gate.** Before timing, every implementation's output at every size is compared with `numpy.fft`, and the run aborts on a relative error above 1e-9.
- **Execution time.** 3 warm-up calls, then 30 samples timed with `time.perf_counter_ns`. Each sample runs the call enough times to last at least 0.2 ms, because the timer resolution matters for tiny N. The reported time is the **median** sample divided by that count. The garbage collector is off while sampling.
- **Plan time**, measured separately. It is the median of up to 5 cold builds, with fftlab's plan cache cleared or FFTW's wisdom forgotten, stopping after 2 s. numpy and scipy expose no planning step; they cache internally, so warm-up absorbs it.
- **MFLOPS.** The standard estimate is 5 N log₂N / t for complex transforms and 2.5 N log₂N / t for real-input transforms. The real-input convention follows benchFFT and is the agreed convention for this project: a real FFT does about half the work of a complex one of the same N. It's a size-normalized speed, not a count of the operations actually performed.
- **Slowdown** = time / FFTW time for the same N and kind.
- **Sizes.** Powers of 2 from 2⁴ to 2²⁰, powers of 3 up to 3¹², powers of 5 up to 5⁸, composites (360 to 100,000), primes (17 to 131,071), and 2 × prime. The pure-Python baseline runs on powers of 2 up to 2¹⁸.
- **Fairness caveats.**
  - FFTW runs single-threaded. Its timed call reuses the plan's own aligned input/output arrays.
  - fftlab, numpy and scipy take an arbitrary array and allocate their output on every call, as users call them.
  - All implementations are single-threaded.

## Results

Complex FFT, median µs per call (selected sizes; every size is in the JSON). "fftlab" is the default entry point: Stockham for every N, or Bluestein for large prime factors.

| N | fftlab route | Python loops | fftlab | numpy | scipy | FFTW | fftlab / FFTW | fftlab / numpy |
|---:|---|---:|---:|---:|---:|---:|---:|---:|
| 16 | [4, 4] | 8.6 | 31 | 6.8 | 6.7 | 0.21 | 147× | 4.6× |
| 1,024 | [4]×5 | 2,250 | 187 | 32 | 20 | 2.4 | 78× | 5.9× |
| 65,536 | [4]×8 | 152,836 | 6,332 | 1,927 | 1,810 | 401 | 16× | 3.3× |
| 1,048,576 | [4]×10 | — | 203,390 | 42,637 | 26,124 | 17,785 | 11× | 4.8× |
| 6,561 | [3]×8 | — | 505 | 117 | 96 | 45 | 11× | 4.3× |
| 15,625 | [5]×6 | — | 1,068 | 307 | 234 | 145 | 7.4× | 3.5× |
| 1,000 | [4, 2, 5, 5, 5] | — | 202 | 21 | 17 | 2.8 | 71× | 9.6× |
| 100,000 | [4, 4, 2, 5, 5, 5, 5, 5] | — | 14,008 | 3,383 | 2,751 | 572 | 24× | 4.1× |
| 1,009 | Bluestein, M=2048 | — | 422 | 100 | 61 | 29 | 14× | 4.2× |
| 65,537 | Bluestein, M=262144 | — | 100,948 | 14,276 | 13,692 | 2,549 | 40× | 7.1× |
| 131,071 | Bluestein, M=262144 | — | 100,423 | 28,923 | 28,691 | 5,940 | 17× | 3.5× |

The 1,024 row falls in the slow stretch described at the top: every library there ran about 1.5× slower than on Dec 6.

Real-input FFT, median µs per call:

| N | fftlab rfft | numpy | scipy | FFTW | fftlab / FFTW |
|---:|---:|---:|---:|---:|---:|
| 1,024 | 204 | 23 | 19 | 1.6 | 126× |
| 65,536 | 5,436 | 1,111 | 1,012 | 221 | 25× |
| 1,048,576 | 137,921 | 20,211 | 26,075 | 5,759 | 24× |
| 1,009 | 616 | 101 | 63 | 27 | 23× |

Cold plan time, µs:

| N | fftlab | FFTW (MEASURE) | fftlab rfft | FFTW rfft |
|---:|---:|---:|---:|---:|
| 1,024 | 252 | 108,258 | 223 | 155,600 |
| 65,536 | 5,027 | 2,097,189 | 4,384 | 1,612,621 |
| 1,048,576 | 89,834 | 6,383,607 | 95,750 | 23,916,119 |

These fftlab plan times predate the octant-reduced twiddles (docs/ALGORITHMS.md), which made plan building slower. Median of 9 cold builds, two runs each, before → after: 1,024 complex 122–133 → 418–420 µs; 2¹⁶ complex 6.1–7.4 → 8.1–10.0 ms; 2²⁰ complex 93–103 → 117–129 ms. Execution is unchanged, so every execution time on this page still holds. In TypeScript the same change made plan builds 1.2–2.3× slower (2¹⁶ complex: 3.2–3.3 → 5.5–5.6 ms).

## What the numbers say

**Small N is dominated by interpreter overhead.** fftlab's time has a floor set by the number of stages, not by N: 31 µs at N=16 (two radix-4 stages) and 42–66 µs from 32 to 128. Counted from the code, a stage is about 4 (radix-2) to 14 (radix-4 Stockham) NumPy array operations, and one tiny NumPy operation (`a * b` on 8 elements) costs 0.77 µs here (timed separately in Phase 3). At N=16 the *pure-Python loop* version (8.6 µs) beats fftlab (31 µs). The loops still win at N=64 and lose from N=128. numpy and scipy show the same effect with a lower floor of ~7 µs per call: their fixed per-call overhead.

**Mid-to-large N is memory traffic.** Once arrays are large, every NumPy operation is a full pass over memory, and fftlab makes several passes per stage:
- twiddle multiply into a temporary
- butterfly outputs into new temporaries
- copy into the other Stockham buffer

That puts it at 700–1,320 MFLOPS from 2¹² to 2¹⁶, dropping to 460–520 MFLOPS from 2¹⁷ up as the working set (several temporaries of 2–16 MB each) leaves the cache.

**Bluestein has a padding cliff.** The convolution length is the next power of 2 ≥ 2N − 1. So 65,537 (just above 2¹⁶) pads to 262,144, 4× its size, and costs the same as 131,071 (101 vs 100 ms). FFTW handles primes with Rader's algorithm and its own codelets instead, so it doesn't have this cliff.

**Finding: radix-2 vs Stockham on powers of 2, no consistent winner.** The Phase 3 run (Dec 6) routed powers of 2 to the in-place radix-2, because a single Phase 2 measurement had shown it faster (6.9 vs 9.3 ms at 2¹⁶). Its median-of-30 times showed no consistent winner (ratios 0.91–1.71, with the outlier not reproducing on re-timing), so the special case was removed. This run times both: "fftlab" is Stockham and `fftlab-radix2` is the radix-2 plan. Median µs:

| N | radix-2 | Stockham | radix-2 / Stockham |
|---|---:|---:|---:|
| 2⁴ | 30.9 | 31.4 | 0.98 |
| 2⁵ | 39.6 | 41.6 | 0.95 |
| 2⁶ | 49.3 | 52.1 | 0.95 |
| 2⁷ | 89.9 | 65.7 | 1.37 |
| 2⁸ | 84.8 | 80.4 | 1.05 |
| 2⁹ | 103.2 | 153.4 | 0.67 |
| 2¹⁰ | 207.8 | 187.3 | 1.11 |
| 2¹¹ | 206.2 | 191.7 | 1.08 |
| 2¹² | 338.8 | 268.6 | 1.26 |
| 2¹³ | 594.1 | 519.4 | 1.14 |
| 2¹⁴ | 1,201.8 | 869.1 | 1.38 |
| 2¹⁵ | 3,495.3 | 3,526.1 | 0.99 |
| 2¹⁶ | 5,950.4 | 6,331.8 | 0.94 |
| 2¹⁷ | 23,609.0 | 23,147.3 | 1.02 |
| 2¹⁸ | 46,890.5 | 51,353.4 | 0.91 |
| 2¹⁹ | 104,856.9 | 100,709.4 | 1.04 |
| 2²⁰ | 223,641.0 | 203,389.6 | 1.10 |

Radix-2 is faster at 32, 64, 512, 2¹⁶ and 2¹⁸ (0.67–0.95). Stockham is faster at 128, 256, 1,024–16,384, 2¹⁹ and 2²⁰ (1.04–1.38). They are within 2% at 16, 2¹⁵ and 2¹⁷. The ratios jump around from one size to the next, and from one run to the next: 2⁹ was 0.96 on Dec 6 and is 0.67 here, where the Stockham time falls in the slow 512–1,024 stretch. No consistent winner, again.

**Decision (unchanged):** every N goes through the planner (Stockham, or Bluestein for large prime factors). Radix-2 remains Bluestein's convolution engine and the teaching version. Stockham's radix-4 stages make half as many passes as radix-2, but radix-2 is in-place and writes contiguously; on this machine the two effects roughly cancel.

**rfft helps less than "half the work" suggests.** At 2²⁰ it saves 32% (138 vs 203 ms). At N ≤ 1,024 it saves nothing (204 vs 187 µs at 1,024), because the pack/unpack step is another handful of NumPy calls on top of an already overhead-bound transform.

## Why FFTW is faster

On this machine FFTW is 1.7–32× faster than `numpy.fft` (most at small N) and 7–304× faster than fftlab:

1. **Generated codelets.** FFTW's `genfft` compiler emits straight-line C for small transforms (sizes 2–64 and the twiddle versions). It simplifies the arithmetic symbolically and schedules registers. There are no loops or index arithmetic inside a butterfly. fftlab instead pays a NumPy dispatch for each array operation in a stage.
2. **SIMD.** FFTW can generate SIMD codelets (SSE2/AVX/AVX2/AVX-512, depending on how it was built), processing several complex numbers per instruction. I haven't checked which of these the pyFFTW 0.15.1 wheel enables. NumPy vectorizes each elementwise operation, but every operation still makes a separate pass over memory.
3. **Fewer passes over memory.** A codelet applies twiddles and a whole high-radix butterfly in one pass, with the data in registers. fftlab makes one full-array pass per array operation (about 4–14 per stage, counted from the code), each with a fresh temporary. At large N this is the most likely cause of the ~460–1,320 MFLOPS plateau. It's an explanation, not a profiled result.
4. **Planning measures the machine.** `FFTW_MEASURE` tries many decompositions (radix choices, buffered vs in-place, recursive vs iterative) and keeps the fastest. That is the 2–24 s of planning above. fftlab's planner is a fixed rule: 4s, then 2, 3, 5.
5. **Cache-oblivious recursion.** FFTW's recursive decomposition keeps sub-transforms in L1/L2. fftlab's breadth-first stages sweep the whole array at every stage.
6. **Better algorithms for awkward sizes.** FFTW uses Rader's algorithm for primes and generic codelets with good constants. fftlab's Bluestein runs 2–3 FFTs of length ≥ 2N.
7. **No allocation and no interpreter.** The timed FFTW call reuses its aligned buffers. Every fftlab call allocates its output and its temporaries.

numpy and scipy (both on pocketfft in C++) sit in between: compiled radix kernels, no per-call allocation of temporaries, and no runtime planning.

## Where fftlab stands

fftlab is a correct, readable, plan-based implementation of the standard algorithms:
- radix-2
- Stockham mixed-radix
- Bluestein
- the real-FFT packing trick

It's tested against the naive DFT and `numpy.fft` to 1e-10. Vectorizing each stage makes it up to 26× faster than the same algorithm written as Python loops, from N ≈ 8,192 up. Up to N = 64 the loops win, and at 128 they tie. That's the most NumPy can offer without fusing operations; the rest of the gap to FFTW is compiled code, SIMD and cache behaviour, which the TypeScript port (Phase 4) and the WASM/SIMD stretch goal are designed to explore.

## In the browser

The site's Benchmark tab times my TypeScript FFT against fft.js (plain JavaScript, float64) and KissFFT (the C library compiled to WebAssembly by kissfft-wasm, float32) on the visitor's machine. FFTW and NumPy can't run there, which is why the native numbers above come from Python.

Method, in a Web Worker:
- every library transforms the same seeded random input, and its output is checked against mine before it is timed;
- 3 warm-up calls, then calls are batched until one batch lasts at least 20 ms, because browsers round `performance.now()` to about 100 µs without cross-origin isolation (which GitHub Pages can't turn on);
- the median of up to 30 batches, fewer when a single batch is slow (2 s budget per size).

One run on the machine above, in Microsoft Edge 159, complex input (time per transform):

| N | fftlab (mine) | fft.js | KissFFT (WASM, float32) |
| --- | --- | --- | --- |
| 64 | 2.1 µs | 1.5 µs | 0.86 µs |
| 256 | 8.5 µs | 6.5 µs | 3.8 µs |
| 1,000 | 45 µs | not supported | 19 µs |
| 1,024 | 41 µs | 30 µs | 18 µs |
| 4,096 | 212 µs | 143 µs | 79 µs |
| 10,007 (prime) | 7.8 ms | not supported | 320 ms (6 runs) |
| 16,384 | 1.1 ms | 670 µs | 372 µs |
| 65,536 | 5.0 ms | 3.2 ms | 1.8 ms |

What it shows:
- On powers of 2, fft.js is about 1.3–1.6× faster than mine and KissFFT about 2.2–3.0× faster. KissFFT also works in float32, so it moves half the data, and its error against mine is about 1e-7 rather than 1e-16; the chart labels each library's precision for that reason.
- For powers of 4, fft.js used to return exactly the same bits as my Stockham radix-4 code: same algorithm, same arithmetic order, same `Math.cos`/`Math.sin` twiddles. Since the octant-reduced twiddles (docs/ALGORITHMS.md), the outputs differ by 1–5·10⁻¹⁶ in relative error. The timings above predate that change, which affects only plan building.
- On a prime, Bluestein wins by a lot: KissFFT's generic butterfly is O(N·p), so N = 10,007 takes 41× longer than my chirp-z route.
- These are one browser on one machine. Results move between browsers and runs; the tab exists so you can measure your own.

## Reproducing

```bash
cd python
pip install -e ".[bench]"
python -m benchmarks.bench          # ~7 min; writes benchmarks/results/bench-<UTC time>.json
python -m benchmarks.plot_results   # docs/img/*.png and web/public/bench-results.json
```
