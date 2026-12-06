"""Window functions for spectral analysis.

Hann, Hamming and Blackman are all *generalized cosine* windows:

    w[k] = sum_j (-1)^j a_j cos(2*pi*j*k / M),    k = 0..n-1

    Hann      a = (0.5, 0.5)
    Hamming   a = (0.54, 0.46)
    Blackman  a = (0.42, 0.5, 0.08)

They differ in the trade-off between main-lobe width (frequency resolution)
and side-lobe level (leakage): Hann reaches zero at the edges, Hamming
cancels the first side lobe instead, and Blackman's third term buys much lower
side lobes for a wider main lobe. The rectangular window is no window at all:
the narrowest main lobe, the worst leakage.

Periodic vs symmetric: the symmetric window (M = n - 1) is exactly symmetric
and is what filter design wants. The periodic window (M = n) is one period of
a length-n periodic sequence, i.e. the symmetric window of length n + 1 with
its last sample dropped. It is the one to use for spectral analysis and STFT:
it makes Hann with 50% overlap sum to a constant (COLA), and its DFT has the
clean three-bin shape the textbooks draw. These match
scipy.signal.get_window(name, n, fftbins=periodic).
"""

import numpy as np

_COSINE_COEFFS = {
    "hann": (0.5, 0.5),
    "hamming": (0.54, 0.46),
    "blackman": (0.42, 0.5, 0.08),
}
WINDOWS = (*_COSINE_COEFFS, "rectangular")


def get_window(name: str, n: int, periodic: bool = True) -> np.ndarray:
    """Return the named window of length n (periodic by default, as for an STFT)."""
    if n < 1:
        raise ValueError(f"window length must be >= 1, got {n}")
    if name == "rectangular":
        return np.ones(n)
    if name not in _COSINE_COEFFS:
        raise ValueError(f"unknown window {name!r}; choose from {', '.join(WINDOWS)}")
    if n == 1:
        return np.ones(1)
    m = n if periodic else n - 1
    phase = 2 * np.pi * np.arange(n) / m
    return sum(
        (-1) ** j * a * np.cos(j * phase) for j, a in enumerate(_COSINE_COEFFS[name])
    )


def hann(n: int, periodic: bool = True) -> np.ndarray:
    return get_window("hann", n, periodic)


def hamming(n: int, periodic: bool = True) -> np.ndarray:
    return get_window("hamming", n, periodic)


def blackman(n: int, periodic: bool = True) -> np.ndarray:
    return get_window("blackman", n, periodic)


def rectangular(n: int, periodic: bool = True) -> np.ndarray:
    return get_window("rectangular", n, periodic)
