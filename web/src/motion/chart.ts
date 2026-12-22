/** Chart effects. Lines and dots are drawn at their final place; only how they appear moves. */

import { animate, motion } from './browser';
import { EASE_IN_OUT, EASE_OUT, OVERSHOOT } from './motion';

const DRAW_MS = 600;

/** Draw each line from left to right; every dot pops as the line reaches it. */
export function drawLines(chart: HTMLElement): void {
  if (motion.level !== 'on') return;
  const plot = chart.querySelector('svg')?.getBoundingClientRect();
  if (!plot?.width) return;
  for (const line of chart.querySelectorAll('polyline')) {
    const length = line.getTotalLength();
    animate(
      line,
      { strokeDasharray: [`${length}`, `${length}`], strokeDashoffset: [length, 0] },
      { duration: DRAW_MS, easing: EASE_IN_OUT },
    );
  }
  for (const dot of chart.querySelectorAll<SVGCircleElement>('.chart-dot')) {
    const across = (dot.getBoundingClientRect().left - plot.left) / plot.width;
    animate(
      dot,
      { transform: ['scale(0)', 'scale(1)'] },
      { duration: 280, delay: across * DRAW_MS, easing: OVERSHOOT, fill: 'backwards' },
    );
  }
}

/** Rows arrive one after another, within 300 ms however many there are. */
export function popRows(table: HTMLElement): void {
  const rows = table.querySelectorAll('tbody tr');
  rows.forEach((row, i) =>
    animate(
      row,
      { opacity: [0, 1], transform: ['translateY(6px)', 'none'] },
      { duration: 200, delay: (300 * i) / rows.length, easing: EASE_OUT, fill: 'backwards' },
    ),
  );
}

/** Sparks from one measured point, once the line has reached it. */
export function burst(chart: HTMLElement, series: string, x: number): void {
  const dot = chart.querySelector<SVGCircleElement>(
    `.chart-dot[data-series="${series}"][data-x="${x}"]`,
  );
  if (!dot || motion.level !== 'on') return;
  const count = 14;
  for (let i = 0; i < count; i++) {
    const spark = dot.cloneNode() as SVGCircleElement;
    spark.setAttribute('class', 'chart-spark');
    spark.setAttribute('r', '2.5');
    dot.before(spark);
    const angle = (2 * Math.PI * i) / count;
    const reach = i % 2 ? 26 : 40;
    const end = `translate(${Math.cos(angle) * reach}px, ${Math.sin(angle) * reach}px) scale(0.2)`;
    const run = animate(
      spark,
      { opacity: [1, 0], transform: ['none', end] },
      { duration: 650, delay: DRAW_MS + 200, easing: EASE_OUT },
    );
    const done = (): void => spark.remove();
    if (run) run.finished.then(done, done);
    else done();
  }
}
