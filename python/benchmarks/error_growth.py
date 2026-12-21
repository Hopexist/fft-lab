"""Measure how FFT rounding error grows with N, against a 40-digit mpmath reference.

Run from python/:  python -m benchmarks.error_growth

Writes benchmarks/results/error_growth.json and docs/img/error_growth.png.
Left panel: relative error ||X - X_ref|| / ||X_ref|| of the forward transform,
X_ref computed in mpmath at 40 significant digits (recursive radix-2 for powers
of 2, the O(N^2) DFT for primes). RMS over a few random inputs per N.
The naive DFT is shown twice: as fftlab.naive_dft computes it (one BLAS
matrix product, whose blocked summation hides most error growth) and summed
left to right, the textbook case where error grows with N.
Right panel: round-trip error ||ifft(fft(x)) - x|| / ||x||, which needs no
reference and so runs to larger N.
"""

import json
import math
from pathlib import Path

import matplotlib
import mpmath
import numpy as np

import fftlab
from fftlab import radix2
from fftlab.naive_dft import _dft_matrix, dft

matplotlib.use("Agg")
import matplotlib.pyplot as plt  # noqa: E402

ROOT = Path(__file__).resolve().parents[2]
OUT_JSON = Path(__file__).parent / "results" / "error_growth.json"
OUT_PNG = ROOT / "docs" / "img" / "error_growth.png"

DPS = 40
EPS = 2.0**-53  # unit roundoff of float64
POW2 = [2**k for k in range(2, 17)]
NAIVE_MAX = 2**12  # the O(N^2) float64 DFT gets slow past this
PRIMES = [17, 31, 61, 127, 257, 509, 1021, 2053]  # Bluestein; O(N^2) mpmath reference
ROUNDTRIP = [2**k for k in range(2, 21)]


def trials(n: int) -> int:
    return 4 if n <= 2**12 else 1


def mp_fft_pow2(x: list) -> list:
    """Recursive radix-2 DIT in mpmath, twiddles exp(-2πik/N) at DPS digits."""
    n = len(x)
    w = [mpmath.expjpi(mpmath.mpf(-2 * k) / n) for k in range(n // 2)]

    def rec(a: list, stride: int) -> list:
        m = len(a)
        if m == 1:
            return a
        even, odd = rec(a[0::2], stride * 2), rec(a[1::2], stride * 2)
        out = [None] * m
        for k in range(m // 2):
            t = w[k * stride] * odd[k]
            out[k], out[k + m // 2] = even[k] + t, even[k] - t
        return out

    return rec(x, 1)


def mp_dft(x: list) -> list:
    n = len(x)
    w = [mpmath.expjpi(mpmath.mpf(-2 * k) / n) for k in range(n)]
    return [mpmath.fsum(x[j] * w[(j * k) % n] for j in range(n)) for k in range(n)]


def dft_sequential(x: np.ndarray) -> np.ndarray:
    """The naive DFT with each output summed left to right, the textbook O(N) error case."""
    w = _dft_matrix(x.size, -1)
    out = np.zeros(x.size, dtype=np.complex128)
    for j in range(x.size):  # one term per pass, for all k at once
        out += w[:, j] * x[j]
    return out


def rel_err(got: np.ndarray, ref: list) -> float:
    """||got - ref|| / ||ref||, the difference taken in mpmath so ref is never rounded."""
    num = sum(abs(mpmath.mpc(complex(g)) - r) ** 2 for g, r in zip(got, ref, strict=True))
    den = sum(abs(r) ** 2 for r in ref)
    return float(mpmath.sqrt(num / den))


def rms(values: list[float]) -> float:
    return math.sqrt(sum(v * v for v in values) / len(values))


def forward_errors(rng: np.random.Generator) -> dict[str, list[list[float]]]:
    impls = {
        "fftlab": fftlab.fft,
        "fftlab-radix2": radix2.fft,
        "numpy": np.fft.fft,
        "naive": dft,
        "naive-sequential": dft_sequential,
    }
    out: dict[str, list[list[float]]] = {name: [] for name in [*impls, "fftlab-bluestein"]}
    for n in POW2 + PRIMES:
        per_impl: dict[str, list[float]] = {}
        for _ in range(trials(n)):
            x = rng.uniform(-1, 1, n) + 1j * rng.uniform(-1, 1, n)
            xm = [mpmath.mpc(complex(v)) for v in x]
            ref = mp_fft_pow2(xm) if n in POW2 else mp_dft(xm)
            if n in POW2:
                todo = {
                    k: f for k, f in impls.items() if not k.startswith("naive") or n <= NAIVE_MAX
                }
            else:
                todo = {"fftlab-bluestein": fftlab.fft}
            for name, f in todo.items():
                per_impl.setdefault(name, []).append(rel_err(f(x), ref))
        for name, errs in per_impl.items():
            out[name].append([n, rms(errs)])
        print(f"N={n:>6}  " + "  ".join(f"{k} {rms(v):.2e}" for k, v in per_impl.items()))
    return out


def roundtrip_errors(rng: np.random.Generator) -> list[list[float]]:
    out = []
    for n in ROUNDTRIP:
        x = rng.uniform(-1, 1, n) + 1j * rng.uniform(-1, 1, n)
        e = float(np.linalg.norm(fftlab.ifft(fftlab.fft(x)) - x) / np.linalg.norm(x))
        out.append([n, e])
        print(f"round trip N={n:>8}  {e:.2e}")
    return out


STYLE = {  # name -> (label, color, linestyle, marker); colours match plot_results.py
    "fftlab": ("fftlab (Stockham, the default)", "#d62728", "-", "o"),
    "fftlab-radix2": ("fftlab radix-2", "#ff9896", "--", "o"),
    "fftlab-bluestein": ("fftlab Bluestein (prime N)", "#9467bd", "none", "x"),
    "numpy": ("numpy.fft", "#1f77b4", "-", "o"),
    "naive": ("naive DFT (BLAS matrix product)", "#7f7f7f", ":", "o"),
    "naive-sequential": ("naive DFT (sequential sum)", "#000000", ":", "s"),
}


def plot(forward: dict, roundtrip: list) -> None:
    fig, (ax, ax2) = plt.subplots(1, 2, figsize=(13, 5), sharey=True)
    for name, (label, color, ls, marker) in STYLE.items():
        pts = forward[name]
        ax.plot(
            *zip(*pts, strict=True), linestyle=ls, color=color, marker=marker, ms=4, label=label
        )
    ns = np.array(POW2, dtype=float)
    ax.plot(ns, EPS * np.sqrt(np.log2(ns)), color="black", lw=0.8, alpha=0.5, label="ε·√log₂N")
    ax.plot(ns, EPS * np.sqrt(ns), color="black", lw=0.8, alpha=0.5, ls="-.", label="ε·√N")
    ax.set_title("Forward FFT vs 40-digit mpmath reference")
    ax.set_ylabel("relative error (RMS over random inputs)")

    ax2.plot(*zip(*roundtrip, strict=True), color="#d62728", marker="o", ms=4, label="fftlab")
    rt = np.array(ROUNDTRIP, dtype=float)
    ax2.plot(rt, EPS * np.sqrt(np.log2(rt)), color="black", lw=0.8, alpha=0.5, label="ε·√log₂N")
    ax2.set_title("Round trip ifft(fft(x)) vs x")

    for a in (ax, ax2):
        a.set_xscale("log", base=2)
        a.set_yscale("log")
        a.set_xlabel("N")
        a.grid(True, which="both", alpha=0.25)
        a.legend(fontsize=8)
    fig.suptitle(f"Rounding error growth in float64 (ε = 2⁻⁵³ ≈ {EPS:.2e})")
    fig.tight_layout()
    OUT_PNG.parent.mkdir(parents=True, exist_ok=True)
    fig.savefig(OUT_PNG, dpi=130)
    plt.close(fig)


def main() -> None:
    mpmath.mp.dps = DPS
    rng = np.random.default_rng(20261221)
    forward = forward_errors(rng)
    roundtrip = roundtrip_errors(rng)
    OUT_JSON.parent.mkdir(parents=True, exist_ok=True)
    data = {"dps": DPS, "eps": EPS, "forward": forward, "roundtrip": roundtrip}
    OUT_JSON.write_text(json.dumps(data, indent=1))
    plot(forward, roundtrip)
    print(f"wrote {OUT_JSON}\nwrote {OUT_PNG}")


if __name__ == "__main__":
    main()
