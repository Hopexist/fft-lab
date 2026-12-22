"""Real-input FFT: an N-point real transform for the price of an N/2-point complex one.

Why it works (even N, h = N/2)
------------------------------
A real signal's spectrum is Hermitian, X[N-k] = conj(X[k]), so bins 0..h
carry all the information; that is numpy.fft.rfft's N/2 + 1 output bins.

Pack the even and odd samples into one complex sequence of length h:

    z[n] = x[2n] + i*x[2n+1],         Z = FFT_h(z)

FFT is linear, so Z = E + i*O, where E and O are the h-point DFTs of the
(real) even and odd samples. Their spectra are Hermitian, which lets us
separate them again:

    E[k] = (Z[k] + conj(Z[h-k])) / 2
    O[k] = (Z[k] - conj(Z[h-k])) / (2i)        (Z[h] means Z[0])

and the radix-2 butterfly from radix2.py finishes the job:

    X[k] = E[k] + W_N^k * O[k],       k = 0..h,  W_N = exp(-2*pi*i/N)

irfft runs those steps backwards: rebuild E and O from X, form Z = E + i*O,
inverse-FFT, and unpack real/imaginary parts into even/odd samples.

Odd N has no even/odd split of equal length, so it falls back to a full
N-point complex FFT and keeps the first N//2 + 1 bins. Same answer, about twice
the work.

The plan does not build its own complex FFT: the caller (fftlab.make_plan)
passes one in, so it can come from the shared plan cache.
"""

from typing import Protocol

import numpy as np
from numpy.typing import ArrayLike

from fftlab.twiddles import unit_root


class ComplexPlan(Protocol):
    n: int

    def execute(self, x: ArrayLike, inverse: bool = False) -> np.ndarray: ...


class RealFFTPlan:
    """rfft / irfft of length n, built on a complex plan.

    Attributes:
        n: real signal length.
        inner: complex plan of length n // 2 (even n) or n (odd n).
        twiddles: W_N^k for k = 0..N/2 (even n only; None for odd n).
    """

    def __init__(self, n: int, inner: ComplexPlan) -> None:
        if n < 1:
            raise ValueError(f"FFT length must be >= 1, got {n}")
        expected = n // 2 if n % 2 == 0 else n
        if inner.n != expected:
            raise ValueError(f"real plan of length {n} needs a complex plan of length {expected}")
        self.n = n
        self.inner = inner
        self.twiddles = unit_root(np.arange(n // 2 + 1), n) if n % 2 == 0 else None

    def __repr__(self) -> str:
        return f"RealFFTPlan(N={self.n}, inner={self.inner!r})"

    def execute(self, x: ArrayLike, inverse: bool = False) -> np.ndarray:
        """Forward: n real samples -> n//2 + 1 bins. Inverse: bins -> n real samples."""
        return self._inverse(x) if inverse else self._forward(x)

    def _forward(self, x: ArrayLike) -> np.ndarray:
        x = np.asarray(x)
        if np.iscomplexobj(x):
            raise ValueError("rfft expects real input; use fft for complex data")
        x = x.astype(np.float64)
        if x.shape != (self.n,):
            raise ValueError(f"expected a 1-D array of length {self.n}, got shape {x.shape}")
        n = self.n
        if self.twiddles is None:
            return self.inner.execute(x)[: n // 2 + 1]

        Z = self.inner.execute(x[0::2] + 1j * x[1::2])
        Zk = np.append(Z, Z[0])  # k = 0..h, with Z[h] = Z[0] by periodicity
        Zr = Zk[::-1].conj()  # Zr[k] = conj(Z[h-k])
        even = (Zk + Zr) / 2
        odd = (Zk - Zr) / 2j
        return even + self.twiddles * odd

    def _inverse(self, X: ArrayLike) -> np.ndarray:
        """Like numpy.fft.irfft: extra bins are dropped, missing ones zero-filled,
        and the imaginary parts of the DC bin (and, for even n, the Nyquist bin)
        are ignored since a real signal can't produce them."""
        X = np.asarray(X, dtype=np.complex128)
        if X.ndim != 1 or X.size == 0:
            raise ValueError("irfft expects a non-empty 1-D sequence")
        n = self.n
        h = n // 2
        Xp = np.zeros(h + 1, dtype=np.complex128)
        c = min(X.size, h + 1)
        Xp[:c] = X[:c]
        Xp[0] = Xp[0].real
        if self.twiddles is None:
            full = np.concatenate([Xp, Xp[1:][::-1].conj()])
            return self.inner.execute(full, inverse=True).real

        Xp[h] = Xp[h].real
        Xr = Xp[::-1].conj()  # Xr[k] = conj(X[h-k]) = X[k+h] for a real signal
        even = (Xp + Xr) / 2
        odd = (Xp - Xr) / 2 * self.twiddles.conj()
        z = self.inner.execute((even + 1j * odd)[:h], inverse=True)
        out = np.empty(n)
        out[0::2] = z.real
        out[1::2] = z.imag
        return out
