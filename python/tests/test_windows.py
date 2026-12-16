import numpy as np
import pytest
from scipy.signal import get_window as scipy_window

from fftlab.windows import WINDOWS, blackman, get_window, hamming, hann, rectangular

SCIPY_NAME = {"hann": "hann", "hamming": "hamming", "blackman": "blackman", "rectangular": "boxcar"}


@pytest.mark.parametrize("name", WINDOWS)
@pytest.mark.parametrize("periodic", [True, False])
@pytest.mark.parametrize("n", [*range(1, 33), 64, 255, 256, 1000, 4096])
def test_matches_scipy(name, periodic, n):
    want = scipy_window(SCIPY_NAME[name], n, fftbins=periodic)
    np.testing.assert_allclose(get_window(name, n, periodic), want, rtol=0, atol=1e-14)


def test_shortcuts():
    for f, name in [
        (hann, "hann"),
        (hamming, "hamming"),
        (blackman, "blackman"),
        (rectangular, "rectangular"),
    ]:
        np.testing.assert_array_equal(f(16), get_window(name, 16))
        np.testing.assert_array_equal(f(16, periodic=False), get_window(name, 16, False))


@pytest.mark.parametrize("name", ["hann", "hamming", "blackman"])
def test_symmetric_is_symmetric_and_periodic_is_truncated_symmetric(name):
    sym = get_window(name, 33, periodic=False)
    np.testing.assert_allclose(sym, sym[::-1], atol=1e-15)
    np.testing.assert_allclose(get_window(name, 32, periodic=True), sym[:32], atol=1e-15)


def test_bad_arguments():
    with pytest.raises(ValueError, match="unknown window"):
        get_window("kaiser", 8)
    with pytest.raises(ValueError, match=">= 1"):
        get_window("hann", 0)
