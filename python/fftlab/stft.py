"""Short-time Fourier transform, dB spectrogram, and inverse STFT.

Framing
-------
The signal is cut into frames of `frame_len` samples, starting every `hop`
samples. Each frame is multiplied by a window and transformed with fftlab's
rfft, giving `frame_len // 2 + 1` frequency bins per frame:

    X[m, k] = sum_n  w[n] * x[m*hop + n] * exp(-2*pi*i*k*n / frame_len)

Bin k is frequency k * fs / frame_len; frame m is centred at time m * hop / fs
when `center=True`. Shorter frames mean better time resolution and worse
frequency resolution, and vice versa.

With `center=True` the signal is padded with frame_len // 2 zeros on both
sides, so the first frame is centred on sample 0. The end is zero-padded so
the last frame is complete and no samples are dropped. These are the same
conventions as scipy.signal.stft (boundary="zeros", padded=True), except that
this STFT is not divided by sum(w) and is returned as (frames, bins).

Inverse: overlap-add and COLA
-----------------------------
irfft of frame m gives back w[n] * x[m*hop + n]. Adding all frames at their
offsets gives x[t] * sum_m w[t - m*hop]. If that window sum is the same
constant for every t, the window and hop satisfy COLA (constant overlap-add)
and the signal comes back by dividing by the constant. COLA is what makes
overlap-add a sound inverse for a *modified* STFT (filtering, denoising): any
change to the spectrum is then spread evenly instead of being modulated by a
time-varying window sum. Periodic Hann at 50%
or 75% overlap and Hamming at 50% are COLA; most other windows need a
specific hop. istft checks COLA first and refuses settings that fail it.

Near the ends fewer frames overlap, so instead of the constant, istft divides
by the actual overlap-added window, which equals the COLA constant in the
interior and also gets the edges right.
"""

import numpy as np
from numpy.typing import ArrayLike

from fftlab._api import make_plan
from fftlab.windows import get_window

COLA_TOL = 1e-10


def _resolve_window(window: str | ArrayLike, frame_len: int) -> np.ndarray:
    if isinstance(window, str):
        return get_window(window, frame_len, periodic=True)
    w = np.asarray(window, dtype=np.float64)
    if w.shape != (frame_len,):
        raise ValueError(f"window must have length {frame_len}, got shape {w.shape}")
    return w


def _check_hop(frame_len: int, hop: int) -> None:
    if frame_len < 1:
        raise ValueError(f"frame_len must be >= 1, got {frame_len}")
    if not 1 <= hop <= frame_len:
        raise ValueError(f"hop must be between 1 and frame_len ({frame_len}), got {hop}")


def check_cola(window: str | ArrayLike, frame_len: int, hop: int) -> bool:
    """True if the window, shifted by multiples of hop, sums to a constant."""
    _check_hop(frame_len, hop)
    w = _resolve_window(window, frame_len)
    # Fold the window onto one hop period: every t mod hop must see the same sum.
    padded = np.zeros(-(-frame_len // hop) * hop)
    padded[:frame_len] = w
    sums = padded.reshape(-1, hop).sum(axis=0)
    return bool(np.max(np.abs(sums - np.median(sums))) < COLA_TOL * max(np.max(sums), 1.0))


def stft(
    x: ArrayLike,
    frame_len: int = 256,
    hop: int | None = None,
    window: str | ArrayLike = "hann",
    center: bool = True,
) -> np.ndarray:
    """STFT of a real signal, shape (n_frames, frame_len // 2 + 1).

    hop defaults to frame_len // 2; window is a name from fftlab.windows
    (periodic variant) or an array of length frame_len.
    """
    x = np.asarray(x, dtype=np.float64)
    if x.ndim != 1 or x.size == 0:
        raise ValueError("stft expects a non-empty 1-D real signal")
    if hop is None:
        hop = max(frame_len // 2, 1)
    _check_hop(frame_len, hop)
    w = _resolve_window(window, frame_len)

    if center:
        x = np.pad(x, frame_len // 2)
    n_frames = 1 + -(-max(x.size - frame_len, 0) // hop)
    x = np.pad(x, (0, (n_frames - 1) * hop + frame_len - x.size))
    frames = np.lib.stride_tricks.sliding_window_view(x, frame_len)[::hop] * w

    plan = make_plan(frame_len, "real")
    return np.stack([plan.execute(frame) for frame in frames])


def spectrogram_db(
    X: ArrayLike, floor_db: float = -120.0, ref: float | None = None
) -> np.ndarray:
    """Magnitude of an STFT in dB relative to ref (default: its peak), clipped at floor_db.

    20*log10(|X| / ref), so 0 dB is the reference and nothing is below floor_db.
    The floor keeps silent bins (|X| = 0) finite.
    """
    if floor_db >= 0:
        raise ValueError(f"floor_db must be negative, got {floor_db}")
    mag = np.abs(np.asarray(X))
    if ref is None:
        ref = float(mag.max()) if mag.size else 1.0
    if ref <= 0:
        ref = 1.0
    floor = ref * 10 ** (floor_db / 20)
    return 20 * np.log10(np.maximum(mag, floor) / ref)


def istft(
    X: ArrayLike,
    frame_len: int,
    hop: int | None = None,
    window: str | ArrayLike = "hann",
    center: bool = True,
    length: int | None = None,
) -> np.ndarray:
    """Invert stft by overlap-add. Raises ValueError if window and hop are not COLA.

    length trims or zero-pads the output; by default it is the longest signal
    the frames can represent.
    """
    X = np.asarray(X)
    if X.ndim != 2 or X.shape[1] != frame_len // 2 + 1:
        raise ValueError(f"expected shape (n_frames, {frame_len // 2 + 1}), got {X.shape}")
    if hop is None:
        hop = max(frame_len // 2, 1)
    _check_hop(frame_len, hop)
    w = _resolve_window(window, frame_len)
    if not check_cola(w, frame_len, hop):
        raise ValueError(f"window and hop={hop} do not satisfy COLA; overlap-add can't invert")

    n_frames = X.shape[0]
    total = (n_frames - 1) * hop + frame_len
    out = np.zeros(total)
    envelope = np.zeros(total)
    plan = make_plan(frame_len, "real")
    for m in range(n_frames):
        start = m * hop
        out[start : start + frame_len] += plan.execute(X[m], inverse=True)
        envelope[start : start + frame_len] += w
    nonzero = envelope > COLA_TOL * envelope.max()
    out[nonzero] /= envelope[nonzero]

    if center:
        out = out[frame_len // 2 :]
    if length is not None:
        out = out[:length] if out.size >= length else np.pad(out, (0, length - out.size))
    return out
