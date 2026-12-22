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
