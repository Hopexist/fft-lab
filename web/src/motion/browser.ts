/** The page's one MotionRules, wired to the browser and to <html data-motion> for CSS. */

import { MotionRules, SETTINGS } from './motion';

const query = window.matchMedia('(prefers-reduced-motion: reduce)');

export const motion = new MotionRules({
  systemReduced: () => query.matches,
  onSystemChange: (listener) => query.addEventListener('change', listener),
  read: (key) => localStorage.getItem(key),
  write: (key, value) => localStorage.setItem(key, value),
});

function apply(): void {
  const { level } = motion;
  document.documentElement.dataset.motion = level;
  // CSS stops its own animations; ones started from script have to be ended here.
  if (level !== 'on') for (const a of document.getAnimations()) a.cancel();
}
motion.subscribe(apply);
apply();

/** Run a Web Animation at full motion; null (nothing moves) at any other level. */
export function animate(
  el: Element,
  frames: Keyframe[] | PropertyIndexedKeyframes,
  options: KeyframeAnimationOptions,
): Animation | null {
  return motion.level === 'on' ? el.animate(frames, options) : null;
}

/**
 * Call `onFrame` with progress from 0 to 1 over `ms`, always ending on exactly 1. At any
 * level but On, or when motion stops midway, it goes straight to 1. Returns a cancel.
 */
export function tween(ms: number, onFrame: (p: number) => void): () => void {
  if (motion.level !== 'on') {
    onFrame(1);
    return () => undefined;
  }
  const start = performance.now();
  let id = requestAnimationFrame(function step(now) {
    const t = motion.level === 'on' ? Math.min(1, Math.max(0, now - start) / ms) : 1;
    onFrame(1 - (1 - t) ** 3);
    if (t < 1) id = requestAnimationFrame(step);
  });
  return () => cancelAnimationFrame(id);
}

export function bindToggle(select: HTMLSelectElement): void {
  const show = (): void => {
    select.value = motion.setting;
  };
  select.addEventListener('change', () => {
    const setting = SETTINGS.find((s) => s === select.value);
    if (setting) motion.choose(setting);
  });
  motion.subscribe(show);
  show();
}
