import numpy as np
import pytest
from hypothesis import given, settings
from hypothesis import strategies as st
from hypothesis.extra.numpy import arrays

from fftlab.naive_dft import dft
from fftlab.radix2 import Radix2Plan, fft, fft_recursive, ifft

rng = np.random.default_rng(42)


def random_complex(n):
    return rng.standard_normal(n) + 1j * rng.standard_normal(n)


def rel_err(got, want):
    # Norm-wise, floored at 1 so an all-zero reference doesn't divide by zero.
    return np.linalg.norm(got - want) / max(np.linalg.norm(want), 1.0)


# --- agreement with references ---------------------------------------------


@pytest.mark.parametrize("n", [2**p for p in range(1, 17)])
def test_matches_numpy(n):
    x = random_complex(n)
    assert rel_err(fft(x), np.fft.fft(x)) < 1e-10
    assert rel_err(ifft(x), np.fft.ifft(x)) < 1e-10


@pytest.mark.parametrize("n", [1, 2, 4, 32, 64])
def test_matches_naive_dft(n):
    x = random_complex(n)
    assert rel_err(fft(x), dft(x)) < 1e-10


@pytest.mark.parametrize("n", [2**p for p in range(13)])
def test_recursive_matches_iterative(n):
    x = random_complex(n)
    assert rel_err(fft_recursive(x), fft(x)) < 1e-10


def test_length_one_is_identity():
    assert fft([3 + 4j])[0] == 3 + 4j


def test_real_and_integer_input():
    x = [1, 2, 3, 4, 5, 6, 7, 8]
    np.testing.assert_allclose(fft(x), np.fft.fft(x), atol=1e-12)


def test_input_not_mutated():
    x = random_complex(64)
    before = x.copy()
    fft(x)
    ifft(x)
    np.testing.assert_array_equal(x, before)


def test_plan_reuse():
    plan = Radix2Plan(256)
    for _ in range(3):
        x = random_complex(256)
        assert rel_err(fft(x, plan), np.fft.fft(x)) < 1e-10


# --- known signals -----------------------------------------------------------


@pytest.mark.parametrize("n", [8, 1024])
def test_impulse_gives_flat_spectrum(n):
    x = np.zeros(n)
    x[0] = 1
    np.testing.assert_allclose(fft(x), np.ones(n), atol=1e-12)


@pytest.mark.parametrize("n", [8, 1024])
def test_dc_lands_in_bin_zero(n):
    X = fft(np.ones(n))
    assert abs(X[0] - n) < 1e-9
    np.testing.assert_allclose(X[1:], 0, atol=1e-9)


@pytest.mark.parametrize("n,k0", [(8, 1), (64, 5), (1024, 300)])
def test_complex_sinusoid_lands_in_its_bin(n, k0):
    x = np.exp(2j * np.pi * k0 * np.arange(n) / n)
    X = fft(x)
    assert abs(X[k0] - n) < 1e-8
    others = np.delete(X, k0)
    np.testing.assert_allclose(others, 0, atol=1e-8)


def test_real_cosine_splits_into_mirror_bins():
    n, k0 = 256, 10
    X = fft(np.cos(2 * np.pi * k0 * np.arange(n) / n))
    assert abs(X[k0] - n / 2) < 1e-8
    assert abs(X[n - k0] - n / 2) < 1e-8
    np.testing.assert_allclose(np.delete(X, [k0, n - k0]), 0, atol=1e-8)


# --- algebraic properties ----------------------------------------------------


@pytest.mark.parametrize("n", [2, 16, 4096])
def test_parseval(n):
    x = random_complex(n)
    X = fft(x)
    assert np.isclose(np.sum(np.abs(x) ** 2), np.sum(np.abs(X) ** 2) / n, rtol=1e-10)


def test_linearity():
    n = 512
    x, y = random_complex(n), random_complex(n)
    a, b = 2.5 - 1j, -0.3 + 4j
    assert rel_err(fft(a * x + b * y), a * fft(x) + b * fft(y)) < 1e-10


@pytest.mark.parametrize("n", [1, 2, 128, 2**16])
def test_round_trip(n):
    x = random_complex(n)
    assert rel_err(ifft(fft(x)), x) < 1e-10


# --- property-based ----------------------------------------------------------

finite_complex = st.complex_numbers(max_magnitude=1e3, allow_nan=False, allow_infinity=False)


@st.composite
def pow2_complex_arrays(draw):
    n = 2 ** draw(st.integers(0, 10))
    return draw(arrays(np.complex128, n, elements=finite_complex))


@settings(deadline=None, max_examples=200)
@given(pow2_complex_arrays())
def test_property_matches_numpy(x):
    assert rel_err(fft(x), np.fft.fft(x)) < 1e-10


@settings(deadline=None, max_examples=200)
@given(pow2_complex_arrays())
def test_property_round_trip_and_recursive(x):
    assert rel_err(ifft(fft(x)), x) < 1e-10
    assert rel_err(fft_recursive(x), fft(x)) < 1e-10


# --- errors ------------------------------------------------------------------


@pytest.mark.parametrize("n", [0, 3, 6, 12, 1000])
@pytest.mark.parametrize("func", [fft, ifft, fft_recursive])
def test_non_power_of_two_raises(func, n):
    with pytest.raises(ValueError, match="power of 2"):
        func(np.ones(n))


@pytest.mark.parametrize("n", [0, 3, 12])
def test_plan_rejects_non_power_of_two(n):
    with pytest.raises(ValueError, match="power of 2"):
        Radix2Plan(n)


def test_rejects_2d_input():
    with pytest.raises(ValueError, match="1-D"):
        fft(np.ones((4, 4)))


def test_execute_rejects_wrong_length():
    with pytest.raises(ValueError):
        Radix2Plan(8).execute(np.ones(16, dtype=np.complex128))
