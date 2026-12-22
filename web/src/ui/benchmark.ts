/**
 * Benchmark tab, loaded on first visit. Two panels:
 *  - Live: my TypeScript FFT against fft.js and KissFFT (WebAssembly), timed
 *    in a worker on the visitor's machine. The libraries load only in that
 *    worker, never on this page.
 *  - Native: the Python benchmarks (python/benchmarks) from bench-results.json,
 *    with the machine they ran on.
 * Each panel has one legend that toggles its series in both charts, and a
 * table with the same numbers.
 */

import type { BenchRequest, BenchResponse, ImplInfo } from '../bench/bench.worker';
import { speedups, withinRunSpread } from '../bench/stats';
import { motion } from '../motion/browser';
import { burst, drawLines, popRows } from '../motion/chart';
import { shake } from '../motion/plot';
import { countUp, scrambleText } from '../motion/text';
import {
  formatMflops,
  formatMs,
  formatSize,
  LineChart,
  SERIES_COLORS,
  type Axis,
  type Series,
} from './chart';

const SIZE_AXIS: Axis = { label: 'FFT size N', log: true, ticks: 'pow2', format: formatSize };
const TIME_AXIS: Axis = {
  label: 'time per transform',
  log: true,
  ticks: 'decimal',
  format: formatMs,
};
const MFLOPS_AXIS: Axis = { label: 'MFLOPS', log: true, ticks: 'decimal', format: formatMflops };

const LIVE_SIZES = [
  { n: 64, checked: true },
  { n: 256, checked: true },
  { n: 1024, checked: true },
  { n: 4096, checked: true },
  { n: 16384, checked: true },
  { n: 65536, checked: true },
  { n: 1000, checked: false, note: 'mixed radix' },
  { n: 1500, checked: false, note: 'mixed radix' },
  { n: 1009, checked: false, note: 'prime' },
  { n: 10007, checked: false, note: 'prime' },
];

/** Colour by library, never by rank, so toggling a series never repaints the others. */
const LIVE_COLORS: Record<string, string> = {
  fftlab: SERIES_COLORS[0] ?? '',
  fftjs: SERIES_COLORS[1] ?? '',
  kissfft: SERIES_COLORS[2] ?? '',
};

const NATIVE_IMPLS: Record<string, { label: string; color: string }> = {
  fftlab: { label: 'fftlab (mine)', color: SERIES_COLORS[0] ?? '' },
  numpy: { label: 'numpy.fft', color: SERIES_COLORS[1] ?? '' },
  scipy: { label: 'scipy.fft', color: SERIES_COLORS[2] ?? '' },
  fftw: { label: 'FFTW (pyfftw)', color: SERIES_COLORS[3] ?? '' },
  'fftlab-radix2': { label: 'fftlab radix-2', color: SERIES_COLORS[4] ?? '' },
  'python-loops': { label: 'pure-Python loops', color: SERIES_COLORS[5] ?? '' },
};

const FAMILIES: Record<string, string> = {
  pow2: 'Powers of 2',
  pow3: 'Powers of 3',
  pow5: 'Powers of 5',
  composite: 'Composite',
  prime: 'Primes',
  '2x_prime': '2 × prime',
};

const pct = (x: number): string => `${(100 * x).toFixed(1)}%`;

function h<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  props: Partial<HTMLElementTagNameMap[K]> = {},
  ...children: Array<Node | string>
): HTMLElementTagNameMap[K] {
  const node = Object.assign(document.createElement(tag), props);
  node.append(...children);
  return node;
}

function radios(
  name: string,
  legend: string,
  options: Array<[string, string]>,
  onChange: () => void,
): HTMLFieldSetElement {
  const set = h('fieldset', {}, h('legend', { textContent: legend }));
  options.forEach(([value, text], i) => {
    const input = h('input', { type: 'radio', name, value, checked: i === 0 });
    input.addEventListener('change', onChange);
    set.append(h('label', { className: 'inline' }, input, ` ${text}`));
  });
  return set;
}

function checked(root: HTMLElement, name: string): string {
  return root.querySelector<HTMLInputElement>(`input[name="${name}"]:checked`)?.value ?? '';
}

/** Legend toggles shared by a panel's two charts; series stay visible unless switched off. */
class Legend {
  readonly element = h('div', { className: 'legend', role: 'group' });
  private readonly off = new Set<string>();
  private key = '';

  constructor(
    label: string,
    private readonly onChange: () => void,
  ) {
    this.element.setAttribute('aria-label', label);
  }

  set(entries: Array<{ id: string; label: string; color: string }>): void {
    const key = entries.map((e) => `${e.id}|${e.label}`).join(',');
    if (key === this.key) return; // unchanged: keep the buttons (and keyboard focus)
    this.key = key;
    this.element.replaceChildren();
    for (const e of entries) {
      const button = h('button', { type: 'button', className: 'legend-item' });
      const swatch = h('span', { className: 'swatch' });
      swatch.style.background = e.color;
      button.append(swatch, e.label);
      button.setAttribute('aria-pressed', String(!this.off.has(e.id)));
      button.addEventListener('click', () => {
        if (this.off.has(e.id)) this.off.delete(e.id);
        else this.off.add(e.id);
        button.setAttribute('aria-pressed', String(!this.off.has(e.id)));
        this.onChange();
      });
      this.element.append(button);
    }
  }

  visible(id: string): boolean {
    return !this.off.has(id);
  }
}

function table(headers: string[], rows: string[][]): HTMLTableElement {
  const t = h('table', { className: 'data' });
  t.append(
    h('thead', {}, h('tr', {}, ...headers.map((x) => h('th', { scope: 'col', textContent: x })))),
  );
  t.append(
    h('tbody', {}, ...rows.map((r) => h('tr', {}, ...r.map((x) => h('td', { textContent: x }))))),
  );
  return t;
}

function chartPair(): { time: LineChart; mflops: LineChart; element: HTMLElement } {
  const time = new LineChart('Time per transform (lower is faster)', SIZE_AXIS, TIME_AXIS);
  const mflops = new LineChart('Throughput in MFLOPS (higher is faster)', SIZE_AXIS, MFLOPS_AXIS);
  return { time, mflops, element: h('div', { className: 'charts' }, time.element, mflops.element) };
}

// --- live benchmark ------------------------------------------------------------------

interface LiveResult {
  impl: string;
  n: number;
  msPerCall: number;
  mflops: number;
  runs: number;
  error: number;
  ok: boolean;
}

function livePanel(): HTMLElement {
  const panel = h('section', { className: 'panel bench' });
  const heading = h('h2', { id: 'live-heading', textContent: 'Live benchmark in this browser' });
  panel.setAttribute('aria-labelledby', heading.id);
  const intro = h('p', {
    className: 'hint',
    textContent:
      'Times my TypeScript FFT against fft.js and KissFFT (the C library compiled to WebAssembly) on your device. ' +
      'Each library is checked against my output before it is timed. Nothing leaves your browser.',
  });

  const sizes = h('fieldset', {}, h('legend', { textContent: 'Sizes' }));
  for (const s of LIVE_SIZES) {
    const input = h('input', {
      type: 'checkbox',
      name: 'live-size',
      value: String(s.n),
      checked: s.checked,
    });
    const text = ` ${s.n.toLocaleString('en-US')}${s.note ? ` (${s.note})` : ''}`;
    sizes.append(h('label', { className: 'inline' }, input, text));
  }
  const kindSet = radios(
    'live-kind',
    'Transform',
    [
      ['complex', 'complex'],
      ['real', 'real input'],
    ],
    () => {},
  );
  const runButton = h('button', {
    type: 'button',
    className: 'primary',
    textContent: 'Run benchmark',
  });
  const stopButton = h('button', { type: 'button', textContent: 'Stop', disabled: true });
  const status = h('p', {
    className: 'status-line',
    textContent: 'Pick sizes and press Run. A full run takes about a minute.',
  });
  status.setAttribute('aria-live', 'polite');
  const note = h('p', { className: 'hint' });
  const paused = h('p', {
    className: 'hint',
    textContent: 'Motion paused for accurate timing.',
    hidden: true,
  });
  let resumeMotion = (): void => {};

  const headline = h('p', { className: 'headline', hidden: true });
  headline.setAttribute('aria-live', 'polite');

  const pair = chartPair();
  const legend = new Legend('Libraries', () => redraw());
  const tableBox = h(
    'details',
    { className: 'table-view' },
    h('summary', { textContent: 'Table' }),
  );

  let worker: Worker | null = null;
  let impls: ImplInfo[] = [];
  let results: LiveResult[] = [];
  let skipped: string[] = [];

  const labelOf = (id: string): string => {
    const info = impls.find((i) => i.id === id);
    return info ? `${info.label} · ${info.precision}` : id;
  };
  const colorOf = (id: string): string => LIVE_COLORS[id.split('-')[0] ?? ''] ?? '';

  function redraw(): void {
    const series = (y: (r: LiveResult) => number): Series[] =>
      impls
        .filter((i) => legend.visible(i.id))
        .map((i) => ({
          id: i.id,
          label: labelOf(i.id),
          color: colorOf(i.id),
          points: results.filter((r) => r.impl === i.id && r.ok).map((r) => [r.n, y(r)] as const),
          // A line from a prime to the next power of 2 would suggest a trend; plot other sizes as lone markers.
          joined: (n: number) => (n & (n - 1)) === 0,
        }));
    // Empty live charts only push the recorded native results below the fold; show them once a run starts.
    const empty = results.length === 0;
    legend.element.hidden = empty;
    pair.element.hidden = empty;
    tableBox.hidden = empty;
    pair.time.setSeries(series((r) => r.msPerCall));
    pair.mflops.setSeries(series((r) => r.mflops));
    const rows = [...results]
      .sort((a, b) => a.n - b.n)
      .map((r) => [
        r.n.toLocaleString('en-US'),
        labelOf(r.impl),
        formatMs(r.msPerCall),
        formatMflops(r.mflops),
        String(r.runs),
        r.impl.startsWith('fftlab')
          ? 'reference'
          : r.error === 0
            ? '0 (identical)'
            : `${r.error.toExponential(1)}${r.ok ? '' : ' ✗ (too large, not plotted)'}`,
      ]);
    tableBox.replaceChildren(
      tableBox.firstElementChild ?? '',
      table(['N', 'Library · precision', 'Time', 'MFLOPS', 'Runs', 'Error vs mine'], rows),
    );
    if (skipped.length)
      tableBox.append(
        h('p', { className: 'hint', textContent: `Not run: ${skipped.join('; ')}.` }),
      );
  }

  /** After a finished run: my speed against each library, then the results' entrance. */
  function present(): void {
    const mine = impls.find((i) => i.id.startsWith('fftlab'));
    if (!mine) return;
    const against = speedups(results, mine.id);
    if (against.length) {
      const list = against.map((s) => {
        const info = impls.find((i) => i.id === s.impl);
        const name = info?.label.replace(/\)$/, ',') ?? s.impl; // "KissFFT (WASM)" takes the rest inside
        const sizes = `${s.sizes} size${s.sizes === 1 ? '' : 's'}`;
        return `${s.median.toFixed(2)}× the speed of ${name}${name.endsWith(',') ? ' ' : ' ('}${info?.precision}, ${sizes})`;
      });
      const best = against.reduce((a, b) => (b.best.ratio > a.best.ratio ? b : a));
      const won = best.best.ratio > 1;
      const rival = impls.find((i) => i.id === best.impl)?.label;
      headline.textContent =
        `My FFT (${mine.precision}) ran at a median ${list.join(' and ')}. ` +
        (won
          ? `Its largest win was ${best.best.ratio.toFixed(2)}× the speed of ${rival}, at N = ${best.best.n.toLocaleString('en-US')}.`
          : 'No library was slower at any size in this run.');
      headline.hidden = false;
      countUp(headline);
      if (won) burst(pair.time.element, mine.id, best.best.n);
    }
    drawLines(pair.time.element);
    drawLines(pair.mflops.element);
    popRows(tableBox);
  }

  function finish(message: string): void {
    worker?.terminate();
    worker = null;
    runButton.disabled = false;
    stopButton.disabled = true;
    status.textContent = message;
    paused.hidden = true;
    resumeMotion();
  }

  runButton.addEventListener('click', () => {
    const chosen = [...sizes.querySelectorAll<HTMLInputElement>('input:checked')].map((i) =>
      Number(i.value),
    );
    if (chosen.length === 0) {
      status.textContent = 'Pick at least one size.';
      shake(sizes);
      return;
    }
    const kind = checked(panel, 'live-kind') === 'real' ? 'real' : 'complex';
    results = [];
    skipped = [];
    headline.hidden = true;
    const total = chosen.length;
    let done = 0;
    runButton.disabled = true;
    stopButton.disabled = false;
    status.textContent = 'Starting…';
    note.textContent =
      kind === 'real'
        ? 'Real input: fft.js and KissFFT return bins 0..N/2; mine also fills the mirrored upper half.'
        : '';
    worker = new Worker(new URL('../bench/bench.worker.ts', import.meta.url), { type: 'module' });
    resumeMotion = motion.hold('benchmark');
    paused.hidden = false;
    worker.onerror = (e) => finish(`Benchmark worker failed: ${e.message}`);
    worker.onmessage = (e: MessageEvent<BenchResponse>) => {
      const msg = e.data;
      if (msg.type === 'start') {
        impls = msg.impls;
        legend.set(impls.map((i) => ({ id: i.id, label: labelOf(i.id), color: colorOf(i.id) })));
        const res =
          msg.resolutionMs >= 1
            ? `${msg.resolutionMs} ms`
            : `${Math.round(msg.resolutionMs * 1000)} µs`;
        const cores = navigator.hardwareConcurrency
          ? ` · ${navigator.hardwareConcurrency} logical cores`
          : '';
        note.textContent += `${note.textContent ? ' ' : ''}Timer resolution here: ${res}${cores}.`;
        if (msg.kissError)
          note.textContent += ` KissFFT did not load (${msg.kissError}), so it is left out.`;
      } else if (msg.type === 'result') {
        results.push(msg);
        if (msg.impl === impls[impls.length - 1]?.id) done++;
        status.textContent = `Running… ${done} of ${total} sizes done (N = ${msg.n.toLocaleString('en-US')}).`;
        redraw();
      } else if (msg.type === 'skip') {
        skipped.push(
          `${labelOf(msg.impl)} at N = ${msg.n.toLocaleString('en-US')} (${msg.reason})`,
        );
        if (msg.impl === impls[impls.length - 1]?.id) done++;
        redraw();
      } else if (msg.type === 'done') {
        finish(
          `Done: ${total} sizes. Times are the median of up to 30 runs of at least 20 ms each.`,
        );
        present();
      } else {
        finish(`Benchmark failed: ${msg.message}`);
      }
    };
    worker.postMessage({ kind, sizes: chosen } satisfies BenchRequest);
    redraw();
  });
  stopButton.addEventListener('click', () => finish('Stopped.'));

  panel.append(
    heading,
    intro,
    h(
      'div',
      { className: 'bench-controls' },
      kindSet,
      sizes,
      h('div', { className: 'row' }, runButton, stopButton),
    ),
    status,
    paused,
    note,
    headline,
    legend.element,
    pair.element,
    tableBox,
  );
  redraw();
  return panel;
}

// --- native (Python) results ---------------------------------------------------------

interface NativeResult {
  impl: string;
  kind: 'complex' | 'real';
  family: string;
  n: number;
  exec_ns_median: number;
  exec_ns_min?: number; // absent in files exported before Phase 7
  mflops: number;
  slowdown: number | null;
}

interface NativeFile {
  created_utc: string;
  machine: Record<string, unknown> & {
    numpy_backend?: { blas?: { name?: string; version?: string } };
  };
  methodology: { runs: number; warmup_calls: number; min_sample_ns: number };
  results: NativeResult[];
}

function nativePanel(): HTMLElement {
  const panel = h('section', { className: 'panel bench' });
  const heading = h('h2', { id: 'native-heading', textContent: 'Native benchmarks (Python)' });
  panel.setAttribute('aria-labelledby', heading.id);
  const body = h(
    'div',
    {},
    h('p', { className: 'hint', textContent: 'Loading bench-results.json…' }),
  );
  panel.append(heading, body);

  fetch(`${import.meta.env.BASE_URL}bench-results.json`)
    .then(async (res) => {
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      showNative(body, (await res.json()) as NativeFile);
    })
    .catch((err: unknown) => {
      body.replaceChildren(
        h('p', {
          className: 'hint',
          textContent: `Could not load the native results: ${err instanceof Error ? err.message : String(err)}`,
        }),
      );
    });
  return panel;
}

function showNative(body: HTMLElement, data: NativeFile): void {
  const m = data.machine;
  const blas = m.numpy_backend?.blas;
  const facts: Array<[string, string]> = [
    ['CPU', `${String(m.cpu)} (${String(m.logical_cpus)} logical cores)`],
    ['OS', String(m.os)],
    ['Python', String(m.python)],
    [
      'NumPy / SciPy',
      `${String(m.numpy)} / ${String(m.scipy)}${blas?.name ? ` (BLAS: ${blas.name})` : ''}`,
    ],
    [
      'FFTW',
      `pyfftw ${String(m.pyfftw)}, ${String(m.fftw_threads)} thread, ${String(m.fftw_planner)}`,
    ],
    ['Measured', `${data.created_utc.slice(0, 10)} UTC`],
  ];
  const dl = h('dl', { className: 'facts' });
  for (const [k, v] of facts) dl.append(h('dt', { textContent: k }), h('dd', { textContent: v }));
  const method = h('p', {
    className: 'hint',
    textContent:
      `Median of ${data.methodology.runs} runs after ${data.methodology.warmup_calls} warm-up calls; each run lasts at least ` +
      `${data.methodology.min_sample_ns / 1e6} ms. All libraries here compute in float64 (complex128). ` +
      'Run it yourself with python -m benchmarks.bench.',
  });
  const spread = withinRunSpread(data.results);
  const noise = h(
    'p',
    { className: 'hint' },
    (spread
      ? `Within-run spread (median ÷ fastest sample) was ${pct(spread.median)} at the median row and ` +
        `${pct(spread.p90)} at the 90th percentile. `
      : '') +
      'Between runs on this machine, a single size can still move by about 1.5×, so trust the ranges more than any one point. Method and caveats: ',
    h('a', {
      href: 'https://github.com/Hopexist/fft-lab/blob/main/docs/BENCHMARKS.md',
      textContent: 'docs/BENCHMARKS.md',
    }),
    '.',
  );

  const family = h('select', { id: 'native-family' });
  for (const [value, text] of Object.entries(FAMILIES)) family.append(new Option(text, value));
  const kindSet = radios(
    'native-kind',
    'Transform',
    [
      ['complex', 'complex'],
      ['real', 'real input'],
    ],
    () => redraw(),
  );
  family.addEventListener('change', () => redraw());
  const familyBox = h('div', {}, h('label', { htmlFor: family.id, textContent: 'Sizes' }), family);

  const pair = chartPair();
  const legend = new Legend('Libraries', () => redraw());
  const tableBox = h(
    'details',
    { className: 'table-view' },
    h('summary', { textContent: 'Table' }),
  );
  const base = (impl: string): string => impl.replace(/-rfft$/, '');

  function redraw(): void {
    const kind = checked(body, 'native-kind') === 'real' ? 'real' : 'complex';
    const rows = data.results.filter((r) => r.kind === kind && r.family === family.value);
    const implIds = Object.keys(NATIVE_IMPLS).filter((id) => rows.some((r) => base(r.impl) === id));
    legend.set(
      implIds.map((id) => ({
        id,
        label: `${NATIVE_IMPLS[id]?.label ?? id} · float64`,
        color: NATIVE_IMPLS[id]?.color ?? '',
      })),
    );
    const series = (y: (r: NativeResult) => number): Series[] =>
      implIds
        .filter((id) => legend.visible(id))
        .map((id) => ({
          id,
          label: NATIVE_IMPLS[id]?.label ?? id,
          color: NATIVE_IMPLS[id]?.color ?? '',
          points: rows.filter((r) => base(r.impl) === id).map((r) => [r.n, y(r)] as const),
        }));
    pair.time.setSeries(series((r) => r.exec_ns_median / 1e6));
    pair.mflops.setSeries(series((r) => r.mflops));
    const sizes = [...new Set(rows.map((r) => r.n))].sort((a, b) => a - b);
    const cell = (n: number, id: string): string => {
      const r = rows.find((x) => x.n === n && base(x.impl) === id);
      if (!r) return '–';
      return id === 'fftw' || r.slowdown === null
        ? formatMs(r.exec_ns_median / 1e6)
        : `${formatMs(r.exec_ns_median / 1e6)} (${r.slowdown.toFixed(1)}×)`;
    };
    tableBox.replaceChildren(
      tableBox.firstElementChild ?? '',
      h('p', {
        className: 'hint',
        textContent: 'Time per transform; in brackets, how many times slower than FFTW.',
      }),
      table(
        ['N', ...implIds.map((id) => NATIVE_IMPLS[id]?.label ?? id)],
        sizes.map((n) => [n.toLocaleString('en-US'), ...implIds.map((id) => cell(n, id))]),
      ),
    );
  }

  body.replaceChildren(
    dl,
    method,
    noise,
    h('div', { className: 'bench-controls' }, kindSet, familyBox),
    legend.element,
    pair.element,
    tableBox,
  );
  redraw();
  drawLines(pair.time.element);
  drawLines(pair.mflops.element);
}

export function mount(root: HTMLElement): void {
  root.append(livePanel(), nativePanel());
}

export function entrance(root: HTMLElement): void {
  for (const heading of root.querySelectorAll('h2')) scrambleText(heading);
}
