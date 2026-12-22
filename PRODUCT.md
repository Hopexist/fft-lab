# fft-lab

<!-- impeccable:product-schema 1 -->

## Platform

web

## Users

Recruiters and hiring engineers for signal-processing, semiconductor, and CPU/GPU/AI-hardware roles. They arrive from a résumé or GitHub link, spend a minute or two on the site, and judge rigor: is the FFT really written from scratch, is it correct, and does the author understand its performance?

## Product Purpose

fft-lab is an FFT written from scratch in Python and TypeScript: radix-2, Stockham mixed-radix, Bluestein, and a real FFT. The site proves the code works by running it live in the browser. Success means a visitor leaves believing the author can write, test, and measure numerical code honestly.

## Positioning

Every pixel of the spectrogram and explainer comes from the author's own FFT, running in the visitor's browser. The benchmarks are measured, not estimated, and the page states their noise and caveats plainly.

## Operating Context

- **Spectrogram (front door, default route):** pick a bundled sample or drop a local audio file; the site computes the STFT with fftlab and draws it. Controls: FFT size (including mixed-radix sizes), overlap, window, dB range, colormap, linear/log frequency axis, playback with a playhead, PNG export. A planner line shows the radix route, e.g. "N=2048 real, via N=1024 → [4, 4, 4, 4, 4]".
- **Benchmark:** a live in-browser race against fft.js and KissFFT, plus native Python results (numpy, scipy, FFTW, fftlab) from a committed JSON file, with a noise and method note.
- **Explainer:** an interactive butterfly diagram and walkthrough of the algorithms.
- Static Vite + TypeScript, no UI framework, hash-routed tabs, deployed to GitHub Pages.

## Capabilities and Constraints

- Audio never leaves the browser.
- FFT libraries are used only in the benchmark code (src/bench/), never in src/fft/.
- The site must keep Lighthouse 100 in every category, keyboard access, and 24px minimum target sizes.
- Every benchmark number shown comes from a recorded run; none may be invented.

## Evidence on Hand

- Bundled audio samples in web/public/samples/.
- Measured benchmark results in web/public/bench-results.json; method in docs/BENCHMARKS.md.
- Accuracy and error-growth write-up in docs/ALGORITHMS.md.
- There are no testimonials, users, or press, and none should be invented.

## Product Principles

- Show, don't claim: the live demo is the argument.
- Honest numbers: state noise, caveats, and method beside every result.
- The engineering leads and the chrome recedes; visuals must never get in the way of reading a spectrogram or a chart.
- Fast and accessible by default.

## Accessibility & Inclusion

Lighthouse accessibility 100, WCAG AA contrast, keyboard operation of every control including the spectrogram playhead, 24px targets, and reduced-motion respected.
