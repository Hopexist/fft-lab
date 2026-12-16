"""Public entry points: plan routing, the plan cache, and fft/ifft/rfft/irfft.

Routing for a complex plan of length N, per fftlab.planner:
    MixedRadixPlan (Stockham), or BluesteinPlan for large prime factors.
Powers of 2 are not special-cased: median-of-30 timing showed no consistent
winner between Radix2Plan and Stockham (docs/BENCHMARKS.md). Radix2Plan stays
as Bluestein's convolution engine and as the teaching version.
A real plan wraps the complex plan of length N/2 (even N) or N (odd N).

Plans are cached (LRU, keyed on N, kind and Bluestein threshold) and never
modified by execute, so the same plan object is safely reused.
"""

import operator
from functools import _CacheInfo, lru_cache
from typing import Literal

import numpy as np
from numpy.typing import ArrayLike

from fftlab.bluestein import BluesteinPlan
from fftlab.mixed_radix import MixedRadixPlan
from fftlab.planner import DEFAULT_BLUESTEIN_THRESHOLD
from fftlab.planner import plan as plan_spec
from fftlab.real_fft import RealFFTPlan

Kind = Literal["complex", "real"]
Plan = MixedRadixPlan | BluesteinPlan | RealFFTPlan

PLAN_CACHE_SIZE = 64


def make_plan(
    n: int,
    kind: Kind = "complex",
    *,
    bluestein_threshold: float = DEFAULT_BLUESTEIN_THRESHOLD,
) -> Plan:
    """Return the (cached) plan for a length-n transform of the given kind."""
    n = operator.index(n)
    if n < 1:
        raise ValueError(f"FFT length must be >= 1, got {n}")
    if kind not in ("complex", "real"):
        raise ValueError(f"kind must be 'complex' or 'real', got {kind!r}")
    # Positional call so make_plan(8) and make_plan(8, "complex") share one cache entry.
    return _cached_plan(n, kind, bluestein_threshold)


@lru_cache(maxsize=PLAN_CACHE_SIZE)
def _cached_plan(n: int, kind: Kind, bluestein_threshold: float) -> Plan:
    if kind == "real":
        inner_n = n // 2 if n % 2 == 0 else n
        return RealFFTPlan(n, _cached_plan(inner_n, "complex", bluestein_threshold))
    spec = plan_spec(n, bluestein_threshold)
    if spec.use_bluestein:
        return BluesteinPlan(n)
    return MixedRadixPlan(n, spec.radices)


def clear_plan_cache() -> None:
    """Drop every cached plan."""
    _cached_plan.cache_clear()


def plan_cache_info() -> _CacheInfo:
    """Hits, misses, maxsize and current size of the plan cache."""
    return _cached_plan.cache_info()


def fft(x: ArrayLike) -> np.ndarray:
    """Forward FFT of any length N >= 1 (unscaled, numpy convention)."""
    x = np.asarray(x)
    return make_plan(x.size).execute(x)


def ifft(X: ArrayLike) -> np.ndarray:
    """Inverse FFT of any length N >= 1, scaled by 1/N."""
    X = np.asarray(X)
    return make_plan(X.size).execute(X, inverse=True)


def rfft(x: ArrayLike) -> np.ndarray:
    """FFT of a real sequence, returning bins 0..N//2 (the layout of numpy.fft.rfft)."""
    x = np.asarray(x)
    return make_plan(x.size, "real").execute(x)


def irfft(X: ArrayLike, n: int | None = None) -> np.ndarray:
    """Inverse of rfft, returning n real samples; n defaults to 2*(len(X) - 1)."""
    X = np.asarray(X)
    if X.ndim != 1 or X.size == 0:
        raise ValueError("irfft expects a non-empty 1-D sequence")
    if n is None:
        n = 2 * (X.size - 1)
    return make_plan(n, "real").execute(X, inverse=True)
