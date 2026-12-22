/**
 * A small SVG line chart for the Benchmark tab: log or linear axes, thin
 * lines with point markers, a recessive grid, end-of-line labels when there
 * is room, and a hover crosshair whose tooltip lists every series at that x.
 * The page owns the legend (one set of toggles for both charts) and the
 * table view; the chart only draws the series it is given.
 */

import { linearTicks, logTicks } from './scale';

export interface Series {
  id: string;
  label: string;
  color: string;
  points: ReadonlyArray<readonly [number, number]>;
  /** Which x values the line runs through (default: all); the rest are lone markers. */
  joined?: (x: number) => boolean;
  /** Draw a marker at each point (default true; off for dense signal plots). */
  markers?: boolean;
}

export interface Axis {
  label: string;
  log: boolean;
  /** 'pow2' puts ticks on powers of two (FFT sizes); 'decimal' on 1-2-5 x 10^k. */
  ticks: 'pow2' | 'decimal';
  format(v: number): string;
  /** Fixed range instead of fitting the data. */
  domain?: readonly [number, number];
}

/** Dark-surface categorical colours, in fixed order (checked for colour-blind separation). */
export const SERIES_COLORS = ['#338ced', '#e76624', '#00a888', '#d28e05', '#e24d8b', '#0aac23'];

const SVG = 'http://www.w3.org/2000/svg';
const MARGIN = { top: 12, right: 16, bottom: 44, left: 66 };
const END_LABELS_MIN_WIDTH = 520;
const END_LABEL_SPACE = 118;

/** Map [d0, d1] onto [r0, r1], linearly or in log space. */
export function scaleOf(
  domain: readonly [number, number],
  range: readonly [number, number],
  log: boolean,
): (v: number) => number {
  const f = log ? Math.log : (v: number) => v;
  const [a, b] = [f(domain[0]), f(domain[1])];
  const k = b === a ? 0 : (range[1] - range[0]) / (b - a);
  return (v) => range[0] + (f(v) - a) * k;
}

/** Tick values inside [lo, hi]. */
export function axisTicks(lo: number, hi: number, axis: Pick<Axis, 'log' | 'ticks'>): number[] {
  if (!axis.log) return linearTicks(lo, hi, 5);
  if (axis.ticks === 'pow2') {
    const e0 = Math.ceil(Math.log2(lo) - 1e-9);
    const e1 = Math.floor(Math.log2(hi) + 1e-9);
    const stride = Math.max(1, Math.ceil((e1 - e0 + 1) / 7));
    const ticks: number[] = [];
    for (let e = e0; e <= e1; e += stride) ticks.push(2 ** e);
    return ticks;
  }
  const decades = Math.log10(hi / lo);
  if (decades <= 2) return logTicks(lo, hi);
  const stride = Math.max(1, Math.ceil(decades / 7));
  const ticks: number[] = [];
  for (let e = Math.ceil(Math.log10(lo) - 1e-9); 10 ** e <= hi * (1 + 1e-9); e += stride) {
    ticks.push(10 ** e);
  }
  return ticks;
}

/** Data extent on one axis, padded so markers at the ends are not clipped. */
export function extent(
  series: readonly Series[],
  index: 0 | 1,
  axis: Axis,
): [number, number] | null {
  let lo = Infinity;
  let hi = -Infinity;
  for (const s of series) {
    for (const p of s.points) {
      const v = p[index];
      if (axis.log && !(v > 0)) continue;
      lo = Math.min(lo, v);
      hi = Math.max(hi, v);
    }
  }
  if (!(hi >= lo)) return null;
  if (axis.domain) return [axis.domain[0], axis.domain[1]];
  if (axis.log) {
    if (axis.ticks === 'decimal')
      return [10 ** Math.floor(Math.log10(lo)), 10 ** Math.ceil(Math.log10(hi) + 1e-9)];
    const pad = lo === hi ? 2 : (hi / lo) ** 0.04;
    return [lo / pad, hi * pad];
  }
  const pad = (hi - lo) * 0.05 || 1;
  return [lo < 0 ? lo - pad : 0, hi + pad];
}

function el<K extends keyof SVGElementTagNameMap>(
  tag: K,
  attrs: Record<string, string | number>,
  parent: Element,
): SVGElementTagNameMap[K] {
  const node = document.createElementNS(SVG, tag);
  for (const [k, v] of Object.entries(attrs)) node.setAttribute(k, String(v));
  parent.append(node);
  return node;
}

export class LineChart {
  readonly element: HTMLElement;
  private readonly svg: SVGSVGElement;
  private readonly tooltip: HTMLDivElement;
  private series: Series[] = [];
  private width = 0;
  private height = 0;
  private xs: number[] = [];
  private sx: ((v: number) => number) | null = null;
  private sy: ((v: number) => number) | null = null;
  private crosshair: SVGLineElement | null = null;

  constructor(
    title: string,
    private readonly x: Axis,
    private readonly y: Axis,
  ) {
    this.element = document.createElement('figure');
    this.element.className = 'chart';
    const caption = document.createElement('figcaption');
    caption.textContent = title;
    this.svg = document.createElementNS(SVG, 'svg');
    this.svg.setAttribute('role', 'img');
    this.svg.setAttribute('aria-label', `${title}. The table below lists the same values.`);
    this.tooltip = document.createElement('div');
    this.tooltip.className = 'chart-tip';
    this.tooltip.hidden = true;
    const plot = document.createElement('div');
    plot.className = 'chart-plot';
    plot.append(this.svg, this.tooltip);
    this.element.append(caption, plot);
    new ResizeObserver(() => this.draw()).observe(plot);
    plot.addEventListener('pointermove', (e) => this.hover(e));
    plot.addEventListener('pointerdown', (e) => this.hover(e));
    plot.addEventListener('pointerleave', () => this.hover(null));
  }

  setSeries(series: Series[]): void {
    this.series = series.filter((s) => s.points.length > 0);
    this.draw();
  }

  private draw(): void {
    const box = this.svg.parentElement?.getBoundingClientRect();
    if (!box || box.width === 0) return;
    this.width = box.width;
    this.height = box.height;
    this.svg.setAttribute('viewBox', `0 0 ${this.width} ${this.height}`);
    this.svg.replaceChildren();
    this.crosshair = null;
    this.tooltip.hidden = true;
    const xr = extent(this.series, 0, this.x);
    const yr = extent(this.series, 1, this.y);
    if (!xr || !yr) {
      this.sx = this.sy = null;
      el(
        'text',
        { x: this.width / 2, y: this.height / 2, class: 'chart-empty', 'text-anchor': 'middle' },
        this.svg,
      ).textContent = 'No results yet';
      return;
    }
    const endLabels = this.width >= END_LABELS_MIN_WIDTH && this.series.length <= 4;
    const right = MARGIN.right + (endLabels ? END_LABEL_SPACE : 0);
    const x0 = MARGIN.left;
    const x1 = this.width - right;
    const y0 = this.height - MARGIN.bottom;
    const y1 = MARGIN.top;
    const sx = (this.sx = scaleOf(xr, [x0, x1], this.x.log));
    const sy = (this.sy = scaleOf(yr, [y0, y1], this.y.log));

    const grid = el('g', { class: 'chart-grid' }, this.svg);
    for (const t of axisTicks(xr[0], xr[1], this.x)) {
      el('line', { x1: sx(t), x2: sx(t), y1: y0, y2: y1 }, grid);
      el('text', { x: sx(t), y: y0 + 16, 'text-anchor': 'middle' }, grid).textContent =
        this.x.format(t);
    }
    for (const t of axisTicks(yr[0], yr[1], this.y)) {
      el('line', { x1: x0, x2: x1, y1: sy(t), y2: sy(t) }, grid);
      el('text', { x: x0 - 8, y: sy(t) + 4, 'text-anchor': 'end' }, grid).textContent =
        this.y.format(t);
    }
    el('line', { class: 'chart-axis', x1: x0, x2: x1, y1: y0, y2: y0 }, this.svg);
    el(
      'text',
      { class: 'chart-label', x: (x0 + x1) / 2, y: this.height - 6, 'text-anchor': 'middle' },
      this.svg,
    ).textContent = this.x.label;
    el(
      'text',
      {
        class: 'chart-label',
        transform: `translate(14 ${(y0 + y1) / 2}) rotate(-90)`,
        'text-anchor': 'middle',
      },
      this.svg,
    ).textContent = this.y.label;

    const marks = el('g', {}, this.svg);
    const ends: Array<{ y: number; label: string; x: number }> = [];
    for (const s of this.series) {
      const pts = [...s.points].sort((a, b) => a[0] - b[0]).filter(([, v]) => !this.y.log || v > 0);
      if (pts.length === 0) continue;
      const line = s.joined ? pts.filter(([px]) => s.joined?.(px)) : pts;
      el(
        'polyline',
        {
          points: line.map(([px, py]) => `${sx(px)},${sy(py)}`).join(' '),
          fill: 'none',
          stroke: s.color,
          'stroke-width': 2,
          'stroke-linejoin': 'round',
        },
        marks,
      );
      for (const [px, py] of s.markers === false ? [] : pts) {
        el(
          'circle',
          {
            cx: sx(px),
            cy: sy(py),
            r: 4,
            fill: s.color,
            class: 'chart-dot',
            'data-series': s.id,
            'data-x': px,
          },
          marks,
        );
      }
      const last = line[line.length - 1] ?? pts[pts.length - 1];
      if (last) ends.push({ x: sx(last[0]), y: sy(last[1]), label: s.label });
    }
    if (endLabels) {
      // Stack the labels top to bottom, at least 14 px apart.
      ends.sort((a, b) => a.y - b.y);
      let prev = -Infinity;
      for (const e of ends) {
        const ly = Math.max(e.y + 4, prev + 14);
        prev = ly;
        el('text', { class: 'chart-end', x: x1 + 10, y: ly }, this.svg).textContent = e.label;
      }
    }
    this.xs = [...new Set(this.series.flatMap((s) => s.points.map((p) => p[0])))].sort(
      (a, b) => a - b,
    );
  }

  private hover(e: PointerEvent | null): void {
    const { sx, sy } = this;
    if (!e || !sx || !sy || this.xs.length === 0) {
      this.tooltip.hidden = true;
      this.crosshair?.remove();
      this.crosshair = null;
      return;
    }
    const rect = this.svg.getBoundingClientRect();
    const px = e.clientX - rect.left;
    let best = this.xs[0] ?? 0;
    for (const v of this.xs) if (Math.abs(sx(v) - px) < Math.abs(sx(best) - px)) best = v;
    const cx = sx(best);
    this.crosshair ??= el('line', { class: 'chart-crosshair' }, this.svg);
    Object.entries({ x1: cx, x2: cx, y1: MARGIN.top, y2: this.height - MARGIN.bottom }).forEach(
      ([k, v]) => this.crosshair?.setAttribute(k, String(v)),
    );
    const rows = this.series
      .map((s) => ({ s, v: s.points.find((p) => p[0] === best)?.[1] }))
      .filter((r): r is { s: Series; v: number } => r.v !== undefined)
      .sort((a, b) => sy(a.v) - sy(b.v));
    this.tooltip.replaceChildren();
    const head = document.createElement('strong');
    head.textContent = `${this.x.label}: ${this.x.format(best)}`;
    this.tooltip.append(head);
    for (const { s, v } of rows) {
      const row = document.createElement('div');
      const swatch = document.createElement('span');
      swatch.className = 'swatch';
      swatch.style.background = s.color;
      row.append(swatch, `${s.label}: ${this.y.format(v)}`);
      this.tooltip.append(row);
    }
    this.tooltip.hidden = false;
    const tipW = this.tooltip.offsetWidth;
    this.tooltip.style.left = `${cx + 12 + tipW > this.width ? cx - 12 - tipW : cx + 12}px`;
    this.tooltip.style.top = `${MARGIN.top}px`;
  }
}

/** "64", "1k", "64k", "1M" for FFT sizes (k = 1024), plain digits otherwise. */
export function formatSize(n: number): string {
  if (n >= 2 ** 20 && n % 2 ** 20 === 0) return `${n / 2 ** 20}M`;
  if (n >= 1024 && n % 1024 === 0) return `${n / 1024}k`;
  return n.toLocaleString('en-US');
}

/** A duration in ms as "850 ns", "12 µs", "3.4 ms" or "1.2 s". */
export function formatMs(ms: number): string {
  const [v, unit] =
    ms >= 1000
      ? [ms / 1000, 's']
      : ms >= 1
        ? [ms, 'ms']
        : ms >= 1e-3
          ? [ms * 1e3, 'µs']
          : [ms * 1e6, 'ns'];
  return `${Number(v.toPrecision(v >= 100 ? 3 : 2))} ${unit}`;
}

/** "0.5", "12", "3.4k" MFLOPS. */
export function formatMflops(v: number): string {
  if (v >= 1000) return `${Number((v / 1000).toPrecision(2))}k`;
  return String(Number(v.toPrecision(2)));
}
