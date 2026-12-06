"""Pure-Python radix-2 FFT with explicit loops: the benchmark baseline.

Same algorithm as fftlab.radix2 (bit reversal, then log2(N) butterfly stages
with precomputed twiddles), but every butterfly is a Python-level loop
iteration on a list of complex numbers. Comparing it with fftlab shows what
NumPy vectorization buys; it is not part of the fftlab API.
"""

import cmath


class LoopRadix2Plan:
    def __init__(self, n: int) -> None:
        if n < 1 or n & (n - 1):
            raise ValueError(f"radix-2 FFT needs a length that is a power of 2, got {n}")
        self.n = n
        bits = n.bit_length() - 1
        self.twiddles = [cmath.exp(-2j * cmath.pi * k / n) for k in range(n // 2)]
        self.bitrev = [int(format(i, f"0{bits}b")[::-1], 2) if bits else 0 for i in range(n)]

    def execute(self, x: list[complex]) -> list[complex]:
        n = self.n
        tw = self.twiddles
        a = [x[i] for i in self.bitrev]
        half = 1
        while half < n:
            size = 2 * half
            step = n // size
            for start in range(0, n, size):
                for j in range(half):
                    lo = start + j
                    hi = lo + half
                    t = tw[j * step] * a[hi]
                    u = a[lo]
                    a[lo] = u + t
                    a[hi] = u - t
            half = size
        return a
