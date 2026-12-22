/**
 * Shared motion rules. Every effect asks here before it moves anything:
 *  - the visitor's setting (On / Reduced / Off), saved in localStorage and
 *    defaulting to the system's prefers-reduced-motion;
 *  - holds: a running benchmark switches all motion off so it cannot skew the
 *    timings, and a running STFT suspends the canvas loops;
 *  - canvas loops run only while their element is on screen.
 */

export type MotionSetting = 'on' | 'reduced' | 'off';
export type Hold = 'benchmark' | 'stft';

export const SETTINGS: readonly MotionSetting[] = ['on', 'reduced', 'off'];
const KEY = 'fft-lab:motion';

export const EASE_OUT = 'cubic-bezier(0.16, 1, 0.3, 1)';
export const EASE_IN_OUT = 'cubic-bezier(0.65, 0, 0.35, 1)';
/** Goes about 10 % past the target, then settles. For sizes only: never for a plotted position. */
export const OVERSHOOT = 'cubic-bezier(0.34, 1.56, 0.64, 1)';

/** The parts of the browser the rules depend on, so tests can supply their own. */
export interface MotionEnv {
  systemReduced(): boolean;
  onSystemChange(listener: () => void): void;
  read(key: string): string | null;
  write(key: string, value: string): void;
}

export class MotionRules {
  private chosen: MotionSetting | null;
  private readonly holds = new Map<Hold, number>();
  private readonly listeners = new Set<() => void>();

  constructor(private readonly env: MotionEnv) {
    let saved: string | null = null;
    try {
      saved = env.read(KEY);
    } catch {
      // storage blocked: follow the system setting
    }
    this.chosen = SETTINGS.find((s) => s === saved) ?? null;
    env.onSystemChange(() => this.notify());
  }

  /** What the toggle shows. */
  get setting(): MotionSetting {
    return this.chosen ?? (this.env.systemReduced() ? 'reduced' : 'on');
  }

  /** What effects must obey right now. */
  get level(): MotionSetting {
    return this.holds.has('benchmark') ? 'off' : this.setting;
  }

  /** May canvas loops draw? */
  get loops(): boolean {
    return this.level === 'on' && !this.holds.has('stft');
  }

  held(reason: Hold): boolean {
    return this.holds.has(reason);
  }

  choose(setting: MotionSetting): void {
    this.chosen = setting;
    try {
      this.env.write(KEY, setting);
    } catch {
      // storage blocked: the choice lasts for this visit
    }
    this.notify();
  }

  /** Suspend motion until the returned function is called (more than once is harmless). */
  hold(reason: Hold): () => void {
    this.holds.set(reason, (this.holds.get(reason) ?? 0) + 1);
    this.notify();
    let released = false;
    return () => {
      if (released) return;
      released = true;
      const left = (this.holds.get(reason) ?? 1) - 1;
      if (left > 0) this.holds.set(reason, left);
      else this.holds.delete(reason);
      this.notify();
    };
  }

  subscribe(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  private notify(): void {
    for (const l of [...this.listeners]) l();
  }
}

/** Tell `onChange` whether `el` is on screen. */
export type Watch = (el: Element, onChange: (visible: boolean) => void) => void;

const watchElement: Watch = (el, onChange) => {
  new IntersectionObserver((entries) => {
    onChange(entries[entries.length - 1]?.isIntersecting ?? false);
  }).observe(el);
};

/**
 * A requestAnimationFrame loop that runs only while it is wanted, its element
 * is on screen and the rules allow loops. `draw` returns false when it has
 * nothing left to animate.
 */
export class Loop {
  private wanted = false;
  private visible = false;
  private frame: number | null = null;

  constructor(
    private readonly rules: MotionRules,
    el: Element,
    private readonly draw: (now: number) => boolean,
    watch: Watch = watchElement,
  ) {
    watch(el, (visible) => {
      this.visible = visible;
      this.sync();
    });
    rules.subscribe(() => this.sync());
  }

  get running(): boolean {
    return this.frame !== null;
  }

  start(): void {
    this.wanted = true;
    this.sync();
  }

  stop(): void {
    this.wanted = false;
    this.sync();
  }

  private sync(): void {
    const run = this.wanted && this.visible && this.rules.loops;
    if (run && this.frame === null) this.frame = requestAnimationFrame(this.step);
    if (!run && this.frame !== null) {
      cancelAnimationFrame(this.frame);
      this.frame = null;
    }
  }

  private readonly step = (now: number): void => {
    this.frame = null;
    if (!this.draw(now)) this.wanted = false;
    this.sync();
  };
}
