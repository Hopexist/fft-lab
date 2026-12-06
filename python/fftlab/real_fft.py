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
"""

import numpy as np

from fftlab.mixed_radix import fft, ifft


def rfft(x) -> np.ndarray:
    """FFT of a real sequence, returning bins 0..N//2 (the layout of numpy.fft.rfft)."""
    x = np.asarray(x)
    if np.iscomplexobj(x):
        raise ValueError("rfft expects real input; use fft for complex data")
    x = x.astype(np.float64)
    if x.ndim != 1 or x.size == 0:
        raise ValueError("rfft expects a non-empty 1-D sequence")
    n = x.size
    if n % 2:
        return fft(x)[: n // 2 + 1]

    h = n // 2
    Z = fft(x[0::2] + 1j * x[1::2])
    Zk = np.append(Z, Z[0])  # k = 0..h, with Z[h] = Z[0] by periodicity
    Zr = Zk[::-1].conj()  # Zr[k] = conj(Z[h-k])
    even = (Zk + Zr) / 2
    odd = (Zk - Zr) / 2j
    return even + np.exp(-2j * np.pi * np.arange(h + 1) / n) * odd


def irfft(X, n: int | None = None) -> np.ndarray:
    """Inverse of rfft, returning n real samples.

    Like numpy.fft.irfft: n defaults to 2*(len(X) - 1), extra bins are dropped
    or missing ones zero-filled, and the imaginary parts of the DC bin (and, for
    even n, the Nyquist bin) are ignored since a real signal can't produce them.
    """
    X = np.asarray(X, dtype=np.complex128)
    if X.ndim != 1 or X.size == 0:
        raise ValueError("irfft expects a non-empty 1-D sequence")
    if n is None:
        n = 2 * (X.size - 1)
    if n < 1:
        raise ValueError(f"output length must be >= 1, got {n}")

    h = n // 2
    Xp = np.zeros(h + 1, dtype=np.complex128)
    c = min(X.size, h + 1)
    Xp[:c] = X[:c]
    Xp[0] = Xp[0].real
    if n % 2:
        full = np.concatenate([Xp, Xp[1:][::-1].conj()])
        return ifft(full).real

    Xp[h] = Xp[h].real
    Xr = Xp[::-1].conj()  # Xr[k] = conj(X[h-k]) = X[k+h] for a real signal
    even = (Xp + Xr) / 2
    odd = (Xp - Xr) / 2 * np.exp(2j * np.pi * np.arange(h + 1) / n)
    z = ifft((even + 1j * odd)[:h])
    out = np.empty(n)
    out[0::2] = z.real
    out[1::2] = z.imag
    return out
