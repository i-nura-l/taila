// Small SVG charts for the seller cabinet. No chart library: a few KB instead of 200+.
// Colours come from CSS classes (see .ch-* in global.css), so they follow the design tokens.
import { esc } from './api';

const W = 320; // drawing width; the SVG scales to the screen

/** Tiny trend line for a KPI card. */
export function sparkline(values: number[], label: string): string {
  if (values.length < 2) return '';
  const max = Math.max(1, ...values);
  const step = 100 / (values.length - 1);
  const pts = values.map((v, i) => `${(i * step).toFixed(1)},${(28 - (v / max) * 26).toFixed(1)}`).join(' ');
  return `<svg class="spark" viewBox="0 0 100 30" preserveAspectRatio="none" role="img" aria-label="${esc(label)}">
    <polyline points="${pts}" fill="none" vector-effect="non-scaling-stroke"/></svg>`;
}

export type Line = { values: (number | null)[]; kind: 'main' | 'prev' | 'forecast'; name: string };

/**
 * Line chart over days. `labels` are ISO dates; lines may contain null (no value).
 * A forecast line can carry a band (low/high) drawn as a shaded area.
 */
export function lineChart(labels: string[], lines: Line[], band?: { low: (number | null)[]; high: (number | null)[] }, title = ''): string {
  const H = 150, top = 10, bottom = 22, left = 4, right = 4;
  const all = lines.flatMap((l) => l.values).concat(band ? band.high : []).filter((v): v is number => v !== null);
  const max = niceMax(Math.max(1, ...all));
  const n = labels.length;
  const x = (i: number) => left + (n === 1 ? 0 : (i / (n - 1)) * (W - left - right));
  const y = (v: number) => top + (1 - v / max) * (H - top - bottom);
  const path = (vals: (number | null)[]) => {
    let d = '';
    vals.forEach((v, i) => { if (v === null) return; d += `${d && vals[i - 1] !== null ? 'L' : 'M'}${x(i).toFixed(1)},${y(v).toFixed(1)}`; });
    return d;
  };
  let area = '';
  if (band) {
    const idx = band.high.map((v, i) => (v === null ? -1 : i)).filter((i) => i >= 0);
    if (idx.length) {
      area = `<path class="ch-band" d="M${idx.map((i) => `${x(i).toFixed(1)},${y(band.high[i]!).toFixed(1)}`).join('L')}L${[...idx].reverse().map((i) => `${x(i).toFixed(1)},${y(band.low[i] ?? 0).toFixed(1)}`).join('L')}Z"/>`;
    }
  }
  const grid = [0, 0.5, 1].map((f) => {
    const v = Math.round(max * f);
    return `<line class="ch-grid" x1="${left}" x2="${W - right}" y1="${y(v)}" y2="${y(v)}"/><text class="ch-ax" x="${W - right}" y="${y(v) - 3}" text-anchor="end">${v}</text>`;
  }).join('');
  const ticks = [0, Math.floor((n - 1) / 2), n - 1].map((i, k) =>
    `<text class="ch-ax" x="${x(i)}" y="${H - 6}" text-anchor="${k === 0 ? 'start' : k === 2 ? 'end' : 'middle'}">${shortDate(labels[i])}</text>`).join('');
  return `<svg class="chart" viewBox="0 0 ${W} ${H}" role="img" aria-label="${esc(title)}">${grid}${area}
    ${lines.map((l) => `<path class="ch-line ch-${l.kind}" d="${path(l.values)}"><title>${esc(l.name)}</title></path>`).join('')}${ticks}</svg>`;
}

/** Vertical bars with a label under each; the highest bar is highlighted. */
export function barChart(values: number[], labels: string[], title = ''): string {
  const H = 110, top = 14, bottom = 18;
  const max = Math.max(1, ...values);
  const n = values.length;
  const bw = (W / n) * 0.62;
  const best = values.indexOf(Math.max(...values));
  return `<svg class="chart" viewBox="0 0 ${W} ${H}" role="img" aria-label="${esc(title)}">
    ${values.map((v, i) => {
      const h = (v / max) * (H - top - bottom);
      const cx = (i + 0.5) * (W / n);
      return `<rect class="ch-bar${i === best && v > 0 ? ' best' : ''}" x="${(cx - bw / 2).toFixed(1)}" y="${(H - bottom - h).toFixed(1)}" width="${bw.toFixed(1)}" height="${Math.max(h, 1.5).toFixed(1)}" rx="3"><title>${esc(labels[i])}: ${v}</title></rect>
        ${v > 0 ? `<text class="ch-val" x="${cx}" y="${(H - bottom - h - 3).toFixed(1)}" text-anchor="middle">${v}</text>` : ''}
        ${labels[i] ? `<text class="ch-ax" x="${cx}" y="${H - 5}" text-anchor="middle">${esc(labels[i])}</text>` : ''}`;
    }).join('')}</svg>`;
}

/** Funnel: each step as a bar with the share kept from the previous step. */
export function funnel(steps: { label: string; n: number }[]): string {
  const max = Math.max(1, steps[0]?.n ?? 1);
  return `<div class="funnel">${steps.map((s, i) => {
    const prev = i ? steps[i - 1].n : 0;
    const pct = i && prev ? Math.round((s.n / prev) * 100) : null;
    return `<div class="fn-row"><div class="fn-bar" style="width:${Math.max(3, (s.n / max) * 100).toFixed(1)}%"></div>
      <div class="fn-text"><b>${s.n}</b> ${esc(s.label)}${pct !== null ? ` <span class="muted">· ${pct}%</span>` : ''}</div></div>`;
  }).join('')}</div>`;
}

/**
 * Rough forecast for the next `ahead` days from a daily series.
 * Method: level = average of the last 14 days, trend = slope over the last 28 days
 * (capped at ±50% of the level over the forecast), weekday pattern when there are
 * 4+ weeks of data. Band = ±1 standard deviation of recent days.
 * Returns null when there is too little data to say anything honest.
 */
export function forecast(values: number[], firstDay: string, ahead = 7): { values: number[]; low: number[]; high: number[] } | null {
  const active = values.findIndex((v) => v > 0);
  if (active < 0 || values.length - active < 14) return null;
  const hist = values.slice(active);
  const last14 = hist.slice(-14);
  const level = mean(last14);
  if (level === 0) return null;
  const last28 = hist.slice(-28);
  const slope = linearSlope(last28);
  const cap = (level * 0.5) / ahead;
  const s = Math.max(-cap, Math.min(cap, slope));
  // Weekday factors (Mon..Sun) from the last 4 weeks, only if we have them.
  const factors = Array(7).fill(1);
  if (hist.length >= 28) {
    const sums = Array(7).fill(0), counts = Array(7).fill(0);
    const start = new Date(firstDay + 'T00:00:00Z');
    values.forEach((v, i) => {
      if (i < values.length - 28) return;
      const d = (new Date(start.getTime() + i * 864e5).getUTCDay() + 6) % 7;
      sums[d] += v; counts[d] += 1;
    });
    const avg = mean(last28) || 1;
    for (let d = 0; d < 7; d++) if (counts[d]) factors[d] = Math.max(0.3, Math.min(2.5, sums[d] / counts[d] / avg));
  }
  const sd = Math.sqrt(mean(last14.map((v) => (v - level) ** 2)));
  const startNext = new Date(new Date(firstDay + 'T00:00:00Z').getTime() + values.length * 864e5);
  const out = { values: [] as number[], low: [] as number[], high: [] as number[] };
  for (let k = 0; k < ahead; k++) {
    const d = (new Date(startNext.getTime() + k * 864e5).getUTCDay() + 6) % 7;
    const v = Math.max(0, (level + s * (k + 1)) * factors[d]);
    out.values.push(round1(v)); out.low.push(round1(Math.max(0, v - sd))); out.high.push(round1(v + sd));
  }
  return out;
}

/** Percentage change, or null when the earlier number is 0. */
export function change(now: number, before: number): number | null {
  if (!before) return null;
  return Math.round(((now - before) / before) * 100);
}

function mean(a: number[]): number { return a.length ? a.reduce((x, y) => x + y, 0) / a.length : 0; }
function linearSlope(a: number[]): number {
  const n = a.length; if (n < 2) return 0;
  const mx = (n - 1) / 2, my = mean(a);
  let num = 0, den = 0;
  a.forEach((v, i) => { num += (i - mx) * (v - my); den += (i - mx) ** 2; });
  return den ? num / den : 0;
}
function round1(v: number): number { return Math.round(v * 10) / 10; }
function niceMax(v: number): number {
  const p = 10 ** Math.floor(Math.log10(v));
  return [1, 2, 5, 10].map((m) => m * p).find((m) => m >= v) ?? v;
}
function shortDate(iso: string): string {
  const [, m, d] = iso.split('-');
  return `${Number(d)}.${m}`;
}
