/**
 * Pure display math for the spectrogram: axis ticks, pixel <-> time/frequency mapping,
 * max-pooling the (frames x bins) dB grid onto screen pixels, and colouring.
 *
 * Rendering is staged so interaction stays cheap: `poolColumns` (one pass over the grid)
 * runs when the data or plot width changes, `poolRows` when the frequency scale or height
 * changes, and `colorize` (one table lookup per pixel) when only the dB range or colormap does.
 */

import { COLORMAP_HEX } from './colormaps';

export type FreqScale = 'linear' | 'log';
export const COLORMAPS = ['viridis', 'magma', 'inferno', 'grayscale'] as const;
export type ColormapName = (typeof COLORMAPS)[number];

/** 256 x RGBA lookup table. */
export function colormapLut(name: ColormapName): Uint8ClampedArray {
  const lut = new Uint8ClampedArray(256 * 4);
  for (let i = 0; i < 256; i++) {
    if (name === 'grayscale') {
      lut.fill(i, 4 * i, 4 * i + 3);
    } else {
      const hex = COLORMAP_HEX[name];
      for (let c = 0; c < 3; c++)
        lut[4 * i + c] = parseInt(hex.slice(6 * i + 2 * c, 6 * i + 2 * c + 2), 16);
    }
    lut[4 * i + 3] = 255;
  }
  return lut;
}

/** Everything needed to map between pixels and (time, frequency). */
export interface Geometry {
  sampleRate: number;
  frameLen: number;
  hop: number;
  frames: number;
  bins: number;
  duration: number;
  scale: FreqScale;
}

export function nyquist(g: Geometry): number {
  return g.sampleRate / 2;
}

/** Lowest frequency on the log axis: one bin, but not below 20 Hz. */
export function logMinFreq(g: Geometry): number {
  return Math.max(20, g.sampleRate / g.frameLen);
}

/** Frequency at fraction y of the plot height, measured from the top (0) to the bottom (1). */
export function freqAt(g: Geometry, y: number): number {
  const up = 1 - y;
  if (g.scale === 'linear') return up * nyquist(g);
  const lo = logMinFreq(g);
  return lo * (nyquist(g) / lo) ** up;
}

/** Inverse of freqAt: fraction of the height from the top, for frequency f. */
export function yOfFreq(g: Geometry, f: number): number {
  if (g.scale === 'linear') return 1 - f / nyquist(g);
  const lo = logMinFreq(g);
  return 1 - Math.log(f / lo) / Math.log(nyquist(g) / lo);
}

const clamp = (v: number, lo: number, hi: number): number => Math.min(hi, Math.max(lo, v));

/** Nearest STFT frame to time t (frame m is centred at m*hop/fs). */
export function frameAt(g: Geometry, t: number): number {
  return clamp(Math.round((t * g.sampleRate) / g.hop), 0, g.frames - 1);
}

/** Nearest bin to frequency f (bin k is k*fs/frameLen). */
export function binAt(g: Geometry, f: number): number {
  return clamp(Math.round((f * g.frameLen) / g.sampleRate), 0, g.bins - 1);
}

/**
 * Max-pool over time: column c covers times [c, c+1) * duration / width and keeps, for
 * every bin, the maximum over its frames (or the nearest frame if it covers none, so a
 * one-frame event stays visible when zoomed out). Output is (width x bins), column-major.
 * One sequential pass over the grid: this is the expensive half of pooling, and it does
 * not depend on the frequency scale or the plot height.
 */
export function poolColumns(db: Float32Array, g: Geometry, width: number): Float32Array {
  const out = new Float32Array(width * g.bins).fill(-Infinity);
  for (let c = 0; c < width; c++) {
    const lo = frameAt(g, (c * g.duration) / width);
    const hi = Math.max(lo, frameAt(g, ((c + 1) * g.duration) / width) - 1);
    const base = c * g.bins;
    for (let m = lo; m <= hi; m++) {
      const row = m * g.bins;
      for (let k = 0; k < g.bins; k++) {
        const v = db[row + k] ?? -Infinity;
        if (v > (out[base + k] ?? -Infinity)) out[base + k] = v;
      }
    }
  }
  return out;
}

/**
 * Max-pool the per-column spectra onto rows: row r spans the frequencies between
 * freqAt(r) and freqAt(r+1) on the linear or log axis. Output is (height x width), row-major,
 * ready for colorize.
 */
export function poolRows(
  columns: Float32Array,
  g: Geometry,
  width: number,
  height: number,
): Float32Array {
  const rowLo = new Int32Array(height);
  const rowHi = new Int32Array(height);
  for (let r = 0; r < height; r++) {
    const top = binAt(g, freqAt(g, r / height));
    const bottom = binAt(g, freqAt(g, (r + 1) / height));
    rowLo[r] = Math.min(top, bottom);
    rowHi[r] = Math.max(top, bottom);
  }
  const out = new Float32Array(width * height);
  for (let c = 0; c < width; c++) {
    const base = c * g.bins;
    for (let r = 0; r < height; r++) {
      let best = -Infinity;
      const k1 = base + (rowHi[r] ?? -1);
      for (let k = base + (rowLo[r] ?? 0); k <= k1; k++) {
        const v = columns[k] ?? -Infinity;
        if (v > best) best = v;
      }
      out[r * width + c] = best;
    }
  }
  return out;
}

/** Both pooling passes: the (frames x bins) dB grid onto a width x height pixel grid. */
export function poolToPixels(
  db: Float32Array,
  g: Geometry,
  width: number,
  height: number,
): Float32Array {
  return poolRows(poolColumns(db, g, width), g, width, height);
}

/**
 * Map pooled dB values to packed RGBA pixels (a Uint32Array view of ImageData.data, one
 * write per pixel) through a 256-entry table from colormapLut32, clipping to [dbMin, dbMax].
 */
export function colorize(
  pooled: Float32Array,
  lut32: Uint32Array,
  dbMin: number,
  dbMax: number,
  out32: Uint32Array,
): void {
  const scale = 255 / (dbMax - dbMin);
  for (let i = 0; i < pooled.length; i++) {
    const idx = Math.round(clamp(((pooled[i] ?? dbMin) - dbMin) * scale, 0, 255));
    out32[i] = lut32[idx] ?? 0;
  }
}

/** The colormap as one packed RGBA word per entry, in the platform's byte order. */
export function colormapLut32(name: ColormapName): Uint32Array {
  return new Uint32Array(colormapLut(name).buffer);
}

/** About `count` round ticks (steps of 1, 2 or 5 x 10^k) covering [lo, hi]. */
export function linearTicks(lo: number, hi: number, count: number): number[] {
  if (!(hi > lo) || count < 1) return [];
  const raw = (hi - lo) / count;
  const mag = 10 ** Math.floor(Math.log10(raw));
  const err = raw / mag; // in [1, 10): round to the nearest of 1, 2, 5, 10 on a log scale
  const step =
    mag * (err >= Math.sqrt(50) ? 10 : err >= Math.sqrt(10) ? 5 : err >= Math.sqrt(2) ? 2 : 1);
  const ticks: number[] = [];
  for (let v = Math.ceil(lo / step) * step; v <= hi + step * 1e-9; v += step) {
    ticks.push(Math.round(v / step) * step);
  }
  return ticks;
}

/** 1, 2, 5 x 10^k ticks inside [lo, hi], for a log frequency axis. */
export function logTicks(lo: number, hi: number): number[] {
  const ticks: number[] = [];
  for (let e = Math.floor(Math.log10(lo)); 10 ** e <= hi; e++) {
    for (const m of [1, 2, 5]) {
      const v = m * 10 ** e;
      if (v >= lo && v <= hi) ticks.push(v);
    }
  }
  return ticks;
}

/** "440 Hz", "4.3 kHz", "12 kHz". */
export function formatHz(f: number): string {
  if (f < 1000) return `${Math.round(f)} Hz`;
  const k = f / 1000;
  return `${k < 10 ? Number(k.toFixed(1)) : Math.round(k)} kHz`;
}

/** "0:02.4" style time for the transport bar. */
export function formatClock(t: number): string {
  const m = Math.floor(t / 60);
  const s = t - 60 * m;
  return `${m}:${s.toFixed(1).padStart(4, '0')}`;
}
