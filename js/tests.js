/**
 * A tiny, dependency-free test runner for the pure logic.
 * Results render in tests.html and are exposed on window.testResults.
 */
import * as L from './logic.js';
import { escapeHTML, niceMax, donutChart, trendChart } from './charts.js';

const suites = [];
let current;
function describe(name, fn) {
  current = { name, tests: [] };
  suites.push(current);
  fn();
}
function it(name, fn) {
  current.tests.push({ name, fn });
}

function fmt(v) {
  return typeof v === 'string' ? JSON.stringify(v) : JSON.stringify(v, null, 0);
}
function deepEqual(a, b) {
  return JSON.stringify(a) === JSON.stringify(b);
}
const assert = {
  equal(actual, expected, msg = '') {
    if (!deepEqual(actual, expected)) throw new Error(`${msg}\nexpected ${fmt(expected)}\n     got ${fmt(actual)}`);
  },
  ok(value, msg = 'expected a truthy value') {
    if (!value) throw new Error(msg);
  },
  throws(fn, pattern, msg = 'expected an error') {
    try {
      fn();
    } catch (e) {
      if (pattern && !pattern.test(e.message)) throw new Error(`${msg}: wrong message "${e.message}"`);
      return;
    }
    throw new Error(msg);
  },
};

const tx = (date, type, amount, category, note = '') => ({ id: `${date}-${amount}-${note}`, date, type, amount, category, note });

/* ------------------------------------------------------------------ */

describe('Money', () => {
  it('parses plain and formatted amounts to pence', () => {
    assert.equal(L.parseAmountToPence('12'), 1200);
    assert.equal(L.parseAmountToPence('12.5'), 1250);
    assert.equal(L.parseAmountToPence('0.07'), 7);
    assert.equal(L.parseAmountToPence('.5'), 50);
    assert.equal(L.parseAmountToPence('£1,234.56'), 123456);
    assert.equal(L.parseAmountToPence(' GBP 3.20 '), 320);
  });
  it('avoids floating-point error (0.1 + 0.2)', () => {
    assert.equal(L.parseAmountToPence('0.10') + L.parseAmountToPence('0.20'), 30);
    assert.equal(L.parseAmountToPence('19.99'), 1999);
  });
  it('handles negatives and accounting brackets', () => {
    assert.equal(L.parseAmountToPence('-4.20'), -420);
    assert.equal(L.parseAmountToPence('(4.20)'), -420);
    assert.equal(L.parseAmountToPence('-£12.99'), -1299);
  });
  it('rejects invalid input', () => {
    for (const bad of ['', 'abc', '1.234', '1,23', '12..5', '£', '1e3', '--5', null, undefined, NaN, '1 000']) {
      assert.equal(L.parseAmountToPence(bad), null, `input ${fmt(bad)}`);
    }
  });
  it('formats pence as GBP', () => {
    assert.equal(L.formatGBP(123456), '£1,234.56');
    assert.equal(L.formatGBP(5), '£0.05');
    assert.equal(L.formatGBP(150000, { whole: true }), '£1,500');
    assert.equal(L.penceToDecimal(1250), '12.50');
    assert.equal(L.penceToDecimal(-7), '-0.07');
  });
});

describe('Dates', () => {
  it('validates real calendar dates', () => {
    assert.ok(L.isValidISODate('2024-02-29'), 'leap day 2024');
    assert.ok(!L.isValidISODate('2025-02-29'), 'no leap day 2025');
    assert.ok(!L.isValidISODate('2026-13-01'), 'month 13');
    assert.ok(!L.isValidISODate('2026-04-31'), '31 April');
  });
  it('normalises ISO and UK day-first formats', () => {
    assert.equal(L.normaliseDate('2026-3-7'), '2026-03-07');
    assert.equal(L.normaliseDate('07/03/2026'), '2026-03-07');
    assert.equal(L.normaliseDate('7.3.26'), '2026-03-07');
    assert.equal(L.normaliseDate('31/02/2026'), null);
    assert.equal(L.normaliseDate('03/31/2026'), null, 'US order is rejected, not silently swapped');
  });
  it('shifts months across year boundaries', () => {
    assert.equal(L.shiftMonth('2026-01', -1), '2025-12');
    assert.equal(L.shiftMonth('2025-12', 1), '2026-01');
    assert.equal(L.shiftMonth('2026-03', -14), '2025-01');
  });
  it('counts days and weekdays without timezone drift', () => {
    assert.equal(L.daysInMonth('2024-02'), 29);
    assert.equal(L.daysInMonth('2026-04'), 30);
    assert.equal(L.dayOfWeek('2026-12-19'), 6); // Saturday
    assert.equal(L.dayOfWeek('2026-12-21'), 1); // Monday
  });
});

describe('Validation, filtering and aggregation', () => {
  const data = [
    tx('2026-03-01', 'income', 100000, 'Wages', 'Café shifts'),
    tx('2026-03-02', 'expense', 320, 'Coffee & snacks', 'Flat white'),
    tx('2026-03-03', 'expense', 4500, 'Groceries', 'Weekly shop'),
    tx('2026-03-20', 'expense', 1500, 'Groceries', 'Top-up'),
    tx('2026-02-10', 'expense', 2000, 'Groceries', 'Weekly shop'),
  ];
  it('validates a transaction and normalises fields', () => {
    const r = L.validateTransaction({ date: '07/03/2026', type: 'Expense', amount: '4.50', category: ' Groceries ', note: ' x ' });
    assert.ok(r.ok);
    assert.equal([r.value.date, r.value.type, r.value.amount, r.value.category, r.value.note], ['2026-03-07', 'expense', 450, 'Groceries', 'x']);
  });
  it('rejects zero, negative and missing fields', () => {
    assert.ok(!L.validateTransaction({ date: '2026-03-07', type: 'expense', amount: '0', category: 'X' }).ok);
    assert.ok(!L.validateTransaction({ date: '2026-03-07', type: 'expense', amount: '-1', category: 'X' }).ok);
    assert.ok(!L.validateTransaction({ date: '', type: 'gift', amount: '1', category: '' }).ok);
    assert.equal(L.validateTransaction({ date: '', type: 'gift', amount: '1', category: '' }).errors.length, 3);
  });
  it('filters by month, type, category and search text', () => {
    assert.equal(L.filterTransactions(data, { month: '2026-03' }).length, 4);
    assert.equal(L.filterTransactions(data, { month: 'all', type: 'expense' }).length, 4);
    assert.equal(L.filterTransactions(data, { category: 'Groceries', month: '2026-03' }).length, 2);
    assert.equal(L.filterTransactions(data, { query: 'WEEKLY' }).length, 2);
    assert.equal(L.filterTransactions(data, { query: '3.20' }).length, 1, 'search by amount');
  });
  it('sorts newest first', () => {
    assert.equal(L.sortTransactions(data).map((t) => t.date)[0], '2026-03-20');
  });
  it('summarises a month', () => {
    const s = L.monthSummary(data, '2026-03');
    assert.equal([s.income, s.expense, s.net], [100000, 6320, 93680]);
    assert.equal(Math.round(s.savingsRate * 1000), 937);
    assert.equal(L.monthSummary(data, '2026-02').savingsRate, null, 'no income -> null rate');
  });
  it('totals by category, largest first, with shares', () => {
    const rows = L.totalsByCategory(data, '2026-03');
    assert.equal(rows.map((r) => [r.category, r.total]), [['Groceries', 6000], ['Coffee & snacks', 320]]);
    assert.equal(Math.round(rows[0].share * 100), 95);
  });
  it('builds monthly totals including empty months', () => {
    const rows = L.monthlyTotals(data, '2026-03', 3);
    assert.equal(rows, [
      { month: '2026-01', income: 0, expense: 0 },
      { month: '2026-02', income: 0, expense: 2000 },
      { month: '2026-03', income: 100000, expense: 6320 },
    ]);
  });
});

describe('Budgets', () => {
  const data = [
    tx('2026-03-02', 'expense', 8500, 'Groceries'),
    tx('2026-03-03', 'expense', 5100, 'Eating out'),
    tx('2026-03-04', 'expense', 1000, 'Transport'),
  ];
  const budgets = { Groceries: 10000, 'Eating out': 5000, Transport: 5000, Shopping: 0 };
  const rows = L.budgetStatus(budgets, data, '2026-03');
  it('ignores zero budgets', () => assert.equal(rows.length, 3));
  it('orders by how much of the budget is used', () => {
    assert.equal(rows.map((r) => r.category), ['Eating out', 'Groceries', 'Transport']);
  });
  it('flags over budget, 80% warning and ok', () => {
    assert.equal(rows.map((r) => r.status), ['over', 'warning', 'ok']);
    assert.equal(rows[0].remaining, -100);
  });
  it('treats exactly 100% as a warning, not over', () => {
    const r = L.budgetStatus({ Groceries: 8500 }, data, '2026-03')[0];
    assert.equal(r.status, 'warning');
  });
});

describe('CSV parsing (tricky cases)', () => {
  it('parses simple rows', () => {
    assert.equal(L.parseCSV('a,b,c\n1,2,3'), [['a', 'b', 'c'], ['1', '2', '3']]);
  });
  it('handles quoted commas', () => {
    assert.equal(L.parseCSV('"Flat white, oat",3.20'), [['Flat white, oat', '3.20']]);
  });
  it('handles escaped double quotes', () => {
    assert.equal(L.parseCSV('"She said ""hi""",x'), [['She said "hi"', 'x']]);
    assert.equal(L.parseCSV('""""'), [['"']]);
  });
  it('handles newlines inside quoted fields', () => {
    assert.equal(L.parseCSV('"line one\nline two",2\n3,4'), [['line one\nline two', '2'], ['3', '4']]);
  });
  it('handles CRLF, CR and a trailing newline', () => {
    assert.equal(L.parseCSV('a,b\r\n1,2\r\n'), [['a', 'b'], ['1', '2']]);
    assert.equal(L.parseCSV('a,b\r1,2'), [['a', 'b'], ['1', '2']]);
  });
  it('strips a UTF-8 byte-order mark (Excel exports)', () => {
    assert.equal(L.parseCSV('\uFEFFdate,amount\n2026-01-01,5'), [['date', 'amount'], ['2026-01-01', '5']]);
  });
  it('keeps empty fields, including trailing ones', () => {
    assert.equal(L.parseCSV('a,,c,\n,,,'), [['a', '', 'c', ''], ['', '', '', '']]);
    assert.equal(L.parseCSV('""'), [['']]);
  });
  it('skips blank lines', () => {
    assert.equal(L.parseCSV('a\n\n\nb\n'), [['a'], ['b']]);
  });
  it('allows whitespace before an opening quote', () => {
    assert.equal(L.parseCSV('1, "x, y"'), [['1', 'x, y']]);
  });
  it('keeps a stray quote inside an unquoted field', () => {
    assert.equal(L.parseCSV('5" ruler,2'), [['5" ruler', '2']]);
  });
  it('handles unicode', () => {
    assert.equal(L.parseCSV('Café ☕,£3'), [['Café ☕', '£3']]);
  });
  it('throws a helpful error on an unclosed quote', () => {
    assert.throws(() => L.parseCSV('a,b\n"oops,1\n2,3'), /line 2/);
  });
  it('returns no rows for empty input', () => {
    assert.equal(L.parseCSV(''), []);
  });
});

describe('CSV serialising and round trip', () => {
  it('quotes only when needed', () => {
    assert.equal(L.toCSV([['a', 'b,c', 'd"e', 'f\ng']]), 'a,"b,c","d""e","f\ng"');
  });
  it('neutralises spreadsheet formulas in text fields', () => {
    assert.equal(L.csvCell('=SUM(A1)', { guardFormula: true }), "'=SUM(A1)");
    assert.equal(L.csvCell('@cmd', { guardFormula: true }), "'@cmd");
    assert.equal(L.csvCell('=SUM(A1)'), '=SUM(A1)', 'not applied unless asked');
  });
  it('round-trips transactions through export and import', () => {
    const original = [
      tx('2026-03-02', 'expense', 320, 'Coffee & snacks', 'Flat white, oat milk'),
      tx('2026-03-03', 'income', 45000, 'Wages', 'Shift "double"'),
      tx('2026-03-04', 'expense', 1299, 'Subscriptions', '=HYPERLINK("x")'),
      tx('2026-03-05', 'expense', 999, 'Other', 'Line one\nline two'),
    ];
    const csv = L.transactionsToCSV(original);
    const { transactions, errors } = L.transactionsFromCSV(csv);
    assert.equal(errors, []);
    const strip = (t) => [t.date, t.type, t.amount, t.category, t.note];
    assert.equal(transactions.map(strip), original.map(strip));
  });
});

describe('CSV import', () => {
  it('accepts columns in any order with aliases and mixed case', () => {
    const csv = 'Description,Amount,Date,Category\nTesco,-12.40,07/03/2026,Groceries\nPay,500,2026-03-08,Wages';
    const { transactions, errors } = L.transactionsFromCSV(csv);
    assert.equal(errors, []);
    assert.equal(transactions.map((t) => [t.type, t.amount, t.note]), [['expense', 1240, 'Tesco'], ['income', 50000, 'Pay']]);
  });
  it('maps debit/credit type words', () => {
    const { transactions } = L.transactionsFromCSV('date,type,amount\n2026-03-01,debit,5\n2026-03-01,Credit,6');
    assert.equal(transactions.map((t) => t.type), ['expense', 'income']);
  });
  it('defaults a missing category', () => {
    const { transactions } = L.transactionsFromCSV('date,amount\n2026-03-01,-5\n2026-03-01,6');
    assert.equal(transactions.map((t) => t.category), ['Other', 'Other income']);
  });
  it('reports bad rows by line number but keeps good ones', () => {
    const csv = 'date,type,amount,category\n2026-03-01,expense,5,Groceries\nnot-a-date,expense,5,Groceries\n2026-03-01,expense,abc,Groceries\n2026-03-01,expense,0,Groceries\n2026-03-02,expense,"1,250.00",Rent';
    const { transactions, errors } = L.transactionsFromCSV(csv);
    assert.equal(transactions.map((t) => t.amount), [500, 125000]);
    assert.equal(errors.map((e) => e.line), [3, 4, 5]);
  });
  it('explains a missing header', () => {
    const { errors } = L.transactionsFromCSV('foo,bar\n1,2');
    assert.ok(/date, amount/.test(errors[0].message), errors[0].message);
  });
  it('reports an unclosed quote instead of crashing', () => {
    const { transactions, errors } = L.transactionsFromCSV('date,amount\n2026-03-01,"5');
    assert.equal(transactions.length, 0);
    assert.ok(/Unclosed/.test(errors[0].message));
  });
});

describe('Insights', () => {
  const month = '2026-03';
  const data = [
    tx('2026-03-01', 'income', 100000, 'Wages', 'Pay'),
    // 5 small purchases: 3.00 + 3.50 + 4.99 + 2.50 + 1.00 = 14.99
    tx('2026-03-02', 'expense', 300, 'Coffee & snacks', 'a'),
    tx('2026-03-03', 'expense', 350, 'Coffee & snacks', 'b'),
    tx('2026-03-04', 'expense', 499, 'Coffee & snacks', 'c'),
    tx('2026-03-05', 'expense', 250, 'Coffee & snacks', 'd'),
    tx('2026-03-06', 'expense', 100, 'Coffee & snacks', 'e'),
    tx('2026-03-06', 'expense', 500, 'Coffee & snacks', 'exactly £5 is not small'),
    tx('2026-03-10', 'expense', 6000, 'Eating out', 'Dinner'),
    tx('2026-02-10', 'expense', 2000, 'Eating out', 'Dinner'),
    tx('2026-02-11', 'expense', 9000, 'Groceries', 'Shop'),
    tx('2026-03-11', 'expense', 3000, 'Groceries', 'Shop'),
    tx('2026-01-09', 'expense', 1199, 'Subscriptions', 'Music'),
    tx('2026-02-09', 'expense', 1199, 'Subscriptions', 'Music'),
    tx('2026-03-09', 'expense', 1199, 'Subscriptions', 'Music'),
  ];
  const ins = L.generateInsights(data, { 'Eating out': 8000 }, month, '2026-04-02');
  const byId = Object.fromEntries(ins.map((i) => [i.id, i]));

  it('counts small purchases strictly under £5', () => {
    assert.ok(byId['small-purchases'], 'present');
    assert.ok(byId['small-purchases'].body.startsWith('5 purchases under £5.00 came to £14.99'), byId['small-purchases'].body);
    assert.ok(byId['small-purchases'].body.includes('£180 a year'), 'annualised 14.99 × 12 = 179.88');
  });
  it('finds the biggest rise and fall versus last month', () => {
    assert.ok(byId['mom-rise'].title.startsWith('Eating out'));
    assert.ok(byId['mom-rise'].body.includes('£40.00 more'));
    assert.ok(byId['mom-fall'].title.startsWith('Groceries'));
    assert.ok(byId['mom-fall'].body.includes('£60.00 less'));
  });
  it('detects recurring payments across three months', () => {
    assert.ok(byId.recurring.body.includes('Music'));
    assert.ok(byId.recurring.body.includes('£11.99 a month'));
  });
  it('reports the savings rate', () => {
    // spent: 14.99 + 5 + 60 + 30 + 11.99 = 121.98 -> kept 878.02 of 1000 = 88%
    assert.equal(byId['savings-rate'].title, 'You kept 88% of your income');
  });
  it('every insight explains its method and idea', () => {
    for (const i of ins) assert.ok(i.method && i.idea && i.title && i.body, i.id);
  });
  it('projects budget pace only for the current month', () => {
    assert.ok(!byId['budget-pace'], 'past month has no pace insight');
    const midMonth = [tx('2026-03-01', 'expense', 3000, 'Eating out', 'x'), tx('2026-03-05', 'expense', 2000, 'Eating out', 'y')];
    const live = L.generateInsights(midMonth, { 'Eating out': 10000 }, month, '2026-03-10');
    const pace = live.find((i) => i.id === 'budget-pace');
    assert.ok(pace, 'pace insight present');
    // £50 in 10 days -> £155 over 31 days, above a £100 budget
    assert.ok(pace.body.includes('£155'), pace.body);
  });
  it('returns nothing for a month without spending', () => {
    assert.equal(L.generateInsights(data, {}, '2025-06', '2026-04-02'), []);
  });
});

describe('Demo data', () => {
  const a = L.generateDemoData('2026-12-18');
  const b = L.generateDemoData('2026-12-18');
  it('is deterministic', () => assert.equal(a, b));
  it('covers three months and never the future', () => {
    const months = new Set(a.transactions.map((t) => L.monthKey(t.date)));
    assert.equal([...months].sort(), ['2026-10', '2026-11', '2026-12']);
    assert.ok(a.transactions.every((t) => t.date <= '2026-12-18'));
  });
  it('contains only valid transactions', () => {
    assert.ok(a.transactions.every((t) => L.validateTransaction(t).ok));
    assert.ok(a.transactions.length > 100);
  });
});

describe('Charts', () => {
  it('escapes HTML in labels', () => {
    assert.equal(escapeHTML('<b>"Tom & Jerry\'s"</b>'), '&lt;b&gt;&quot;Tom &amp; Jerry&#39;s&quot;&lt;/b&gt;');
    const svg = donutChart([{ category: '<script>', total: 100, share: 1 }]);
    assert.ok(!svg.includes('<script>'));
  });
  it('picks a sensible axis maximum', () => {
    assert.equal(niceMax(0), 10000);
    assert.equal(niceMax(73000), 100000);
    assert.equal(niceMax(180000), 200000);
    assert.equal(niceMax(230000), 250000);
  });
  it('renders one bar pair per month', () => {
    const svg = trendChart(L.monthlyTotals([], '2026-03', 6));
    assert.equal((svg.match(/class="bar-expense"/g) || []).length, 6);
  });
});

/* ------------------------------------------------------------------ */

const results = { passed: 0, failed: 0, failures: [] };
const container = document.getElementById('results');
for (const s of suites) {
  const section = document.createElement('section');
  const h = document.createElement('h2');
  h.textContent = s.name;
  const ul = document.createElement('ul');
  for (const t of s.tests) {
    const li = document.createElement('li');
    try {
      t.fn();
      li.className = 'ok';
      li.textContent = t.name;
      results.passed += 1;
    } catch (e) {
      li.className = 'bad';
      li.textContent = t.name;
      const pre = document.createElement('pre');
      pre.textContent = e.message;
      li.append(pre);
      results.failed += 1;
      results.failures.push(`${s.name} › ${t.name}: ${e.message}`);
    }
    ul.append(li);
  }
  section.append(h, ul);
  container.append(section);
}
const summary = document.getElementById('summary');
summary.textContent = results.failed
  ? `${results.failed} failed, ${results.passed} passed`
  : `All ${results.passed} tests passed`;
summary.className = results.failed ? 'fail' : 'pass';
window.testResults = results;
