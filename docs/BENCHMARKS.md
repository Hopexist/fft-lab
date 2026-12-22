# Benchmarks

> One machine, one run: [`python/benchmarks/results/bench-20261221-234517.json`](../python/benchmarks/results/bench-20261221-234517.json). **This run is noisier than it should be.** Other apps were open, among them one using about two CPU cores and a background editor update. Within-run spread (median sample ÷ fastest sample) was 12.6% at the median row, 45% at the 90th percentile and 1.99× at the worst row. The earlier run on the same machine with nothing else open ([`bench-20261206-072057.json`](../python/benchmarks/results/bench-20261206-072057.json)) had 1.5%, 11% and 1.88×. The fastest samples of the two runs agree within 1–6% per size family, but this run's medians are 11–33% higher. Read the medians below as upper bounds for this machine. An earlier run the same day, under the same conditions, is kept as [`bench-20261221-224641.json`](../python/benchmarks/results/bench-20261221-224641.json) (spread 9% / 40%).

## Summary

- **fftlab is a vectorized-NumPy FFT.** It is about **2.3–15× slower than `numpy.fft`** (median 6.3×) and **9–282× slower than FFTW**, with a median of **24× slower than FFTW** across all 49 sizes. The gap is largest at small N, where Python overhead dominates, and smallest at mid-to-large N.
- **The progression is the point.** Peak throughput on the complex FFT:

  | Implementation | Peak MFLOPS | vs. previous |
  |---|---:|---:|
  | Pure-Python loops (same radix-2 algorithm) | 48 | |
  | fftlab, NumPy-vectorized stages | 1,201 (822 radix-2) | ~17–25× |
  | `numpy.fft` (pocketfft) | 4,286 | ~3.6× |
  | `scipy.fft` (pocketfft) | 5,395 | ~1.3× |
  | FFTW 3 via pyFFTW | 18,049 | ~3.3× |

- **Planning cost is the reverse story.** An fftlab plan costs about as much as one transform (6.7 ms at 2¹⁶). FFTW's `FFTW_MEASURE` planning costs 2.8 s at 2¹⁶ and 7 s at 2²⁰ (28 s for the real-input plan). FFTW then executes 2.2–33× faster than `numpy.fft`.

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

The run took 404 s on AC power, in Windows' Best performance power mode. CPU frequency was not pinned, and other apps were running (see the note at the top).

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
| 16 | [4, 4] | 8.4 | 32 | 6.8 | 6.6 | 0.21 | 154× | 4.7× |
| 1,024 | [4]×5 | 1,211 | 128 | 20 | 15 | 2.9 | 44× | 6.5× |
| 65,536 | [4]×8 | 234,473 | 7,031 | 3,008 | 2,473 | 430 | 16× | 2.3× |
| 1,048,576 | [4]×10 | — | 211,889 | 46,566 | 26,162 | 20,575 | 10× | 4.6× |
| 6,561 | [3]×8 | — | 1,164 | 220 | 110 | 54 | 22× | 5.3× |
| 15,625 | [5]×6 | — | 1,111 | 314 | 378 | 119 | 9.3× | 3.5× |
| 1,000 | [4, 2, 5, 5, 5] | — | 225 | 21 | 17 | 3.9 | 58× | 10.5× |
| 100,000 | [4, 4, 2, 5, 5, 5, 5, 5] | — | 15,918 | 4,648 | 2,868 | 858 | 19× | 3.4× |
| 1,009 | Bluestein, M=2048 | — | 685 | 107 | 65 | 29 | 23× | 6.4× |
| 65,537 | Bluestein, M=262144 | — | 116,342 | 16,600 | 12,676 | 2,733 | 43× | 7.0× |
| 131,071 | Bluestein, M=262144 | — | 117,793 | 31,960 | 29,878 | 7,425 | 16× | 3.7× |

Real-input FFT, median µs per call:

| N | fftlab rfft | numpy | scipy | FFTW | fftlab / FFTW |
|---:|---:|---:|---:|---:|---:|
| 1,024 | 131 | 16 | 13 | 1.7 | 76× |
| 65,536 | 7,182 | 1,541 | 1,364 | 208 | 35× |
| 1,048,576 | 143,208 | 21,705 | 25,975 | 8,566 | 17× |
| 1,009 | 719 | 111 | 64 | 25 | 28× |

Cold plan time, µs:

| N | fftlab | FFTW (MEASURE) | fftlab rfft | FFTW rfft |
|---:|---:|---:|---:|---:|
| 1,024 | 183 | 115,159 | 127 | 180,225 |
| 65,536 | 6,733 | 2,756,376 | 8,160 | 1,772,239 |
| 1,048,576 | 92,918 | 7,002,145 | 92,736 | 28,465,579 |

## What the numbers say

**Small N is dominated by interpreter overhead.** fftlab's time has a floor set by the number of stages, not by N: 32 µs at N=16 (two radix-4 stages) and 55–66 µs from 32 to 128. Counted from the code, a stage is about 4 (radix-2) to 14 (radix-4 Stockham) NumPy array operations, and one tiny NumPy operation (`a * b` on 8 elements) costs 0.77 µs here (timed separately in Phase 3). At N=16 the *pure-Python loop* version (8.4 µs) beats fftlab (32 µs). The loops still win at N=64 and lose from N=128. numpy and scipy show the same effect with a lower floor of ~7 µs per call: their fixed per-call overhead.

**Mid-to-large N is memory traffic.** Once arrays are large, every NumPy operation is a full pass over memory, and fftlab makes several passes per stage:
- twiddle multiply into a temporary
- butterfly outputs into new temporaries
- copy into the other Stockham buffer

That puts it at 570–1,200 MFLOPS from 2¹² to 2¹⁶, dropping to 440–500 MFLOPS from 2¹⁷ up as the working set (several temporaries of 2–16 MB each) leaves the cache. These are the noisy run's medians, so the spread within that range is partly noise.

**Bluestein has a padding cliff.** The convolution length is the next power of 2 ≥ 2N − 1. So 65,537 (just above 2¹⁶) pads to 262,144, 4× its size, and costs the same as 131,071 (116 vs 118 ms). FFTW handles primes with Rader's algorithm and its own codelets instead, so it doesn't have this cliff.

**Finding: radix-2 vs Stockham on powers of 2, no consistent winner.** The Phase 3 run (Dec 6) routed powers of 2 to the in-place radix-2, because a single Phase 2 measurement had shown it faster (6.9 vs 9.3 ms at 2¹⁶). Its median-of-30 times showed no consistent winner (ratios 0.91–1.71, with the outlier not reproducing on re-timing), so the special case was removed. This run times both: "fftlab" is Stockham and `fftlab-radix2` is the radix-2 plan. Median µs:

| N | radix-2 | Stockham | radix-2 / Stockham |
|---|---:|---:|---:|
| 2⁴ | 31.1 | 32.0 | 0.97 |
| 2⁵ | 61.2 | 57.3 | 1.07 |
| 2⁶ | 52.6 | 55.0 | 0.96 |
| 2⁷ | 62.3 | 65.7 | 0.95 |
| 2⁸ | 85.6 | 124.8 | 0.69 |
| 2⁹ | 97.1 | 103.3 | 0.94 |
| 2¹⁰ | 140.3 | 127.7 | 1.10 |
| 2¹¹ | 229.6 | 196.8 | 1.17 |
| 2¹² | 628.6 | 419.5 | 1.50 |
| 2¹³ | 647.7 | 810.0 | 0.80 |
| 2¹⁴ | 1,459.6 | 955.1 | 1.53 |
| 2¹⁵ | 4,290.8 | 4,303.4 | 1.00 |
| 2¹⁶ | 9,170.4 | 7,030.6 | 1.30 |
| 2¹⁷ | 24,074.0 | 23,235.8 | 1.04 |
| 2¹⁸ | 53,785.8 | 53,723.8 | 1.00 |
| 2¹⁹ | 118,967.7 | 110,883.5 | 1.07 |
| 2²⁰ | 245,650.3 | 211,889.2 | 1.16 |

Radix-2 is faster at 16, 64–512 and 2¹³ (0.69–0.97). Stockham is faster at 32, 1,024–4,096, 2¹⁴, 2¹⁶ and 2¹⁹–2²⁰ (1.07–1.53). They are level at 2¹⁵, 2¹⁷ and 2¹⁸. The ratios jump around from one size to the next, and from one run to the next: 2⁸ was 0.99 on Dec 6 and is 0.69 here. That is what a no-winner result looks like under this much noise.

**Decision (unchanged):** every N goes through the planner (Stockham, or Bluestein for large prime factors). Radix-2 remains Bluestein's convolution engine and the teaching version. Stockham's radix-4 stages make half as many passes as radix-2, but radix-2 is in-place and writes contiguously; on this machine the two effects roughly cancel.

**rfft helps less than "half the work" suggests.** At 2²⁰ it saves 32% (143 vs 212 ms). At N ≤ 1,024 it saves nothing (131 vs 128 µs at 1,024), because the pack/unpack step is another handful of NumPy calls on top of an already overhead-bound transform.

## Why FFTW is faster

On this machine FFTW is 2.2–33× faster than `numpy.fft` (most at small N) and 9–282× faster than fftlab:

1. **Generated codelets.** FFTW's `genfft` compiler emits straight-line C for small transforms (sizes 2–64 and the twiddle versions). It simplifies the arithmetic symbolically and schedules registers. There are no loops or index arithmetic inside a butterfly. fftlab instead pays a NumPy dispatch for each array operation in a stage.
2. **SIMD.** FFTW can generate SIMD codelets (SSE2/AVX/AVX2/AVX-512, depending on how it was built), processing several complex numbers per instruction. I haven't checked which of these the pyFFTW 0.15.1 wheel enables. NumPy vectorizes each elementwise operation, but every operation still makes a separate pass over memory.
3. **Fewer passes over memory.** A codelet applies twiddles and a whole high-radix butterfly in one pass, with the data in registers. fftlab makes one full-array pass per array operation (about 4–14 per stage, counted from the code), each with a fresh temporary. At large N this is the most likely cause of the ~440–1,200 MFLOPS plateau. It's an explanation, not a profiled result.
4. **Planning measures the machine.** `FFTW_MEASURE` tries many decompositions (radix choices, buffered vs in-place, recursive vs iterative) and keeps the fastest. That is the 3–28 s of planning above. fftlab's planner is a fixed rule: 4s, then 2, 3, 5.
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

It's tested against the naive DFT and `numpy.fft` to 1e-10. Vectorizing each stage makes it up to 26× faster than the same algorithm written as Python loops, from N ≈ 8,192 up. Up to N = 64 the loops win. That's the most NumPy can offer without fusing operations; the rest of the gap to FFTW is compiled code, SIMD and cache behaviour, which the TypeScript port (Phase 4) and the WASM/SIMD stretch goal are designed to explore.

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
python -m benchmarks.bench          # ~7 min; writes benchmarks/results/bench-<UTC time>.json
python -m benchmarks.plot_results   # docs/img/*.png and web/public/bench-results.json
```
