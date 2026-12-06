# FFT from Scratch

Fast Fourier Transforms built from first principles: a tested Python library (`fftlab`) with a web front end to come.

## 🚧 In progress

- [x] Phase 1: Naive DFT + radix-2 FFT in Python, tested against `numpy.fft`
- [x] Phase 2: Mixed-radix, Bluestein, and real FFT (any N)
- [ ] Phase 3: TBD (see `FFT_PROJECT_PROMPT.md`)
- [ ] Phase 4: TBD
- [ ] Phase 5: TBD
- [ ] Phase 6: TBD
- [ ] Phase 7: TBD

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
