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
