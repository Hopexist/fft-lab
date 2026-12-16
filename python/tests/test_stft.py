import numpy as np
import pytest
import scipy.signal

from fftlab.stft import check_cola, istft, spectrogram_db, stft
from fftlab.windows import get_window

rng = np.random.default_rng(13)


def rel_err(got, want):
    return np.linalg.norm(got - want) / max(np.linalg.norm(want), 1.0)


# --- against scipy.signal.stft --------------------------------------------------


@pytest.mark.parametrize(
    "n,frame_len,hop,window",
    [
        (1000, 256, 128, "hann"),
        (1000, 256, 64, "hann"),
        (4410, 1024, 256, "hamming"),
        (777, 100, 25, "blackman"),  # non-power-of-2 frame: mixed-radix rfft
        (500, 97, 31, "hann"),  # prime frame: Bluestein
        (300, 64, 64, "rectangular"),
    ],
)
def test_matches_scipy_stft(n, frame_len, hop, window):
    x = rng.standard_normal(n)
    sp_window = "boxcar" if window == "rectangular" else window
    _, _, Z = scipy.signal.stft(
        x,
        window=sp_window,
        nperseg=frame_len,
        noverlap=frame_len - hop,
        boundary="zeros",
        padded=True,
    )
    w = get_window(window, frame_len)
    X = stft(x, frame_len, hop, window)
    assert X.shape == Z.T.shape
    # scipy's default scaling="spectrum" divides by sum(w); ours doesn't.
    assert rel_err(X / w.sum(), Z.T) < 1e-10


def test_matches_scipy_without_centering():
    x = rng.standard_normal(1000)
    _, _, Z = scipy.signal.stft(x, nperseg=128, noverlap=64, boundary=None, padded=True)
    X = stft(x, 128, 64, center=False)
    assert rel_err(X / get_window("hann", 128).sum(), Z.T) < 1e-10


def test_default_hop_is_half_frame():
    x = rng.standard_normal(1000)
    np.testing.assert_array_equal(stft(x, 128), stft(x, 128, 64))


# --- COLA and round trips --------------------------------------------------------


@pytest.mark.parametrize(
    "window,frame_len,hop,cola",
    [
        ("hann", 256, 128, True),
        ("hann", 256, 64, True),
        ("hamming", 256, 128, True),
        ("blackman", 256, 128, False),  # Blackman needs hop <= frame_len/3
        ("blackman", 256, 64, True),
        ("blackman", 300, 100, True),
        ("rectangular", 256, 256, True),
        ("hann", 256, 100, False),
    ],
)
def test_check_cola(window, frame_len, hop, cola):
    assert check_cola(window, frame_len, hop) is cola
    assert (
        bool(
            scipy.signal.check_COLA(
                "boxcar" if window == "rectangular" else window, frame_len, frame_len - hop
            )
        )
        is cola
    )


@pytest.mark.parametrize(
    "n,frame_len,hop,window",
    [
        (1000, 256, 128, "hann"),
        (1000, 256, 64, "hann"),
        (4410, 1024, 512, "hamming"),
        (1234, 300, 100, "blackman"),
        (999, 100, 50, "hann"),
        (500, 64, 64, "rectangular"),
    ],
)
def test_istft_round_trip(n, frame_len, hop, window):
    x = rng.standard_normal(n)
    X = stft(x, frame_len, hop, window)
    y = istft(X, frame_len, hop, window, length=n)
    assert rel_err(y, x) < 1e-10


def test_istft_matches_scipy_istft():
    x = rng.standard_normal(2000)
    X = stft(x, 256, 64)
    _, want = scipy.signal.istft(X.T / get_window("hann", 256).sum(), nperseg=256, noverlap=192)
    y = istft(X, 256, 64)
    m = min(y.size, want.size)
    assert rel_err(y[:m], want[:m]) < 1e-10


def test_signal_shorter_than_a_frame():
    # scipy shrinks nperseg to the signal length here, so there is no reference to match.
    x = rng.standard_normal(50)
    X = stft(x, 256, 128)
    assert X.shape == (2, 129)
    assert rel_err(istft(X, 256, 128, length=50), x) < 1e-10


def test_istft_rejects_non_cola():
    X = stft(rng.standard_normal(1000), 256, 100)
    with pytest.raises(ValueError, match="COLA"):
        istft(X, 256, 100)


def test_istft_rejects_wrong_shape():
    with pytest.raises(ValueError, match="shape"):
        istft(np.zeros((4, 10)), 256)


# --- the spectrogram tells the truth ------------------------------------------------


def test_chirp_peak_frequency_rises():
    fs = 8000
    t = np.arange(2 * fs) / fs
    x = scipy.signal.chirp(t, f0=200, t1=2, f1=3000)
    X = stft(x, 512, 128)
    peak_hz = np.argmax(np.abs(X), axis=1) * fs / 512
    interior = peak_hz[4:-4]  # skip frames that hang over the zero padding
    assert np.all(np.diff(interior) >= 0)
    assert interior[0] < 400 and interior[-1] > 2800


def test_sinusoid_lands_in_its_bin():
    fs, f0, frame_len = 1000, 125.0, 200  # 125 Hz is exactly bin 25
    x = np.sin(2 * np.pi * f0 * np.arange(fs) / fs)
    X = stft(x, frame_len, 50)
    assert np.all(np.argmax(np.abs(X[2:-2]), axis=1) == 25)


def test_spectrogram_db():
    X = np.array([[0.0, 1.0, 10.0], [100.0, 1e-9, 0.0]])
    db = spectrogram_db(X, floor_db=-80)
    np.testing.assert_allclose(db, [[-80, -40, -20], [0, -80, -80]])
    np.testing.assert_allclose(spectrogram_db(X, floor_db=-80, ref=10.0)[0, 2], 0)
    assert np.all(spectrogram_db(np.zeros((2, 2))) == -120)
    with pytest.raises(ValueError):
        spectrogram_db(X, floor_db=10)


def test_bad_arguments():
    with pytest.raises(ValueError, match="hop"):
        stft(np.ones(100), 64, 0)
    with pytest.raises(ValueError, match="hop"):
        stft(np.ones(100), 64, 65)
    with pytest.raises(ValueError, match="window must have length"):
        stft(np.ones(100), 64, 32, window=np.ones(10))
    with pytest.raises(ValueError):
        stft([], 64)
