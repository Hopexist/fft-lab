# fft-lab

Fast Fourier Transforms built from first principles: a tested Python library (`fftlab`) with a web front end to come.

## 🚧 In progress

- [x] Phase 1: Python core: naive DFT + radix-2
- [x] Phase 2: Python mixed-radix + Bluestein + rFFT
- [x] Phase 3: Python STFT + benchmarks
- [x] Phase 4: TypeScript FFT core (web)
- [x] Phase 5: Spectrogram visualizer (web)
- [ ] Phase 6: In-browser benchmark page + algorithm explainer
- [ ] Phase 7: CI/CD, GitHub Pages, polish

The full spec is in [FFT_PROJECT_PROMPT.md](FFT_PROJECT_PROMPT.md).

## Usage

```python
import numpy as np
import fftlab

x = np.random.default_rng(0).standard_normal(1500)

X = fftlab.fft(x)                 # any N >= 1, numpy conventions
x_back = fftlab.ifft(X)
R = fftlab.rfft(x)                # N//2 + 1 bins, like numpy.fft.rfft

fftlab.make_plan(1500)            # MixedRadixPlan(N=1500 → [4, 3, 5, 5, 5])
fftlab.make_plan(1009)            # BluesteinPlan(N=1009, M=2048)

from fftlab.stft import stft, istft, spectrogram_db
S = spectrogram_db(stft(x, frame_len=256, hop=64, window="hann"), floor_db=-100)
```

Plans are cached: repeated transforms of the same size reuse precomputed twiddles.

## Layout

- `python/fftlab/` holds the library: radix-2, Stockham mixed-radix, Bluestein, real FFT, windows, STFT
- `python/tests/` checks everything against the naive DFT and `numpy.fft`
- `python/benchmarks/` compares against numpy, scipy and FFTW ([results](docs/BENCHMARKS.md))
- `web/` holds the web app (not started)
- `docs/` holds [ALGORITHMS.md](docs/ALGORITHMS.md) and [BENCHMARKS.md](docs/BENCHMARKS.md)

## Development

```bash
cd python
python -m venv .venv
source .venv/bin/activate      # Windows: .venv\Scripts\activate
pip install -e ".[dev]"
ruff check .
pytest                          # pytest -m "not slow" skips the large-N property test

pip install -e ".[bench]"
python -m benchmarks.bench      # several minutes; writes benchmarks/results/bench-*.json
python -m benchmarks.plot_results
```

## License

MIT. See [LICENSE](LICENSE).
