# Benchmarks

> First draft (Phase 3). One machine, one run. Within-run spread (median sample ÷ fastest sample) was 1.5% at the median row, 11% at the 90th percentile and 1.88× at the worst row; run-to-run variation was not measured. The raw data is [`python/benchmarks/results/bench-20261206-072057.json`](../python/benchmarks/results/bench-20261206-072057.json).

## Summary

- **fftlab is a vectorized-NumPy FFT.** It is about **3–15× slower than `numpy.fft`** and **7–290× slower than FFTW**, with a median of **26× slower than FFTW** across all 49 sizes. The gap is largest at small N, where Python overhead dominates, and smallest at mid-to-large N.
- **The progression is the point.** Peak throughput on the complex FFT:

  | Implementation | Peak MFLOPS | vs. previous |
  |---|---:|---:|
  | Pure-Python loops (same radix-2 algorithm) | 48 | |
  | fftlab, NumPy-vectorized stages | 1,038 (1,326 Stockham) | ~22–28× |
  | `numpy.fft` (pocketfft) | 4,729 | ~4× |
  | `scipy.fft` (pocketfft) | 5,542 | ~1.2× |
  | FFTW 3 via pyFFTW | 23,520 | ~4× |

- **Planning cost is the reverse story.** An fftlab plan costs about as much as one transform (11 ms at 2¹⁶). FFTW's `FFTW_MEASURE` planning costs 2 s at 2¹⁶ and 6 s at 2²⁰ (22 s for the real-input plan). FFTW then executes 1.9–36× faster than `numpy.fft`.

![Time vs N](img/bench_time.png)
![MFLOPS vs N](img/bench_mflops.png)

## Machine

| | |
|---|---|
| CPU | AMD Ryzen AI 9 HX 370 (24 logical CPUs), laptop |
| OS | Windows 11 |
| Python | CPython 3.12.10 |
| NumPy | 2.5.5, OpenBLAS 0.3.34 (scipy-openblas), SIMD baseline X86_V2, X86_V3 found |
| SciPy | 1.18.1 |
| pyFFTW | 0.15.1, 1 thread, `FFTW_MEASURE` |

The run took 344 s. CPU frequency and power settings were not pinned.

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

Complex FFT, median µs per call (selected sizes; every size is in the JSON). This run predates the routing change described below: here "fftlab" on powers of 2 means radix-2. fftlab now sends powers of 2 through Stockham as well; those times are the `fftlab-stockham` rows in the JSON.

| N | fftlab route | Python loops | fftlab | numpy | scipy | FFTW | fftlab / FFTW | fftlab / numpy |
|---:|---|---:|---:|---:|---:|---:|---:|---:|
| 16 | radix-2 | 8.4 | 63 | 7.2 | 7.1 | 0.22 | 279× | 8.7× |
| 1,024 | radix-2 | 1,226 | 135 | 19 | 15 | 2.3 | 59× | 7.0× |
| 65,536 | radix-2 | 145,849 | 6,027 | 2,039 | 1,860 | 539 | 11× | 3.0× |
| 1,048,576 | radix-2 | — | 210,464 | 39,367 | 25,146 | 16,568 | 13× | 5.3× |
| 6,561 | [3]×8 | — | 523 | 116 | 100 | 48 | 11× | 4.5× |
| 15,625 | [5]×6 | — | 1,049 | 297 | 230 | 158 | 6.7× | 3.5× |
| 1,000 | [4, 2, 5, 5, 5] | — | 203 | 21 | 16 | 3.0 | 67× | 9.6× |
| 100,000 | [4, 4, 2, 5, 5, 5, 5, 5] | — | 12,887 | 3,510 | 2,474 | 537 | 24× | 3.7× |
| 1,009 | Bluestein, M=2048 | — | 417 | 99 | 60 | 29 | 14× | 4.2× |
| 65,537 | Bluestein, M=262144 | — | 86,199 | 13,324 | 11,369 | 1,987 | 43× | 6.5× |
| 131,071 | Bluestein, M=262144 | — | 85,678 | 26,094 | 26,835 | 5,603 | 15× | 3.3× |

Real-input FFT, median µs per call:

| N | fftlab rfft | numpy | scipy | FFTW | fftlab / FFTW |
|---:|---:|---:|---:|---:|---:|
| 1,024 | 124 | 23 | 13 | 1.7 | 72× |
| 65,536 | 5,364 | 1,227 | 1,097 | 215 | 25× |
| 1,048,576 | 129,828 | 19,503 | 23,434 | 5,162 | 25× |
| 1,009 | 425 | 100 | 63 | 25 | 17× |

Cold plan time, µs:

| N | fftlab | FFTW (MEASURE) | fftlab rfft | FFTW rfft |
|---:|---:|---:|---:|---:|
| 1,024 | 115 | 104,208 | 116 | 154,472 |
| 65,536 | 10,819 | 2,008,068 | 3,738 | 1,491,832 |
| 1,048,576 | 212,294 | 6,083,288 | 120,511 | 22,227,627 |

## What the numbers say

**Small N is dominated by interpreter overhead.** fftlab doesn't get faster than ~50–60 µs, whatever N is. Counted from the code, a stage is about 4 (radix-2) to 14 (radix-4 Stockham) NumPy array operations, and one tiny NumPy operation (`a * b` on 8 elements) costs 0.77 µs here. At N=16 the *pure-Python loop* version (8.4 µs) beats fftlab (63 µs), and they break even around N=64. numpy and scipy show the same effect with a lower floor of ~7 µs per call: their fixed per-call overhead.

**Mid-to-large N is memory traffic.** Once arrays are large, every NumPy operation is a full pass over memory, and fftlab makes several passes per stage:
- twiddle multiply into a temporary
- butterfly outputs into new temporaries
- copy into the other Stockham buffer

That puts it at 730–910 MFLOPS from 2¹² to 2¹⁶, dropping to 500–580 MFLOPS from 2¹⁷ up as the working set (several temporaries of 2–16 MB each) leaves the cache.

**Bluestein has a padding cliff.** The convolution length is the next power of 2 ≥ 2N − 1. So 65,537 (just above 2¹⁶) pads to 262,144, 4× its size, and costs the same as 131,071. FFTW handles primes with Rader's algorithm and its own codelets instead, so it doesn't have this cliff.

**Finding: radix-2 vs Stockham on powers of 2, no consistent winner.** This run routed powers of 2 to the in-place radix-2, because a single Phase 2 measurement had shown it faster (6.9 vs 9.3 ms at 2¹⁶). The median-of-30 times, in µs:

| N | radix-2 | Stockham | radix-2 / Stockham |
|---|---:|---:|---:|
| 2⁴ | 62.6 | 48.6 | 1.29 |
| 2⁵ | 61.6 | 45.1 | 1.37 |
| 2⁶ | 77.5 | 81.3 | 0.95 |
| 2⁷ | 61.3 | 64.7 | 0.95 |
| 2⁸ | 78.1 | 79.0 | 0.99 |
| 2⁹ | 96.8 | 100.6 | 0.96 |
| 2¹⁰ | 135.2 | 123.1 | 1.10 |
| 2¹¹ | 199.8 | 190.9 | 1.05 |
| 2¹² | 335.8 | 265.7 | 1.26 |
| 2¹³ | 585.9 | 523.9 | 1.12 |
| 2¹⁴ | 1,477.5 | 865.0 | 1.71 |
| 2¹⁵ | 3,000.8 | 3,299.1 | 0.91 |
| 2¹⁶ | 6,026.9 | 6,548.2 | 0.92 |
| 2¹⁷ | 20,972.9 | 21,946.6 | 0.96 |
| 2¹⁸ | 40,372.3 | 44,228.0 | 0.91 |
| 2¹⁹ | 94,601.6 | 94,335.4 | 1.00 |
| 2²⁰ | 210,463.6 | 195,866.7 | 1.07 |

Radix-2 is faster at 64–512 and 2¹⁵–2¹⁸ (ratios 0.91–0.99). Stockham is faster at 16, 32, 1,024–16,384 and 2²⁰ (1.05–1.71). The 16,384 ratio of 1.71 didn't reproduce: re-timed twice afterwards (median of 30), it was 1.02 and 1.03.

**Decision:** the special case was removed, and every N now goes through the planner (Stockham, or Bluestein for large prime factors). Radix-2 remains Bluestein's convolution engine and the teaching version, and future runs time it as `fftlab-radix2`. Stockham's radix-4 stages make half as many passes as radix-2, but radix-2 is in-place and writes contiguously; on this machine the two effects roughly cancel.

**rfft helps less than "half the work" suggests.** At 2²⁰ it saves 38% (130 vs 210 ms). At N ≤ 1,024 it saves almost nothing, because the pack/unpack step is another handful of NumPy calls on top of an already overhead-bound transform.

## Why FFTW is faster

On this machine FFTW is 1.9–36× faster than `numpy.fft` (most at small N) and 7–290× faster than fftlab:

1. **Generated codelets.** FFTW's `genfft` compiler emits straight-line C for small transforms (sizes 2–64 and the twiddle versions). It simplifies the arithmetic symbolically and schedules registers. There are no loops or index arithmetic inside a butterfly. fftlab instead pays a NumPy dispatch for each array operation in a stage.
2. **SIMD.** FFTW can generate SIMD codelets (SSE2/AVX/AVX2/AVX-512, depending on how it was built), processing several complex numbers per instruction. I haven't checked which of these the pyFFTW 0.15.1 wheel enables. NumPy vectorizes each elementwise operation, but every operation still makes a separate pass over memory.
3. **Fewer passes over memory.** A codelet applies twiddles and a whole high-radix butterfly in one pass, with the data in registers. fftlab makes one full-array pass per array operation (about 4–14 per stage, counted from the code), each with a fresh temporary. At large N this is the most likely cause of the flat ~500–900 MFLOPS. It's an explanation, not a profiled result.
4. **Planning measures the machine.** `FFTW_MEASURE` tries many decompositions (radix choices, buffered vs in-place, recursive vs iterative) and keeps the fastest. That is the 2–22 s of planning above. fftlab's planner is a fixed rule: 4s, then 2, 3, 5.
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

It's tested against the naive DFT and `numpy.fft` to 1e-10. Vectorizing each stage makes it up to 24× faster than the same algorithm written as Python loops, from N ≈ 8,192 up. Below N = 64 the loops win. That's the most NumPy can offer without fusing operations; the rest of the gap to FFTW is compiled code, SIMD and cache behaviour, which the TypeScript port (Phase 4) and the WASM/SIMD stretch goal are designed to explore.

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
- For powers of 4, fft.js returns exactly the same bits as my Stockham radix-4 code: same algorithm, same arithmetic order.
- On a prime, Bluestein wins by a lot: KissFFT's generic butterfly is O(N·p), so N = 10,007 takes 41× longer than my chirp-z route.
- These are one browser on one machine. Results move between browsers and runs; the tab exists so you can measure your own.

## Reproducing

```bash
cd python
pip install -e ".[bench]"
python -m benchmarks.bench          # ~6 min; writes benchmarks/results/bench-<UTC time>.json
python -m benchmarks.plot_results   # docs/img/*.png and web/public/bench-results.json
```
