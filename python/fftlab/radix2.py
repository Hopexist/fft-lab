"""Radix-2 Cooley-Tukey FFT, decimation in time (DIT).

The idea
--------
Split the DFT sum over n into even and odd samples. With W_N = exp(-2*pi*i/N):

    X[k] = sum_m x[2m] W_N^(2mk) + W_N^k * sum_m x[2m+1] W_N^(2mk)
         = E[k] + W_N^k * O[k]

where E and O are the length-N/2 DFTs of the even and odd samples
(since W_N^2 = W_{N/2}). E and O repeat with period N/2, and
W_N^(k + N/2) = -W_N^k, so a single product t = W_N^k * O[k] gives two outputs:

    X[k]       = E[k] + t
    X[k + N/2] = E[k] - t           for k = 0, ..., N/2 - 1

That pair of lines is the *butterfly*. The factors W_N^k are the *twiddle
factors*. Recursing until the sub-problems have length 1 (where the DFT is the
identity) gives log2(N) levels of N/2 butterflies each, i.e. O(N log N) work
instead of the naive O(N^2).

Bit reversal
------------
Splitting even/odd at every level means the length-1 leaves of the recursion
are in a scrambled order: sample x[n] ends up at the position whose index is n
with its log2(N) bits reversed (for N = 8: 1 = 001 -> 100 = 4). The iterative
algorithm undoes the recursion bottom-up, so it first permutes the input into
bit-reversed order, then runs the stages in place: stage s combines adjacent
blocks of size 2^(s-1) into blocks of size 2^s using butterflies.

Conventions match numpy.fft: forward uses exp(-2*pi*i*k*n/N) unscaled; the
inverse uses the conjugate twiddles and scales by 1/N.
"""

import numpy as np
from numpy.typing import ArrayLike

from fftlab.twiddles import unit_root


def _check_power_of_two(n: int) -> None:
    if n < 1 or n & (n - 1):
        raise ValueError(f"radix-2 FFT needs a length that is a power of 2, got {n}")


def _as_complex_vector(x: ArrayLike) -> np.ndarray:
    # Always copy: the in-place algorithm must never write into the caller's array.
    a = np.array(x, dtype=np.complex128)
    if a.ndim != 1:
        raise ValueError(f"expected a 1-D sequence, got shape {a.shape}")
    return a


class Radix2Plan:
    """Precomputed tables for a radix-2 FFT of one fixed length N.

    Building a plan costs O(N); reusing it for many transforms of the same size
    skips recomputing the trig functions and the permutation every time. The
    plan is never modified after construction, so one plan can be shared.

    Attributes:
        n: transform length (a power of 2).
        twiddles: W_N^k = exp(-2*pi*i*k/N) for k = 0, ..., N/2 - 1. A stage
            with block size L needs W_L^j = W_N^(j*N/L), which is just every
            (N/L)-th entry of this table, so one table serves every stage.
        bitrev: bitrev[i] is i with its log2(N) bits reversed.
    """

    def __init__(self, n: int) -> None:
        _check_power_of_two(n)
        self.n = n
        bits = n.bit_length() - 1
        # Computed directly, not by repeated multiplication, so error doesn't accumulate.
        self.twiddles = unit_root(np.arange(n // 2), n)
        idx = np.arange(n)
        rev = np.zeros(n, dtype=np.intp)
        for b in range(bits):
            rev |= ((idx >> b) & 1) << (bits - 1 - b)
        self.bitrev = rev

    def __repr__(self) -> str:
        return f"Radix2Plan(N={self.n})"

    def execute(self, x: ArrayLike, inverse: bool = False) -> np.ndarray:
        """Return the DFT (or inverse DFT, scaled by 1/N) of ``x`` as a new array."""
        a = _as_complex_vector(x)
        if a.shape != (self.n,):
            raise ValueError(f"expected a 1-D array of length {self.n}, got shape {a.shape}")
        return self._execute_inplace(a, inverse)

    def _execute_inplace(self, a: np.ndarray, inverse: bool = False) -> np.ndarray:
        """Transform ``a`` in place and return it.

        ``a`` must be a contiguous complex128 array of length ``n``. The inverse
        uses conjugated twiddles and divides by N.

        Each stage's butterflies are independent, so they run as one vectorized
        operation per stage: viewing ``a`` as rows of ``size`` samples, the left
        half of every row is E and the right half is O for that block.
        """
        if a.shape != (self.n,) or a.dtype != np.complex128 or not a.flags.c_contiguous:
            raise ValueError(f"expected a contiguous complex128 array of length {self.n}")
        n = self.n
        tw = self.twiddles.conj() if inverse else self.twiddles

        a[:] = a[self.bitrev]
        half = 1
        while half < n:
            size = 2 * half
            w = tw[:: n // size]  # W_size^j for j = 0, ..., half - 1
            blocks = a.reshape(-1, size)  # a view, so writes land in a
            top, bottom = blocks[:, :half], blocks[:, half:]
            t = bottom * w
            bottom[:] = top - t
            top += t
            half = size

        if inverse:
            a /= n
        return a


def fft(x: ArrayLike, plan: Radix2Plan | None = None) -> np.ndarray:
    """Forward FFT of a power-of-2-length sequence. Returns a new array."""
    a = _as_complex_vector(x)
    if plan is None:
        plan = Radix2Plan(a.size)
    return plan._execute_inplace(a)


def ifft(X: ArrayLike, plan: Radix2Plan | None = None) -> np.ndarray:
    """Inverse FFT of a power-of-2-length sequence, scaled by 1/N."""
    a = _as_complex_vector(X)
    if plan is None:
        plan = Radix2Plan(a.size)
    return plan._execute_inplace(a, inverse=True)


def fft_recursive(x: ArrayLike) -> np.ndarray:
    """Textbook recursive radix-2 FFT, written for reading rather than speed.

    It is the even/odd split from the module docstring, line for line:
    transform the even and odd samples, then combine them with one butterfly
    per output pair. It allocates new arrays at every level, so prefer ``fft``.
    """
    a = _as_complex_vector(x)
    _check_power_of_two(a.size)
    return _recurse(a)


def _recurse(x: np.ndarray) -> np.ndarray:
    n = x.size
    if n == 1:
        return x.copy()
    even = _recurse(x[0::2])
    odd = _recurse(x[1::2])
    t = np.exp(-2j * np.pi * np.arange(n // 2) / n) * odd
    return np.concatenate([even + t, even - t])
