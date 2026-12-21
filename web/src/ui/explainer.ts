/**
 * Explainer tab, loaded on first visit: an interactive radix-2 butterfly
 * diagram (8 or 16 points). Step through the bit-reversal reorder and each
 * stage; every butterfly of the current stage can be focused or hovered to
 * show its twiddle factor and arithmetic.
 */

import { bitReverse, butterflyStages, reducedTwiddle, type Butterfly } from './butterfly';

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
  const prev = html('button', { type: 'button', textContent: '◀ Previous' });
  const next = html('button', { type: 'button', textContent: 'Next ▶' });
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

export function mount(root: HTMLElement): void {
  root.append(butterflyPanel());
}
