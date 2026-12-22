/**
 * Header effects, loaded after the page is up:
 *  - the title swaps its letters into bit-reversed order and back, the same
 *    reorder a radix-2 FFT starts with (applied twice, it undoes itself);
 *  - the mark is a butterfly at rest; while audio plays its dots gather into
 *    eight bars, one per frequency band, and shed sparks when a band jumps;
 *  - a grid across the strip bends with the same spectrum.
 */

import { bitReverse } from '../ui/butterfly';
import { animate, motion } from './browser';
import { bandLevels } from './levels';
import { EASE_IN_OUT, Loop } from './motion';

export interface Playback {
  samples: Float32Array;
  sampleRate: number;
  position: number;
}

function context(canvas: HTMLCanvasElement): CanvasRenderingContext2D | null {
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  canvas.width = Math.round(canvas.clientWidth * dpr);
  canvas.height = Math.round(canvas.clientHeight * dpr);
  const ctx = canvas.getContext('2d');
  ctx?.scale(dpr, dpr);
  return ctx;
}

/** Letter i visits slot bitreverse(i), then returns. The heading's text never changes. */
export function swapTitle(title: HTMLElement): void {
  const text = title.textContent;
  const bits = Math.ceil(Math.log2(text.length));
  if (motion.level !== 'on') return;
  const letters = [...text].map((c) => {
    const span = document.createElement('span');
    span.textContent = c;
    span.style.display = 'inline-block';
    return span;
  });
  title.setAttribute('aria-label', text); // split letters would be read one by one
  title.replaceChildren(...letters);
  // Where each letter sits when they are set in bit-reversed order, by their own widths.
  const box = letters.map((l) => l.getBoundingClientRect());
  const slots = letters.map((_, i) => bitReverse(i, bits));
  let x = box[0]?.left ?? 0;
  const left = slots.map((holds) => (x += box[holds]?.width ?? 0) - (box[holds]?.width ?? 0));
  const restore = (): void => {
    title.textContent = text;
    title.removeAttribute('aria-label');
  };
  const moves = letters.map((letter, i) => {
    const slot = slots[i] ?? i;
    if (slot >= letters.length) return null;
    const dx = (left[slot] ?? 0) - (box[i]?.left ?? 0);
    const lift = slot === i ? 0 : slot > i ? -7 : 7; // the pair passes above and below each other
    const at = (x: number, y: number): string => `translate(${x}px, ${y}px)`;
    return animate(
      letter,
      [
        { transform: at(0, 0), easing: EASE_IN_OUT },
        { transform: at(dx / 2, lift), offset: 0.18, easing: EASE_IN_OUT },
        { transform: at(dx, 0), offset: 0.36 },
        { transform: at(dx, 0), offset: 0.64, easing: EASE_IN_OUT },
        { transform: at(dx / 2, -lift), offset: 0.82, easing: EASE_IN_OUT },
        { transform: at(0, 0) },
      ],
      { duration: 1300, delay: 60 * Math.min(i, slot) },
    );
  });
  void Promise.allSettled(moves.map((m) => m?.finished)).then(restore);
}

const BARS = 8;
const PER_BAR = 7;
const GRID_BANDS = 32;
const SPLIT = GRID_BANDS / BARS;
const SPARKS = 24;
const ACCENT = '#5ad38f'; // --accent and --border-strong: canvas paint can't read CSS
const LINE = '#335040';

interface Spark {
  x: number;
  y: number;
  vy: number;
  life: number;
}

/** Start the mark and grid. Returns a function to call whenever playback starts. */
export function startHeader(
  mark: HTMLCanvasElement,
  grid: HTMLCanvasElement,
  playback: () => Playback | null,
): () => void {
  const bars = new Float32Array(BARS);
  const bands = new Float32Array(GRID_BANDS);
  const shownBars = new Float32Array(BARS);
  const shownBands = new Float32Array(GRID_BANDS);
  let markCtx = context(mark);
  let gridCtx = context(grid);

  const count = BARS * PER_BAR;
  let W = mark.clientWidth;
  let H = mark.clientHeight;
  // At rest the dots lie along a butterfly's four wires: two straight, two crossing.
  const restX = (i: number): number => 5 + ((i % (count / 4)) / (count / 4 - 1)) * (W - 10);
  const restY = (i: number): number => {
    const wire = Math.floor(i / (count / 4));
    const f = (i % (count / 4)) / (count / 4 - 1);
    const [a, b] = [H * 0.2, H * 0.8];
    return a + (b - a) * ([0, 1, f, 1 - f][wire] ?? 0);
  };
  const x = Float32Array.from({ length: count }, (_, i) => restX(i));
  const y = Float32Array.from({ length: count }, (_, i) => restY(i));
  let sparks: Spark[] = [];

  function drawMark(): void {
    const ctx = markCtx;
    if (!ctx) return;
    ctx.clearRect(0, 0, W, H);
    ctx.fillStyle = ACCENT;
    for (let i = 0; i < count; i++) ctx.fillRect((x[i] ?? 0) - 0.9, (y[i] ?? 0) - 0.9, 1.8, 1.8);
    for (const s of sparks) {
      ctx.globalAlpha = s.life;
      ctx.fillRect(s.x - 0.7, s.y - 0.7, 1.4, 1.4);
    }
    ctx.globalAlpha = 1;
  }

  function drawGrid(): void {
    const ctx = gridCtx;
    if (!ctx) return;
    const [w, h] = [grid.clientWidth, grid.clientHeight];
    ctx.clearRect(0, 0, w, h);
    const loudest = Math.max(...shownBands);
    if (loudest < 0.02) return;
    ctx.globalAlpha = Math.min(0.4, loudest);
    ctx.strokeStyle = LINE;
    ctx.lineWidth = 1;
    const cols = GRID_BANDS * 2;
    const rows = 5;
    // Frequency runs left to right; each line rises by the level of the band under it.
    const lift = (c: number): number => {
      const f = Math.min(GRID_BANDS - 1, Math.max(0, c / 2 - 0.5));
      const k = Math.floor(f);
      const [a, b] = [shownBands[k] ?? 0, shownBands[k + 1] ?? shownBands[k] ?? 0];
      return a + (b - a) * (f - k);
    };
    const py = (r: number, c: number): number => (h * (r + 0.5)) / rows - lift(c) * h * 0.28;
    ctx.beginPath();
    for (let r = 0; r <= rows; r++) {
      ctx.moveTo(0, py(r, 0));
      for (let c = 1; c <= cols; c++) ctx.lineTo((w * c) / cols, py(r, c));
    }
    for (let c = 0; c <= cols; c += 2) {
      ctx.moveTo((w * c) / cols, py(0, c));
      ctx.lineTo((w * c) / cols, py(rows, c));
    }
    ctx.stroke();
    ctx.globalAlpha = 1;
  }

  let last = 0;
  function frame(now: number): boolean {
    const dt = Math.min(50, now - last || 16);
    last = now;
    const live = playback();
    if (live) bandLevels(live.samples, live.sampleRate, live.position, bands);
    else bands.fill(0);
    for (let b = 0; b < BARS; b++)
      bars[b] = Math.max(...bands.subarray(b * SPLIT, (b + 1) * SPLIT));
    const follow = 1 - Math.exp(-dt / 70);
    for (let b = 0; b < GRID_BANDS; b++)
      shownBands[b] = (shownBands[b] ?? 0) + ((bands[b] ?? 0) - (shownBands[b] ?? 0)) * follow;
    let moving = 0;
    for (let b = 0; b < BARS; b++) {
      const jump = (bars[b] ?? 0) - (shownBars[b] ?? 0);
      shownBars[b] = (shownBars[b] ?? 0) + jump * follow;
      const cx = 5 + ((W - 10) * b) / (BARS - 1);
      const top = H - 4 - (shownBars[b] ?? 0) * (H - 14);
      if (jump > 0.12 && sparks.length < SPARKS)
        sparks.push({ x: cx + (Math.random() - 0.5) * 4, y: top, vy: -0.02, life: 1 });
      for (let j = 0; j < PER_BAR; j++) {
        const i = b * PER_BAR + j;
        const tx = live ? cx : restX(i);
        const ty = live ? H - 4 - ((H - 4 - top) * j) / (PER_BAR - 1) : restY(i);
        const [ex, ey] = [tx - (x[i] ?? 0), ty - (y[i] ?? 0)];
        x[i] = (x[i] ?? 0) + ex * follow;
        y[i] = (y[i] ?? 0) + ey * follow;
        moving = Math.max(moving, Math.abs(ex), Math.abs(ey));
      }
    }
    sparks = sparks.filter((s) => {
      s.y += s.vy * dt;
      s.life -= dt / 500;
      return s.life > 0;
    });
    drawMark();
    drawGrid();
    return live !== null || moving > 0.1 || sparks.length > 0;
  }

  function rest(): void {
    for (let i = 0; i < count; i++) [x[i], y[i]] = [restX(i), restY(i)];
    sparks = [];
    shownBars.fill(0);
    shownBands.fill(0);
    drawMark();
    drawGrid();
  }

  const loop = new Loop(motion, mark, frame);
  motion.subscribe(() => {
    // Leaving full motion mid-song: show the resting mark, not a frozen frame.
    if (motion.level !== 'on') rest();
  });
  new ResizeObserver(() => {
    markCtx = context(mark);
    gridCtx = context(grid);
    [W, H] = [mark.clientWidth, mark.clientHeight];
    if (loop.running) return; // the next frame draws at the new size
    rest();
  }).observe(grid); // also reports once at the start, which draws the resting mark
  return () => loop.start();
}
