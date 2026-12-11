// CSV import: parse, find the header row, guess the column mapping, build transactions.
import { parsePence } from './money.js';
import { parseDate } from './dates.js';

/** RFC 4180-ish parser. Detects , ; or tab. Handles quotes, doubled quotes, CRLF and newlines in quotes. */
export function parseCSV(text) {
  text = String(text).replace(/^﻿/, '');
  const delim = detectDelimiter(text);
  const rows = [];
  let row = [], field = '', q = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (q) {
      if (ch === '"') { if (text[i + 1] === '"') { field += '"'; i++; } else q = false; }
      else field += ch;
    } else if (ch === '"' && field === '') q = true;
    else if (ch === delim) { row.push(field); field = ''; }
    else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && text[i + 1] === '\n') i++;
      row.push(field); rows.push(row); row = []; field = '';
    } else field += ch;
  }
  if (field !== '' || row.length) { row.push(field); rows.push(row); }
  return rows.map((r) => r.map((c) => c.trim())).filter((r) => r.some((c) => c !== ''));
}

function detectDelimiter(text) {
  const sample = text.split(/\r?\n/).slice(0, 15);
  let best = ',', bestScore = -1;
  for (const d of [',', ';', '\t']) {
    const counts = sample.map((l) => countOutsideQuotes(l, d)).filter((n) => n > 0);
    if (!counts.length) continue;
    const mode = counts.sort((a, b) => counts.filter((x) => x === b).length - counts.filter((x) => x === a).length)[0];
    const score = counts.filter((n) => n === mode).length * mode;
    if (score > bestScore) { bestScore = score; best = d; }
  }
  return best;
}
function countOutsideQuotes(line, d) {
  let n = 0, q = false;
  for (const ch of line) { if (ch === '"') q = !q; else if (ch === d && !q) n++; }
  return n;
}

const H = {
  date: /^(transaction |posting |posted |completed |value |booking )?date$|^date( of transaction)?$|^started date$/i,
  description: /^(transaction )?(description|details|narrative|particulars|memo|name|payee|merchant|counter ?party|merchant name|transaction details)$/i,
  extra: /^(reference|notes?|notes and #tags|subcategory|transaction type|type|category|counterparty)$/i,
  amount: /^(amount|value|amount \(gbp\)|amount gbp|transaction amount|local amount|billing amount)$/i,
  out: /^(paid out|money out|debit|debit amount|debits|withdrawals?|out|spent|payments?)( \(£\)| £| \(gbp\))?$/i,
  in: /^(paid in|money in|credit|credit amount|credits|deposits?|in|received|receipts?)( \(£\)| £| \(gbp\))?$/i,
  balance: /^(running )?balance( \(£\)| £| \(gbp\))?$/i,
};

/** Index of the header row (first row with at least two recognised column names), or -1. */
export function findHeaderRow(rows) {
  for (let i = 0; i < Math.min(rows.length, 20); i++) {
    const hits = rows[i].filter((c) => Object.values(H).some((re) => re.test(c.trim()))).length;
    const hasDate = rows[i].some((c) => H.date.test(c.trim()));
    if (hits >= 2 && hasDate) return i;
  }
  return -1;
}

/** Best-guess mapping { date, description, extra, amount, out, in, balance } of column indices (or -1). */
export function guessMapping(header) {
  const m = { date: -1, description: -1, extra: -1, amount: -1, out: -1, in: -1, balance: -1 };
  header.forEach((raw, i) => {
    const c = raw.trim();
    for (const k of ['date', 'balance', 'amount', 'out', 'in', 'description', 'extra']) {
      if (m[k] === -1 && H[k].test(c)) { m[k] = i; return; }
    }
  });
  if (m.description === -1 && m.extra !== -1) { m.description = m.extra; m.extra = -1; }
  return m;
}

/** Day-first unless the data proves otherwise. */
export function guessDateOrder(values) {
  let dmy = false, mdy = false;
  for (const v of values) {
    const m = String(v).trim().match(/^(\d{1,2})[\/.\-](\d{1,2})[\/.\-]\d{2,4}/);
    if (!m) continue;
    if (+m[1] > 12) dmy = true;
    if (+m[2] > 12) mdy = true;
  }
  return mdy && !dmy ? 'mdy' : 'dmy';
}

/**
 * Build transactions from rows below the header.
 * mapping.amountSign: 'negative-out' (default: minus = money out) or 'positive-out' (some card exports).
 * Returns { transactions, opening, closing, skipped: [{row, reason}], reversed }
 */
export function csvToStatement(rows, headerIdx, mapping, { dateOrder = 'dmy', amountSign = 'negative-out' } = {}) {
  const tx = [], skipped = [];
  for (let r = headerIdx + 1; r < rows.length; r++) {
    const row = rows[r];
    const get = (i) => (i >= 0 && i < row.length ? row[i] : '');
    const date = parseDate(get(mapping.date), { order: dateOrder });
    let inP = 0, outP = 0;
    if (mapping.amount >= 0) {
      const a = parsePence(get(mapping.amount));
      if (a === null) { skipped.push({ row: r + 1, reason: 'amount' }); continue; }
      const signed = amountSign === 'positive-out' ? -a : a;
      if (signed >= 0) inP = signed; else outP = -signed;
    } else {
      const o = get(mapping.out), i = get(mapping.in);
      const op = o ? parsePence(o) : 0, ip = i ? parsePence(i) : 0;
      if (op === null || ip === null || (!o && !i)) { skipped.push({ row: r + 1, reason: 'amount' }); continue; }
      outP = Math.abs(op); inP = Math.abs(ip);
      if (op < 0) { inP += -op; outP = 0; }
    }
    if (!date) { skipped.push({ row: r + 1, reason: 'date' }); continue; }
    const desc = [get(mapping.description), mapping.extra >= 0 ? get(mapping.extra) : ''].filter(Boolean).join(' - ');
    const balRaw = mapping.balance >= 0 ? get(mapping.balance) : '';
    tx.push({ date, description: desc, inPence: inP, outPence: outP, balancePence: balRaw ? parsePence(balRaw) : null, row: r + 1 });
  }
  // newest-first exports: put them in date order (keeping same-day order consistent with balances)
  let reversed = false;
  if (tx.length > 1 && tx[0].date > tx[tx.length - 1].date) { tx.reverse(); reversed = true; }
  let opening = null, closing = null;
  const withBal = tx.filter((t) => t.balancePence !== null);
  if (withBal.length && tx[0].balancePence !== null) opening = tx[0].balancePence - tx[0].inPence + tx[0].outPence;
  if (withBal.length && tx[tx.length - 1].balancePence !== null) closing = tx[tx.length - 1].balancePence;
  return { transactions: tx, opening, closing, skipped, reversed };
}
