import numpy as np
import pytest

from fftlab.twiddles import unit_root

EPS = 2.0**-53
SIZES = [1, 2, 3, 5, 8, 12, 1000, 1024, 4096, 65536, 2 * 65537]


@pytest.mark.parametrize("n", SIZES)
def test_close_to_np_exp(n):
    k = np.arange(n)
    assert np.max(np.abs(unit_root(k, n) - np.exp(-2j * np.pi * k / n))) < 16 * EPS


@pytest.mark.parametrize("n", [8, 1000, 4096, 65536])
def test_symmetries_hold_exactly(n):
    # Built from the same angle in [0, pi/4], so these are bit-exact (np.exp's are not).
    k = np.arange(n)
    w = unit_root(k, n)
    assert np.array_equal(unit_root(n - k, n), w.conj())
    assert np.array_equal(unit_root(k + n // 2, n), -w)
    assert np.array_equal(unit_root(k + n // 4, n), -1j * w)


def test_exact_points_and_negative_k():
    assert unit_root(0, 7) == 1
    assert np.array_equal(unit_root([0, 1, 2, 3], 4), [1, -1j, -1, 1j])
    assert np.array_equal(unit_root([-1, -5, 3], 4), unit_root([3, 3, 3], 4))


@pytest.mark.parametrize("n", [1000, 4096, 2018])
def test_within_one_ulp_of_exact(n):
    mpmath = pytest.importorskip("mpmath")  # in the bench extra
    mpmath.mp.dps = 40
    exact = np.array([complex(mpmath.expjpi(mpmath.mpf(-2 * k) / n)) for k in range(n)])
    err = np.abs(unit_root(np.arange(n), n) - exact)
    assert err.max() <= 1.5 * EPS
