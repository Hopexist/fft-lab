"""Write shared FFT test fixtures for the TypeScript port.

Run from python/:  python tests/export_fixtures.py

Writes web/tests/fixtures/complex.json and real.json. Inputs come from a
seeded NumPy RNG; outputs are computed by fftlab and checked against
numpy.fft (relative error < 1e-10) before anything is written. Numbers are
plain JSON: Python's float repr is the shortest exact round trip, so
JSON.parse recovers the identical float64.
"""

import json
from pathlib import Path

import numpy as np

import fftlab
from fftlab.planner import plan

SEED = 20261215
SIZES = [*range(1, 65), 17, 97, 1009, 8191, 360, 1000, 4800, 2018, 128, 1024, 16384]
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

    OUT_DIR.mkdir(parents=True, exist_ok=True)
    header = {"generator": "python/tests/export_fixtures.py", "seed": SEED, "tolerance": 1e-9}
    total = 0
    for name, cases in (("complex", complex_cases), ("real", real_cases)):
        path = OUT_DIR / f"{name}.json"
        path.write_text(
            json.dumps({**header, "cases": cases}, ensure_ascii=False, separators=(",", ":")),
            encoding="utf-8",
        )
        size = path.stat().st_size
        total += size
        print(f"wrote {path.name}: {len(cases)} cases, {size / 1e6:.2f} MB")
    print(f"total {total / 1e6:.2f} MB")


if __name__ == "__main__":
    main()
