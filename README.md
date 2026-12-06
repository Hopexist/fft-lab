# FFT from Scratch

Fast Fourier Transforms built from first principles: a tested Python library (`fftlab`) with a web front end to come.

## 🚧 In progress

- [x] Phase 1: Python core: naive DFT + radix-2
- [x] Phase 2: Python mixed-radix + Bluestein + rFFT
- [ ] Phase 3: Python STFT + benchmarks
- [ ] Phase 4: TypeScript FFT core (web)
- [ ] Phase 5: Spectrogram visualizer (web)
- [ ] Phase 6: In-browser benchmark page + algorithm explainer
- [ ] Phase 7: CI/CD, GitHub Pages, polish

The full spec is in [FFT_PROJECT_PROMPT.md](FFT_PROJECT_PROMPT.md).

## Layout

- `python/` holds the `fftlab` package and its tests
- `web/` holds the web app (not started)
- `docs/` holds notes and write-ups

## Development

```bash
cd python
python -m venv .venv
source .venv/bin/activate      # Windows: .venv\Scripts\activate
pip install -e ".[dev]"
ruff check .
pytest
```

## License

MIT. See [LICENSE](LICENSE).
