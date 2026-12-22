import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Loop, MotionRules, type MotionEnv } from '../src/motion/motion';

function fakeEnv(reduced = false, saved: string | null = null) {
  let change: () => void = () => undefined;
  const env = {
    reduced,
    saved,
    systemReduced: () => env.reduced,
    onSystemChange: (l: () => void) => {
      change = l;
    },
    read: () => env.saved,
    write: (_key: string, value: string) => {
      env.saved = value;
    },
    setSystem(value: boolean) {
      env.reduced = value;
      change();
    },
  };
  return env satisfies MotionEnv;
}

describe('motion setting', () => {
  it('follows the system until the visitor chooses', () => {
    const env = fakeEnv(true);
    const rules = new MotionRules(env);
    expect(rules.setting).toBe('reduced');
    env.setSystem(false);
    expect(rules.setting).toBe('on');
    rules.choose('off');
    env.setSystem(true);
    expect(rules.setting).toBe('off');
  });

  it('saves the choice and restores it over the system setting', () => {
    const env = fakeEnv(true);
    new MotionRules(env).choose('on');
    expect(new MotionRules(env).setting).toBe('on');
  });

  it('ignores a damaged saved value', () => {
    expect(new MotionRules(fakeEnv(true, 'party')).setting).toBe('reduced');
  });

  it('still works when storage throws', () => {
    const blocked = () => {
      throw new Error('blocked');
    };
    const rules = new MotionRules({ ...fakeEnv(), read: blocked, write: blocked });
    expect(rules.setting).toBe('on');
    rules.choose('reduced');
    expect(rules.setting).toBe('reduced');
  });

  it('reports a system change to subscribers', () => {
    const env = fakeEnv();
    const rules = new MotionRules(env);
    const seen = vi.fn();
    const stop = rules.subscribe(seen);
    env.setSystem(true);
    stop();
    env.setSystem(false);
    expect(seen).toHaveBeenCalledTimes(1);
  });
});

describe('holds', () => {
  it('a benchmark turns all motion off, leaves the setting alone, then restores it', () => {
    const rules = new MotionRules(fakeEnv());
    const release = rules.hold('benchmark');
    expect([rules.level, rules.loops, rules.setting]).toEqual(['off', false, 'on']);
    release();
    expect([rules.level, rules.loops]).toEqual(['on', true]);
  });

  it('choosing On during a benchmark does not restart motion', () => {
    const rules = new MotionRules(fakeEnv(true));
    rules.hold('benchmark');
    rules.choose('on');
    expect(rules.level).toBe('off');
  });

  it('overlapping holds end with the last one, and releasing twice counts once', () => {
    const rules = new MotionRules(fakeEnv());
    const a = rules.hold('benchmark');
    const b = rules.hold('benchmark');
    a();
    a();
    expect(rules.held('benchmark')).toBe(true);
    b();
    expect(rules.held('benchmark')).toBe(false);
  });

  it('an STFT suspends loops only', () => {
    const rules = new MotionRules(fakeEnv());
    rules.hold('stft');
    expect([rules.level, rules.loops]).toEqual(['on', false]);
  });
});

describe('Loop', () => {
  let queued: Map<number, FrameRequestCallback>;
  const flush = (): void => {
    const run = [...queued.values()];
    queued.clear();
    for (const f of run) f(0);
  };
  beforeEach(() => {
    queued = new Map();
    let id = 0;
    vi.stubGlobal('requestAnimationFrame', (f: FrameRequestCallback) => {
      queued.set(++id, f);
      return id;
    });
    vi.stubGlobal('cancelAnimationFrame', (i: number) => queued.delete(i));
  });
  afterEach(() => vi.unstubAllGlobals());

  function setup(draw: () => boolean = () => true) {
    const rules = new MotionRules(fakeEnv());
    const show: { set(visible: boolean): void } = { set: () => undefined };
    const spy = vi.fn(draw);
    const loop = new Loop(rules, {} as Element, spy, (_el, onChange) => {
      show.set = onChange;
    });
    return { rules, show, spy, loop };
  }

  it('runs only while on screen', () => {
    const { show, spy, loop } = setup();
    loop.start();
    expect(loop.running).toBe(false);
    show.set(true);
    flush();
    expect(spy).toHaveBeenCalledTimes(1);
    show.set(false);
    expect(queued.size).toBe(0);
  });

  it('has no queued frame during a benchmark and resumes after it', () => {
    const { rules, show, spy, loop } = setup();
    show.set(true);
    loop.start();
    const release = rules.hold('benchmark');
    expect(queued.size).toBe(0);
    release();
    flush();
    expect(spy).toHaveBeenCalledTimes(1);
  });

  it('does not run at Reduced or Off', () => {
    const { rules, show, loop } = setup();
    show.set(true);
    loop.start();
    for (const s of ['reduced', 'off'] as const) {
      rules.choose(s);
      expect(loop.running).toBe(false);
    }
  });

  it('ends itself when draw has nothing left to do', () => {
    const { show, loop } = setup(() => false);
    show.set(true);
    loop.start();
    flush();
    expect(loop.running).toBe(false);
  });
});
