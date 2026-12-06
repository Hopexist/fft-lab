"""Naive O(N^2) discrete Fourier transform: the ground truth for every faster algorithm.

The DFT of a length-N sequence x is

    X[k] = sum_{n=0}^{N-1} x[n] * exp(-2*pi*i * k*n / N),    k = 0, ..., N-1

and the inverse is

    x[n] = (1/N) * sum_{k=0}^{N-1} X[k] * exp(+2*pi*i * k*n / N).

These match numpy.fft's conventions: no scaling forward, 1/N on the inverse.
Written as a matrix product X = W @ x, where W[k, n] = exp(-2*pi*i*k*n/N),
so it costs N^2 complex multiply-adds.
"""

import numpy as np
from numpy.typing import ArrayLike


def _dft_matrix(n: int, sign: int) -> np.ndarray:
    k = np.arange(n)
    # (k*n) % N keeps the exponent small, so large k*n doesn't lose phase precision.
    return np.exp(sign * 2j * np.pi * (np.outer(k, k) % n) / n)


def dft(x: ArrayLike) -> np.ndarray:
    """Forward DFT by direct summation. Accepts any length N >= 1."""
    x = np.asarray(x, dtype=np.complex128)
    if x.ndim != 1 or x.size == 0:
        raise ValueError("dft expects a non-empty 1-D sequence")
    return _dft_matrix(x.size, -1) @ x


def idft(X: ArrayLike) -> np.ndarray:
    """Inverse DFT by direct summation, scaled by 1/N."""
    X = np.asarray(X, dtype=np.complex128)
    if X.ndim != 1 or X.size == 0:
        raise ValueError("idft expects a non-empty 1-D sequence")
    return (_dft_matrix(X.size, +1) @ X) / X.size
