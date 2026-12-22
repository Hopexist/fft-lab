/** Moving between tabs: the active-tab marker and one page transition per pair of tabs. */

import { animate, motion } from './browser';
import { EASE_OUT } from './motion';

/** The marker stretches from the old tab to the new one, then lets go of the old. */
export function morphMarker(tabs: HTMLElement, from: HTMLElement, to: HTMLElement): void {
  if (motion.level !== 'on' || from === to) return;
  const marker = document.createElement('span');
  marker.className = 'tab-marker';
  marker.setAttribute('aria-hidden', 'true');
  const width = tabs.clientWidth;
  // Each edge as a distance from the marker's own box, which fills the tab strip.
  const clip = (a: HTMLElement, b: HTMLElement): string =>
    `inset(3px ${width - b.offsetLeft - b.offsetWidth}px 3px ${a.offsetLeft}px round 6px)`;
  const [first, second] = from.offsetLeft < to.offsetLeft ? [from, to] : [to, from];
  tabs.prepend(marker);
  tabs.classList.add('morphing');
  const done = (): void => {
    marker.remove();
    if (!tabs.querySelector('.tab-marker')) tabs.classList.remove('morphing');
  };
  const run = animate(
    marker,
    { clipPath: [clip(from, from), clip(first, second), clip(to, to)] },
    { duration: 320, easing: EASE_OUT },
  );
  if (run) run.finished.then(done, done);
  else done();
}

/** A page-coloured cover over the tab area with a hole that opens; clicks pass through it. */
function openCurtain(page: HTMLElement, hole: (w: number, h: number) => [string, string]): void {
  const top = Math.max(0, page.getBoundingClientRect().top);
  const [w, h] = [window.innerWidth, window.innerHeight - top];
  const curtain = document.createElement('div');
  curtain.className = 'curtain';
  curtain.style.top = `${top}px`;
  document.body.append(curtain);
  const cut = (inner: string): string => `path(evenodd, "M0 0H${w}V${h}H0Z ${inner}")`;
  const run = animate(curtain, { clipPath: hole(w, h).map(cut) }, TIMING);
  const done = (): void => curtain.remove();
  if (run) run.finished.then(done, done);
  else done();
}

const TIMING = { duration: 320, easing: EASE_OUT };
const slit = (x0: number, x1: number, h: number): string => `M${x0} 0H${x1}V${h}H${x0}Z`;
const disc = (x: number, r: number): string =>
  `M${x - r} 0a${r} ${r} 0 1 0 ${2 * r} 0a${r} ${r} 0 1 0 ${-2 * r} 0Z`;

/**
 * Bring in the tab just shown, one way per pair of tabs. Nothing here clips the page or
 * uses a View Transition: during either, the browser sends the page no clicks.
 */
export function enterPage(from: string, to: string, link: HTMLElement, page: HTMLElement): void {
  if (!motion.loops) return; // no page-sized animation while an STFT is computing
  const pair = new Set([from, to]);
  if (!pair.has('explainer')) {
    openCurtain(page, (w, h) => [slit(w / 2, w / 2, h), slit(0, w, h)]); // a rift from the middle
    return;
  }
  if (!pair.has('spectrogram')) {
    const tab = link.getBoundingClientRect();
    const x = tab.left + tab.width / 2;
    openCurtain(page, (w, h) => [disc(x, 1), disc(x, Math.hypot(w, h))]); // a mask from the tab
    return;
  }
  // Zoom in to the Explainer, back out to the Spectrogram. A transform would unpin the
  // phone layout's fixed play bar, so there the page only fades.
  const bar = page.querySelector('.transport');
  const pinned = bar !== null && getComputedStyle(bar).position === 'fixed';
  page.style.transformOrigin = '50% 45vh';
  const scale = `scale(${to === 'explainer' ? 0.92 : 1.08})`;
  animate(page, { opacity: [0, 1], ...(pinned ? {} : { transform: [scale, 'none'] }) }, TIMING);
}
