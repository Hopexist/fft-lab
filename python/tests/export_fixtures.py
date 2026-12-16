"""Write shared FFT test fixtures for the TypeScript port.

Run from python/:  python tests/export_fixtures.py

Writes web/tests/fixtures/complex.json, real.json and stft.json. Inputs come
from a seeded NumPy RNG; FFT outputs are computed by fftlab and checked against
numpy.fft (relative error < 1e-10) before anything is written. stft.json holds
fftlab's windows, STFT and dB spectrogram (validated against scipy in
test_windows.py / test_stft.py). Numbers are
plain JSON: Python's float repr is the shortest exact round trip, so
JSON.parse recovers the identical float64.
"""

import json
from pathlib import Path

import numpy as np

import fftlab
from fftlab.planner import plan
from fftlab.stft import spectrogram_db, stft
from fftlab.windows import WINDOWS, get_window

SEED = 20261215
SIZES = [*range(1, 65), 17, 97, 1009, 8191, 360, 1000, 4800, 2018, 128, 1024, 16384]
# (signal length, frame_len, hop, window, center): powers of 2, mixed radix, Bluestein,
# odd frame length, signal shorter than a frame, no centering.
STFT_CASES = [
    (1000, 256, 64, "hann", True),
    (777, 100, 25, "hamming", True),
    (500, 97, 40, "blackman", True),
    (300, 64, 64, "rectangular", False),
    (50, 128, 32, "hann", True),
]
OUT_DIR = Path(__file__).resolve().parents[2] / "web" / "tests" / "fixtures"


def rel_err(got: np.ndarray, want: np.ndarray) -> float:
    return float(np.linalg.norm(got - want) / max(np.linalg.norm(want), 1.0))


def checked(got: np.ndarray, want: np.ndarray, what: str) -> np.ndarray:
    err = rel_err(got, want)
    if err >= 1e-10:
        raise SystemExit(f"{what}: fftlab differs from numpy.fft by {err:.2e}")
    return got


def main() -> None:
    rng = np.random.default_rng(SEED)
    sizes = sorted(set(SIZES))
    complex_cases, real_cases = [], []
    for n in sizes:
        x = rng.standard_normal(n) + 1j * rng.standard_normal(n)
        X = checked(fftlab.fft(x), np.fft.fft(x), f"fft N={n}")
        complex_cases.append(
            {
                "n": n,
                "route": repr(plan(n)),
                "input": {"re": x.real.tolist(), "im": x.imag.tolist()},
                "output": {"re": X.real.tolist(), "im": X.imag.tolist()},
            }
        )
        r = rng.standard_normal(n)
        R = checked(fftlab.rfft(r), np.fft.rfft(r), f"rfft N={n}")
        real_cases.append(
            {
                "n": n,
                "input": {"x": r.tolist()},
                "output": {"re": R.real.tolist(), "im": R.imag.tolist()},
            }
        )

    stft_rng = np.random.default_rng(SEED + 1)  # separate stream: keeps complex/real unchanged
    windows = [
        {"name": name, "n": n, "periodic": periodic, "w": get_window(name, n, periodic).tolist()}
        for name in WINDOWS
        for n in (1, 8, 9)
        for periodic in (True, False)
    ]
    stft_cases = []
    for length, frame_len, hop, window, center in STFT_CASES:
        x = stft_rng.standard_normal(length)
        X = stft(x, frame_len, hop, window, center)
        stft_cases.append(
            {
                "frameLen": frame_len,
                "hop": hop,
                "window": window,
                "center": center,
                "x": x.tolist(),
                "re": X.real.ravel().tolist(),
                "im": X.imag.ravel().tolist(),
                "frames": X.shape[0],
                "db": spectrogram_db(X).ravel().tolist(),
            }
        )

    OUT_DIR.mkdir(parents=True, exist_ok=True)
    header = {"generator": "python/tests/export_fixtures.py", "seed": SEED, "tolerance": 1e-9}
    total = 0
    outputs = (
        ("complex", {"cases": complex_cases}),
        ("real", {"cases": real_cases}),
        ("stft", {"windows": windows, "cases": stft_cases}),
    )
    for name, body in outputs:
        path = OUT_DIR / f"{name}.json"
        path.write_text(
            json.dumps({**header, **body}, ensure_ascii=False, separators=(",", ":")),
            encoding="utf-8",
        )
        size = path.stat().st_size
        total += size
        print(f"wrote {path.name}: {len(body['cases'])} cases, {size / 1e6:.2f} MB")
    print(f"total {total / 1e6:.2f} MB")


if __name__ == "__main__":
    main()
