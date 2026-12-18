/**
 * Pure logic for Pocket Ledger.
 *
 * Everything in this module is free of DOM access and side effects so it can be
 * unit-tested in tests.html. Money is always handled as integer pence to avoid
 * floating-point rounding errors (0.1 + 0.2 !== 0.3).
 */

export const EXPENSE_CATEGORIES = [
  'Groceries',
  'Eating out',
  'Coffee & snacks',
  'Transport',
  'Rent',
  'Bills',
  'Subscriptions',
  'Entertainment',
  'Shopping',
  'Health',
  'Education',
  'Other',
];

export const INCOME_CATEGORIES = ['Wages', 'Student loan', 'Gifts', 'Other income'];

export const TYPES = ['expense', 'income'];

/* ------------------------------------------------------------------ */
/* Money                                                               */
/* ------------------------------------------------------------------ */

/**
 * Parse a human-entered amount into integer pence.
 * Accepts "12", "12.5", "£1,234.56", "-4.20", "(4.20)" (accounting negative).
 * Returns null for anything that is not a valid amount.
 */
export function parseAmountToPence(input) {
  if (typeof input === 'number') {
    return Number.isFinite(input) ? Math.round(input * 100) : null;
  }
  if (typeof input !== 'string') return null;
  let s = input.trim();
  if (!s) return null;
  let negative = false;
  if (/^\(.*\)$/.test(s)) {
    negative = true;
    s = s.slice(1, -1).trim();
  }
  if (s.startsWith('-')) {
    negative = !negative;
    s = s.slice(1).trim();
  } else if (s.startsWith('+')) {
    s = s.slice(1).trim();
  }
  s = s.replace(/^£/, '').replace(/^GBP\s*/i, '').trim();
  // Thousands separators must be well formed if present: 1,234 or 12,345,678
  if (s.includes(',')) {
    if (!/^\d{1,3}(,\d{3})+(\.\d*)?$/.test(s)) return null;
    s = s.replace(/,/g, '');
  }
  if (!/^(\d+(\.\d{0,2})?|\.\d{1,2})$/.test(s)) return null;
  const [whole, frac = ''] = s.split('.');
  const pence = Number(whole || '0') * 100 + Number((frac + '00').slice(0, 2));
  if (!Number.isSafeInteger(pence)) return null;
  return negative ? -pence : pence;
}

const gbp = new Intl.NumberFormat('en-GB', { style: 'currency', currency: 'GBP' });
const gbpWhole = new Intl.NumberFormat('en-GB', {
  style: 'currency',
  currency: 'GBP',
  minimumFractionDigits: 0,
  maximumFractionDigits: 0,
});

/** Format integer pence as GBP, e.g. 123456 -> "£1,234.56". */
export function formatGBP(pence, { whole = false } = {}) {
  const value = (pence || 0) / 100;
  return (whole ? gbpWhole : gbp).format(value);
}

/** Pence to a plain decimal string for CSV / inputs, e.g. 1250 -> "12.50". */
export function penceToDecimal(pence) {
  const sign = pence < 0 ? '-' : '';
  const abs = Math.abs(pence);
  return `${sign}${Math.floor(abs / 100)}.${String(abs % 100).padStart(2, '0')}`;
}

/* ------------------------------------------------------------------ */
/* Dates (string based, timezone safe)                                 */
/* ------------------------------------------------------------------ */

/** True for a real calendar date in YYYY-MM-DD form. */
export function isValidISODate(s) {
  if (typeof s !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(s)) return false;
  const [y, m, d] = s.split('-').map(Number);
  if (m < 1 || m > 12 || d < 1) return false;
  return d <= daysInMonth(`${y}-${String(m).padStart(2, '0')}`);
}

/**
 * Normalise a date string to YYYY-MM-DD. Accepts ISO (2026-03-07) and
 * UK day-first formats (07/03/2026, 7-3-2026, 07.03.26). Returns null if invalid.
 */
export function normaliseDate(input) {
  if (typeof input !== 'string') return null;
  const s = input.trim();
  let m = s.match(/^(\d{4})-(\d{1,2})-(\d{1,2})$/);
  let iso = null;
  if (m) {
    iso = `${m[1]}-${m[2].padStart(2, '0')}-${m[3].padStart(2, '0')}`;
  } else if ((m = s.match(/^(\d{1,2})[/.-](\d{1,2})[/.-](\d{2}|\d{4})$/))) {
    const year = m[3].length === 2 ? `20${m[3]}` : m[3];
    iso = `${year}-${m[2].padStart(2, '0')}-${m[1].padStart(2, '0')}`;
  }
  return iso && isValidISODate(iso) ? iso : null;
}

/** "2026-03-07" -> "2026-03" */
export function monthKey(date) {
  return date.slice(0, 7);
}

/** Number of days in a month key such as "2024-02" (-> 29). */
export function daysInMonth(key) {
  const [y, m] = key.split('-').map(Number);
  return new Date(Date.UTC(y, m, 0)).getUTCDate();
}

/** Shift a month key by n months: shiftMonth("2026-01", -1) -> "2025-12". */
export function shiftMonth(key, n) {
  const [y, m] = key.split('-').map(Number);
  const d = new Date(Date.UTC(y, m - 1 + n, 1));
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`;
}

/** 0 = Sunday ... 6 = Saturday, computed in UTC so it never drifts. */
export function dayOfWeek(date) {
  const [y, m, d] = date.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d)).getUTCDay();
}

/** Human label for a month key: "2026-03" -> "March 2026". */
export function monthLabel(key, style = 'long') {
  const [y, m] = key.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, 1)).toLocaleDateString('en-GB', {
    month: style,
    year: 'numeric',
    timeZone: 'UTC',
  });
}

/** Today's date as YYYY-MM-DD in the user's local timezone. */
export function todayISO(now = new Date()) {
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

/* ------------------------------------------------------------------ */
/* Transactions                                                        */
/* ------------------------------------------------------------------ */

let idCounter = 0;
export function makeId() {
  idCounter += 1;
  return `t${Date.now().toString(36)}${idCounter.toString(36)}${Math.random().toString(36).slice(2, 6)}`;
}

/**
 * Validate and normalise a transaction-like object.
 * Returns { ok: true, value } or { ok: false, errors: [...] }.
 */
export function validateTransaction(raw) {
  const errors = [];
  const date = normaliseDate(String(raw.date ?? ''));
  if (!date) errors.push('Date must be a real date (YYYY-MM-DD or DD/MM/YYYY).');

  const type = String(raw.type ?? '').trim().toLowerCase();
  if (!TYPES.includes(type)) errors.push('Type must be "expense" or "income".');

  const amount = typeof raw.amount === 'number' && Number.isInteger(raw.amount)
    ? raw.amount
    : parseAmountToPence(String(raw.amount ?? ''));
  if (amount === null || amount <= 0) errors.push('Amount must be a positive number of pounds.');

  const category = String(raw.category ?? '').trim();
  if (!category) errors.push('Category is required.');
  if (category.length > 40) errors.push('Category must be 40 characters or fewer.');

  const note = String(raw.note ?? '').trim();
  if (note.length > 140) errors.push('Note must be 140 characters or fewer.');

  if (errors.length) return { ok: false, errors };
  return {
    ok: true,
    value: { id: raw.id || makeId(), date, type, amount, category, note },
  };
}

/** Sort newest first, then by id for a stable order. */
export function sortTransactions(txs) {
  return [...txs].sort((a, b) => (a.date === b.date ? (a.id < b.id ? 1 : -1) : a.date < b.date ? 1 : -1));
}

/**
 * Filter transactions.
 * @param {object} f { month?: "YYYY-MM" | "all", type?: "all"|"expense"|"income", category?: string|"all", query?: string }
 */
export function filterTransactions(txs, f = {}) {
  const q = (f.query || '').trim().toLowerCase();
  return txs.filter((t) => {
    if (f.month && f.month !== 'all' && monthKey(t.date) !== f.month) return false;
    if (f.type && f.type !== 'all' && t.type !== f.type) return false;
    if (f.category && f.category !== 'all' && t.category !== f.category) return false;
    if (q) {
      const hay = `${t.note} ${t.category} ${penceToDecimal(t.amount)}`.toLowerCase();
      if (!hay.includes(q)) return false;
    }
    return true;
  });
}

/** Sum of amounts in pence. */
export function sum(txs) {
  return txs.reduce((acc, t) => acc + t.amount, 0);
}

/** Income, expense, net and savings rate (0..1 or null) for a month. */
export function monthSummary(txs, month) {
  const inMonth = txs.filter((t) => monthKey(t.date) === month);
  const income = sum(inMonth.filter((t) => t.type === 'income'));
  const expense = sum(inMonth.filter((t) => t.type === 'expense'));
  return {
    income,
    expense,
    net: income - expense,
    savingsRate: income > 0 ? (income - expense) / income : null,
    count: inMonth.length,
  };
}

/**
 * Totals by category for one month, largest first.
 * @returns {{category: string, total: number, share: number}[]}
 */
export function totalsByCategory(txs, month, type = 'expense') {
  const map = new Map();
  for (const t of txs) {
    if (t.type !== type) continue;
    if (month !== 'all' && monthKey(t.date) !== month) continue;
    map.set(t.category, (map.get(t.category) || 0) + t.amount);
  }
  const grand = [...map.values()].reduce((a, b) => a + b, 0);
  return [...map.entries()]
    .map(([category, total]) => ({ category, total, share: grand ? total / grand : 0 }))
    .sort((a, b) => b.total - a.total || a.category.localeCompare(b.category));
}

/** Income and expense totals for the `count` months ending at `endMonth` (oldest first). */
export function monthlyTotals(txs, endMonth, count = 6) {
  const months = [];
  for (let i = count - 1; i >= 0; i -= 1) months.push(shiftMonth(endMonth, -i));
  const index = new Map(months.map((m, i) => [m, i]));
  const rows = months.map((month) => ({ month, income: 0, expense: 0 }));
  for (const t of txs) {
    const i = index.get(monthKey(t.date));
    if (i === undefined) continue;
    rows[i][t.type] += t.amount;
  }
  return rows;
}

/* ------------------------------------------------------------------ */
/* Budgets                                                             */
/* ------------------------------------------------------------------ */

export const BUDGET_WARNING_RATIO = 0.8;

/**
 * Compare monthly budgets with actual spending.
 * @param {Record<string, number>} budgets category -> pence (0 or missing = no budget)
 * @returns rows sorted by how close each is to its limit.
 */
export function budgetStatus(budgets, txs, month) {
  const spentBy = new Map(totalsByCategory(txs, month, 'expense').map((r) => [r.category, r.total]));
  return Object.entries(budgets || {})
    .filter(([, limit]) => Number.isInteger(limit) && limit > 0)
    .map(([category, limit]) => {
      const spent = spentBy.get(category) || 0;
      const ratio = spent / limit;
      let status = 'ok';
      if (spent > limit) status = 'over';
      else if (ratio >= BUDGET_WARNING_RATIO) status = 'warning';
      return { category, limit, spent, remaining: limit - spent, ratio, status };
    })
    .sort((a, b) => b.ratio - a.ratio || a.category.localeCompare(b.category));
}

/* ------------------------------------------------------------------ */
/* CSV                                                                 */
/* ------------------------------------------------------------------ */

/**
 * RFC 4180-style CSV parser.
 * Handles quoted fields, escaped quotes (""), commas and newlines inside quotes,
 * CRLF / LF / CR line endings, a UTF-8 byte-order mark and a trailing newline.
 * Throws an Error if a quoted field is never closed.
 * @returns {string[][]}
 */
export function parseCSV(text) {
  if (typeof text !== 'string') throw new TypeError('parseCSV expects a string');
  if (text.charCodeAt(0) === 0xfeff) text = text.slice(1);
  const rows = [];
  let row = [];
  let field = '';
  let inQuotes = false;
  let fieldStarted = false; // distinguishes an empty line from a line with one empty field
  let quoteLine = 1;
  let line = 1;

  for (let i = 0; i < text.length; i += 1) {
    const c = text[i];
    if (inQuotes) {
      if (c === '"') {
        if (text[i + 1] === '"') {
          field += '"';
          i += 1;
        } else {
          inQuotes = false;
        }
      } else {
        if (c === '\n') line += 1;
        field += c;
      }
      continue;
    }
    if (c === '"') {
      if (field.trim() === '') {
        // Opening quote (ignore whitespace before it)
        field = '';
        inQuotes = true;
        quoteLine = line;
        fieldStarted = true;
      } else {
        // Stray quote in an unquoted field: keep it literally (lenient)
        field += c;
      }
    } else if (c === ',') {
      row.push(field);
      field = '';
      fieldStarted = true;
    } else if (c === '\n' || c === '\r') {
      if (c === '\r' && text[i + 1] === '\n') i += 1;
      line += 1;
      if (fieldStarted || field !== '' || row.length) {
        row.push(field);
        rows.push(row);
      }
      row = [];
      field = '';
      fieldStarted = false;
    } else {
      field += c;
      fieldStarted = true;
    }
  }
  if (inQuotes) throw new Error(`Unclosed quoted field starting on line ${quoteLine}.`);
  if (fieldStarted || field !== '' || row.length) {
    row.push(field);
    rows.push(row);
  }
  return rows;
}

const FORMULA_PREFIX = /^[=+\-@\t\r]/;

/** Quote a single CSV cell if needed. Optionally neutralise spreadsheet formulas. */
export function csvCell(value, { guardFormula = false } = {}) {
  let s = value === null || value === undefined ? '' : String(value);
  if (guardFormula && FORMULA_PREFIX.test(s)) s = `'${s}`;
  return /[",\r\n]/.test(s) || /^\s|\s$/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

/** Serialise rows of cells to CSV text with CRLF line endings (as RFC 4180 suggests). */
export function toCSV(rows) {
  return rows.map((r) => r.map((c) => csvCell(c)).join(',')).join('\r\n');
}

export const CSV_COLUMNS = ['date', 'type', 'amount', 'category', 'note'];

/** Export transactions to CSV using the documented column format. */
export function transactionsToCSV(txs) {
  const lines = [CSV_COLUMNS.join(',')];
  for (const t of sortTransactions(txs).reverse()) {
    lines.push([
      csvCell(t.date),
      csvCell(t.type),
      csvCell(penceToDecimal(t.amount)),
      csvCell(t.category, { guardFormula: true }),
      csvCell(t.note, { guardFormula: true }),
    ].join(','));
  }
  return `${lines.join('\r\n')}\r\n`;
}

const HEADER_ALIASES = {
  date: ['date', 'transaction date', 'posted', 'posting date'],
  type: ['type', 'direction', 'kind'],
  amount: ['amount', 'value', 'amount (gbp)', 'amount gbp', 'gbp'],
  category: ['category', 'cat'],
  note: ['note', 'notes', 'description', 'memo', 'details', 'payee'],
};

function stripFormulaGuard(s) {
  return /^'[=+\-@]/.test(s) ? s.slice(1) : s;
}

/**
 * Turn CSV text into transactions.
 * Required columns: date, amount. Optional: type, category, note (any order,
 * case-insensitive, a few common aliases). If `type` is missing or blank, the sign
 * of the amount decides: negative = expense, positive = income.
 * @returns {{ transactions: object[], errors: {line: number, message: string}[] }}
 */
export function transactionsFromCSV(text) {
  let rows;
  try {
    rows = parseCSV(text);
  } catch (e) {
    return { transactions: [], errors: [{ line: 0, message: e.message }] };
  }
  if (!rows.length) return { transactions: [], errors: [{ line: 0, message: 'The file is empty.' }] };

  const header = rows[0].map((h) => h.trim().toLowerCase());
  const col = {};
  for (const [key, aliases] of Object.entries(HEADER_ALIASES)) {
    const idx = header.findIndex((h) => aliases.includes(h));
    if (idx !== -1) col[key] = idx;
  }
  const missing = ['date', 'amount'].filter((k) => col[k] === undefined);
  if (missing.length) {
    return {
      transactions: [],
      errors: [{ line: 1, message: `Missing required column(s): ${missing.join(', ')}. Expected a header row like: ${CSV_COLUMNS.join(',')}` }],
    };
  }

  const transactions = [];
  const errors = [];
  rows.slice(1).forEach((cells, i) => {
    const line = i + 2;
    if (cells.every((c) => c.trim() === '')) return; // blank line
    const get = (k) => (col[k] === undefined ? '' : (cells[col[k]] ?? '').trim());

    let pence = parseAmountToPence(get('amount'));
    let type = get('type').toLowerCase();
    if (pence === null) {
      errors.push({ line, message: `Amount "${get('amount')}" is not a number.` });
      return;
    }
    if (!type) {
      type = pence < 0 ? 'expense' : 'income';
    } else if (['debit', 'out', 'spend', 'spending'].includes(type)) {
      type = 'expense';
    } else if (['credit', 'in'].includes(type)) {
      type = 'income';
    }
    pence = Math.abs(pence);

    const category = stripFormulaGuard(get('category')) || (type === 'income' ? 'Other income' : 'Other');
    const result = validateTransaction({
      date: get('date'),
      type,
      amount: pence,
      category,
      note: stripFormulaGuard(get('note')),
    });
    if (result.ok) transactions.push(result.value);
    else errors.push({ line, message: result.errors.join(' ') });
  });
  return { transactions, errors };
}

/* ------------------------------------------------------------------ */
/* Insights                                                            */
/* ------------------------------------------------------------------ */

export const SMALL_PURCHASE_LIMIT = 500; // £5.00

const pct = (x) => `${Math.round(x * 100)}%`;

/**
 * Transparent, rule-based insights for a month. Each insight explains the
 * behavioural idea behind it and exactly how the figure was calculated.
 *
 * @param {object[]} txs all transactions
 * @param {Record<string, number>} budgets
 * @param {string} month "YYYY-MM" being viewed
 * @param {string} today "YYYY-MM-DD", injected for testability
 * @returns {{id: string, title: string, body: string, method: string, idea: string, tone: 'neutral'|'positive'|'caution'}[]}
 */
export function generateInsights(txs, budgets, month, today) {
  const out = [];
  const expenses = txs.filter((t) => t.type === 'expense');
  const monthExp = expenses.filter((t) => monthKey(t.date) === month);
  if (!monthExp.length) return out;

  // 1. Small, frequent purchases (the "latte factor")
  const small = monthExp.filter((t) => t.amount < SMALL_PURCHASE_LIMIT);
  if (small.length >= 3) {
    const total = sum(small);
    out.push({
      id: 'small-purchases',
      title: 'Small purchases add up',
      body: `${small.length} purchases under ${formatGBP(SMALL_PURCHASE_LIMIT)} came to ${formatGBP(total)} this month (about ${formatGBP(total * 12, { whole: true })} a year at this rate).`,
      method: `Counted expenses under ${formatGBP(SMALL_PURCHASE_LIMIT)} dated ${monthLabel(month)}, summed them, and multiplied by 12 for the yearly figure.`,
      idea: 'The "latte factor": small, frequent spends are individually easy to dismiss, so their total is often underestimated.',
      tone: 'neutral',
    });
  }

  // 2. Biggest month-on-month change by category
  const prev = shiftMonth(month, -1);
  const prevTotals = new Map(totalsByCategory(txs, prev).map((r) => [r.category, r.total]));
  if (prevTotals.size) {
    const changes = totalsByCategory(txs, month)
      .map((r) => ({ ...r, before: prevTotals.get(r.category) || 0 }))
      .concat(
        [...prevTotals.entries()]
          .filter(([c]) => !monthExp.some((t) => t.category === c))
          .map(([category, before]) => ({ category, total: 0, before })),
      )
      .filter((r) => r.before >= 1000 || r.total >= 1000) // ignore tiny categories (< £10)
      .map((r) => ({ ...r, delta: r.total - r.before }));
    const rise = changes.filter((r) => r.delta > 0).sort((a, b) => b.delta - a.delta)[0];
    const fall = changes.filter((r) => r.delta < 0).sort((a, b) => a.delta - b.delta)[0];
    const partial = today && monthKey(today) === month;
    const caveat = partial ? ' This month is not over yet, so totals may still rise.' : '';
    if (rise) {
      out.push({
        id: 'mom-rise',
        title: `${rise.category} is up on last month`,
        body: `You spent ${formatGBP(rise.total)} on ${rise.category.toLowerCase()} in ${monthLabel(month)}, ${formatGBP(rise.delta)} more than ${monthLabel(prev)} (${formatGBP(rise.before)}).${caveat}`,
        method: `For each category with at least £10 in either month: this month's total minus last month's. Showing the largest increase.`,
        idea: 'Comparing with your own recent past is a fairer reference point than an abstract target, and changes are easier to notice than levels.',
        tone: 'caution',
      });
    }
    if (fall) {
      out.push({
        id: 'mom-fall',
        title: `${fall.category} is down on last month`,
        body: `${fall.category} came to ${formatGBP(fall.total)}, ${formatGBP(-fall.delta)} less than in ${monthLabel(prev)} (${formatGBP(fall.before)}).${caveat}`,
        method: 'Same comparison as above, showing the largest decrease.',
        idea: 'Noticing progress is motivating; positive feedback tends to sustain a habit better than warnings alone.',
        tone: 'positive',
      });
    }
  }

  // 3. Budget pace: projected spend for the rest of the month
  if (today && monthKey(today) === month) {
    const dayNum = Number(today.slice(8, 10));
    const days = daysInMonth(month);
    const atRisk = budgetStatus(budgets, txs, month)
      .map((b) => {
        const spentToDate = sum(monthExp.filter((t) => t.category === b.category && t.date <= today));
        return { ...b, projected: Math.round((spentToDate / dayNum) * days) };
      })
      .filter((b) => b.status !== 'over' && b.projected > b.limit)
      .sort((a, b) => b.projected / b.limit - a.projected / a.limit)[0];
    if (atRisk && dayNum < days) {
      out.push({
        id: 'budget-pace',
        title: `${atRisk.category} is on course to pass its budget`,
        body: `At your current pace you would spend about ${formatGBP(atRisk.projected, { whole: true })} on ${atRisk.category.toLowerCase()} by the end of the month, against a budget of ${formatGBP(atRisk.limit, { whole: true })}.`,
        method: `Spending so far (${formatGBP(atRisk.spent)}) ÷ ${dayNum} days elapsed × ${days} days in the month. A straight-line projection: it assumes the rest of the month looks like the start.`,
        idea: 'The planning fallacy: people tend to underestimate future spending. A simple pace check makes the trajectory visible early.',
        tone: 'caution',
      });
    }
  }

  // 4. Weekend vs weekday spending (discretionary categories only)
  const fixed = new Set(['Rent', 'Bills', 'Subscriptions', 'Education']);
  const disc = monthExp.filter((t) => !fixed.has(t.category));
  if (disc.length >= 8) {
    let weekendDays = 0;
    let weekdayDays = 0;
    const lastDay = today && monthKey(today) === month ? Number(today.slice(8, 10)) : daysInMonth(month);
    for (let d = 1; d <= lastDay; d += 1) {
      const dow = dayOfWeek(`${month}-${String(d).padStart(2, '0')}`);
      if (dow === 0 || dow === 6) weekendDays += 1;
      else weekdayDays += 1;
    }
    const weekendTotal = sum(disc.filter((t) => [0, 6].includes(dayOfWeek(t.date))));
    const weekdayTotal = sum(disc) - weekendTotal;
    if (weekendDays && weekdayDays) {
      const weekendAvg = weekendTotal / weekendDays;
      const weekdayAvg = weekdayTotal / weekdayDays;
      const ratio = weekdayAvg > 0 ? weekendAvg / weekdayAvg : null;
      if (ratio !== null && ratio >= 1.25) {
        out.push({
          id: 'weekend',
          title: 'Weekends cost more',
          body: `On an average weekend day you spent ${formatGBP(Math.round(weekendAvg))} on everyday items, against ${formatGBP(Math.round(weekdayAvg))} on a weekday (${ratio.toFixed(1)}×).`,
          method: `Discretionary spending only (excludes rent, bills, subscriptions and education). Weekend total ÷ ${weekendDays} weekend days; weekday total ÷ ${weekdayDays} weekdays, up to ${lastDay} ${monthLabel(month, 'short').split(' ')[0]}.`,
          idea: 'Spending is shaped by context and routine. Knowing when spending happens is often more useful than knowing what it was on.',
          tone: 'neutral',
        });
      }
    }
  }

  // 5. Recurring payments (same note & amount in each of the last three months)
  const months3 = [shiftMonth(month, -2), shiftMonth(month, -1), month];
  const groups = new Map();
  for (const t of expenses) {
    const mk = monthKey(t.date);
    if (!months3.includes(mk) || !t.note) continue;
    const key = `${t.note.toLowerCase()}|${t.amount}`;
    if (!groups.has(key)) groups.set(key, { note: t.note, amount: t.amount, months: new Set() });
    groups.get(key).months.add(mk);
  }
  const recurring = [...groups.values()].filter((g) => g.months.size === 3 && g.amount < 10000);
  if (recurring.length) {
    const monthly = recurring.reduce((a, g) => a + g.amount, 0);
    const names = recurring.slice(0, 4).map((g) => g.note).join(', ');
    out.push({
      id: 'recurring',
      title: 'Recurring payments to review',
      body: `${recurring.length} payment${recurring.length === 1 ? '' : 's'} repeated in each of the last three months (${names}${recurring.length > 4 ? ', …' : ''}), totalling ${formatGBP(monthly)} a month or ${formatGBP(monthly * 12, { whole: true })} a year.`,
      method: 'Expenses with the same note and exact amount in each of the three months ending this month; payments of £100 or more (such as rent) are left out.',
      idea: 'Status quo bias: subscriptions continue by default, so they are rarely re-evaluated. An occasional review is a low-effort win.',
      tone: 'neutral',
    });
  }

  // 6. Savings rate
  const s = monthSummary(txs, month);
  if (s.income > 0) {
    const positive = s.net >= 0;
    out.push({
      id: 'savings-rate',
      title: positive ? `You kept ${pct(s.savingsRate)} of your income` : 'Spending was above income',
      body: positive
        ? `Income of ${formatGBP(s.income)} minus spending of ${formatGBP(s.expense)} leaves ${formatGBP(s.net)}.`
        : `Spending of ${formatGBP(s.expense)} was ${formatGBP(-s.net)} more than income of ${formatGBP(s.income)}. For students paid termly, this can be expected in some months.`,
      method: '(Income − spending) ÷ income, for transactions dated this month.',
      idea: 'Framing saving as a share of income (rather than what is left over) is the idea behind "pay yourself first".',
      tone: positive ? 'positive' : 'caution',
    });
  }

  return out;
}

/* ------------------------------------------------------------------ */
/* Demo data                                                           */
/* ------------------------------------------------------------------ */

/** Small deterministic PRNG (mulberry32) so the demo data is identical every time. */
export function seededRandom(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * Fictional student budget for the three months ending in the month of `today`.
 * Transactions after `today` are not generated.
 */
export function generateDemoData(today) {
  const rand = seededRandom(20260901);
  const end = monthKey(today);
  const months = [shiftMonth(end, -2), shiftMonth(end, -1), end];
  const txs = [];
  const add = (date, type, amount, category, note) => {
    if (date > today) return;
    txs.push({ id: `demo-${txs.length + 1}`, date, type, amount, category, note });
  };
  const pick = (arr) => arr[Math.floor(rand() * arr.length)];
  const between = (lo, hi) => Math.round(lo + rand() * (hi - lo));

  months.forEach((m, mi) => {
    const days = daysInMonth(m);
    const d = (n) => `${m}-${String(Math.min(n, days)).padStart(2, '0')}`;

    // Income
    add(d(1), 'income', 52000, 'Wages', 'Part-time café shifts');
    add(d(15), 'income', 48500, 'Wages', 'Part-time café shifts');
    if (mi === 0) add(d(3), 'income', 165000, 'Student loan', 'Maintenance loan instalment');
    if (mi === 2) add(d(12), 'income', 5000, 'Gifts', 'Birthday money from Gran');

    // Fixed costs
    add(d(1), 'expense', 59500, 'Rent', 'Shared house rent');
    add(d(5), 'expense', 4200, 'Bills', 'Energy and broadband (my share)');
    add(d(8), 'expense', 1000, 'Bills', 'Phone contract');
    add(d(9), 'expense', 1199, 'Subscriptions', 'Music streaming');
    add(d(14), 'expense', 599, 'Subscriptions', 'Cloud storage');
    add(d(20), 'expense', 1099, 'Subscriptions', 'Video streaming');
    add(d(2), 'expense', 3000, 'Health', 'Gym membership');

    // Variable spending, a little busier each month
    for (let day = 1; day <= days; day += 1) {
      const date = d(day);
      const dow = dayOfWeek(date);
      const weekend = dow === 0 || dow === 6;
      if (rand() < (weekend ? 0.35 : 0.6) + mi * 0.05) {
        add(date, 'expense', between(250, 460), 'Coffee & snacks', pick(['Campus café flat white', 'Library vending machine', 'Meal deal', 'Bakery pastry']));
      }
      if (dow === 1 || (dow === 4 && rand() < 0.6)) {
        add(date, 'expense', between(1800, 4200), 'Groceries', pick(['Supermarket weekly shop', 'Corner shop top-up', 'Market fruit and veg']));
      }
      if (weekend && rand() < 0.55 + mi * 0.1) {
        add(date, 'expense', between(1200, 3400), 'Eating out', pick(['Pizza with flatmates', 'Brunch', 'Takeaway curry', 'Students’ union bar']));
      }
      if (!weekend && rand() < 0.3) {
        add(date, 'expense', pick([190, 190, 380]), 'Transport', 'Bus fare');
      }
      if (weekend && rand() < 0.25) {
        add(date, 'expense', between(800, 2500), 'Entertainment', pick(['Cinema', 'Gig ticket', 'Bowling', 'Board game café']));
      }
      if (rand() < 0.06) {
        add(date, 'expense', between(1500, 4500), 'Shopping', pick(['Charity shop jumper', 'Trainers (sale)', 'Phone case', 'Stationery']));
      }
    }
    if (mi === 0) add(d(6), 'expense', 6450, 'Education', 'Second-hand textbooks');
    if (mi === 1) add(d(22), 'expense', 4600, 'Transport', 'Train home for the weekend');
    if (mi === 2) add(d(10), 'expense', 8900, 'Shopping', 'Winter coat');
  });

  const budgets = {
    Groceries: 22000,
    'Eating out': 12000,
    'Coffee & snacks': 4500,
    Transport: 6000,
    Entertainment: 5000,
    Shopping: 12000,
    Subscriptions: 3500,
  };
  return { transactions: txs, budgets };
}
