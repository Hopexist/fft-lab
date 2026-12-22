# web

The TypeScript side of fft-lab: the FFT core in `src/fft/` (Phase 4), and the spectrogram visualizer and benchmark pages (Phases 5–6).

```bash
npm ci
npm test         # Vitest; FFT_GC_TEST=1 npm test adds the ~40 s allocation check
npm run lint     # ESLint + Prettier
npm run build    # type-check + Vite build into dist/
npm run dev
```

Generated files (regenerate from `python/` with the dev venv):

| File                    | Script                                                |
| ----------------------- | ----------------------------------------------------- |
| `tests/fixtures/*.json` | `python tests/export_fixtures.py`                     |
| `public/samples/*.wav`  | `python -m tools.make_samples`                        |
| `src/ui/colormaps.ts`   | `python -m tools.export_colormaps` (needs matplotlib) |

## Spectrogram page

- `src/dsp/`: windows and the STFT / dB spectrogram (Float32, frames x bins), ported from `python/fftlab`.
- `src/workers/fft.worker.ts`: runs the STFT, keeps the dB grid, and max-pools it to screen-sized images on request, so the main thread never touches the full grid. Changing analysis settings mid-run terminates the worker.
- `src/ui/scale.ts`: pixel / time / frequency mapping, two-pass pooling, colouring, axis ticks.
- `src/ui/spectrogram.ts`: image canvas plus overlay canvas (axes, colorbar, playhead, crosshair), PNG export.
- `src/ui/audio.ts`: decoding to mono and playback. Only WAV headers are read for the native sample rate; other formats are decoded at 44.1 kHz.

## Benchmark tab

Loaded on first visit, so the spectrogram page never downloads it.

- `src/bench/impls.ts`: one adapter per library (my FFT, fft.js, KissFFT compiled to WebAssembly), each converting its input once outside the timed call.
- `src/bench/stats.ts`: warm-up, batches of at least 20 ms (browsers coarsen `performance.now()` to about 100 µs), median of up to 30 runs within a 2 s budget; MFLOPS = 5 N log2 N / t (half that for real input).
- `src/bench/bench.worker.ts`: checks each library's output against mine (1e-9 for float64, 1e-4 for float32), then times it. fft.js and kissfft-wasm are imported only here; ESLint forbids FFT libraries anywhere else in `src/`. Licences: `public/THIRD_PARTY_LICENSES.txt`.
- `src/ui/benchmark.ts`: the live panel and the native panel (`public/bench-results.json` from `python/benchmarks`).
- `src/ui/chart.ts`: the SVG line chart both tabs use.

## Explainer tab

- `src/ui/butterfly.ts`: the radix-2 wiring (bit reversal, stages, twiddles) the diagram draws; tests run those butterflies and match the naive DFT.
- `src/ui/signal.ts`: tones + seeded noise, and the windowed amplitude spectrum in dB.
- `src/ui/explainer.ts`: the 8/16-point butterfly diagram and the signal builder.

```ts
import { createPlan, rfft } from './src/fft/plan';

const plan = createPlan(1500); // cached; plan.description === 'N=1500 → [4, 3, 5, 5, 5]'
plan.forward(re, im); // in place on Float64Arrays, unscaled
plan.inverse(re, im); // in place, scaled by 1/N
const spectrum = rfft(samples); // copies its input; bins 0..N/2
```

## Lighthouse

Measured on the live site (https://hopexist.github.io/fft-lab/) on 2026-12-21, after commit 316dc59. Accessibility, Best Practices and SEO came from Lighthouse in Edge 159 through Chrome DevTools. Performance came from the Lighthouse 13.9.1 CLI with headless Edge: one run each, default throttling, with the `desktop` preset for the desktop column.

| Tab         | Device  | Performance | Accessibility | Best Practices | SEO | LCP   | TBT    | CLS   |
| ----------- | ------- | ----------- | ------------- | -------------- | --- | ----- | ------ | ----- |
| Spectrogram | desktop | 100         | 100           | 100            | 100 | 0.3 s | 0 ms   | 0.028 |
| Spectrogram | mobile  | 98          | 100           | 100            | 100 | 1.0 s | 180 ms | 0.021 |
| Benchmark   | desktop | 100         | 100           | 100            | 100 | 0.3 s | 0 ms   | 0     |
| Benchmark   | mobile  | 97          | 100           | 100            | 100 | 2.6 s | 20 ms  | 0     |
| Explainer   | desktop | 100         | 100           | 100            | 100 | 0.5 s | 0 ms   | 0     |
| Explainer   | mobile  | 97          | 100           | 100            | 100 | 2.4 s | 120 ms | 0     |

The first pass scored Benchmark/mobile 96 for Accessibility. The size checkboxes were 13 px targets about 21 px apart, short of WCAG 2.5.8's 24 px spacing. That is fixed in 316dc59.
