"""Do twiddle rounding errors explain fftlab's accuracy gap to numpy?

Run from python/:  python -m benchmarks.twiddle_check

Copies a MixedRadixPlan, replaces its twiddles with mpmath-exact values rounded
once to float64, and re-measures forward error against the 40-digit reference
from error_growth.py. The library code is not changed.
"""

import copy
import math

import mpmath
import numpy as np

from benchmarks.error_growth import EPS, mp_fft_pow2, rel_err
from fftlab.mixed_radix import MixedRadixPlan


def exact_twiddles(plan: MixedRadixPlan) -> tuple[MixedRadixPlan, np.ndarray]:
    """A copy of plan with correctly rounded twiddles, and |old - exact| per twiddle."""
    exact = copy.copy(plan)
    exact.stages, diffs = [], []
    for p, L, r, tw, mat in plan.stages:
        if tw is not None:
            size = p * L
            sk = (np.arange(L)[:, None] * np.arange(p)[None, :]) % size
            w = [complex(mpmath.expjpi(mpmath.mpf(-2 * int(v)) / size)) for v in sk.ravel()]
            ex = np.array(w).reshape(sk.shape)[:, :, None]
            diffs.append(np.abs(tw - ex).ravel())
            tw = ex
        exact.stages.append((p, L, r, tw, mat))
    return exact, np.concatenate(diffs)


def main() -> None:
    mpmath.mp.dps = 40
    rng = np.random.default_rng(7)
    for k, trials in [(8, 4), (12, 4), (16, 1)]:
        n = 2**k
        plan = MixedRadixPlan(n)
        exact, d = exact_twiddles(plan)
        errs: dict[str, list[float]] = {"fftlab": [], "exact twiddles": [], "numpy": []}
        for _ in range(trials):
            x = rng.uniform(-1, 1, n) + 1j * rng.uniform(-1, 1, n)
            ref = mp_fft_pow2([mpmath.mpc(complex(v)) for v in x])
            errs["fftlab"].append(rel_err(plan.execute(x), ref))
            errs["exact twiddles"].append(rel_err(exact.execute(x), ref))
            errs["numpy"].append(rel_err(np.fft.fft(x), ref))
        rms = {name: math.sqrt(sum(v * v for v in vs) / len(vs)) for name, vs in errs.items()}
        print(
            f"N=2^{k}: twiddle error RMS {math.sqrt((d**2).mean()) / EPS:.2f} ε, "
            f"max {d.max() / EPS:.2f} ε, {np.count_nonzero(d)}/{d.size} not correctly rounded | "
            + "  ".join(f"{name} {v:.2e}" for name, v in rms.items())
        )


if __name__ == "__main__":
    main()
