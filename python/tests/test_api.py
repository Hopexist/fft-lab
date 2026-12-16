import numpy as np
import pytest
from hypothesis import given, settings
from hypothesis import strategies as st

import fftlab
from fftlab import clear_plan_cache, fft, ifft, irfft, make_plan, plan_cache_info, rfft
from fftlab.bluestein import BluesteinPlan
from fftlab.mixed_radix import MixedRadixPlan
from fftlab.real_fft import RealFFTPlan

rng = np.random.default_rng(3)
SAMPLE_N = [1, 2, 3, 7, 16, 60, 97, 360, 1000, 1009, 1024, 2018, 4800, 8191, 2**16]


def rel_err(got, want):
    return np.linalg.norm(got - want) / max(np.linalg.norm(want), 1.0)


def random_complex(n):
    return rng.standard_normal(n) + 1j * rng.standard_normal(n)


# --- public API vs numpy ------------------------------------------------------


@pytest.mark.parametrize("n", SAMPLE_N)
def test_public_api_matches_numpy(n):
    x = random_complex(n)
    r = rng.standard_normal(n)
    assert rel_err(fft(x), np.fft.fft(x)) < 1e-10
    assert rel_err(ifft(x), np.fft.ifft(x)) < 1e-10
    assert rel_err(rfft(r), np.fft.rfft(r)) < 1e-10
    assert rel_err(irfft(rfft(r), n), r) < 1e-10


def test_exports():
    assert set(fftlab.__all__) == {
        "fft",
        "ifft",
        "rfft",
        "irfft",
        "make_plan",
        "clear_plan_cache",
        "plan_cache_info",
    }


# --- routing ------------------------------------------------------------------


@pytest.mark.parametrize(
    "n,kind,cls",
    [
        (1, "complex", MixedRadixPlan),
        (1024, "complex", MixedRadixPlan),
        (1000, "complex", MixedRadixPlan),
        (1009, "complex", BluesteinPlan),
        (1024, "real", RealFFTPlan),
        (1001, "real", RealFFTPlan),
    ],
)
def test_routing(n, kind, cls):
    assert isinstance(make_plan(n, kind), cls)


def test_real_plan_wraps_half_length_complex_plan():
    assert make_plan(1000, "real").inner is make_plan(500)
    assert make_plan(1001, "real").inner is make_plan(1001)


# --- plan cache -----------------------------------------------------------------


def test_cache_is_hit():
    clear_plan_cache()
    p = make_plan(1000)
    info = plan_cache_info()
    assert (info.hits, info.misses) == (0, 1)
    assert make_plan(1000) is p
    assert make_plan(1000, "complex") is p  # normalized arguments share an entry
    assert plan_cache_info().hits == 2


def test_cache_keys_kind_and_threshold_separately():
    clear_plan_cache()
    assert make_plan(17) is not make_plan(17, "real")
    assert isinstance(make_plan(17), BluesteinPlan)
    assert isinstance(make_plan(17, bluestein_threshold=float("inf")), MixedRadixPlan)


def test_clear_plan_cache():
    make_plan(12)
    clear_plan_cache()
    assert plan_cache_info().currsize == 0


@pytest.mark.parametrize("n", [16, 360, 1009])
def test_cached_and_uncached_results_identical(n):
    x = random_complex(n)
    r = rng.standard_normal(n)
    clear_plan_cache()
    cold = fft(x), ifft(x), rfft(r), irfft(rfft(r), n)
    warm = fft(x), ifft(x), rfft(r), irfft(rfft(r), n)
    assert plan_cache_info().hits > 0
    for a, b in zip(cold, warm, strict=True):
        np.testing.assert_array_equal(a, b)


# --- plans never modify their input or themselves ----------------------------------


@pytest.mark.parametrize("n", [16, 360, 1009])
@pytest.mark.parametrize("inverse", [False, True])
def test_execute_leaves_input_and_plan_untouched(n, inverse):
    plan = make_plan(n)
    x = random_complex(n)
    x_before = x.copy()
    first = plan.execute(x, inverse=inverse)
    second = plan.execute(x, inverse=inverse)
    np.testing.assert_array_equal(x, x_before)
    np.testing.assert_array_equal(first, second)
    assert first is not x


def test_real_plan_leaves_input_untouched():
    plan = make_plan(64, "real")
    r = rng.standard_normal(64)
    r_before = r.copy()
    X = plan.execute(r)
    X_before = X.copy()
    plan.execute(X, inverse=True)
    np.testing.assert_array_equal(r, r_before)
    np.testing.assert_array_equal(X, X_before)


# --- errors ---------------------------------------------------------------------


@pytest.mark.parametrize("n", [0, -4])
def test_bad_length_raises(n):
    with pytest.raises(ValueError, match=">= 1"):
        make_plan(n)


def test_bad_kind_raises():
    with pytest.raises(ValueError, match="kind"):
        make_plan(8, "fast")


def test_non_integer_length_raises():
    with pytest.raises(TypeError):
        make_plan(8.0)


def test_empty_input_raises():
    for f in (fft, ifft, rfft, irfft):
        with pytest.raises(ValueError):
            f([])


# --- large random N (slow) --------------------------------------------------------


@pytest.mark.slow
@settings(deadline=None, max_examples=15)
@given(st.integers(1, 2**16), st.integers(0, 2**32 - 1))
def test_property_random_n_up_to_2_16(n, seed):
    # Values come from a seeded RNG: Hypothesis-generated arrays this long are very slow.
    g = np.random.default_rng(seed)
    x = g.standard_normal(n) + 1j * g.standard_normal(n)
    assert rel_err(fft(x), np.fft.fft(x)) < 1e-10
    assert rel_err(ifft(x), np.fft.ifft(x)) < 1e-10
    r = x.real.copy()
    assert rel_err(rfft(r), np.fft.rfft(r)) < 1e-10
    assert rel_err(irfft(rfft(r), n), r) < 1e-10
