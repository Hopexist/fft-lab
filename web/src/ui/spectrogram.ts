/**
 * Canvas spectrogram: an image canvas holding the coloured pixels of the plot area, under
 * an overlay canvas with the axes, colorbar, playhead and crosshair. Moving the playhead
 * or the cursor only repaints the overlay, and the axes on it come from a cached copy.
 *
 * The dB grid itself stays in the worker (a 3-minute track at N = 8192, 87.5 % overlap is
 * 32 M values; pooling it on the main thread blocked for ~0.7 s). The view asks for a
 * width x height pooled image through `requestPool` whenever the data, size or frequency
 * scale changes, and colours what `setPooled` hands back.
 */

import {
  binAt,
  colorize,
  colormapLut,
  colormapLut32,
  formatHz,
  freqAt,
  linearTicks,
  logMinFreq,
  logTicks,
  nyquist,
  yOfFreq,
  type ColormapName,
  type FreqScale,
  type Geometry,
} from './scale';

/** Shape of the spectrogram the worker holds. */
export interface SpectrogramMeta {
  frames: number;
  bins: number;
  sampleRate: number;
  frameLen: number;
  hop: number;
  duration: number;
}

export interface Display {
  dbMin: number;
  dbMax: number;
  colormap: ColormapName;
  scale: FreqScale;
}

export interface Readout {
  time: number;
  freq: number;
  db: number;
}

interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

// Canvas paint can't read CSS; these mirror --panel, the axis text and --text in style.css.
const BACKGROUND = '#12221a';
const TEXT = '#c4d4c9';
const FRAME = 'rgba(230, 239, 233, 0.3)';
const TRAIL_PX = 28;
const FONT = '11px system-ui, -apple-system, "Segoe UI", sans-serif';

function context2d(canvas: HTMLCanvasElement): CanvasRenderingContext2D {
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Canvas 2D is not available in this browser');
  return ctx;
}

export class SpectrogramView {
  onSeek: (t: number) => void = () => undefined;
  onReadout: (r: Readout | null) => void = () => undefined;
  requestPool: (width: number, height: number, scale: FreqScale) => void = () => undefined;
  /** A new spectrogram (not a resize or display change) has just been drawn on `image`. */
  onNewImage: (image: HTMLCanvasElement, background: string) => void = () => undefined;
  private readonly imageCtx: CanvasRenderingContext2D;
  private readonly overlayCtx: CanvasRenderingContext2D;
  private data: SpectrogramMeta | null = null;
  private lut: Uint8ClampedArray;
  private lut32: Uint32Array;
  /** Pooled dB per image pixel, row-major; null until the worker answers for this data. */
  private pooled: Float32Array | null = null;
  private pixels: ImageData | null = null;
  private pixels32: Uint32Array | null = null;
  private plot: Rect = { x: 0, y: 0, w: 1, h: 1 };
  private cssW = 1;
  private cssH = 1;
  private dpr = 1;
  private playhead: number | null = null;
  private trail = false;
  private fresh = false;
  /** The axes and colorbar as last painted; null when they have to be painted again. */
  private axes: HTMLCanvasElement | null = null;
  private cursor: { x: number; y: number } | null = null;
  private message = '';

  constructor(
    private readonly root: HTMLElement,
    private readonly image: HTMLCanvasElement,
    private readonly overlay: HTMLCanvasElement,
    private display: Display,
  ) {
    this.imageCtx = context2d(image);
    this.overlayCtx = context2d(overlay);
    this.lut = colormapLut(display.colormap);
    this.lut32 = colormapLut32(display.colormap);
    new ResizeObserver(() => this.layout()).observe(root);
    overlay.addEventListener('pointermove', (e) => this.point(e.offsetX, e.offsetY));
    overlay.addEventListener('pointerdown', (e) => this.point(e.offsetX, e.offsetY));
    overlay.addEventListener('pointerleave', (e) => {
      if (e.pointerType !== 'mouse') return; // keep a tapped readout on touch screens
      this.cursor = null;
      this.onReadout(null);
      this.paintOverlay();
    });
    overlay.addEventListener('click', (e) => {
      const t = this.timeAtX(e.offsetX);
      if (t !== null) this.onSeek(t);
    });
    overlay.addEventListener('keydown', (e) => {
      if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
      e.preventDefault();
      this.onSeek(Math.max(0, (this.playhead ?? 0) + (e.key === 'ArrowLeft' ? -1 : 1)));
    });
  }

  /** Text shown in the plot area while there is no data. */
  setMessage(text: string): void {
    this.message = text;
    this.axes = null;
    this.paintOverlay();
  }

  setData(data: SpectrogramMeta): void {
    this.data = data;
    this.fresh = true;
    this.pooled = null; // the old image stays on screen until the new one arrives
    this.repool();
  }

  /** A pooled image from the worker; ignored if the size or scale changed since the request. */
  setPooled(pooled: Float32Array, width: number, height: number, scale: FreqScale): void {
    if (
      width !== this.image.width ||
      height !== this.image.height ||
      scale !== this.display.scale
    ) {
      return;
    }
    if (this.pixels?.width !== width || this.pixels.height !== height) {
      this.pixels = this.imageCtx.createImageData(width, height);
      this.pixels32 = new Uint32Array(this.pixels.data.buffer);
    }
    this.pooled = pooled;
    this.recolor();
    if (this.fresh) this.onNewImage(this.image, BACKGROUND);
    this.fresh = false;
  }

  setDisplay(next: Display): void {
    const repool = next.scale !== this.display.scale;
    if (next.colormap !== this.display.colormap) {
      this.lut = colormapLut(next.colormap);
      this.lut32 = colormapLut32(next.colormap);
    }
    this.display = next;
    if (repool) this.repool();
    else this.recolor();
  }

  /** `trail` draws a short fading streak behind the playhead. */
  setPlayhead(t: number | null, trail = false): void {
    this.playhead = t;
    this.trail = trail;
    this.paintOverlay();
  }

  /** The current view (spectrogram, axes, colorbar; no playhead or cursor) as a PNG. */
  exportPng(): Promise<Blob> {
    const canvas = document.createElement('canvas');
    canvas.width = this.overlay.width;
    canvas.height = this.overlay.height;
    const ctx = context2d(canvas);
    ctx.fillStyle = BACKGROUND;
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(
      this.image,
      Math.round(this.plot.x * this.dpr),
      Math.round(this.plot.y * this.dpr),
    );
    this.paintAxes(ctx);
    return new Promise((resolve, reject) =>
      canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('PNG export failed'))), 'image/png'),
    );
  }

  private geometry(data: SpectrogramMeta): Geometry {
    return { ...data, scale: this.display.scale };
  }

  private layout(): void {
    const box = this.root.getBoundingClientRect();
    if (box.width === 0) return; // tab hidden: keep the current image until it is shown again
    this.cssW = Math.max(1, box.width);
    this.cssH = Math.max(1, box.height);
    this.dpr = window.devicePixelRatio || 1;
    const narrow = this.cssW < 520;
    const left = narrow ? 46 : 58;
    const right = narrow ? 54 : 56;
    const top = 8;
    const bottom = 26;
    this.plot = {
      x: left,
      y: top,
      w: Math.max(1, this.cssW - left - right),
      h: Math.max(1, this.cssH - top - bottom),
    };
    this.overlay.width = Math.round(this.cssW * this.dpr);
    this.overlay.height = Math.round(this.cssH * this.dpr);
    Object.assign(this.image.style, {
      left: `${this.plot.x}px`,
      top: `${this.plot.y}px`,
      width: `${this.plot.w}px`,
      height: `${this.plot.h}px`,
    });
    this.image.width = Math.round(this.plot.w * this.dpr);
    this.image.height = Math.round(this.plot.h * this.dpr);
    this.repool();
  }

  private repool(): void {
    if (this.data) this.requestPool(this.image.width, this.image.height, this.display.scale);
    this.axes = null;
    this.paintOverlay();
  }

  private recolor(): void {
    if (this.pooled && this.pixels && this.pixels32) {
      const { dbMin, dbMax } = this.display;
      colorize(this.pooled, this.lut32, dbMin, dbMax, this.pixels32);
      this.imageCtx.putImageData(this.pixels, 0, 0);
    }
    this.axes = null;
    this.paintOverlay();
  }

  private point(px: number, py: number): void {
    this.cursor = { x: px, y: py };
    this.onReadout(this.readoutAt(px, py));
    this.paintOverlay();
  }

  private inside(px: number, py: number): boolean {
    const { x, y, w, h } = this.plot;
    return px >= x && px <= x + w && py >= y && py <= y + h;
  }

  private readoutAt(px: number, py: number): Readout | null {
    if (!this.data || !this.pooled || !this.inside(px, py)) return null;
    const g = this.geometry(this.data);
    const time = ((px - this.plot.x) / this.plot.w) * g.duration;
    const k = binAt(g, freqAt(g, (py - this.plot.y) / this.plot.h));
    // The level drawn at this pixel: the max over the frames and bins it covers.
    const { width, height } = this.image;
    const col = Math.min(width - 1, Math.max(0, Math.floor((px - this.plot.x) * this.dpr)));
    const row = Math.min(height - 1, Math.max(0, Math.floor((py - this.plot.y) * this.dpr)));
    return {
      time,
      freq: (k * g.sampleRate) / g.frameLen,
      db: this.pooled[row * width + col] ?? NaN,
    };
  }

  private timeAtX(px: number): number | null {
    if (!this.data || px < this.plot.x || px > this.plot.x + this.plot.w) return null;
    return ((px - this.plot.x) / this.plot.w) * this.data.duration;
  }

  private paintOverlay(): void {
    if (!this.axes) {
      this.axes = document.createElement('canvas');
      this.axes.width = this.overlay.width;
      this.axes.height = this.overlay.height;
      this.paintAxes(context2d(this.axes));
    }
    this.overlayCtx.setTransform(1, 0, 0, 1, 0, 0);
    this.overlayCtx.clearRect(0, 0, this.overlay.width, this.overlay.height);
    this.overlayCtx.drawImage(this.axes, 0, 0);
    if (this.data) this.paintPointers(this.overlayCtx, this.data.duration);
  }

  /** Axes, labels and colorbar. */
  private paintAxes(ctx: CanvasRenderingContext2D): void {
    const { x, y, w, h } = this.plot;
    ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    ctx.font = FONT;
    ctx.lineWidth = 1;
    ctx.strokeStyle = FRAME;
    ctx.fillStyle = TEXT;
    ctx.strokeRect(x - 0.5, y - 0.5, w + 1, h + 1);
    if (!this.data) {
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(this.message, x + w / 2, y + h / 2);
      return;
    }
    const g = this.geometry(this.data);

    ctx.textAlign = 'center';
    ctx.textBaseline = 'top';
    const tTicks = linearTicks(0, g.duration, Math.max(2, Math.floor(w / 90)));
    const step = (tTicks[1] ?? 1) - (tTicks[0] ?? 0);
    for (const t of tTicks) {
      const px = Math.round(x + (t / g.duration) * w) + 0.5;
      this.line(ctx, px, y + h, px, y + h + 4);
      ctx.fillText(`${t.toFixed(step < 1 ? 1 : 0)} s`, px, y + h + 7);
    }

    ctx.textAlign = 'right';
    ctx.textBaseline = 'middle';
    const fTicks =
      g.scale === 'linear'
        ? linearTicks(0, nyquist(g), Math.max(2, Math.floor(h / 45)))
        : logTicks(logMinFreq(g), nyquist(g));
    let lastY = Infinity;
    for (const f of fTicks) {
      const py = Math.round(y + yOfFreq(g, f) * h) + 0.5;
      this.line(ctx, x - 4, py, x, py);
      if (lastY - py >= 14) {
        ctx.fillText(formatHz(f), x - 6, py);
        lastY = py;
      }
    }

    const cx = x + w + 10;
    for (let i = 0; i < h; i++) {
      const idx = 4 * Math.round(255 * (1 - i / Math.max(1, h - 1)));
      ctx.fillStyle = `rgb(${this.lut[idx] ?? 0}, ${this.lut[idx + 1] ?? 0}, ${this.lut[idx + 2] ?? 0})`;
      ctx.fillRect(cx, y + i, 10, 1);
    }
    ctx.strokeRect(cx - 0.5, y - 0.5, 11, h + 1);
    ctx.fillStyle = TEXT;
    ctx.textAlign = 'left';
    const { dbMin, dbMax } = this.display;
    for (const v of linearTicks(dbMin, dbMax, Math.max(2, Math.floor(h / 60)))) {
      const py = Math.round(y + ((dbMax - v) / (dbMax - dbMin)) * h) + 0.5;
      this.line(ctx, cx + 10, py, cx + 14, py);
      ctx.fillText(String(v), cx + 16, py);
    }
    ctx.textBaseline = 'top';
    ctx.fillText('dB', cx + 16, y + h + 7);
  }

  /** The playhead and the crosshair. */
  private paintPointers(ctx: CanvasRenderingContext2D, duration: number): void {
    const { x, y, w, h } = this.plot;
    ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    if (this.playhead !== null) {
      const px = Math.round(x + (Math.min(this.playhead, duration) / duration) * w) + 0.5;
      if (this.trail) {
        const from = Math.max(x, px - TRAIL_PX);
        const fade = ctx.createLinearGradient(px - TRAIL_PX, 0, px, 0);
        fade.addColorStop(0, 'rgba(230, 239, 233, 0)');
        fade.addColorStop(1, 'rgba(230, 239, 233, 0.22)');
        ctx.fillStyle = fade;
        ctx.fillRect(from, y, px - from, h);
      }
      ctx.strokeStyle = '#e6efe9';
      ctx.lineWidth = 1.5;
      this.line(ctx, px, y, px, y + h);
    }
    if (this.cursor && this.inside(this.cursor.x, this.cursor.y)) {
      ctx.strokeStyle = 'rgba(230, 239, 233, 0.6)';
      ctx.lineWidth = 1;
      ctx.setLineDash([3, 3]);
      this.line(ctx, this.cursor.x, y, this.cursor.x, y + h);
      this.line(ctx, x, this.cursor.y, x + w, this.cursor.y);
      ctx.setLineDash([]);
    }
  }

  private line(
    ctx: CanvasRenderingContext2D,
    x0: number,
    y0: number,
    x1: number,
    y1: number,
  ): void {
    ctx.beginPath();
    ctx.moveTo(x0, y0);
    ctx.lineTo(x1, y1);
    ctx.stroke();
  }
}
