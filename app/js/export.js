// Builds the XLSX (SheetJS) and CSV downloads in the browser.
import { BY_ID, labelFor } from './categories.js';
import { excelSerial, formatDateUK } from './dates.js';
import { penceToDecimal, formatPence } from './money.js';

const GBP = '"£"#,##0.00;[Red]-"£"#,##0.00';
const DATE = 'dd/mm/yyyy';

// The last disclaimer line depends on how the statement was read (st.rawMode: the fallback for
// layouts we can't read in the browser, sent only after the user saw the masked lines and agreed).
export const SENT_KNOWN_LAYOUT = 'Your statement file was read in your web browser and was not uploaded or stored. Only the date, description (with account, card and sort-code numbers masked) and amount of each transaction were sent for categorising. They were processed by Heedifi and its AI provider (Anthropic) and are not stored by Heedifi.';
export const SENT_RAW = 'Your statement file was read in your web browser and was not uploaded or stored. Because we could not read its layout, the statement text lines you checked and approved were sent for reading, with the header (name and address) removed and account, card and sort-code numbers masked. They were processed by Heedifi and its AI provider (Anthropic) and are not stored by Heedifi.';
export const SENT_CSV = 'Your CSV file was read in your web browser and was not uploaded or stored. Only the date, description (with account, card and sort-code numbers masked) and amount of each transaction were sent for categorising. They were processed by Heedifi and its AI provider (Anthropic) and are not stored by Heedifi.';

export const DISCLAIMER = [ // the last entry is replaced per statement by disclaimerFor()
  'StatementSort is not tax advice. Categories are suggestions only: check every one before you use this spreadsheet.',
  'You are responsible for your records and your tax return. If you are unsure what is allowable, check HMRC guidance or ask an accountant.',
  'StatementSort is not HMRC-recognised software, does not send anything to HMRC, and is not affiliated with or endorsed by HMRC or any government body.',
  'To send Making Tax Digital quarterly updates you need HMRC-recognised software (bridging software can read spreadsheets).',
  SENT_KNOWN_LAYOUT,
];

export function disclaimerFor(st) {
  const last = st && st.rawMode ? SENT_RAW : st && st.source === 'csv' ? SENT_CSV : SENT_KNOWN_LAYOUT;
  return [...DISCLAIMER.slice(0, -1), last];
}

function n(v, z) { return { t: 'n', v, z }; }
function s(v) { return { t: 's', v: String(v ?? '') }; }
function f(formula, v, z) { const c = { t: 'n', f: formula, v }; if (z) c.z = z; return c; }

/** Totals per category id, in pence. */
export function categoryTotals(tx) {
  const m = new Map();
  for (const t of tx) {
    const k = t.category || 'uncategorised';
    if (!m.has(k)) m.set(k, { id: k, inPence: 0, outPence: 0, count: 0 });
    const e = m.get(k); e.inPence += t.inPence; e.outPence += t.outPence; e.count++;
  }
  // order as in the category list
  const order = Object.keys(BY_ID);
  return [...m.values()].sort((a, b) => order.indexOf(a.id) - order.indexOf(b.id));
}

export function buildWorkbook(XLSX, st) {
  const { transactions: tx, check, sourceName, accountType, period } = st;
  const wb = XLSX.utils.book_new();
  wb.Props = { Title: 'StatementSort export', Author: 'StatementSort' };

  // ---- Transactions
  const head = ['Date', 'Description', 'Money in', 'Money out', 'Balance', 'Category', 'Form and box', 'Confidence', 'Notes'];
  const rows = [head.map(s)];
  for (const t of tx) {
    const cat = BY_ID[t.category] || BY_ID.uncategorised;
    const notes = [];
    if (t.confidence < 0.6) notes.push('Low confidence: check');
    if (t.category !== t.suggested) notes.push('Changed by you');
    if (t.flagged) notes.push('Near a balance check gap');
    rows.push([
      t.date ? n(excelSerial(t.date), DATE) : s(''),
      s(t.description),
      t.inPence ? n(t.inPence / 100, GBP) : s(''),
      t.outPence ? n(t.outPence / 100, GBP) : s(''),
      t.balancePence !== null && t.balancePence !== undefined ? n(t.balancePence / 100, GBP) : s(''),
      s(cat.label),
      s(cat.form),
      n(Math.round((t.confidence || 0) * 100) / 100, '0%'),
      s(notes.join('; ')),
    ]);
  }
  const ws = XLSX.utils.aoa_to_sheet(rows);
  ws['!cols'] = [{ wch: 11 }, { wch: 48 }, { wch: 12 }, { wch: 12 }, { wch: 13 }, { wch: 44 }, { wch: 22 }, { wch: 11 }, { wch: 28 }];
  ws['!autofilter'] = { ref: XLSX.utils.encode_range({ s: { r: 0, c: 0 }, e: { r: Math.max(rows.length - 1, 1), c: head.length - 1 } }) };
  XLSX.utils.book_append_sheet(wb, ws, 'Transactions');

  // ---- Summary (formulas, with cached values so viewers that don't recalculate still show totals)
  const last = tx.length + 1;
  const rng = (col) => `Transactions!$${col}$2:$${col}$${Math.max(last, 2)}`;
  const totals = categoryTotals(tx);
  const sum = [[s('Category'), s('Form and box'), s('Money in'), s('Money out'), s('Transactions')]];
  totals.forEach((e, i) => {
    const r = i + 2;
    const cat = BY_ID[e.id];
    sum.push([
      s(cat.label), s(cat.form),
      f(`SUMIFS(${rng('C')},${rng('F')},$A${r})`, e.inPence / 100, GBP),
      f(`SUMIFS(${rng('D')},${rng('F')},$A${r})`, e.outPence / 100, GBP),
      f(`COUNTIFS(${rng('F')},$A${r})`, e.count),
    ]);
  });
  const tr = totals.length + 2;
  const tIn = check.totalIn, tOut = check.totalOut;
  sum.push([s('Total'), s(''), f(`SUM(C2:C${tr - 1})`, tIn / 100, GBP), f(`SUM(D2:D${tr - 1})`, tOut / 100, GBP), f(`SUM(E2:E${tr - 1})`, tx.length)]);
  sum.push([]);
  const b0 = tr + 2;
  const open = check.opening, close = check.closing;
  sum.push([s('Balance check'), s(statusText(check))]);
  sum.push([s('Opening balance'), open === null ? s('Not found') : n(open / 100, GBP)]);
  sum.push([s('Plus money in'), f(`SUM(${rng('C')})`, tIn / 100, GBP)]);
  sum.push([s('Less money out'), f(`SUM(${rng('D')})`, tOut / 100, GBP)]);
  sum.push([s('Expected closing balance'), open === null ? s('') : f(`B${b0 + 1}+B${b0 + 2}-B${b0 + 3}`, (open + tIn - tOut) / 100, GBP)]);
  sum.push([s('Closing balance on statement'), close === null ? s('Not found') : n(close / 100, GBP)]);
  sum.push([s('Difference'), open === null || close === null ? s('') : f(`ROUND(B${b0 + 5}-B${b0 + 4},2)`, (close - (open + tIn - tOut)) / 100, GBP)]);
  const ws2 = XLSX.utils.aoa_to_sheet(sum);
  ws2['!cols'] = [{ wch: 50 }, { wch: 24 }, { wch: 14 }, { wch: 14 }, { wch: 13 }];
  XLSX.utils.book_append_sheet(wb, ws2, 'Summary');

  // ---- About
  const about = [
    ['StatementSort export'],
    [],
    ['Source file', sourceName],
    ['Statement period', period ? `${formatDateUK(period.start)} to ${formatDateUK(period.end)}` : 'Not found on statement'],
    ['Account type', accountType === 'both' ? 'Self-employment and UK property' : accountType === 'property' ? 'UK property (SA105)' : 'Self-employment (SA103)'],
    ['Transactions', String(tx.length)],
    ['Balance check', statusText(check)],
    ['Created', new Date().toLocaleString('en-GB')],
    [],
    ['Important'],
    ...disclaimerFor(st).map((d) => [d]),
    [],
    ['Made with StatementSort by Heedifi Ltd, registered in England and Wales, company no. 17588604. https://statementsort.heedifi.com'],
  ].map((r) => r.map(s));
  const ws3 = XLSX.utils.aoa_to_sheet(about);
  ws3['!cols'] = [{ wch: 22 }, { wch: 90 }];
  XLSX.utils.book_append_sheet(wb, ws3, 'About');
  return wb;
}

export function statusText(check) {
  if (check.status === 'ok') return 'Passed: opening balance plus money in minus money out equals the closing balance, to the penny.';
  if (check.status === 'mismatch') return `Did not match: difference of ${formatPence(check.difference ?? 0)}. Some transactions may be missing or misread.`;
  return 'Could not check: the statement did not show enough balances.';
}

export function workbookBytes(XLSX, st) {
  return XLSX.write(buildWorkbook(XLSX, st), { bookType: 'xlsx', type: 'array', compression: true });
}

/** Guard against spreadsheet formula injection in CSV cells. */
function csvCell(v) {
  let t = String(v ?? '');
  if (/^[=+\-@\t\r]/.test(t) && !/^-?\d+(\.\d+)?$/.test(t)) t = "'" + t;
  return /[",\r\n]/.test(t) ? '"' + t.replace(/"/g, '""') + '"' : t;
}

export function buildCsv(st) {
  const lines = [['Date', 'Description', 'Money in', 'Money out', 'Balance', 'Category', 'Form and box', 'Confidence']];
  for (const t of st.transactions) {
    const cat = BY_ID[t.category] || BY_ID.uncategorised;
    lines.push([
      t.date || '', t.description,
      t.inPence ? penceToDecimal(t.inPence) : '', t.outPence ? penceToDecimal(t.outPence) : '',
      t.balancePence !== null && t.balancePence !== undefined ? penceToDecimal(t.balancePence) : '',
      labelFor(t.category), cat.form, (t.confidence || 0).toFixed(2),
    ]);
  }
  return '﻿' + lines.map((r) => r.map(csvCell).join(',')).join('\r\n') + '\r\n';
}

export function downloadName(sourceName, ext) {
  const base = String(sourceName || 'statement').replace(/\.[^.]+$/, '').replace(/[^\w\-]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 60) || 'statement';
  return `${base}-sorted.${ext}`;
}
