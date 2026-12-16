"""Generate the web demo's test clips: 6 s, 22.05 kHz, mono, 16-bit WAV.

Synthetic signals instead of recordings: no licensing questions, and each one
shows something specific in a spectrogram.

    linear-chirp   50 Hz -> 10 kHz, frequency rising linearly: a straight line
    log-chirp      50 Hz -> 10 kHz, frequency rising exponentially: straight on a log axis
    chord          A-major arpeggio with decaying harmonics: stacked partials, onsets
    am-fm          vibrato (FM) + tremolo (AM) tone with harmonics and noise bursts

Run from python/:  python -m tools.make_samples
"""

import wave
from pathlib import Path

import numpy as np

FS = 22_050
DURATION = 6.0
PEAK = 0.8
OUT_DIR = Path(__file__).resolve().parents[2] / "web" / "public" / "samples"

t = np.arange(int(FS * DURATION)) / FS


def fade(x: np.ndarray, seconds: float = 0.01) -> np.ndarray:
    """Short raised-cosine fade in/out, so the clip edges don't click."""
    n = int(FS * seconds)
    ramp = 0.5 - 0.5 * np.cos(np.pi * np.arange(n) / n)
    x = x.copy()
    x[:n] *= ramp
    x[-n:] *= ramp[::-1]
    return x


def linear_chirp(f0: float = 50.0, f1: float = 10_000.0) -> np.ndarray:
    # instantaneous frequency f0 + (f1 - f0) t / T is the derivative of the phase / 2 pi
    return np.sin(2 * np.pi * (f0 * t + (f1 - f0) * t**2 / (2 * DURATION)))


def log_chirp(f0: float = 50.0, f1: float = 10_000.0) -> np.ndarray:
    # instantaneous frequency f0 * k^(t/T), k = f1/f0
    k = f1 / f0
    return np.sin(2 * np.pi * f0 * DURATION / np.log(k) * (k ** (t / DURATION) - 1))


def chord() -> np.ndarray:
    notes = [220.0, 277.18, 329.63, 440.0]  # A3, C#4, E4, A4
    x = np.zeros_like(t)
    for i, f in enumerate(notes):
        for start in (0.6 * i, 3.0):  # arpeggio, then all four together
            tt = t - start
            env = np.where(tt >= 0, np.exp(-np.maximum(tt, 0) / 0.9), 0.0)
            for h in range(1, 9):
                if h * f < FS / 2:
                    x += env * np.sin(2 * np.pi * h * f * tt) / h
    return x


def am_fm(seed: int = 20261215) -> np.ndarray:
    vibrato = 60.0 * np.sin(2 * np.pi * 5.0 * t)  # +-60 Hz at 5 Hz
    phase = 2 * np.pi * np.cumsum(1000.0 + vibrato) / FS
    tremolo = 0.6 + 0.4 * np.sin(2 * np.pi * 3.0 * t)
    x = tremolo * sum(np.sin(h * phase) / h for h in (1, 2, 3, 4))
    rng = np.random.default_rng(seed)
    for start in np.arange(0.75, DURATION, 1.5):  # 60 ms broadband clicks
        i = int(start * FS)
        x[i : i + int(0.06 * FS)] += 0.8 * rng.standard_normal(int(0.06 * FS))
    return x


def write_wav(path: Path, x: np.ndarray) -> None:
    x = fade(x)
    pcm = np.round(x / np.max(np.abs(x)) * PEAK * 32767).astype("<i2")
    with wave.open(str(path), "wb") as f:
        f.setnchannels(1)
        f.setsampwidth(2)
        f.setframerate(FS)
        f.writeframes(pcm.tobytes())


def main() -> None:
    OUT_DIR.mkdir(parents=True, exist_ok=True)
    clips = {
        "linear-chirp": linear_chirp(),
        "log-chirp": log_chirp(),
        "chord": chord(),
        "am-fm": am_fm(),
    }
    for name, x in clips.items():
        path = OUT_DIR / f"{name}.wav"
        write_wav(path, x)
        print(f"wrote {path.name}: {path.stat().st_size / 1024:.0f} KB")


if __name__ == "__main__":
    main()
