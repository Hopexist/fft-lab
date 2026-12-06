import numpy as np
import pytest
from hypothesis import given, settings
from hypothesis import strategies as st
from hypothesis.extra.numpy import arrays

from fftlab.real_fft import irfft, rfft

rng = np.random.default_rng(11)


def rel_err(got, want):
    return np.linalg.norm(got - want) / max(np.linalg.norm(want), 1.0)


@pytest.mark.parametrize("n", range(1, 1025))
def test_every_n_matches_numpy_and_round_trips(n):
    x = rng.standard_normal(n)
    X = rfft(x)
    assert X.shape == (n // 2 + 1,)
    assert rel_err(X, np.fft.rfft(x)) < 1e-10
    assert rel_err(irfft(X, n), x) < 1e-10


@pytest.mark.parametrize("n", [17, 1009, 8191, 360, 1000, 4800, 2 * 1009, 2**16])
def test_named_sizes(n):
    x = rng.standard_normal(n)
    X = rfft(x)
    assert rel_err(X, np.fft.rfft(x)) < 1e-10
    assert rel_err(irfft(X, n), x) < 1e-10


@pytest.mark.parametrize("n", [8, 1000])
def test_parseval(n):
    x = rng.standard_normal(n)
    X = rfft(x)
    # Bins 1..N/2-1 stand for two bins each (k and N-k) in the full spectrum.
    energy = abs(X[0]) ** 2 + abs(X[-1]) ** 2 + 2 * np.sum(np.abs(X[1:-1]) ** 2)
    assert np.isclose(np.sum(x**2), energy / n, rtol=1e-10)


@pytest.mark.parametrize(
    "X,n",
    [
        ([1 + 5j, 2, 3], None),  # imaginary DC is ignored
        ([1, 2, 3 + 7j], None),  # imaginary Nyquist is ignored for even n
        ([1, 2, 3 + 7j], 5),  # ...but bin 2 is not Nyquist when n = 5
        ([1, 2, 3, 4, 5], 4),  # extra bins dropped
        ([1, 2], 6),  # missing bins zero-filled
        ([4], 1),
    ],
)
def test_irfft_matches_numpy_semantics(X, n):
    assert rel_err(irfft(X, n), np.fft.irfft(X, n)) < 1e-12


@settings(deadline=None, max_examples=100)
@given(
    st.integers(1, 2048).flatmap(
        lambda n: arrays(
            np.float64, n, elements=st.floats(-1e3, 1e3, allow_nan=False, allow_infinity=False)
        )
    )
)
def test_property_matches_numpy_and_round_trips(x):
    X = rfft(x)
    assert rel_err(X, np.fft.rfft(x)) < 1e-10
    assert rel_err(irfft(X, x.size), x) < 1e-10


def test_complex_input_raises():
    with pytest.raises(ValueError, match="real"):
        rfft(np.ones(4, dtype=complex))


def test_empty_raises():
    with pytest.raises(ValueError):
        rfft([])
    with pytest.raises(ValueError):
        irfft([])


def test_irfft_default_length_zero_raises():
    with pytest.raises(ValueError, match=">= 1"):
        irfft([1.0])
