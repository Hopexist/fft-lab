"""Every algorithm against the O(N^2) naive DFT, for every applicable N up to 256."""

import numpy as np
import pytest

from fftlab import irfft, rfft
from fftlab.bluestein import BluesteinPlan
from fftlab.mixed_radix import MixedRadixPlan
from fftlab.naive_dft import dft, idft
from fftlab.radix2 import Radix2Plan, fft_recursive

rng = np.random.default_rng(5)
ALL_N = range(1, 257)
POW2_N = [2**p for p in range(9)]


def rel_err(got, want):
    return np.linalg.norm(got - want) / max(np.linalg.norm(want), 1.0)


def random_complex(n):
    return rng.standard_normal(n) + 1j * rng.standard_normal(n)


def check_plan(plan, n):
    x = random_complex(n)
    assert rel_err(plan.execute(x), dft(x)) < 1e-10
    assert rel_err(plan.execute(x, inverse=True), idft(x)) < 1e-10


@pytest.mark.parametrize("n", POW2_N)
def test_radix2(n):
    check_plan(Radix2Plan(n), n)
    x = random_complex(n)
    assert rel_err(fft_recursive(x), dft(x)) < 1e-10


@pytest.mark.parametrize("n", ALL_N)
def test_mixed_radix(n):
    check_plan(MixedRadixPlan(n), n)


@pytest.mark.parametrize("n", ALL_N)
def test_bluestein(n):
    check_plan(BluesteinPlan(n), n)


@pytest.mark.parametrize("n", ALL_N)
def test_rfft_irfft(n):
    r = rng.standard_normal(n)
    X = dft(r)[: n // 2 + 1]
    assert rel_err(rfft(r), X) < 1e-10
    assert rel_err(irfft(X, n), r) < 1e-10
