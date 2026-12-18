# Pocket Ledger: a private, local-first expense tracker

**Live demo:** https://ob426.github.io/expense-tracker/ (click **Load demo data** to explore)

Pocket Ledger is a personal expense tracker I built to explore how small, honest design choices can help people understand their spending. It records income and spending in pounds, tracks monthly budgets, draws its own charts, imports and exports CSV, and offers a handful of **transparent, rule-based insights** drawn from behavioural science.

It runs entirely in the browser. There is no server, no account and no tracking, and nothing you enter leaves your device.

![Pocket Ledger showing a month of fictional student spending: summary cards, a category donut chart, a six-month trend, budgets and insights](docs/screenshot.jpg)

## Features

- **Transactions:** add, edit and delete income or spending with an amount (GBP), date, category and note. You can search by note, category or amount and filter by period, type and category.
- **Monthly budgets:** set a limit per category and see progress bars, a "nearly there" warning at 80% and a clear over-budget state.
- **Charts, drawn by hand in SVG:** a donut of spending by category, and a six-month bar chart of income against spending. Each chart has a text alternative and a data table.
- **CSV import and export:** a documented format and a robust RFC 4180 parser that copes with quoted commas, escaped quotes, line breaks inside fields, Excel's byte-order mark and UK dates. Bad rows are reported by row number and the good rows are still imported. Re-importing the same file skips duplicates.
- **Insights:** short nudges such as "12 purchases under £5 came to £39.34 this month". Each one has a "How this was worked out" panel showing the exact calculation and the idea behind it.
- **Demo data:** three months of clearly fictional student-budget data, generated deterministically. A banner shows whenever it is loaded.
- **Accessible and responsive:** semantic HTML, labelled inputs, full keyboard use (native `<dialog>`s, a skip link, visible focus), screen-reader text for charts and amounts, and colour that is never the only signal. It has a mobile layout and light and dark themes via `prefers-color-scheme`.

## Design decisions

### Privacy first, local only
Financial data is sensitive, so I wanted the safest default: everything lives in `localStorage` under a single versioned key. There is no backend, no analytics and no third-party code. The page loads no external scripts, fonts or CDNs, and the CSV export makes it easy to take your data elsewhere. The trade-off is that data does not sync between devices, and clearing browser storage removes it. I state this in the app's footer.

### Behavioural-science nudges, kept transparent and not preachy
My background is in psychology, and I'm interested in behavioural finance. I wanted insights that are *useful* without being judgemental or opaque. Each insight:

| Insight | Behavioural idea | Rule |
| --- | --- | --- |
| Small purchases add up | The "latte factor": small, frequent spends are easy to under-count | Count and sum expenses under £5 this month; ×12 for a yearly view |
| Biggest rise / fall on last month | Changes are noticed more readily than levels; your own past is a fair reference point | Per-category difference from last month (categories with ≥ £10) |
| On course to pass a budget | The planning fallacy: we underestimate future spending | Straight-line projection: spent ÷ days elapsed × days in month |
| Weekends cost more | Spending is shaped by context and routine | Discretionary spending per weekend day vs per weekday (shown if ≥ 1.25×) |
| Recurring payments to review | Status quo bias: subscriptions continue by default | Same note and amount in each of the last three months (under £100) |
| Share of income kept | "Pay yourself first" framing | (income − spending) ÷ income |

The rules are deliberately simple, deterministic and explainable. There is no machine learning and no hidden scoring. The wording is neutral ("Weekends cost more", not "You overspent!"), positive changes are surfaced as well as negative ones, and caveats are stated (for example, that a month in progress isn't over yet). Only the four most actionable insights show by default, to avoid overload.

### Engineering choices
- **Money is stored as integer pence.** This avoids floating-point errors (`0.1 + 0.2 !== 0.3`), and formatting uses `Intl.NumberFormat('en-GB')`.
- **Dates are handled as `YYYY-MM-DD` strings** and computed in UTC, so a transaction never drifts to the previous day in another time zone. UK `DD/MM/YYYY` is accepted on import. US-order dates that can't be valid are rejected, not silently swapped.
- **Pure logic is separate from the UI.** `js/logic.js` has no DOM access, which makes it straightforward to test.
- **The CSV export guards against spreadsheet formula injection.** Text cells starting with `=`, `+`, `-` or `@` get a leading apostrophe, which the importer strips again, so a round trip is lossless.
- **No build step or dependencies.** It uses plain HTML, CSS and ES modules, so it can be hosted anywhere static.

## CSV format

The first row must be a header. Column order doesn't matter, and headers are case-insensitive.

| Column | Required | Notes |
| --- | --- | --- |
| `date` | yes | `YYYY-MM-DD` or `DD/MM/YYYY` (aliases: `transaction date`, `posted`) |
| `amount` | yes | `12.50`, `£1,250.00`, `-4.20` or `(4.20)` |
| `type` | no | `expense`/`income` (also `debit`/`credit`). If blank, a negative amount is spending and a positive one is income |
| `category` | no | Defaults to `Other` / `Other income` |
| `note` | no | Aliases: `description`, `memo`, `details`, `payee` |

```csv
date,type,amount,category,note
2026-03-07,expense,3.20,Coffee & snacks,"Flat white, oat milk"
07/03/2026,income,450.00,Wages,Café shifts
2026-03-08,,-12.99,Subscriptions,Streaming
```

There is a sample file with some awkward cases (and one deliberately invalid row) in [`docs/sample-import.csv`](docs/sample-import.csv).

## Running it locally

ES modules need to be served over HTTP rather than opened as a file. From the project folder:

```bash
python3 -m http.server 8000
```

Then open http://localhost:8000/.

## Tests

Open **[tests.html](https://ob426.github.io/expense-tracker/tests.html)** (or http://localhost:8000/tests.html locally). It's a small, dependency-free test runner I wrote that runs 55 tests in the browser and shows pass or fail for each one. It covers:

- money parsing and formatting (including the `0.1 + 0.2` problem and malformed input)
- date validation, leap years, month arithmetic and day-of-week without time-zone drift
- filtering, sorting, monthly summaries and category totals
- budget statuses, including the boundary at exactly 100%
- **tricky CSV cases:** quoted commas, escaped quotes, newlines inside fields, CRLF/CR, a byte-order mark, trailing empty fields, unclosed quotes, column aliases, bad rows with row numbers, formula guarding and a full export → import round trip
- each insight's calculation, checked against hand-worked figures
- deterministic demo data, and HTML escaping in chart labels

## Project structure

```
expense-tracker/
├── index.html          # App shell: semantic layout and native <dialog>s
├── tests.html          # In-browser test runner page
├── css/styles.css      # Design tokens, light/dark themes, responsive layout
├── js/
│   ├── logic.js        # Pure functions: money, dates, aggregation, budgets, CSV, insights, demo data
│   ├── charts.js       # Hand-written SVG donut and bar charts
│   ├── app.js          # UI: rendering, events, localStorage persistence
│   └── tests.js        # Test cases and a tiny assertion library
└── docs/
    ├── screenshot.jpg
    └── sample-import.csv
```

## What I'd do next

- **Rules for recurring transactions:** let a user mark a payment as recurring and have it added automatically.
- **Bank-specific CSV presets** for common UK bank export formats, with a column-mapping step for anything unrecognised.
- **User testing of the insights:** do people find them helpful, neutral or nagging? I'd like to A/B test the wording and frequency, and let people switch individual insights off.
- **Optional encrypted sync** (for example, an exported encrypted file) for people who want to use more than one device without a server holding their data.
- **Installable PWA** with offline caching.

## Licence

[MIT](LICENSE) © 2026 Olivia Bevan
