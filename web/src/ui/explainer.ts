/**
 * Explainer tab, loaded on first visit:
 *  - an interactive radix-2 butterfly diagram (8 or 16 points): step through
 *    the bit-reversal reorder and each stage; every butterfly of the current
 *    stage can be focused or hovered to show its twiddle factor and arithmetic;
 *  - a signal builder (tones + noise) whose waveform and spectrum update live,
 *    to show spectral leakage and what a window does about it.
 */

import { WINDOW_NAMES, type WindowName } from '../dsp/windows';
import { scrambleText } from '../motion/text';
import { bitReverse, butterflyStages, reducedTwiddle, type Butterfly } from './butterfly';
import { LineChart, SERIES_COLORS, type Axis } from './chart';
import { amplitudeSpectrumDb, synthesize, type Tone } from './signal';

const SVG = 'http://www.w3.org/2000/svg';
const ROW_H = 28;
const COL_GAP = 130;
const LEFT = 96;
const TOP = 34;

function svgEl<K extends keyof SVGElementTagNameMap>(
  tag: K,
  attrs: Record<string, string | number>,
  parent: Element,
  text?: string,
): SVGElementTagNameMap[K] {
  const node = document.createElementNS(SVG, tag);
  for (const [k, v] of Object.entries(attrs)) node.setAttribute(k, String(v));
  if (text !== undefined) node.textContent = text;
  parent.append(node);
  return node;
}

function html<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  props: Partial<HTMLElementTagNameMap[K]> = {},
  ...children: Array<Node | string>
): HTMLElementTagNameMap[K] {
  const node = Object.assign(document.createElement(tag), props);
  node.append(...children);
  return node;
}

/** A 14px stroked chevron icon for the step buttons; decorative, so hidden from AT. */
function chevron(d: string): SVGSVGElement {
  const icon = document.createElementNS(SVG, 'svg');
  for (const [k, v] of Object.entries({
    viewBox: '0 0 16 16',
    class: 'icon icon-stroke',
    'aria-hidden': 'true',
  }))
    icon.setAttribute(k, v);
  svgEl('path', { d }, icon);
  return icon;
}

/** W with subscript `size` and superscript `k`, as HTML. */
function twiddle(k: number, size: number): HTMLElement {
  return html(
    'span',
    { className: 'tw' },
    'W',
    html('sub', { textContent: String(size) }),
    html('sup', { textContent: String(k) }),
  );
}

/** exp(-2*pi*i*k/size) as text, exact where it is 1, -1, i or -i. */
function twiddleValue(k: number, size: number): string {
  const c = Math.cos((2 * Math.PI * k) / size);
  const s = -Math.sin((2 * Math.PI * k) / size);
  const r = (v: number): number => Math.round(v * 1000) / 1000 || 0;
  const [re, im] = [r(c), r(s)];
  if (im === 0) return String(re);
  if (re === 0) return im === 1 ? 'i' : im === -1 ? '−i' : `${im}i`;
  return `${re} ${im < 0 ? '−' : '+'} ${Math.abs(im)}i`;
}

function butterflyPanel(): HTMLElement {
  const panel = html('section', { className: 'panel explain' });
  const heading = html('h2', { id: 'bf-heading', textContent: 'Radix-2 butterfly diagram' });
  panel.setAttribute('aria-labelledby', heading.id);
  const intro = html('p', {
    className: 'hint',
    textContent:
      'An N-point FFT splits into the DFTs of the even and odd samples, recursively. Done in place, that first ' +
      'shuffles the input into bit-reversed order, then runs log₂N stages of butterflies. ' +
      'This is the same loop as fftlab’s radix-2 code (src/fft/radix2.ts).',
  });

  const size = html('select', { id: 'bf-size' });
  size.append(new Option('8 points', '8'), new Option('16 points', '16'));
  const prev = html('button', { type: 'button' }, chevron('M10 3.5 5.5 8l4.5 4.5'), 'Previous');
  const next = html('button', { type: 'button' }, 'Next', chevron('M6 3.5 10.5 8 6 12.5'));
  const stepLabel = html('p', { className: 'status-line' });
  stepLabel.setAttribute('aria-live', 'polite');
  const controls = html(
    'div',
    { className: 'bench-controls' },
    html('div', {}, html('label', { htmlFor: size.id, textContent: 'Size' }), size),
    html('div', { className: 'row' }, prev, next),
  );

  const svg = document.createElementNS(SVG, 'svg');
  svg.classList.add('butterfly');
  svg.setAttribute('role', 'group');
  svg.setAttribute('aria-label', 'Butterfly diagram');
  const scroller = html('div', { className: 'bf-scroll' });
  scroller.append(svg);
  const detail = html('div', { className: 'bf-detail' });
  detail.setAttribute('aria-live', 'polite');

  let n = 8;
  let step = 0; // 0 = bit reversal, s >= 1 = stage s
  let selected: Butterfly | null = null;

  function describe(): void {
    const bits = Math.log2(n);
    detail.replaceChildren();
    if (step === 0) {
      detail.append(
        html('p', {
          textContent: `Before any butterfly, sample i moves to position bitreverse(i): its ${bits}-bit index read backwards.`,
        }),
      );
      const rows = Array.from({ length: n }, (_, i) => {
        const b = i.toString(2).padStart(bits, '0');
        const r = bitReverse(i, bits);
        return [`position ${i}`, b, [...b].reverse().join(''), `x[${r}]`];
      });
      const table = html('table', { className: 'data' });
      table.append(
        html(
          'thead',
          {},
          html(
            'tr',
            {},
            ...['Position', 'Binary', 'Reversed', 'Holds'].map((t) =>
              html('th', { scope: 'col', textContent: t }),
            ),
          ),
        ),
        html(
          'tbody',
          {},
          ...rows.map((r) => html('tr', {}, ...r.map((c) => html('td', { textContent: c })))),
        ),
      );
      detail.append(table);
      return;
    }
    const size = 2 ** step;
    detail.append(
      html(
        'p',
        {},
        `Stage ${step}: blocks of ${size} points. Each butterfly pairs entries ${size / 2} apart and uses `,
        twiddle(0, size),
        '…',
        twiddle(size / 2 - 1, size),
        ` (W`,
        html('sub', { textContent: 'L' }),
        ` = e`,
        html('sup', { textContent: '−2πi/L' }),
        ').',
      ),
    );
    if (!selected) {
      detail.append(
        html('p', {
          className: 'hint',
          textContent: 'Hover or focus a highlighted butterfly to see its arithmetic.',
        }),
      );
      return;
    }
    const { top, bottom, k } = selected;
    const red = reducedTwiddle(k, size);
    detail.append(
      html('p', {}, `Rows ${top} and ${bottom}: with a = row ${top} and b = row ${bottom},`),
      html(
        'p',
        { className: 'formula' },
        `a′ = a + W·b,   b′ = a − W·b,   W = `,
        twiddle(k, size),
        red.size !== size ? ' = ' : '',
        red.size !== size ? twiddle(red.k, red.size) : '',
        ` = ${twiddleValue(k, size)}`,
      ),
    );
  }

  function draw(): void {
    const stages = butterflyStages(n);
    const bits = Math.log2(n);
    const width = LEFT + stages.length * COL_GAP + 70;
    const height = TOP + n * ROW_H + 8;
    svg.setAttribute('viewBox', `0 0 ${width} ${height}`);
    svg.style.minWidth = `${Math.min(width, n === 16 ? 560 : 420)}px`;
    svg.replaceChildren();
    const x = (c: number): number => LEFT + c * COL_GAP;
    const y = (r: number): number => TOP + r * ROW_H + ROW_H / 2;

    svgEl('text', { x: x(0), y: 18, class: 'bf-head', 'text-anchor': 'middle' }, svg, 'input');
    stages.forEach((_, s) => {
      svgEl(
        'text',
        {
          x: x(s + 1),
          y: 18,
          class: `bf-head${step === s + 1 ? ' on' : ''}`,
          'text-anchor': 'middle',
        },
        svg,
        `stage ${s + 1}`,
      );
    });

    stages.forEach((stage, s) => {
      const active = step === s + 1;
      const group = svgEl('g', { class: active ? 'bf-stage on' : 'bf-stage' }, svg);
      for (const b of stage) {
        const g = svgEl('g', { class: 'bf' }, group);
        const [x0, x1, yt, yb] = [x(s), x(s + 1), y(b.top), y(b.bottom)];
        for (const [ya, yb2] of [
          [yt, yt],
          [yb, yb],
          [yt, yb],
          [yb, yt],
        ] as const) {
          svgEl('line', { x1: x0, y1: ya, x2: x1, y2: yb2 }, g);
        }
        if (active) {
          const label = svgEl('text', { x: x0 + 8, y: yb + 15, class: 'bf-tw' }, g, '×W');
          svgEl('tspan', { dy: 3, 'font-size': 10 }, label, String(b.size));
          svgEl('tspan', { dy: -10, 'font-size': 10 }, label, String(b.k));
          g.setAttribute('tabindex', '0');
          g.setAttribute('role', 'button');
          g.setAttribute(
            'aria-label',
            `Butterfly on rows ${b.top} and ${b.bottom}, twiddle W ${b.size} to the ${b.k}`,
          );
          // An invisible box makes the whole butterfly easy to hit.
          svgEl(
            'rect',
            { x: x0, y: yt - 8, width: x1 - x0, height: yb - yt + 16, class: 'bf-hit' },
            g,
          );
          const select = (): void => {
            selected = b;
            for (const other of group.querySelectorAll('.bf'))
              other.classList.toggle('sel', other === g);
            describe();
          };
          g.addEventListener('pointerenter', select);
          g.addEventListener('focus', select);
          if (selected && selected.top === b.top && selected.bottom === b.bottom)
            g.classList.add('sel');
        }
      }
    });

    for (let r = 0; r < n; r++) {
      const src = bitReverse(r, bits);
      svgEl(
        'text',
        {
          x: x(0) - 12,
          y: y(r) + 4,
          class: `bf-in${step === 0 ? ' on' : ''}`,
          'text-anchor': 'end',
        },
        svg,
        `x[${src}]`,
      );
      svgEl('text', { x: x(stages.length) + 12, y: y(r) + 4, class: 'bf-out' }, svg, `X[${r}]`);
      for (let c = 0; c <= stages.length; c++)
        svgEl('circle', { cx: x(c), cy: y(r), r: 3, class: 'bf-node' }, svg);
    }

    prev.disabled = step === 0;
    next.disabled = step === stages.length;
    stepLabel.textContent =
      step === 0
        ? `Step 0 of ${stages.length}: bit-reversal reorder`
        : `Step ${step} of ${stages.length}: stage ${step} butterflies`;
    describe();
  }

  size.addEventListener('change', () => {
    n = Number(size.value);
    step = 0;
    selected = null;
    draw();
  });
  prev.addEventListener('click', () => {
    step--;
    selected = null;
    draw();
  });
  next.addEventListener('click', () => {
    step++;
    selected = null;
    draw();
  });

  panel.append(
    heading,
    intro,
    controls,
    stepLabel,
    html('div', { className: 'bf-layout' }, scroller, detail),
  );
  draw();
  return panel;
}

// --- signal builder ------------------------------------------------------------------

const FS = 1000;
const N = 256;
const BIN = FS / N;
const FLOOR_DB = -120;
const WINDOW_LABELS: Record<WindowName, string> = {
  hann: 'Hann',
  hamming: 'Hamming',
  blackman: 'Blackman',
  rectangular: 'Rectangular (none)',
};
/** A loud tone half a bin off-centre hides a quiet one under its leakage unless windowed. */
const DEFAULT_TONES = [
  { on: true, freq: 126.9, db: 0 },
  { on: true, freq: 175, db: -50 },
  { on: false, freq: 300, db: -20 },
];
const RAW_COLOR = SERIES_COLORS[1] ?? '';
const WINDOWED_COLOR = SERIES_COLORS[0] ?? '';

const num = (v: number, digits: number): string => String(Number(v.toFixed(digits)));
const TIME_AXIS: Axis = {
  label: 'time',
  log: false,
  ticks: 'decimal',
  format: (v) => `${num(v, 1)} ms`,
};
const AMP_AXIS: Axis = {
  label: 'amplitude',
  log: false,
  ticks: 'decimal',
  format: (v) => num(v, 3),
};
const FREQ_AXIS: Axis = {
  label: 'frequency',
  log: false,
  ticks: 'decimal',
  format: (v) => `${num(v, 1)} Hz`,
};
const DB_AXIS: Axis = {
  label: 'level',
  log: false,
  ticks: 'decimal',
  format: (v) => `${num(v, 1)} dB`,
  domain: [FLOOR_DB, 5],
};

function slider(
  id: string,
  label: string,
  min: number,
  max: number,
  value: number,
): {
  box: HTMLElement;
  input: HTMLInputElement;
  out: HTMLOutputElement;
} {
  const input = html('input', {
    id,
    type: 'range',
    min: String(min),
    max: String(max),
    step: '1',
    value: String(value),
  });
  const out = html('output');
  out.htmlFor.value = id; // htmlFor is a DOMTokenList on <output>
  const box = html(
    'div',
    { className: 'field' },
    html('label', { htmlFor: id }, label, ' ', out),
    input,
  );
  return { box, input, out };
}

function legendKey(entries: Array<[string, string]>): HTMLElement {
  const key = html('div', { className: 'legend key' });
  for (const [label, color] of entries) {
    const swatch = html('span', { className: 'swatch' });
    swatch.style.background = color;
    key.append(html('span', { className: 'key-item' }, swatch, label));
  }
  return key;
}

function signalPanel(): HTMLElement {
  const panel = html('section', { className: 'panel explain' });
  const heading = html('h2', {
    id: 'sig-heading',
    textContent: 'Signal builder: leakage and windows',
  });
  panel.setAttribute('aria-labelledby', heading.id);
  const intro = html('p', {
    className: 'hint',
    textContent:
      `${N} samples at ${FS} Hz, so the FFT bins are fs/N = ${num(BIN, 3)} Hz apart. A tone that falls between two bins ` +
      'leaks energy across the whole spectrum. Try Rectangular: the quiet −50 dB tone at 175 Hz vanishes under the ' +
      'loud tone’s leakage; a Hann or Blackman window brings it back. "Snap to bins" removes the leakage without a window.',
  });

  const tones = DEFAULT_TONES.map((t, i) => {
    const on = html('input', { type: 'checkbox', checked: t.on, id: `tone-${i}-on` });
    const freq = html('input', {
      type: 'number',
      id: `tone-${i}-freq`,
      min: '0',
      max: String(FS / 2),
      step: '0.1',
      value: String(t.freq),
    });
    const level = slider(`tone-${i}-db`, 'Level', -80, 0, t.db);
    const row = html(
      'fieldset',
      { className: 'tone' },
      html('legend', {}, html('label', { className: 'inline' }, on, ` Tone ${i + 1}`)),
      html(
        'div',
        { className: 'field' },
        html('label', { htmlFor: freq.id, textContent: 'Frequency (Hz)' }),
        freq,
      ),
      level.box,
    );
    return { on, freq, level, row };
  });
  const noise = slider('noise-db', 'Noise', -120, -20, -100);
  const windowSel = html('select', { id: 'sig-window' });
  for (const name of WINDOW_NAMES) windowSel.append(new Option(WINDOW_LABELS[name], name));
  const snap = html('input', { type: 'checkbox', id: 'sig-snap' });
  const others = html(
    'fieldset',
    { className: 'tone' },
    html('legend', { textContent: 'Analysis' }),
    html(
      'div',
      { className: 'field' },
      html('label', { htmlFor: windowSel.id, textContent: 'Window' }),
      windowSel,
    ),
    noise.box,
    html('label', { className: 'inline' }, snap, ' Snap tones to bins'),
  );
  const where = html('p', { className: 'status-line' });

  const time = new LineChart('Waveform (first 256 samples)', TIME_AXIS, AMP_AXIS);
  const spectrum = new LineChart('Amplitude spectrum', FREQ_AXIS, DB_AXIS);
  const timeKey = html('div', {});
  const specKey = html('div', {});

  function update(): void {
    const window = windowSel.value as WindowName;
    const active: Tone[] = [];
    const notes: string[] = [];
    tones.forEach((t, i) => {
      const db = Number(t.level.input.value);
      t.level.out.value = `${db} dB`;
      let f = Math.min(FS / 2, Math.max(0, Number(t.freq.value) || 0));
      if (snap.checked) f = Math.round(f / BIN) * BIN;
      if (!t.on.checked) return;
      active.push({ freq: f, amp: 10 ** (db / 20) });
      const bin = f / BIN;
      const off = Math.abs(bin - Math.round(bin));
      notes.push(
        `Tone ${i + 1}: ${num(f, 2)} Hz = bin ${num(bin, 2)}${off < 0.005 ? ' (on a bin)' : ` (${num(off, 2)} bin off)`}`,
      );
    });
    const noiseDb = Number(noise.input.value);
    noise.out.value = `${noiseDb} dB`;
    where.textContent = notes.length ? `${notes.join(' · ')}.` : 'All tones are off.';

    const x = synthesize(active, 10 ** (noiseDb / 20), N, FS);
    const chosen = amplitudeSpectrumDb(x, window, FLOOR_DB);
    const raw = window === 'rectangular' ? chosen : amplitudeSpectrumDb(x, 'rectangular', FLOOR_DB);
    const t = (i: number): number => (1000 * i) / FS;
    const windowedLabel = `after the ${WINDOW_LABELS[window]} window`;
    const noWindow = 'no window (rectangular)';

    const timeSeries = [
      {
        id: 'raw',
        label: 'signal',
        color: RAW_COLOR,
        markers: false,
        points: Array.from(x, (v, i) => [t(i), v] as const),
      },
    ];
    if (window !== 'rectangular') {
      timeSeries.push({
        id: 'win',
        label: windowedLabel,
        color: WINDOWED_COLOR,
        markers: false,
        points: Array.from(chosen.windowed, (v, i) => [t(i), v] as const),
      });
    }
    time.setSeries(timeSeries);
    timeKey.replaceChildren(legendKey(timeSeries.map((s) => [s.label, s.color])));

    const specSeries = [
      {
        id: 'raw',
        label: noWindow,
        color: RAW_COLOR,
        markers: false,
        points: Array.from(raw.db, (v, k) => [k * BIN, v] as const),
      },
    ];
    if (window !== 'rectangular') {
      specSeries.push({
        id: 'win',
        label: `${WINDOW_LABELS[window]} window`,
        color: WINDOWED_COLOR,
        markers: false,
        points: Array.from(chosen.db, (v, k) => [k * BIN, v] as const),
      });
    }
    spectrum.setSeries(specSeries);
    specKey.replaceChildren(legendKey(specSeries.map((s) => [s.label, s.color])));
  }

  for (const t of tones)
    for (const el of [t.on, t.freq, t.level.input]) el.addEventListener('input', update);
  for (const el of [noise.input, windowSel, snap]) el.addEventListener('input', update);

  panel.append(
    heading,
    intro,
    html('div', { className: 'sig-controls' }, ...tones.map((t) => t.row), others),
    where,
    html(
      'div',
      { className: 'charts' },
      html('div', {}, timeKey, time.element),
      html('div', {}, specKey, spectrum.element),
    ),
  );
  update();
  return panel;
}

export function mount(root: HTMLElement): void {
  root.append(butterflyPanel(), signalPanel());
}

export function entrance(root: HTMLElement): void {
  for (const heading of root.querySelectorAll('h2')) scrambleText(heading);
}
