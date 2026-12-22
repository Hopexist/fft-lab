"""Draw the sample picker's record thumbnails: each clip's spectrogram bent into a disc.

Time runs clockwise from the top, one turn per clip; frequency runs outwards from
60 Hz to Nyquist on a log scale. The spectrograms come from fftlab. All four discs go
into one image, web/public/records.png, in the picker's order.

Run from python/ after tools.make_samples:  python -m tools.make_records
"""

import wave
from pathlib import Path

import matplotlib
import numpy as np
from PIL import Image

from fftlab.stft import spectrogram_db, stft

WEB = Path(__file__).resolve().parents[2] / "web" / "public"
NAMES = ("linear-chirp", "log-chirp", "chord", "am-fm")
SIZE = 112  # shown at 56 CSS px or less
OVERSAMPLE = 4
FRAME, HOP = 2048, 512
LOW_HZ = 60.0
FLOOR_DB = -80.0
HOLE = 0.26  # label radius over disc radius


def load(name: str) -> tuple[np.ndarray, int]:
    with wave.open(str(WEB / "samples" / f"{name}.wav")) as f:
        pcm = np.frombuffer(f.readframes(f.getnframes()), dtype="<i2")
        return pcm / 32768.0, f.getframerate()


def disc(name: str) -> Image.Image:
    x, fs = load(name)
    db = spectrogram_db(stft(x, frame_len=FRAME, hop=HOP), floor_db=FLOOR_DB).T
    n = SIZE * OVERSAMPLE
    yy, xx = np.mgrid[0:n, 0:n]
    u, v = (xx + 0.5) / n * 2 - 1, (yy + 0.5) / n * 2 - 1
    r = np.hypot(u, v)
    turn = (np.arctan2(u, -v) / (2 * np.pi)) % 1.0
    band = np.clip((r - HOLE) / (1 - HOLE), 0, 1)
    freq = LOW_HZ * (fs / 2 / LOW_HZ) ** band
    k = np.minimum(np.round(freq * FRAME / fs).astype(int), db.shape[0] - 1)
    m = np.minimum((turn * db.shape[1]).astype(int), db.shape[1] - 1)
    level = np.clip(1 - db[k, m] / FLOOR_DB, 0, 1)
    rgba = matplotlib.colormaps["viridis"](level)
    rgba[..., 3] = (r <= 1) & (r >= HOLE)
    image = Image.fromarray(np.round(rgba * 255).astype(np.uint8), "RGBA")
    return image.resize((SIZE, SIZE), Image.Resampling.BOX)


def main() -> None:
    sheet = Image.new("RGBA", (SIZE * len(NAMES), SIZE))
    for i, name in enumerate(NAMES):
        sheet.paste(disc(name), (SIZE * i, 0))
    out = WEB / "records.png"
    sheet.quantize(64, method=Image.Quantize.FASTOCTREE).save(out, optimize=True)
    print(f"wrote {out.name}: {out.stat().st_size} bytes")


if __name__ == "__main__":
    main()
