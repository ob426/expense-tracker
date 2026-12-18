/**
 * UI layer for Pocket Ledger: wires the DOM to the pure functions in logic.js.
 * All state lives in localStorage under a single versioned key.
 */
import {
  EXPENSE_CATEGORIES, INCOME_CATEGORIES, budgetStatus, filterTransactions, formatGBP,
  generateDemoData, generateInsights, monthKey, monthLabel, monthSummary, monthlyTotals,
  parseAmountToPence, penceToDecimal, shiftMonth, sortTransactions, todayISO, totalsByCategory,
  transactionsFromCSV, transactionsToCSV, validateTransaction,
} from './logic.js';
import { categoryColour, donutChart, escapeHTML, trendChart } from './charts.js';

const STORAGE_KEY = 'pocket-ledger:v1';
const $ = (sel) => document.querySelector(sel);

/* ---------------- State & persistence ---------------- */

const state = {
  transactions: [],
  budgets: {},
  demo: false,
  month: monthKey(todayISO()),
  filters: { query: '', scope: 'month', type: 'all', category: 'all' },
  editingId: null,
  showAllInsights: false,
};

function load() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) {
      Object.assign(state, { transactions: [], budgets: {}, demo: false });
      return;
    }
    const data = JSON.parse(raw);
    if (data && data.version === 1) {
      state.transactions = Array.isArray(data.transactions)
        ? data.transactions.map((t) => validateTransaction(t)).filter((r) => r.ok).map((r) => r.value)
        : [];
      state.budgets = data.budgets && typeof data.budgets === 'object' ? data.budgets : {};
      state.demo = Boolean(data.demo);
    }
  } catch (e) {
    console.warn('Could not read saved data; starting fresh.', e);
  }
}

function save() {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify({
      version: 1, transactions: state.transactions, budgets: state.budgets, demo: state.demo,
    }));
  } catch (e) {
    toast('Could not save: browser storage is full or unavailable.');
  }
}

/* ---------------- Helpers ---------------- */

let toastTimer;
function toast(message) {
  const el = $('#toast');
  el.textContent = message;
  el.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.remove('show'), 3200);
}

function allCategories() {
  const used = new Set(state.transactions.map((t) => t.category));
  const base = [...EXPENSE_CATEGORIES, ...INCOME_CATEGORIES];
  return [...base, ...[...used].filter((c) => !base.includes(c)).sort()];
}

function formatDate(iso) {
  const [y, m, d] = iso.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d)).toLocaleDateString('en-GB', {
    day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC',
  });
}

/** Promise-based confirm dialog. Resolves true only if the user confirms. */
let pendingConfirm = null;
function confirmDialog(title, body, okLabel = 'Confirm') {
  const dlg = $('#confirm-dialog');
  if (pendingConfirm) pendingConfirm(false); // never let an old prompt act on a new one
  $('#confirm-title').textContent = title;
  $('#confirm-body').textContent = body;
  $('#confirm-ok').textContent = okLabel;
  dlg.returnValue = '';
  dlg.showModal();
  // Resolve from the button click itself rather than waiting for the dialog's
  // asynchronous "close" event; Escape resolves to false via "cancel".
  return new Promise((resolve) => {
    const finish = (ok) => {
      dlg.removeEventListener('click', onClick);
      dlg.removeEventListener('cancel', onCancel);
      dlg.removeEventListener('close', onClose);
      pendingConfirm = null;
      if (dlg.open) dlg.close(ok ? 'ok' : 'cancel');
      resolve(ok);
    };
    const onClick = (e) => {
      const btn = e.target.closest('button[value]');
      if (!btn) return;
      e.preventDefault();
      finish(btn.value === 'ok');
    };
    const onCancel = () => finish(false);
    const onClose = () => {
      if (!dlg.open) finish(false);
    };
    pendingConfirm = finish;
    dlg.addEventListener('click', onClick);
    dlg.addEventListener('cancel', onCancel);
    dlg.addEventListener('close', onClose);
  });
}

/* ---------------- Rendering ---------------- */

function render() {
  const { month } = state;
  $('#month-title').textContent = monthLabel(month);
  $('#demo-banner').hidden = !state.demo;
  document.title = `${monthLabel(month)} · Pocket Ledger`;

  renderSummary();
  renderDonut();
  renderTrend();
  renderBudgets();
  renderInsights();
  renderCategoryFilter();
  renderTransactions();
}

function renderSummary() {
  const s = monthSummary(state.transactions, state.month);
  $('#stat-income').textContent = formatGBP(s.income);
  $('#stat-expense').textContent = formatGBP(s.expense);
  const net = $('#stat-net');
  net.textContent = `${s.net < 0 ? '−' : ''}${formatGBP(Math.abs(s.net))}`;
  net.className = `stat-value ${s.net < 0 ? 'expense' : s.net > 0 ? 'income' : ''}`;
  $('#stat-rate').textContent = s.savingsRate === null ? '–' : `${s.savingsRate < 0 ? '−' : ''}${Math.abs(Math.round(s.savingsRate * 100))}%`;
}

function renderDonut() {
  const rows = totalsByCategory(state.transactions, state.month, 'expense');
  $('#donut').innerHTML = donutChart(rows);
  $('#donut-legend').innerHTML = rows.length
    ? rows.map((r) => `<li><span class="dot" style="background:${categoryColour(r.category)}"></span>
        <span>${escapeHTML(r.category)}</span><span class="amt">${formatGBP(r.total)}</span>
        <span class="share">${Math.round(r.share * 100)}%</span></li>`).join('')
    : '<li class="empty-inline">No spending recorded this month.</li>';
}

function renderTrend() {
  const rows = monthlyTotals(state.transactions, state.month, 6);
  $('#trend').innerHTML = trendChart(rows, { selected: state.month });
  $('#trend-table').innerHTML = `<table><thead><tr><th scope="col">Month</th><th scope="col">Income</th><th scope="col">Spending</th><th scope="col">Net</th></tr></thead><tbody>${rows
    .map((r) => `<tr><th scope="row">${escapeHTML(monthLabel(r.month))}</th><td>${formatGBP(r.income)}</td><td>${formatGBP(r.expense)}</td><td>${formatGBP(r.income - r.expense)}</td></tr>`)
    .join('')}</tbody></table>`;
}

function renderBudgets() {
  const rows = budgetStatus(state.budgets, state.transactions, state.month);
  const list = $('#budget-list');
  if (!rows.length) {
    list.innerHTML = '<li class="empty-inline">No budgets yet. Use “Edit budgets” to set a monthly limit for a category.</li>';
    return;
  }
  list.innerHTML = rows.map((b) => {
    const pct = Math.round(b.ratio * 100);
    const badge = b.status === 'over' ? '<span class="badge over">Over</span>'
      : b.status === 'warning' ? '<span class="badge warning">Nearly there</span>' : '';
    const status = b.status === 'over'
      ? `${formatGBP(-b.remaining)} over budget`
      : `${formatGBP(b.remaining)} left`;
    return `<li class="budget-row ${b.status}">
      <div class="top"><span class="name">${escapeHTML(b.category)}${badge}</span>
      <span class="figs">${formatGBP(b.spent)} of ${formatGBP(b.limit, { whole: b.limit % 100 === 0 })}</span></div>
      <div class="bar" role="progressbar" aria-label="${escapeHTML(b.category)} budget used" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${Math.min(pct, 100)}" aria-valuetext="${pct}% used, ${escapeHTML(status)}"><span style="width:${Math.min(pct, 100)}%"></span></div>
      <div class="status">${pct}% used · ${escapeHTML(status)}</div>
    </li>`;
  }).join('');
}

// Most actionable first; the rest sit behind "Show more" so the panel stays scannable.
const INSIGHT_PRIORITY = ['budget-pace', 'small-purchases', 'mom-rise', 'recurring', 'weekend', 'mom-fall', 'savings-rate'];
const INSIGHTS_SHOWN = 4;

function renderInsights() {
  const items = generateInsights(state.transactions, state.budgets, state.month, todayISO())
    .sort((a, b) => INSIGHT_PRIORITY.indexOf(a.id) - INSIGHT_PRIORITY.indexOf(b.id));
  const list = $('#insight-list');
  const more = $('#insights-more');
  if (!items.length) {
    list.innerHTML = '<li class="empty-inline">Insights appear once there is some spending in this month.</li>';
    more.hidden = true;
    return;
  }
  const visible = state.showAllInsights ? items : items.slice(0, INSIGHTS_SHOWN);
  list.innerHTML = visible.map((i) => `<li class="insight ${i.tone}">
      <h4>${escapeHTML(i.title)}</h4>
      <p>${escapeHTML(i.body)}</p>
      <details><summary>How this was worked out</summary>
        <p><strong>Calculation:</strong> ${escapeHTML(i.method)}</p>
        <p><strong>Why it matters:</strong> ${escapeHTML(i.idea)}</p>
      </details>
    </li>`).join('');
  const hiddenCount = items.length - INSIGHTS_SHOWN;
  more.hidden = hiddenCount <= 0;
  more.textContent = state.showAllInsights ? 'Show fewer' : `Show ${hiddenCount} more`;
  more.setAttribute('aria-expanded', String(Boolean(state.showAllInsights)));
}

function renderCategoryFilter() {
  const sel = $('#f-category');
  const current = state.filters.category;
  const cats = allCategories();
  sel.innerHTML = `<option value="all">All categories</option>${cats
    .map((c) => `<option value="${escapeHTML(c)}">${escapeHTML(c)}</option>`).join('')}`;
  sel.value = cats.includes(current) ? current : 'all';
  state.filters.category = sel.value;
}

function renderTransactions() {
  const f = state.filters;
  const rows = sortTransactions(filterTransactions(state.transactions, {
    month: f.scope === 'all' ? 'all' : state.month, type: f.type, category: f.category, query: f.query,
  }));
  const body = $('#tx-body');
  const empty = $('#tx-empty');
  const LIMIT = 300;
  body.innerHTML = rows.slice(0, LIMIT).map((t) => {
    const sign = t.type === 'income' ? '+' : '−';
    const label = `${t.note || t.category} on ${formatDate(t.date)}`;
    return `<tr>
      <td class="date">${escapeHTML(formatDate(t.date))}</td>
      <td class="note">${t.note ? escapeHTML(t.note) : '<span class="muted">—</span>'}</td>
      <td class="cat"><span class="chip"><span class="dot" style="background:${t.type === 'income' ? 'var(--income)' : categoryColour(t.category)}"></span>${escapeHTML(t.category)}</span></td>
      <td class="num ${t.type === 'income' ? 'income-amt' : ''}"><span class="visually-hidden">${t.type === 'income' ? 'Income' : 'Spending'} </span><span aria-hidden="true">${sign}</span>${formatGBP(t.amount)}</td>
      <td class="actions">
        <button type="button" class="btn btn-small" data-edit="${escapeHTML(t.id)}" aria-label="Edit ${escapeHTML(label)}">Edit</button>
        <button type="button" class="btn btn-small btn-danger-quiet" data-delete="${escapeHTML(t.id)}" aria-label="Delete ${escapeHTML(label)}">Delete</button>
      </td>
    </tr>`;
  }).join('');

  const total = state.transactions.length;
  $('#tx-count').textContent = rows.length > LIMIT
    ? `Showing the newest ${LIMIT} of ${rows.length} matching transactions`
    : `${rows.length} transaction${rows.length === 1 ? '' : 's'}`;
  empty.hidden = rows.length > 0;
  if (!total) {
    empty.innerHTML = 'No transactions yet. Add one, import a CSV, or <button type="button" class="link-btn" data-demo>load the demo data</button> to explore.';
  } else if (!rows.length) {
    empty.textContent = f.scope === 'month'
      ? `Nothing matches in ${monthLabel(state.month)}. Try “All time” or reset the filters.`
      : 'Nothing matches these filters.';
  }
}

/* ---------------- Transaction dialog ---------------- */

function fillCategorySelect(type, selected) {
  const base = type === 'income' ? INCOME_CATEGORIES : EXPENSE_CATEGORIES;
  const extra = selected && !base.includes(selected) ? [selected] : [];
  const sel = $('#tx-category');
  sel.innerHTML = [...base, ...extra].map((c) => `<option>${escapeHTML(c)}</option>`).join('');
  sel.value = selected && [...base, ...extra].includes(selected) ? selected : base[0];
}

function clearFieldErrors() {
  for (const id of ['amount', 'date']) {
    $(`#tx-${id}`).removeAttribute('aria-invalid');
    $(`#tx-${id}-err`).textContent = '';
  }
  $('#tx-form-error').textContent = '';
}

function openTxDialog(tx = null) {
  state.editingId = tx ? tx.id : null;
  clearFieldErrors();
  $('#tx-dialog-title').textContent = tx ? 'Edit transaction' : 'Add transaction';
  const type = tx ? tx.type : 'expense';
  $(`#t-${type}`).checked = true;
  fillCategorySelect(type, tx?.category);
  $('#tx-amount').value = tx ? penceToDecimal(tx.amount) : '';
  const today = todayISO();
  $('#tx-date').value = tx ? tx.date : (monthKey(today) === state.month ? today : `${state.month}-01`);
  $('#tx-note').value = tx ? tx.note : '';
  $('#tx-dialog').showModal();
  $('#tx-amount').focus();
}

function submitTx(e) {
  e.preventDefault();
  clearFieldErrors();
  const type = document.querySelector('input[name="type"]:checked').value;
  const amountText = $('#tx-amount').value;
  const pence = parseAmountToPence(amountText);
  let bad = false;
  if (pence === null || pence <= 0) {
    $('#tx-amount').setAttribute('aria-invalid', 'true');
    $('#tx-amount-err').textContent = 'Enter an amount above £0, like 4.50.';
    bad = true;
  }
  if (!$('#tx-date').value) {
    $('#tx-date').setAttribute('aria-invalid', 'true');
    $('#tx-date-err').textContent = 'Choose a date.';
    bad = true;
  }
  if (bad) {
    (pence === null || pence <= 0 ? $('#tx-amount') : $('#tx-date')).focus();
    return;
  }
  const result = validateTransaction({
    id: state.editingId || undefined,
    type, amount: pence, date: $('#tx-date').value, category: $('#tx-category').value, note: $('#tx-note').value,
  });
  if (!result.ok) {
    $('#tx-form-error').textContent = result.errors.join(' ');
    return;
  }
  const tx = result.value;
  if (state.editingId) {
    state.transactions = state.transactions.map((t) => (t.id === state.editingId ? tx : t));
    toast('Transaction updated.');
  } else {
    state.transactions.push(tx);
    toast(`Added ${formatGBP(tx.amount)} ${tx.type === 'income' ? 'income' : 'spending'}.`);
  }
  state.month = monthKey(tx.date);
  save();
  $('#tx-dialog').close();
  render();
}

/* ---------------- Budgets dialog ---------------- */

function openBudgetDialog() {
  const cats = [...EXPENSE_CATEGORIES, ...Object.keys(state.budgets).filter((c) => !EXPENSE_CATEGORIES.includes(c))];
  $('#budget-fields').innerHTML = cats.map((c, i) => `<div class="field">
      <label for="b-${i}">${escapeHTML(c)} (£)</label>
      <input id="b-${i}" data-category="${escapeHTML(c)}" inputmode="decimal" autocomplete="off"
        value="${state.budgets[c] ? penceToDecimal(state.budgets[c]) : ''}" placeholder="No budget">
    </div>`).join('');
  $('#budget-form-error').textContent = '';
  $('#budget-dialog').showModal();
}

function submitBudgets(e) {
  e.preventDefault();
  const next = {};
  const bad = [];
  for (const input of document.querySelectorAll('#budget-fields input')) {
    input.removeAttribute('aria-invalid');
    const v = input.value.trim();
    if (!v) continue;
    const p = parseAmountToPence(v);
    if (p === null || p < 0) {
      input.setAttribute('aria-invalid', 'true');
      bad.push(input.dataset.category);
    } else if (p > 0) {
      next[input.dataset.category] = p;
    }
  }
  if (bad.length) {
    $('#budget-form-error').textContent = `Please enter a valid amount for: ${bad.join(', ')}.`;
    return;
  }
  state.budgets = next;
  save();
  $('#budget-dialog').close();
  render();
  toast('Budgets saved.');
}

/* ---------------- Import / export / demo / clear ---------------- */

async function importFile(file) {
  if (!file) return;
  if (file.size > 5 * 1024 * 1024) {
    toast('That file is over 5 MB. Please split it into smaller files.');
    return;
  }
  const text = await file.text();
  const { transactions, errors } = transactionsFromCSV(text);

  // Skip exact duplicates (same date, type, amount, category and note) so re-importing is safe.
  const key = (t) => [t.date, t.type, t.amount, t.category, t.note].join('|');
  const existing = new Set(state.demo ? [] : state.transactions.map(key));
  const fresh = [];
  let dupes = 0;
  for (const t of transactions) {
    if (existing.has(key(t))) dupes += 1;
    else {
      existing.add(key(t));
      fresh.push(t);
    }
  }
  const replacedDemo = fresh.length > 0 && state.demo;
  if (fresh.length) {
    if (state.demo) {
      state.transactions = [];
      state.budgets = {};
      state.demo = false;
    }
    state.transactions.push(...fresh);
    state.month = monthKey(sortTransactions(fresh)[0].date);
    save();
    render();
  }

  const body = $('#import-body');
  const errList = errors.slice(0, 50).map((er) => `<li>${er.line ? `Row ${er.line}: ` : ''}${escapeHTML(er.message)}</li>`).join('');
  body.innerHTML = `<p><strong>${fresh.length}</strong> transaction${fresh.length === 1 ? '' : 's'} imported from <em>${escapeHTML(file.name)}</em>.</p>
    ${replacedDemo ? '<p>The demo transactions and budgets were removed so your figures are not mixed with fictional ones.</p>' : ''}
    ${dupes ? `<p>${dupes} duplicate${dupes === 1 ? ' was' : 's were'} skipped.</p>` : ''}
    ${errors.length ? `<p>${errors.length} row${errors.length === 1 ? '' : 's'} could not be read:</p><ul class="import-errors">${errList}${errors.length > 50 ? '<li>…</li>' : ''}</ul>` : ''}`;
  $('#import-dialog').showModal();
}

function exportCSV() {
  if (!state.transactions.length) {
    toast('Nothing to export yet.');
    return;
  }
  const blob = new Blob([transactionsToCSV(state.transactions)], { type: 'text/csv;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `pocket-ledger-${todayISO()}.csv`;
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
  toast(`Exported ${state.transactions.length} transactions.`);
}

async function loadDemo() {
  if (state.transactions.length && !state.demo) {
    const ok = await confirmDialog('Replace your data with demo data?',
      'This removes your own transactions and budgets from this browser. Export a CSV first if you want to keep them.', 'Replace');
    if (!ok) return;
  }
  const today = todayISO();
  const demo = generateDemoData(today);
  state.transactions = demo.transactions;
  state.budgets = demo.budgets;
  state.demo = true;
  state.month = monthKey(today);
  save();
  render();
  toast(`Loaded ${demo.transactions.length} fictional transactions.`);
}

async function clearData() {
  if (!state.transactions.length && !Object.keys(state.budgets).length) {
    toast('There is nothing to clear.');
    return;
  }
  const ok = await confirmDialog('Clear all data?',
    `This permanently deletes ${state.transactions.length} transactions and your budgets from this browser. It cannot be undone.`, 'Clear everything');
  if (!ok) return;
  state.transactions = [];
  state.budgets = {};
  state.demo = false;
  save();
  render();
  toast('All data cleared.');
}

async function deleteTx(id) {
  const t = state.transactions.find((x) => x.id === id);
  if (!t) return;
  const ok = await confirmDialog('Delete this transaction?',
    `${t.note || t.category}, ${formatGBP(t.amount)} on ${formatDate(t.date)}.`, 'Delete');
  if (!ok) return;
  state.transactions = state.transactions.filter((x) => x.id !== id);
  save();
  render();
  toast('Transaction deleted.');
}

/* ---------------- Events ---------------- */

function bind() {
  $('#prev-month').addEventListener('click', () => { state.month = shiftMonth(state.month, -1); render(); });
  $('#next-month').addEventListener('click', () => { state.month = shiftMonth(state.month, 1); render(); });
  $('#this-month').addEventListener('click', () => { state.month = monthKey(todayISO()); render(); });
  $('#btn-add').addEventListener('click', () => openTxDialog());
  $('#btn-budgets').addEventListener('click', openBudgetDialog);
  $('#insights-more').addEventListener('click', () => { state.showAllInsights = !state.showAllInsights; renderInsights(); });
  $('#btn-demo').addEventListener('click', loadDemo);
  $('#btn-export').addEventListener('click', exportCSV);
  $('#btn-clear').addEventListener('click', clearData);
  $('#btn-banner-clear').addEventListener('click', clearData);
  $('#btn-import').addEventListener('click', () => $('#file-import').click());
  $('#file-import').addEventListener('change', async (e) => {
    await importFile(e.target.files[0]);
    e.target.value = '';
  });

  $('#tx-form').addEventListener('submit', submitTx);
  $('#budget-form').addEventListener('submit', submitBudgets);
  for (const r of document.querySelectorAll('input[name="type"]')) {
    r.addEventListener('change', () => fillCategorySelect(r.value));
  }
  for (const btn of document.querySelectorAll('[data-close]')) {
    btn.addEventListener('click', () => btn.closest('dialog').close());
  }

  // Delegated table / empty-state actions
  document.addEventListener('click', (e) => {
    const edit = e.target.closest('[data-edit]');
    const del = e.target.closest('[data-delete]');
    if (edit) openTxDialog(state.transactions.find((t) => t.id === edit.dataset.edit));
    else if (del) deleteTx(del.dataset.delete);
    else if (e.target.closest('[data-demo]')) loadDemo();
  });

  // Filters
  const f = state.filters;
  $('#f-query').addEventListener('input', (e) => { f.query = e.target.value; renderTransactions(); });
  $('#f-scope').addEventListener('change', (e) => { f.scope = e.target.value; renderTransactions(); });
  $('#f-type').addEventListener('change', (e) => { f.type = e.target.value; renderTransactions(); });
  $('#f-category').addEventListener('change', (e) => { f.category = e.target.value; renderTransactions(); });
  $('#filters').addEventListener('submit', (e) => e.preventDefault());
  $('#filters').addEventListener('reset', () => {
    Object.assign(f, { query: '', scope: 'month', type: 'all', category: 'all' });
    setTimeout(renderTransactions); // let the form reset its controls first
  });

  // Keep multiple tabs in sync
  window.addEventListener('storage', (e) => {
    if (e.key === STORAGE_KEY) { load(); render(); }
  });
}

load();
bind();
render();
