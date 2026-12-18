/**
 * Hand-rolled SVG charts (no libraries). Each function returns an SVG string;
 * all text is escaped. Charts carry role="img" and an aria-label, and the app
 * renders an equivalent data table alongside for screen-reader users.
 */
import { EXPENSE_CATEGORIES, formatGBP, monthLabel } from './logic.js';

export function escapeHTML(s) {
  return String(s)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

// Colour-blind-aware categorical palette (CSS custom properties so light/dark can differ).
const PALETTE_SIZE = 12;

/** Stable colour for a category: built-ins by position, custom ones by hash. */
export function categoryColour(category) {
  let i = EXPENSE_CATEGORIES.indexOf(category);
  if (i === -1) {
    let h = 0;
    for (const ch of category) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
    i = h % PALETTE_SIZE;
  }
  return `var(--c${i % PALETTE_SIZE})`;
}

/**
 * Donut chart of spending by category.
 * @param {{category: string, total: number, share: number}[]} rows
 */
export function donutChart(rows, { size = 200, thickness = 30 } = {}) {
  const total = rows.reduce((a, r) => a + r.total, 0);
  const r = (size - thickness) / 2;
  const c = size / 2;
  const circumference = 2 * Math.PI * r;
  const label = total
    ? `Donut chart of spending by category. Total ${formatGBP(total)}. ${rows
        .map((row) => `${row.category} ${formatGBP(row.total)} (${Math.round(row.share * 100)}%)`)
        .join(', ')}.`
    : 'No spending to chart for this month.';

  let offset = 0;
  const gap = rows.length > 1 ? Math.min(2, circumference * 0.004) : 0;
  const segments = rows
    .map((row) => {
      const len = row.share * circumference;
      const visible = Math.max(len - gap, 0.5);
      const seg = `<circle cx="${c}" cy="${c}" r="${r}" fill="none" stroke="${categoryColour(row.category)}"
        stroke-width="${thickness}" stroke-dasharray="${visible} ${circumference - visible}"
        stroke-dashoffset="${-offset}" transform="rotate(-90 ${c} ${c})">
        <title>${escapeHTML(`${row.category}: ${formatGBP(row.total)} (${Math.round(row.share * 100)}%)`)}</title></circle>`;
      offset += len;
      return seg;
    })
    .join('');

  return `<svg viewBox="0 0 ${size} ${size}" width="${size}" height="${size}" role="img" aria-label="${escapeHTML(label)}" class="donut">
    <circle cx="${c}" cy="${c}" r="${r}" fill="none" stroke="var(--track)" stroke-width="${thickness}"/>
    ${segments}
    <text x="${c}" y="${c - 6}" text-anchor="middle" class="donut-label">Spent</text>
    <text x="${c}" y="${c + 18}" text-anchor="middle" class="donut-total">${escapeHTML(formatGBP(total, { whole: total >= 100000 }))}</text>
  </svg>`;
}

/** A "nice" axis maximum: 1, 2, 2.5 or 5 × 10^n just above the data maximum. */
export function niceMax(value) {
  if (value <= 0) return 10000; // £100 default scale
  const exp = 10 ** Math.floor(Math.log10(value));
  for (const m of [1, 2, 2.5, 5, 10]) {
    if (m * exp >= value) return m * exp;
  }
  return 10 * exp;
}

/**
 * Grouped bar chart of income vs spending per month.
 * @param {{month: string, income: number, expense: number}[]} rows oldest first
 */
export function trendChart(rows, { selected } = {}) {
  const W = 560;
  const H = 240;
  const pad = { top: 16, right: 8, bottom: 32, left: 56 };
  const innerW = W - pad.left - pad.right;
  const innerH = H - pad.top - pad.bottom;
  const max = niceMax(Math.max(...rows.map((r) => Math.max(r.income, r.expense))));
  const y = (v) => pad.top + innerH - (v / max) * innerH;
  const band = innerW / rows.length;
  const barW = Math.min(26, band / 3);

  const ticks = [0, 0.25, 0.5, 0.75, 1].map((f) => {
    const v = max * f;
    return `<g class="tick"><line x1="${pad.left}" x2="${W - pad.right}" y1="${y(v)}" y2="${y(v)}"/>
      <text x="${pad.left - 8}" y="${y(v) + 4}" text-anchor="end">${escapeHTML(formatGBP(v, { whole: true }))}</text></g>`;
  });

  const bars = rows.map((r, i) => {
    const cx = pad.left + band * i + band / 2;
    const isSel = r.month === selected;
    const bar = (v, x, cls, name) => {
      const h = Math.max(innerH - (y(v) - pad.top), v > 0 ? 1 : 0);
      return `<rect x="${x}" y="${pad.top + innerH - h}" width="${barW}" height="${h}" rx="3" class="${cls}">
        <title>${escapeHTML(`${monthLabel(r.month)} ${name}: ${formatGBP(v)}`)}</title></rect>`;
    };
    return `<g class="month${isSel ? ' is-selected' : ''}">
      ${isSel ? `<rect x="${cx - band / 2 + 4}" y="${pad.top - 8}" width="${band - 8}" height="${innerH + 8}" rx="6" class="sel-bg"/>` : ''}
      ${bar(r.income, cx - barW - 2, 'bar-income', 'income')}
      ${bar(r.expense, cx + 2, 'bar-expense', 'spending')}
      <text x="${cx}" y="${H - 10}" text-anchor="middle" class="axis-label">${escapeHTML(monthLabel(r.month, 'short'))}</text>
    </g>`;
  });

  const label = `Bar chart of income and spending for the last ${rows.length} months. ${rows
    .map((r) => `${monthLabel(r.month)}: income ${formatGBP(r.income)}, spending ${formatGBP(r.expense)}`)
    .join('; ')}.`;

  return `<svg viewBox="0 0 ${W} ${H}" role="img" aria-label="${escapeHTML(label)}" class="trend" preserveAspectRatio="xMidYMid meet">
    ${ticks.join('')}
    ${bars.join('')}
  </svg>`;
}
