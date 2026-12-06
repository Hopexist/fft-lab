"""Decide how to compute an N-point FFT: which radices, or Bluestein.

Mixed-radix Cooley-Tukey splits N = p0 * p1 * ... into stages, one per factor.
A radix-p stage costs about p operations per sample, so small factors are
cheap and large prime factors are expensive (a generic radix-p butterfly is
O(p) per output). Past some prime size it is cheaper to use Bluestein's
algorithm, which turns any N into a power-of-2 convolution.

Radix order: 4 first (a radix-4 butterfly does the work of two radix-2 stages
with fewer multiplies), then the remaining 2, then 3, 5, then larger primes.
"""

from dataclasses import dataclass

DEFAULT_BLUESTEIN_THRESHOLD = 13


def factorize(n: int) -> list[int]:
    """Split n into radices: as many 4s as possible, then 2, 3, 5, then other primes."""
    if n < 1:
        raise ValueError(f"FFT length must be >= 1, got {n}")
    factors = []
    for r in (4, 2, 3, 5):
        while n % r == 0:
            factors.append(r)
            n //= r
    p = 7
    while p * p <= n:
        while n % p == 0:
            factors.append(p)
            n //= p
        p += 2
    if n > 1:
        factors.append(n)
    return factors


@dataclass(frozen=True)
class FFTPlanSpec:
    """The planner's decision for one length N.

    Attributes:
        n: transform length.
        radices: stage radices for mixed-radix, in order (empty for N=1).
        bluestein_size: power-of-2 convolution length M if routed to Bluestein, else None.
    """

    n: int
    radices: tuple[int, ...]
    bluestein_size: int | None = None

    @property
    def use_bluestein(self) -> bool:
        return self.bluestein_size is not None

    def __repr__(self) -> str:
        if self.use_bluestein:
            return f"N={self.n} → Bluestein(M={self.bluestein_size})"
        return f"N={self.n} → {list(self.radices)}"


def plan(n: int, bluestein_threshold: float = DEFAULT_BLUESTEIN_THRESHOLD) -> FFTPlanSpec:
    """Factor n and route to Bluestein if its largest prime factor exceeds the threshold.

    Pass ``bluestein_threshold=float("inf")`` to never use Bluestein, or 1 to
    always use it (except N=1, which has no prime factors).
    """
    radices = tuple(factorize(n))
    largest_prime = max((2 if r == 4 else r for r in radices), default=1)
    if largest_prime > bluestein_threshold:
        m = 1 << (2 * n - 2).bit_length()  # smallest power of 2 >= 2n - 1
        return FFTPlanSpec(n, radices, bluestein_size=m)
    return FFTPlanSpec(n, radices)
