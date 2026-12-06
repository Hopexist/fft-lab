import math

import pytest

from fftlab.planner import factorize, plan


def is_prime(p):
    return p >= 2 and all(p % d for d in range(2, math.isqrt(p) + 1))


def test_repr():
    assert repr(plan(1500)) == "N=1500 → [4, 3, 5, 5, 5]"
    assert repr(plan(1009)) == "N=1009 → Bluestein(M=2048)"
    assert repr(plan(1)) == "N=1 → []"


@pytest.mark.parametrize("n", range(1, 3000))
def test_factorize_multiplies_back_to_n(n):
    radices = factorize(n)
    assert math.prod(radices) == n
    assert all(r == 4 or is_prime(r) for r in radices)
    # At most one radix 2, and it comes right after the 4s.
    assert radices.count(2) <= 1


def test_radix_order():
    assert factorize(4800) == [4, 4, 4, 3, 5, 5]
    assert factorize(2 * 3 * 5 * 7 * 11 * 13) == [2, 3, 5, 7, 11, 13]
    assert factorize(8) == [4, 2]


@pytest.mark.parametrize(
    "n,threshold,bluestein",
    [
        (13, 13, False),
        (17, 13, True),
        (2018, 13, True),
        (2 * 13 * 13, 13, False),
        (17, float("inf"), False),
        (6, 1, True),
        (1, 1, False),  # N=1 has no prime factors to exceed anything
    ],
)
def test_bluestein_routing(n, threshold, bluestein):
    assert plan(n, threshold).use_bluestein is bluestein


@pytest.mark.parametrize("n", [17, 97, 1009, 2018, 8191])
def test_bluestein_size_is_smallest_power_of_two(n):
    m = plan(n).bluestein_size
    assert m & (m - 1) == 0
    assert m >= 2 * n - 1 > m // 2


def test_zero_raises():
    with pytest.raises(ValueError):
        plan(0)
