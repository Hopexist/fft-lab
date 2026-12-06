import numpy as np
import pytest

from fftlab.naive_dft import dft, idft

rng = np.random.default_rng(0)


@pytest.mark.parametrize("n", [1, 2, 3, 5, 8, 16, 31, 64])
def test_dft_matches_numpy(n):
    x = rng.standard_normal(n) + 1j * rng.standard_normal(n)
    np.testing.assert_allclose(dft(x), np.fft.fft(x), rtol=1e-10, atol=1e-10)


@pytest.mark.parametrize("n", [1, 2, 7, 16, 64])
def test_idft_inverts_dft(n):
    x = rng.standard_normal(n) + 1j * rng.standard_normal(n)
    np.testing.assert_allclose(idft(dft(x)), x, atol=1e-10)
    np.testing.assert_allclose(idft(x), np.fft.ifft(x), atol=1e-10)


def test_empty_input_raises():
    with pytest.raises(ValueError):
        dft([])
