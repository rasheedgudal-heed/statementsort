// Turns positioned PDF text into lines, finds the transaction table and reads transactions.
// Pure functions: no DOM, no pdf.js. Used in the browser and in node tests.
//
// Input items: { str, x, y, w, h, page }  (PDF user space: x to the right, y upwards, y = baseline)

import { isMoneyCell, parsePence } from './money.js';
import { parseDate, splitLeadingDate, findPeriod } from './dates.js';

// ---------------------------------------------------------------- line reconstruction

/**
 * Group text items into lines (by baseline) and lines into cells (by horizontal gaps).
 * Returns [{ page, y, h, cells: [{ text, x0, x1 }], text }] in reading order.
 */
export function buildLines(items) {
  const byPage = new Map();
  for (const it of items) {
    if (!it || typeof it.str !== 'string' || !it.str.trim()) continue;
    if (!byPage.has(it.page)) byPage.set(it.page, []);
    byPage.get(it.page).push(it);
  }
  const out = [];
  for (const page of [...byPage.keys()].sort((a, b) => a - b)) {
    const its = byPage.get(page).slice().sort((a, b) => (b.y - a.y) || (a.x - b.x));
    const rows = [];
    for (const it of its) {
      const h = it.h > 0 ? it.h : 8;
      // find a row whose baseline is close enough (items in one row can differ slightly)
      let row = null;
      for (let i = rows.length - 1; i >= 0 && i >= rows.length - 3; i--) {
        const r = rows[i];
        if (Math.abs(r.y - it.y) <= Math.max(1.5, 0.4 * Math.min(r.h, h))) { row = r; break; }
      }
      if (!row) { row = { page, y: it.y, h, items: [] }; rows.push(row); }
      row.items.push(it);
      row.h = Math.max(row.h, h);
    }
    for (const r of rows) {
      r.items.sort((a, b) => a.x - b.x);
      const cells = [];
      for (const it of r.items) {
        const h = it.h > 0 ? it.h : r.h;
        const x1 = it.x + (it.w > 0 ? it.w : it.str.length * h * 0.5);
        const text = it.str.replace(/\s+/g, ' ');
        const last = cells[cells.length - 1];
        const gap = last ? it.x - last.x1 : Infinity;
        // a gap wider than ~0.8em starts a new column cell; smaller gaps are word spaces
        if (last && gap <= Math.max(3, 0.8 * h)) {
          const needSpace = gap > 0.12 * h && !/\s$/.test(last.text) && !/^\s/.test(text);
          last.text += (needSpace ? ' ' : '') + text;
          last.x1 = Math.max(last.x1, x1);
        } else {
          cells.push({ text, x0: it.x, x1 });
        }
      }
      for (const c of cells) c.text = c.text.trim();
      const kept = cells.filter((c) => c.text);
      if (!kept.length) continue;
      out.push({ page, y: r.y, h: r.h, cells: kept, text: kept.map((c) => c.text).join('  ') });
    }
  }
  return out;
}

// ---------------------------------------------------------------- table header

const COL_TESTS = [
  ['bal', /\bbalance\b/i],
  ['out', /\b(paid out|money out|payments? out|withdrawals?|debits?|out|spent|payments)\b/i],
  ['in', /\b(paid in|money in|payments? in|deposits?|credits?|in|receipts?|received)\b/i],
  ['date', /\bdate\b/i],
  ['desc', /\b(description|details|transaction|particulars|narrative|payment type|reference|type)\b/i],
  ['amt', /\b(amount|value)\b/i],
];

function classifyHeaderCell(text) {
  const t = text.replace(/\(£\)|£|\(gbp\)/gi, ' ').trim();
  for (const [k, re] of COL_TESTS) if (re.test(t)) return k;
  return null;
}

/** Is this line the header row of a transaction table? Returns column geometry or null. */
export function detectHeader(line) {
  const cols = {};
  for (const c of line.cells) {
    if (isMoneyCell(c.text)) return null;
    const k = classifyHeaderCell(c.text);
    if (k && !cols[k]) cols[k] = { x0: c.x0, x1: c.x1, label: c.text };
  }
  // a single signed amount column (Monzo, Starling and others): positive = in, negative = out
  if (!cols.in && !cols.out && cols.amt) { cols.in = cols.amt; cols.signed = true; }
  delete cols.amt;
  if (!cols.date || !cols.bal || !(cols.in || cols.out)) return null;
  if (!cols.desc) {
    // description column is whatever sits between date and the first money column
    cols.desc = { x0: cols.date.x1 + 2, x1: cols.date.x1 + 3, label: '' };
  }
  return cols;
}

// ---------------------------------------------------------------- summary values

const OPEN_RE = /^(opening balance|start(ing)? balance|balance brought forward|brought forward|previous (statement )?balance|balance b\/f|balance at start|balance from previous)/i;
const CLOSE_RE = /^(closing balance|end(ing)? balance|balance carried forward|carried forward|new balance|balance c\/f|balance at end)/i;
const IN_TOTAL_RE = /^(money in|paid in|payments in|total (money )?in|total (paid )?in|total credits|total deposits|deposits)\b/i;
const OUT_TOTAL_RE = /^(money out|paid out|payments out|total (money )?out|total (paid )?out|total debits|total withdrawals|withdrawals)\b/i;
const STOP_RE = /\b(carried forward|continued (overleaf|on next page|on reverse)|page \d+ of \d+)\b/i;

/** Pairs like "Opening Balance  412.55" anywhere in a line (several pairs per line allowed). */
function labelledAmounts(line) {
  const res = [];
  const cells = line.cells;
  for (let i = 0; i < cells.length; i++) {
    const t = cells[i].text;
    let label = null;
    if (OPEN_RE.test(t)) label = 'opening';
    else if (CLOSE_RE.test(t)) label = 'closing';
    else if (IN_TOTAL_RE.test(t)) label = 'in';
    else if (OUT_TOTAL_RE.test(t)) label = 'out';
    if (!label) continue;
    // value in the same cell ("Opening balance £1.00") or the next money cell to the right
    const inCell = t.match(/(-?£?\s?[\d,]+\.\d{2}(?:\s?(?:CR|DR|OD|D))?)\s*$/i);
    let v = inCell ? parsePence(inCell[1], { strict: true }) : null;
    if (v === null) {
      for (let j = i + 1; j < cells.length; j++) {
        if (isMoneyCell(cells[j].text)) { v = parsePence(cells[j].text, { strict: true }); break; }
        if (classifyLabel(cells[j].text)) break;
      }
    }
    if (v !== null) res.push({ label, pence: v });
  }
  return res;
}
function classifyLabel(t) { return OPEN_RE.test(t) || CLOSE_RE.test(t) || IN_TOTAL_RE.test(t) || OUT_TOTAL_RE.test(t); }

// ---------------------------------------------------------------- body line classification

function nearestMoneyCol(cell, cols) {
  let best = null, bestScore = Infinity;
  const cx = (cell.x0 + cell.x1) / 2;
  for (const k of ['out', 'in', 'bal']) {
    const c = cols[k];
    if (!c) continue;
    const score = Math.min(Math.abs(cell.x1 - c.x1), Math.abs(cx - (c.x0 + c.x1) / 2));
    if (score < bestScore) { bestScore = score; best = k; }
  }
  return bestScore <= 70 ? best : null;
}

function classifyLine(line, cols, dateOpts) {
  const firstMoneyX = Math.min(...['out', 'in', 'bal'].filter((k) => cols[k]).map((k) => cols[k].x0));
  const res = { line, date: null, out: null, in: null, bal: null, desc: [], descX0: null, leftOfDesc: false };
  const tol = 4;
  for (let i = 0; i < line.cells.length; i++) {
    const c = line.cells[i];
    const text = c.text;
    // date column: the first cell, left of the description column
    if (i === 0 && c.x0 < cols.desc.x0 - tol) {
      const d = parseDate(text, dateOpts);
      if (d) { res.date = d; continue; }
      const split = splitLeadingDate(text, dateOpts);
      if (split) { res.date = split.date; if (split.rest) { res.desc.push(split.rest); res.descX0 = c.x0; } continue; }
      res.leftOfDesc = true;
    } else if (i === 0 && c.x0 < cols.desc.x0 + tol) {
      // date and description merged into one cell
      const split = splitLeadingDate(text, dateOpts);
      if (split && c.x0 < cols.desc.x0 - 1) { res.date = split.date; if (split.rest) res.desc.push(split.rest); res.descX0 = c.x0; continue; }
    }
    if (isMoneyCell(text) && c.x1 > cols.desc.x0 + 20) {
      const k = nearestMoneyCol(c, cols);
      if (k && res[k] === null) { res[k] = parsePence(text, { strict: true }); continue; }
    }
    // A money column cell that also carries a trailing amount, e.g. "SOME TEXT 12.00" merged: split it
    const trail = text.match(/^(.*\S)\s+(-?£?[\d,]+\.\d{2}(?:\s?(?:CR|DR|OD|D))?)$/i);
    if (trail && c.x1 > firstMoneyX - 5) {
      const k = nearestMoneyCol({ x0: c.x1 - 30, x1: c.x1 }, cols);
      if (k && res[k] === null) {
        res[k] = parsePence(trail[2], { strict: true });
        res.desc.push(trail[1]); if (res.descX0 === null) res.descX0 = c.x0;
        continue;
      }
    }
    if (c.x0 >= cols.desc.x0 - tol && c.x0 < firstMoneyX - 2) {
      res.desc.push(text);
      if (res.descX0 === null) res.descX0 = c.x0;
    } else if (c.x0 < cols.desc.x0 - tol) {
      res.leftOfDesc = true;
    }
  }
  res.descText = res.desc.join(' ').replace(/\s+/g, ' ').trim();
  res.hasAmount = res.out !== null || res.in !== null;
  res.special = OPEN_RE.test(res.descText) ? 'open' : CLOSE_RE.test(res.descText) ? 'close' : null;
  return res;
}

// ---------------------------------------------------------------- main parser

/**
 * Parse reconstructed lines into a statement.
 * Returns { transactions, opening, closing, period, style, headerPages, summary, warnings, bankHint }
 * Each transaction: { date, description, inPence, outPence, balancePence, page, rows }
 */
export function parseStatement(lines) {
  const warnings = [];
  // statement period and summary values from text above the first table header
  let firstHeaderIdx = lines.findIndex((l) => detectHeader(l));
  const pre = firstHeaderIdx === -1 ? lines.slice(0, 40) : lines.slice(0, firstHeaderIdx);
  const period = findPeriod(lines.slice(0, Math.max(firstHeaderIdx, 0) + 40).map((l) => l.text));
  const yearHint = period ? +period.end.slice(0, 4) : guessYear(lines);
  const dateOpts = { period, yearHint, order: 'dmy' };
  const summary = {};
  for (const l of pre) for (const p of labelledAmounts(l)) if (summary[p.label] === undefined) summary[p.label] = p.pence;
  const bankHint = guessBank(pre);

  if (firstHeaderIdx === -1) {
    return { transactions: [], opening: summary.opening ?? null, closing: summary.closing ?? null, period, style: null,
      headerPages: [], summary, warnings: ['no_table_header'], bankHint };
  }

  // collect body lines per page
  const body = [];
  const headerPages = [];
  let cols = null;
  const pages = [...new Set(lines.map((l) => l.page))];
  for (const page of pages) {
    const pl = lines.filter((l) => l.page === page);
    const hIdx = pl.findIndex((l) => detectHeader(l));
    let start = 0;
    if (hIdx !== -1) { cols = detectHeader(pl[hIdx]); start = hIdx + 1; headerPages.push(page); }
    if (!cols) continue;
    const pageBody = [];
    let lastY = null, gaps = [];
    for (let i = start; i < pl.length; i++) {
      const cl = classifyLine(pl[i], cols, dateOpts);
      // stop at a big vertical gap after the table (page footers), or a "continued" marker
      if (lastY !== null) {
        const gap = lastY - pl[i].y;
        const med = gaps.length ? gaps.slice().sort((a, b) => a - b)[Math.floor(gaps.length / 2)] : pl[i].h * 1.6;
        if (gap > Math.max(med * 3.2, pl[i].h * 4) && !cl.hasAmount && cl.bal === null) break;
        gaps.push(gap);
      }
      if (STOP_RE.test(pl[i].text) && !cl.hasAmount && cl.special !== 'close') break;
      if (hIdx === -1 && pageBody.length === 0 && !cl.date && !cl.hasAmount) continue; // page header text on header-less pages
      cl.cols = cols;
      pageBody.push(cl);
      lastY = pl[i].y;
      if (cl.special === 'close' && cl.bal !== null) { /* keep reading: some statements put the closing row mid-page */ }
    }
    body.push(...pageBody);
  }

  // style: does the amount sit on the first line of a transaction or the last?
  const dated = body.filter((b) => b.date && !b.special && (b.hasAmount || b.descText));
  const datedWithAmount = dated.filter((b) => b.hasAmount).length;
  const style = dated.length === 0 || datedWithAmount / dated.length >= 0.85 ? 'first' : 'last';

  const tx = [];
  let opening = null, closing = null, lastDate = null, pendingDate = null, buffer = [];
  const openingRows = [];
  for (const b of body) {
    if (b.date) lastDate = b.date;
    if (b.special === 'open') {
      if (b.bal !== null) { openingRows.push(b.bal); if (opening === null && tx.length === 0) opening = b.bal; }
      buffer = []; pendingDate = null;
      continue;
    }
    if (b.special === 'close') {
      if (b.bal !== null) closing = b.bal;
      buffer = []; pendingDate = null;
      continue;
    }
    if (b.hasAmount) {
      let description = b.descText;
      let date = b.date || lastDate;
      if (style === 'last' && buffer.length) {
        description = [...buffer, b.descText].filter(Boolean).join(' ');
        date = b.date || pendingDate || lastDate;
      }
      buffer = []; pendingDate = null;
      const t = {
        date,
        description: description.replace(/\s+/g, ' ').trim(),
        inPence: b.in !== null ? Math.abs(b.in) : 0,
        outPence: b.out !== null ? Math.abs(b.out) : 0,
        balancePence: b.bal,
        page: b.line.page,
      };
      // a negative amount in a single column means the other direction
      if (b.in !== null && b.in < 0) { t.outPence = -b.in; t.inPence = 0; }
      if (b.out !== null && b.out < 0 && b.in === null) { t.inPence = -b.out; t.outPence = 0; }
      tx.push(t);
      continue;
    }
    // no in/out amount
    if (b.bal !== null && !b.descText && tx.length) {
      // a balance on its own line belongs to the transaction above
      if (tx[tx.length - 1].balancePence === null) tx[tx.length - 1].balancePence = b.bal;
      continue;
    }
    if (!b.descText) continue;
    const inDescColumn = b.descX0 !== null && b.descX0 >= b.cols.desc.x0 - 4 && !b.leftOfDesc;
    if (style === 'first') {
      if (inDescColumn && !b.date && tx.length && tx[tx.length - 1].page === b.line.page) {
        tx[tx.length - 1].description += ' ' + b.descText;
      }
    } else {
      if (b.date) { pendingDate = b.date; buffer = []; }
      if (inDescColumn || b.date) buffer.push(b.descText);
    }
    if (b.bal !== null && tx.length && tx[tx.length - 1].balancePence === null && style === 'first') {
      tx[tx.length - 1].balancePence = b.bal;
    }
  }

  // opening: prefer the first "brought forward" row, else the summary box
  if (opening === null && summary.opening !== undefined) opening = summary.opening;
  else if (opening !== null && summary.opening !== undefined && summary.opening !== opening) warnings.push('opening_summary_differs');
  if (closing === null && summary.closing !== undefined) closing = summary.closing;
  else if (closing !== null && summary.closing !== undefined && summary.closing !== closing) warnings.push('closing_summary_differs');

  if (!tx.length) warnings.push('no_transactions');
  if (tx.some((t) => !t.date)) warnings.push('missing_dates');
  return { transactions: tx, opening, closing, period, style, headerPages, summary, warnings, bankHint };
}

function guessYear(lines) {
  const counts = {};
  for (const l of lines.slice(0, 60)) for (const m of l.text.matchAll(/\b(20\d{2})\b/g)) counts[m[1]] = (counts[m[1]] || 0) + 1;
  const best = Object.entries(counts).sort((a, b) => b[1] - a[1])[0];
  return best ? +best[0] : new Date().getFullYear();
}

function guessBank(preLines) {
  for (const l of preLines.slice(0, 6)) {
    const m = l.text.match(/([A-Z][A-Za-z&]+(?:\s[A-Z][A-Za-z&]+)*\s(?:Bank|Building Society|Bank plc))\b/);
    if (m) return m[1];
  }
  const first = preLines[0];
  return first ? first.cells[0].text.slice(0, 40) : null;
}

/** Raw text lines for the API fallback (columns separated by " | "). */
/** Every line as text, cells joined with " | ". NOT for sending: use prepareRawLines() in redact.js. */
export function linesAsText(lines) {
  return lines.map((l) => l.cells.map((c) => c.text).join(' | '));
}
