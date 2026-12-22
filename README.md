# fft-lab

[![CI](https://github.com/Hopexist/fft-lab/actions/workflows/ci.yml/badge.svg)](https://github.com/Hopexist/fft-lab/actions/workflows/ci.yml)
[![Deploy](https://github.com/Hopexist/fft-lab/actions/workflows/deploy.yml/badge.svg)](https://github.com/Hopexist/fft-lab/actions/workflows/deploy.yml)
[![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)

**Live demo: https://hopexist.github.io/fft-lab/**

The Fast Fourier Transform, written from scratch twice: a Python library (`fftlab`) and a TypeScript port that runs a spectrogram, a live benchmark and an interactive explainer in the browser. No FFT library is called in either core (NumPy is used only for arrays). `numpy.fft`, `scipy.fft`, FFTW, fft.js and KissFFT appear only in tests and benchmarks, as references.

All seven phases of [the spec](FFT_PROJECT_PROMPT.md) are done. The stretch goals (a WASM/SIMD build, a WebGPU FFT, …) are not started.

[![The spectrogram tab showing a log chirp, with the planner line above the plot](docs/img/screenshot.png)](https://hopexist.github.io/fft-lab/)

## Features

- **Spectrogram.** Pick a built-in sample from its record, or drop in your own WAV, FLAC, MP3, Ogg or M4A file, decoded at its native sample rate. Audio never leaves the browser. You can set the frame size (including mixed-radix sizes like 1000 and 1500), overlap, window, dB range, colormap, and a linear or log frequency axis. There is a hover readout, playback with a playhead, and PNG export. The line above the plot shows the plan used, e.g. `N=2048 real, via N=1024 → [4, 4, 4, 4, 4]`.
- **Benchmark.** Races my TypeScript FFT against fft.js and KissFFT (WebAssembly) in a Web Worker on your machine, with every output checked before it is timed and a one-line summary of your own run. A second panel shows the native Python results against numpy, scipy and FFTW.
- **Explainer.** An 8- or 16-point butterfly network you can step through, with bit reversal and twiddles labelled. There is also a signal builder that shows spectral leakage and what windows do about it.
- **Motion.** The effects are driven by the data: a header spectrum computed by this FFT, records that turn with the playhead, transitions and reveals. A header control sets them to On, Reduced or Off (it starts from your system setting), and they all stop while a benchmark runs.
- **Python library.** `fft`, `ifft`, `rfft`, `irfft` for any N, with numpy conventions and cached plans; plus windows, STFT and a COLA-checked inverse STFT.

## Algorithms

| Algorithm | Used for | Cost |
|---|---|---|
| Naive DFT | reference in tests | O(N²) |
| Radix-2 Cooley–Tukey (iterative, bit-reversed, in place) | Bluestein's convolution, teaching version | O(N log N) |
| Stockham autosort, radices 4, 2, 3, 5 plus a generic radix | every N whose prime factors are ≤ 13 | O(N Σ pᵢ) |
| Bluestein (chirp-z) | N with a prime factor > 13 | O(M log M), M = next power of 2 ≥ 2N − 1 |
| Real FFT via a half-length complex FFT | `rfft` / `irfft`, the spectrogram | about half a complex FFT |
| STFT with Hann / Hamming / Blackman / rectangular windows | spectrogram, inverse with a COLA check | frames × one rfft |

Derivations, the Stockham indexing and a measured error-growth plot are in [docs/ALGORITHMS.md](docs/ALGORITHMS.md).

## Headline results

All measured on one laptop (AMD Ryzen AI 9 HX 370). Full tables and method: [docs/BENCHMARKS.md](docs/BENCHMARKS.md).

**Native (Python, complex FFT, 49 sizes).** fftlab is a vectorized-NumPy FFT:
- **2.8–14× slower than `numpy.fft`**, median 5.7×
- **7–304× slower than FFTW**, median 26×
- Peak throughput: 1,320 MFLOPS, against 4,702 for numpy and 21,386 for FFTW. The same radix-2 algorithm as pure-Python loops peaks at 49.

Single sizes vary by up to about 1.5× between runs, so the ranges and medians are the numbers to trust (BENCHMARKS.md has the details).

**Browser (Edge 159, complex FFT).** On powers of 2:
- fft.js (plain JavaScript, float64) is **1.3–1.6× faster** than my TypeScript code.
- KissFFT (C compiled to WebAssembly, float32) is **2.2–3.0× faster**.

**Bluestein vs KissFFT on a prime.** At N = 10,007, my chirp-z route takes **7.8 ms**. KissFFT's generic O(N·p) butterfly takes **320 ms**, 41× longer.

**Accuracy.** The relative error against a 40-digit mpmath reference grows like ε·√log₂N, reaching 2.6·10⁻¹⁶ at N = 2¹⁶, against numpy's 3.1·10⁻¹⁶. Before I fixed the twiddles (see below) it was 4.7·10⁻¹⁶, 1.5× numpy's. Every test matches numpy to 1e-10.

## What I learned

- **One measurement made a routing decision the data didn't support.** In Phase 2, a single timing showed radix-2 beating Stockham at 2¹⁶ (6.9 vs 9.3 ms), so I special-cased powers of 2 to radix-2. The Phase 3 benchmark took medians of 30 over every size and found no consistent winner. The ratios ran from 0.91 to 1.71, and the biggest one didn't reproduce. I removed the special case. The latest run agrees: from one size to the next, the ratio lands on either side of 1.
- **Benchmark noise hides in two places.** With other apps busy, the medians rose 11–33% while the fastest samples stayed within 1–6%; within-run spread catches that. A clean re-run then showed the other kind: at some sizes even the fastest samples moved 0.53–1.63× against the Phase 3 run, and within-run spread can't see that. BENCHMARKS.md now reports both.
- **The accuracy gap to numpy was the twiddles.** `np.exp(-2j·π·m/N)` rounds the angle before taking cos and sin, and that error grows with the angle: half my twiddles weren't correctly rounded, and the worst was off by 5.9 ε. Swapping exact twiddles into a copy of a plan brought my error below numpy's. So both cores now reduce the angle exactly to [0, π/4] in integers and get the rest by symmetry. That puts every twiddle within 1 ulp and cut the error at 2¹⁶ from 4.7 to 2.6·10⁻¹⁶. It costs plan time: plan builds are 1.2–3.4× slower, with execution unchanged.
- **Summation order matters as much as the algorithm.** A naive DFT summed left to right shows the textbook √N error growth. The same DFT as one BLAS matrix product barely grows at all, because BLAS sums in blocks.
- **NumPy has a floor.** Each array operation costs about 0.8 µs however small it is, so below N = 128 the pure-Python loops beat my vectorized stages.
- **Bluestein has a cliff.** N = 65,537 pads to 262,144 and costs the same as 131,071.
- **Browser timers are coarse.** Without cross-origin isolation (which GitHub Pages can't enable), `performance.now()` is rounded to 100 µs. So the benchmark batches calls until a batch lasts 20 ms.
- **Same algorithm, same bits, until the twiddles changed.** For powers of 4, fft.js used to return exactly the same output as my radix-4 Stockham code, down to the last bit, because we computed twiddles the same way. With the more accurate twiddles, the two now differ by 1–5·10⁻¹⁶.

## How it works

- **Python core** (`python/fftlab/`): `make_plan(n)` factors N, picks Stockham stages or Bluestein, and precomputes twiddles. Plans are LRU-cached, so repeated sizes skip planning.
- **TypeScript core** (`web/src/fft/`): the same structure, ported to a split-complex `Float64Array` plan/execute API. Once a plan is built, `forward` and `inverse` allocate nothing (enforced by a lint rule, checked by an opt-in heap test).
- **Spectrogram**: `decodeAudio` reads the file's native rate from its header and decodes with the browser's `OfflineAudioContext`. A Web Worker runs the STFT on my real FFT, max-pools the dB grid down to screen pixels and sends back only that image. The page draws it on a canvas with a precomputed colormap.
- **Benchmark tab**: lazy-loaded, so the comparison libraries are never in the spectrogram's bundle. An ESLint rule forbids importing them anywhere outside `web/src/bench/`.
- **CI**: GitHub Actions runs ruff and pytest on Python 3.11 and 3.12, and lint, Vitest and the build for the web app. Every push to `main` deploys to GitHub Pages.

## Setup

Python (3.11+):

```bash
cd python
python -m venv .venv
source .venv/bin/activate        # Windows: .venv\Scripts\activate
pip install -e ".[dev]"
ruff check . && pytest           # pytest -m "not slow" skips the large-N property test

pip install -e ".[bench]"
python -m benchmarks.bench          # ~7 min; writes benchmarks/results/bench-*.json
python -m benchmarks.plot_results   # charts and web/public/bench-results.json
python -m benchmarks.error_growth   # error plot vs an mpmath reference
```

```python
import numpy as np
import fftlab

x = np.random.default_rng(0).standard_normal(1500)
X = fftlab.fft(x)                 # any N >= 1, numpy conventions
R = fftlab.rfft(x)                # N//2 + 1 bins
fftlab.make_plan(1500)            # MixedRadixPlan(N=1500 → [4, 3, 5, 5, 5])
fftlab.make_plan(1009)            # BluesteinPlan(N=1009, M=2048)
```

Web (Node, current LTS; CI uses `lts/*`):

```bash
cd web
npm ci
npm run dev        # http://localhost:5173/fft-lab/
npm test && npm run lint && npm run build
```

## Tech stack

- **Python:** NumPy only at runtime. pytest and Hypothesis for tests, ruff for lint. SciPy, pyFFTW, mpmath and matplotlib for benchmarks.
- **Web:** TypeScript, Vite, Vitest, ESLint and Prettier. No UI framework: plain DOM, canvas and SVG. fft.js and kissfft-wasm are used only in the Benchmark tab.

## Project structure

```
python/fftlab/       library: naive DFT, radix-2, Stockham, Bluestein, real FFT, windows, STFT
python/tests/        tests against the naive DFT and numpy.fft
python/benchmarks/   native benchmark, plots, error growth, twiddle check
python/tools/        sample, thumbnail and colormap generators for the web app
web/src/fft/         TypeScript FFT core
web/src/dsp/         STFT and windows
web/src/ui/          spectrogram, benchmark and explainer pages, SVG charts
web/src/motion/      motion rules and effects
web/src/workers/     STFT worker
web/src/bench/       benchmark worker and library adapters (the only place fft.js/KissFFT are imported)
docs/                ALGORITHMS.md, BENCHMARKS.md, images
PRODUCT.md           who the site is for and what it must prove
DESIGN.md            the web UI design system (forest-green palette, type, components)
```

[web/README.md](web/README.md) describes each tab in more detail.

## License

MIT. See [LICENSE](LICENSE). Third-party licences for fft.js and KissFFT ship with the site in [web/public/THIRD_PARTY_LICENSES.txt](web/public/THIRD_PARTY_LICENSES.txt).
