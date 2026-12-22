/**
 * Text effects. The real text is in the element from the start and keeps its
 * size and its place in the accessibility tree; only a hidden-from-AT copy on
 * top of it is animated.
 */

import { motion } from './browser';

function play(
  el: HTMLElement,
  duration: number,
  render: (text: string, p: number) => string,
): void {
  if (motion.level !== 'on') return;
  const text = el.textContent;
  const cover = document.createElement('span');
  cover.className = 'text-cover';
  cover.setAttribute('aria-hidden', 'true');
  cover.textContent = render(text, 0);
  el.classList.add('covered');
  el.append(cover);
  const start = performance.now();
  const step = (now: number): void => {
    const p = (now - start) / duration;
    // The page may have set new text meanwhile, which removes the cover.
    if (p < 1 && cover.isConnected && motion.level === 'on') {
      cover.textContent = render(text, Math.max(0, p));
      requestAnimationFrame(step);
      return;
    }
    cover.remove();
    if (!el.querySelector('.text-cover')) el.classList.remove('covered');
  };
  requestAnimationFrame(step);
}

export function typeText(el: HTMLElement): void {
  play(el, Math.min(700, 12 * el.textContent.length), (text, p) =>
    text.slice(0, Math.ceil(p * text.length)),
  );
}

const GLYPHS = '01+-×πωΣ√∿';

/** Letters settle left to right out of random maths glyphs. */
export function scrambleText(el: HTMLElement): void {
  play(el, 400, (text, p) =>
    [...text]
      .map((c, i) =>
        c === ' ' || i < p * text.length
          ? c
          : (GLYPHS[Math.floor(Math.random() * GLYPHS.length)] ?? c),
      )
      .join(''),
  );
}

/** Every "1.23×" in the line counts up to its value. */
export function countUp(el: HTMLElement): void {
  play(el, 700, (text, p) =>
    text.replace(
      /(\d+\.\d+)×/g,
      (_, n: string) => `${(Number(n) * (1 - (1 - p) ** 3)).toFixed(2)}×`,
    ),
  );
}
