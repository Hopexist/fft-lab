/**
 * Short-time Fourier transform and dB spectrogram, matching python/fftlab/stft.py.
 *
 * Frame m covers samples m*hop - pad .. m*hop - pad + frameLen - 1 (pad = frameLen/2 when
 * centred, so frame m is centred at time m*hop/fs), with zeros outside the signal. Each
 * frame is windowed and transformed with the real FFT plan, keeping bins 0..frameLen/2:
 *
 *     X[m, k] = sum_n w[n] x[m*hop - pad + n] exp(-2*pi*i*k*n / frameLen)
 *
 * Bin k is frequency k*fs/frameLen. Output is row-major (frames x bins).
 */

import { createPlan } from '../fft/plan';
import { getWindow, type WindowName } from './windows';

export interface StftOptions {
  frameLen: number;
  /** Default frameLen / 2. */
  hop?: number;
  window?: WindowName;
  /** Pad frameLen/2 zeros at the start so frame 0 is centred on sample 0. Default true. */
  center?: boolean;
}

export interface Shape {
  frames: number;
  bins: number;
}

function resolve(length: number, opts: StftOptions) {
  const { frameLen, window = 'hann', center = true } = opts;
  const hop = opts.hop ?? Math.max(Math.floor(frameLen / 2), 1);
  if (!Number.isInteger(frameLen) || frameLen < 1) {
    throw new RangeError(`frameLen must be an integer >= 1, got ${frameLen}`);
  }
  if (!Number.isInteger(hop) || hop < 1 || hop > frameLen) {
    throw new RangeError(`hop must be an integer in 1..${frameLen}, got ${hop}`);
  }
  if (length < 1) throw new RangeError('STFT needs a non-empty signal');
  const pad = center ? Math.floor(frameLen / 2) : 0;
  const padded = length + 2 * pad;
  const frames = 1 + Math.ceil(Math.max(padded - frameLen, 0) / hop);
  return { frameLen, hop, pad, window, frames, bins: Math.floor(frameLen / 2) + 1 };
}

/** Number of frames and bins stft/spectrogramDb will produce. */
export function stftShape(length: number, opts: StftOptions): Shape {
  const { frames, bins } = resolve(length, opts);
  return { frames, bins };
}

/**
 * Run the windowed real FFT over every frame, handing each spectrum (full-length re/im
 * buffers, reused between calls; bins 0..bins-1 are the ones that matter) to `visit`.
 */
function eachFrame(
  x: ArrayLike<number>,
  opts: StftOptions,
  visit: (m: number, re: Float64Array, im: Float64Array) => void,
): Shape {
  const { frameLen, hop, pad, window, frames, bins } = resolve(x.length, opts);
  const w = getWindow(window, frameLen);
  const plan = createPlan(frameLen, { kind: 'real' });
  const re = new Float64Array(frameLen);
  const im = new Float64Array(frameLen);
  for (let m = 0; m < frames; m++) {
    const start = m * hop - pad;
    for (let n = 0; n < frameLen; n++) {
      const t = start + n;
      re[n] = t >= 0 && t < x.length ? (x[t] ?? 0) * (w[n] ?? 0) : 0;
    }
    plan.forward(re, im);
    visit(m, re, im);
  }
  return { frames, bins };
}

/** Complex STFT, row-major (frames x bins). */
export function stft(
  x: ArrayLike<number>,
  opts: StftOptions,
): Shape & { re: Float64Array; im: Float64Array } {
  const { frames, bins } = stftShape(x.length, opts);
  const outRe = new Float64Array(frames * bins);
  const outIm = new Float64Array(frames * bins);
  eachFrame(x, opts, (m, re, im) => {
    outRe.set(re.subarray(0, bins), m * bins);
    outIm.set(im.subarray(0, bins), m * bins);
  });
  return { frames, bins, re: outRe, im: outIm };
}

export interface SpectrogramOptions extends StftOptions {
  /** Values are clipped at this many dB below the peak. Default -120. */
  floorDb?: number;
  /** Called with the fraction of frames done, about every 1 %. */
  onProgress?: (fraction: number) => void;
}

/**
 * Magnitude spectrogram in dB relative to its own peak, 20*log10(|X| / max|X|), clipped at
 * floorDb. Float32 row-major (frames x bins): a 3-minute 44.1 kHz track at hop 512 is
 * ~16 M values (64 MB), where the complex Float64 STFT would be 256 MB.
 */
export function spectrogramDb(
  x: ArrayLike<number>,
  opts: SpectrogramOptions,
): Shape & { db: Float32Array } {
  const floorDb = opts.floorDb ?? -120;
  if (!(floorDb < 0)) throw new RangeError(`floorDb must be negative, got ${floorDb}`);
  const { frames, bins } = stftShape(x.length, opts);
  const db = new Float32Array(frames * bins);
  let peak = 0;
  const every = Math.max(1, Math.floor(frames / 100));
  eachFrame(x, opts, (m, re, im) => {
    const row = m * bins;
    for (let k = 0; k < bins; k++) {
      const r = re[k] ?? 0;
      const i = im[k] ?? 0;
      const p = r * r + i * i;
      db[row + k] = p;
      if (p > peak) peak = p;
    }
    if (opts.onProgress && (m + 1) % every === 0) opts.onProgress((m + 1) / frames);
  });
  // Power -> dB in place: 10*log10(p / peak) equals 20*log10(|X| / max|X|).
  const ref = peak > 0 ? peak : 1;
  const floorPower = ref * 10 ** (floorDb / 10);
  for (let i = 0; i < db.length; i++)
    db[i] = 10 * Math.log10(Math.max(db[i] ?? 0, floorPower) / ref);
  opts.onProgress?.(1);
  return { frames, bins, db };
}
