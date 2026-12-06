import itertools

import numpy as np
import pytest
from hypothesis import given, settings
from hypothesis import strategies as st
from hypothesis.extra.numpy import arrays

from fftlab import fft, ifft, make_plan
from fftlab.bluestein import BluesteinPlan
from fftlab.mixed_radix import MixedRadixPlan
from fftlab.naive_dft import dft
from fftlab.radix2 import Radix2Plan

rng = np.random.default_rng(7)


def random_complex(n):
    return rng.standard_normal(n) + 1j * rng.standard_normal(n)


def rel_err(got, want):
    # Norm-wise, floored at 1 so an all-zero reference doesn't divide by zero.
    return np.linalg.norm(got - want) / max(np.linalg.norm(want), 1.0)


def check(plan, x):
    assert rel_err(plan.execute(x), np.fft.fft(x)) < 1e-10
    assert rel_err(plan.execute(x, inverse=True), np.fft.ifft(x)) < 1e-10


# --- every N, under each routing ---------------------------------------------


@pytest.mark.parametrize("n", range(1, 1025))
def test_every_n_default_route(n):
    check(make_plan(n), random_complex(n))


@pytest.mark.parametrize("n", range(1, 1025))
def test_every_n_mixed_radix_only(n):
    check(MixedRadixPlan(n), random_complex(n))


@pytest.mark.parametrize("n", range(1, 1025))
def test_every_n_bluestein_only(n):
    check(BluesteinPlan(n), random_complex(n))


# --- named sizes -------------------------------------------------------------


@pytest.mark.parametrize(
    "n",
    [17, 97, 1009, 8191]  # primes
    + [360, 1000, 4800]  # composites
    + [2 * 1009, 3 * 8191, 2**16],  # 2 x large prime, 3 x large prime, power of 2
)
def test_named_sizes(n):
    x = random_complex(n)
    assert rel_err(fft(x), np.fft.fft(x)) < 1e-10
    assert rel_err(ifft(x), np.fft.ifft(x)) < 1e-10


def test_routes_are_what_the_planner_says():
    assert isinstance(make_plan(1009), BluesteinPlan)
    assert isinstance(make_plan(1000), MixedRadixPlan)
    assert isinstance(make_plan(1024), Radix2Plan)
    assert isinstance(make_plan(1009, bluestein_threshold=float("inf")), MixedRadixPlan)
    assert repr(make_plan(1500)) == "MixedRadixPlan(N=1500 → [4, 3, 5, 5, 5])"
    assert repr(make_plan(1009)) == "BluesteinPlan(N=1009, M=2048)"


# --- butterflies and stage ordering -------------------------------------------


@pytest.mark.parametrize("p", [2, 3, 4, 5, 7, 11, 13])
def test_single_butterfly_matches_naive(p):
    x = random_complex(p)
    assert rel_err(MixedRadixPlan(p, [p]).execute(x), dft(x)) < 1e-12


@pytest.mark.parametrize("order", list(itertools.permutations([4, 3, 5])))
def test_any_radix_order_works(order):
    x = random_complex(60)
    assert rel_err(MixedRadixPlan(60, order).execute(x), np.fft.fft(x)) < 1e-10


@pytest.mark.parametrize("radices", [[2, 2, 2, 2], [4, 4], [2, 4, 2], [7, 3, 2], [5, 5, 5]])
def test_custom_radix_lists(radices):
    n = int(np.prod(radices))
    x = random_complex(n)
    assert rel_err(MixedRadixPlan(n, radices).execute(x), np.fft.fft(x)) < 1e-10


# --- identities ---------------------------------------------------------------


@pytest.mark.parametrize("n", [1, 6, 97, 360, 2018])
def test_round_trip(n):
    x = random_complex(n)
    assert rel_err(ifft(fft(x)), x) < 1e-10


@pytest.mark.parametrize("n", [3, 97, 1000, 2018])
def test_parseval(n):
    x = random_complex(n)
    assert np.isclose(np.sum(np.abs(x) ** 2), np.sum(np.abs(fft(x)) ** 2) / n, rtol=1e-10)


@pytest.mark.parametrize("n,k0", [(15, 4), (97, 30), (1000, 999)])
def test_sinusoid_lands_in_its_bin(n, k0):
    X = fft(np.exp(2j * np.pi * k0 * np.arange(n) / n))
    assert abs(X[k0] - n) < 1e-8
    np.testing.assert_allclose(np.delete(X, k0), 0, atol=1e-8)


def test_input_not_mutated():
    for n in [12, 17]:
        x = random_complex(n)
        before = x.copy()
        fft(x)
        ifft(x)
        np.testing.assert_array_equal(x, before)


# --- property-based -------------------------------------------------------------

finite_complex = st.complex_numbers(max_magnitude=1e3, allow_nan=False, allow_infinity=False)


@st.composite
def any_length_complex(draw):
    n = draw(st.integers(1, 2048))
    return draw(arrays(np.complex128, n, elements=finite_complex))


@settings(deadline=None, max_examples=100)
@given(any_length_complex())
def test_property_matches_numpy_and_round_trips(x):
    X = fft(x)
    assert rel_err(X, np.fft.fft(x)) < 1e-10
    assert rel_err(ifft(X), x) < 1e-10


# --- errors ---------------------------------------------------------------------


def test_empty_raises():
    with pytest.raises(ValueError):
        fft([])
    with pytest.raises(ValueError):
        BluesteinPlan(0)


def test_bad_radices_raise():
    with pytest.raises(ValueError, match="multiply"):
        MixedRadixPlan(12, [4, 2])


def test_wrong_length_raises():
    with pytest.raises(ValueError):
        make_plan(12).execute(np.ones(10))
    with pytest.raises(ValueError):
        make_plan(17).execute(np.ones(10))
