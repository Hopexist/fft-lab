"""Bluestein's algorithm (chirp-z): an N-point DFT for any N via a power-of-2 convolution.

The identity
------------
    n*k = (n^2 + k^2 - (k - n)^2) / 2

turns the DFT kernel into a product of "chirps". With c[n] = exp(-i*pi*n^2/N):

    W_N^(n*k) = exp(-2*pi*i*n*k/N) = c[n] * c[k] * conj(c[k - n])

so

    X[k] = c[k] * sum_n (x[n] * c[n]) * conj(c[k - n])
         = c[k] * (a * b)[k]        with a[n] = x[n] c[n], b[m] = conj(c[m]).

That sum is a linear convolution of a (length N) with b over lags
m = -(N-1)..(N-1). Zero-padding a to any length M >= 2N - 1 and wrapping the
negative lags of b to the end (b[M - m] = b[m]) makes the circular
convolution of length M equal the linear one on the outputs we keep. Picking
M a power of 2 lets the radix-2 FFT do the convolution:

    a * b = ifft_M( fft_M(a) * fft_M(b) )

fft_M(b) depends only on N, so the plan computes it once. Total cost is three
M-point FFTs (two per call), about O(N log N) for any N, including primes.
"""

import numpy as np
from numpy.typing import ArrayLike

from fftlab.radix2 import Radix2Plan
from fftlab.twiddles import unit_root


class BluesteinPlan:
    """Precomputed chirp and convolution kernel for an N-point Bluestein FFT.

    Attributes:
        n: transform length (any N >= 1).
        m: convolution length, the smallest power of 2 >= 2N - 1.
        chirp: c[n] = exp(-i*pi*n^2/N) for n = 0..N-1.
        kernel_fft: fft_M of the wrapped, zero-padded conj(c).
    """

    def __init__(self, n: int) -> None:
        if n < 1:
            raise ValueError(f"FFT length must be >= 1, got {n}")
        self.n = n
        self.m = 1 << (2 * n - 2).bit_length()
        self.radix2 = Radix2Plan(self.m)
        # c[n] has period 2N in n^2, so reduce first: n^2 itself loses phase precision.
        n2 = np.arange(n, dtype=np.int64) ** 2 % (2 * n)
        self.chirp = unit_root(n2, 2 * n)  # exp(-iπ n²/N) = W_{2N}^(n² mod 2N)
        b = np.zeros(self.m, dtype=np.complex128)
        b[:n] = self.chirp.conj()
        b[self.m - n + 1 :] = self.chirp[1:][::-1].conj()
        self.kernel_fft = self.radix2._execute_inplace(b)

    def __repr__(self) -> str:
        return f"BluesteinPlan(N={self.n}, M={self.m})"

    def execute(self, a: ArrayLike, inverse: bool = False) -> np.ndarray:
        """Return the DFT (or inverse DFT, scaled by 1/N) of ``a`` as a new array."""
        a = np.asarray(a, dtype=np.complex128)
        if a.shape != (self.n,):
            raise ValueError(f"expected a 1-D array of length {self.n}, got shape {a.shape}")
        if inverse:
            return self.execute(a.conj()).conj() / self.n

        buf = np.zeros(self.m, dtype=np.complex128)
        buf[: self.n] = a * self.chirp
        self.radix2._execute_inplace(buf)
        buf *= self.kernel_fft
        self.radix2._execute_inplace(buf, inverse=True)
        return self.chirp * buf[: self.n]
