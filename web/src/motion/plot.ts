/** Spectrogram tab effects, loaded after the page is up. */

import { animate, motion } from './browser';

export { typeText } from './text';

const CELL = 11;
const REVEAL_MS = 480;
/** Width of the band in which dots are still growing, as a share of the plot. */
const FRONT = 0.3;

/**
 * Reveal a new spectrogram through a dot matrix that opens from left to right, in time
 * order. It only uncovers: the finished image is already on `image` and is never touched.
 */
export function revealDots(image: HTMLCanvasElement, background: string): void {
  image.parentElement?.querySelector('.dots')?.remove();
  if (!motion.loops) return;
  const cover = document.createElement('canvas');
  const ctx = cover.getContext('2d');
  if (!ctx) return;
  cover.className = 'dots';
  cover.setAttribute('aria-hidden', 'true');
  const [w, h] = [image.clientWidth, image.clientHeight];
  cover.width = w; // one canvas pixel per CSS pixel is enough for a passing cover
  cover.height = h;
  for (const p of ['left', 'top', 'width', 'height'] as const) cover.style[p] = image.style[p];
  ctx.fillStyle = background;
  ctx.fillRect(0, 0, w, h);
  ctx.globalCompositeOperation = 'destination-out';
  image.after(cover); // under the axes and playhead

  const { width, height } = image;
  const start = performance.now();
  const step = (now: number): void => {
    const p = (now - start) / REVEAL_MS;
    const resized = image.width !== width || image.height !== height;
    if (p >= 1 || resized || !motion.loops || !cover.isConnected) {
      cover.remove();
      return;
    }
    const front = p * (1 + FRONT) * w;
    const done = Math.floor((front - FRONT * w) / CELL) * CELL;
    if (done > 0) ctx.clearRect(0, 0, done, h);
    ctx.beginPath();
    for (let x = Math.max(0, done); x < front; x += CELL) {
      // A dot covers its cell's corners once its radius reaches 0.71 of the cell.
      const r = Math.min(1, (front - x) / (FRONT * w)) * CELL * 0.71;
      for (let y = 0; y < h; y += CELL) {
        ctx.moveTo(x + CELL / 2 + r, y + CELL / 2);
        ctx.arc(x + CELL / 2, y + CELL / 2, r, 0, 2 * Math.PI);
      }
    }
    ctx.fill();
    requestAnimationFrame(step);
  };
  requestAnimationFrame(step);
}

/** One short glitch on the line that reports the error. */
export function glitch(line: HTMLElement): void {
  const cut = (x: number, a: string, b: string): Keyframe => ({
    transform: `translateX(${x}px)`,
    textShadow: `${-x}px 0 ${a}, ${x}px 0 ${b}`,
    easing: 'steps(1)',
  });
  const [red, blue] = ['#e24d8b', '#338ced'];
  animate(line, [cut(3, red, blue), cut(-4, blue, red), cut(2, red, blue), cut(0, red, blue)], {
    duration: 200,
  });
}

/** A damped knock: this panel can't take what it was given. */
export function shake(panel: HTMLElement): void {
  animate(
    panel,
    { transform: [0, -6, 5, -3, 2, 0].map((x) => `translateX(${x}px)`) },
    { duration: 280, easing: 'ease-out' },
  );
}
