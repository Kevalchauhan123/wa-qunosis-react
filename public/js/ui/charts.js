// Small SVG charts for the dashboard: a line chart (with crosshair tooltip)
// and a bar chart (with per-bar tooltip). Colors come from CSS variables
// (--series-1, --series-2 …) so light and dark themes each use their own steps.
import { esc } from '../core.js';

const fmt = (n) => Number(n || 0).toLocaleString();
// Top of the y-axis: four equal whole-number steps that cover v
const niceMax = (v) => {
  const raw = Math.max(1, v / 4);
  const p = 10 ** Math.floor(Math.log10(raw));
  const step = [1, 2, ...(p >= 10 ? [2.5] : []), 3, 4, 5, 6, 8, 10].map((m) => m * p).find((x) => x >= raw);
  return step * 4;
};
const ticksFor = (max) => [0, 0.25, 0.5, 0.75, 1].map((f) => Math.round(max * f));

function frame(el, height) {
  el.classList.add('chart');
  const w = Math.max(320, el.clientWidth || 600);
  return { w, h: height, l: 44, r: 12, t: 12, b: 26 };
}

function tooltip(el) {
  let tip = el.querySelector('.chart-tip');
  if (!tip) {
    tip = document.createElement('div');
    tip.className = 'chart-tip hidden';
    el.append(tip);
  }
  return tip;
}

function placeTip(el, tip, x, y) {
  tip.classList.remove('hidden');
  const box = el.getBoundingClientRect();
  const tw = tip.offsetWidth;
  const left = Math.min(Math.max(4, x + 12), box.width - tw - 4);
  tip.style.left = `${x + 12 + tw > box.width ? Math.max(4, x - tw - 12) : left}px`;
  tip.style.top = `${Math.max(0, y - 10)}px`;
}

/**
 * lineChart(el, { data: [{label, …values}], series: [{key, label, color}], height })
 * One y-axis; every series shares it.
 */
export function lineChart(el, { data, series, height = 240, xLabel = (d) => d.label }) {
  const f = frame(el, height);
  const n = data.length;
  const max = niceMax(Math.max(1, ...data.flatMap((d) => series.map((s) => d[s.key] || 0))));
  const iw = f.w - f.l - f.r;
  const ih = f.h - f.t - f.b;
  const x = (i) => f.l + (n <= 1 ? iw / 2 : (i * iw) / (n - 1));
  const y = (v) => f.t + ih - (v / max) * ih;
  const every = Math.max(1, Math.ceil(n / Math.floor(iw / 70)));
  const grid = ticksFor(max).map((t) => `<line class="grid" x1="${f.l}" x2="${f.w - f.r}" y1="${y(t)}" y2="${y(t)}"/><text class="axis" x="${f.l - 8}" y="${y(t) + 4}" text-anchor="end">${fmt(t)}</text>`).join('');
  const xs = data.map((d, i) => (i % every === 0 || i === n - 1) && (i === n - 1 || n - 1 - i >= every / 2)
    ? `<text class="axis" x="${x(i)}" y="${f.h - 6}" text-anchor="middle">${esc(xLabel(d))}</text>` : '').join('');
  const lines = series.map((s) => {
    const pts = data.map((d, i) => `${x(i).toFixed(1)},${y(d[s.key] || 0).toFixed(1)}`).join(' ');
    return `<polyline class="line" points="${pts}" style="stroke:${s.color}"/>`;
  }).join('');
  el.innerHTML = `
    <div class="chart-legend">${series.map((s) => `<span><i style="background:${s.color}"></i>${esc(s.label)}</span>`).join('')}</div>
    <svg width="${f.w}" height="${f.h}" viewBox="0 0 ${f.w} ${f.h}" role="img" aria-label="${esc(series.map((s) => s.label).join(' and '))} by day">
      ${grid}${xs}${lines}
      <line class="cross hidden" y1="${f.t}" y2="${f.t + ih}"/>
      ${series.map((s, k) => `<circle class="dot hidden" data-k="${k}" r="4.5" style="fill:${s.color}"/>`).join('')}
      <rect class="hit" x="${f.l}" y="${f.t}" width="${iw}" height="${ih}"/>
    </svg>`;
  const svg = el.querySelector('svg');
  const tip = tooltip(el);
  const cross = svg.querySelector('.cross');
  const dots = [...svg.querySelectorAll('.dot')];
  const hide = () => { tip.classList.add('hidden'); cross.classList.add('hidden'); dots.forEach((d) => d.classList.add('hidden')); };
  svg.querySelector('.hit').addEventListener('pointermove', (e) => {
    const r = svg.getBoundingClientRect();
    const px = e.clientX - r.left;
    const i = Math.max(0, Math.min(n - 1, Math.round(((px - f.l) / iw) * (n - 1))));
    const d = data[i];
    cross.setAttribute('x1', x(i));
    cross.setAttribute('x2', x(i));
    cross.classList.remove('hidden');
    dots.forEach((dot, k) => { dot.setAttribute('cx', x(i)); dot.setAttribute('cy', y(d[series[k].key] || 0)); dot.classList.remove('hidden'); });
    tip.innerHTML = `<b>${esc(d.tip || xLabel(d))}</b>${series.map((s) => `<div><i style="background:${s.color}"></i>${esc(s.label)}<span>${fmt(d[s.key])}</span></div>`).join('')}`;
    placeTip(el, tip, x(i), e.clientY - r.top);
  });
  svg.querySelector('.hit').addEventListener('pointerleave', hide);
}

/** barChart(el, { data: [{label, value, tip}], color, height, valueLabel }) — one series */
export function barChart(el, { data, color, height = 200, valueLabel = 'Messages', xLabel = (d) => d.label, labelEvery = 1 }) {
  const f = frame(el, height);
  const n = data.length;
  const max = niceMax(Math.max(1, ...data.map((d) => d.value || 0)));
  const iw = f.w - f.l - f.r;
  const ih = f.h - f.t - f.b;
  const slot = iw / n;
  const bw = Math.max(3, Math.min(28, slot - 2)); // 2px gap between bars
  const y = (v) => f.t + ih - (v / max) * ih;
  const r = Math.min(4, bw / 2);
  const bar = (d, i) => {
    const v = d.value || 0;
    const x0 = f.l + i * slot + (slot - bw) / 2;
    const top = y(v);
    const hgt = f.t + ih - top;
    if (!v) return '';
    const rr = Math.min(r, hgt);
    // rounded top, square at the baseline
    return `<path class="bar" d="M${x0},${f.t + ih} V${top + rr} Q${x0},${top} ${x0 + rr},${top} H${x0 + bw - rr} Q${x0 + bw},${top} ${x0 + bw},${top + rr} V${f.t + ih} Z" style="fill:${color}"/>`;
  };
  const grid = ticksFor(max).map((t) => `<line class="grid" x1="${f.l}" x2="${f.w - f.r}" y1="${y(t)}" y2="${y(t)}"/><text class="axis" x="${f.l - 8}" y="${y(t) + 4}" text-anchor="end">${fmt(t)}</text>`).join('');
  const xs = data.map((d, i) => (i % labelEvery === 0 ? `<text class="axis" x="${f.l + i * slot + slot / 2}" y="${f.h - 6}" text-anchor="middle">${esc(xLabel(d))}</text>` : '')).join('');
  el.innerHTML = `<svg width="${f.w}" height="${f.h}" viewBox="0 0 ${f.w} ${f.h}" role="img" aria-label="${esc(valueLabel)}">
    ${grid}${xs}${data.map(bar).join('')}
    ${data.map((d, i) => `<rect class="hit" data-i="${i}" x="${f.l + i * slot}" y="${f.t}" width="${slot}" height="${ih}"/>`).join('')}
  </svg>`;
  const svg = el.querySelector('svg');
  const tip = tooltip(el);
  svg.querySelectorAll('.hit').forEach((h) => {
    h.addEventListener('pointermove', (e) => {
      const d = data[Number(h.dataset.i)];
      const rc = svg.getBoundingClientRect();
      tip.innerHTML = `<b>${esc(d.tip || xLabel(d))}</b><div><i style="background:${color}"></i>${esc(valueLabel)}<span>${fmt(d.value)}</span></div>`;
      placeTip(el, tip, e.clientX - rc.left, e.clientY - rc.top);
    });
    h.addEventListener('pointerleave', () => tip.classList.add('hidden'));
  });
}
