// Sends the transactions read in the browser to POST /ss/categorise and merges the categories back.
//
// One line per transaction: "YYYY-MM-DD | description | +12.34" (money in) or "-12.34" (money out).
// When we know them, an "Opening balance" line goes first and a "Closing balance" line last, so the
// server's own balance check (which decides whether the statement counts towards the allowance) can run.
// Nothing else from the statement is sent: not the header block with the account holder's name and
// address, and no running balances. Descriptions are sent as printed except that sort codes, account
// and card numbers, IBANs, other runs of 6+ digits and postcodes are masked first (js/redact.js).
// Descriptions can still contain payee or payer names (for example "J SMITH RENT"); the privacy
// notice says so.
import { penceToDecimal, parsePence } from './money.js';
import { normaliseCategory } from './categories.js';
import { maskIdentifiers } from './redact.js';

export const MAX_LINES = 3000; // backend limit per request (heedifi-api src/ss.js MAX_LINES)

export function txToLine(t) {
  const desc = maskIdentifiers(String(t.description || '').replace(/\|/g, '/').replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim()).slice(0, 300);
  const amount = t.inPence ? '+' + penceToDecimal(t.inPence) : '-' + penceToDecimal(t.outPence);
  return `${t.date || ''} | ${desc} | ${amount}`;
}

export function buildPayload({ transactions, accountType, bankHint = null, pages = null, opening = null, closing = null, statementId = null }) {
  const lines = [];
  if (opening !== null) lines.push(`Opening balance | ${penceToDecimal(opening)}`);
  const first = lines.length;
  for (const t of transactions) lines.push(txToLine(t));
  if (closing !== null) lines.push(`Closing balance | ${penceToDecimal(closing)}`);
  const payload = { lines, account_type: accountType, bank_hint: bankHint || null, format: 'transactions' };
  if (pages) payload.page_count = pages;
  if (statementId) payload.statement_id = statementId;
  return { payload, first };
}

/**
 * Match the API's transactions to ours. Uses `line` (1-based, as the backend numbers lines) when present;
 * otherwise walks both lists in order matching on amount and direction, so a dropped or merged row
 * on the server can't shift every category after it.
 */
export function matchResults(ours, theirs, first) {
  const out = new Array(ours.length).fill(null);
  if (!Array.isArray(theirs)) return out;
  const withLine = theirs.filter((r) => r && Number.isInteger(r.line));
  if (withLine.length === theirs.length && theirs.length) {
    for (const r of theirs) { const k = r.line - 1 - first; if (k >= 0 && k < ours.length && !out[k]) out[k] = r; }
    return out;
  }
  let j = 0;
  for (let i = 0; i < ours.length; i++) {
    const want = ours[i].inPence || ours[i].outPence;
    const dir = ours[i].inPence ? 'in' : 'out';
    for (let k = j; k < Math.min(theirs.length, j + 6); k++) {
      const r = theirs[k];
      if (!r) continue;
      const p = parsePence(typeof r.amount === 'number' ? r.amount.toFixed(2) : String(r.amount));
      if (p !== null && Math.abs(p) === want && (!r.direction || r.direction === dir)) { out[i] = r; j = k + 1; break; }
    }
  }
  return out;
}

/**
 * @param callApi  async (payload, {signal}) => response   (api.categorise)
 * Mutates each transaction: sets category, confidence, suggested.
 * Returns { warnings, usage, serverCheck }
 */
export async function categoriseAll(callApi, opts) {
  const { transactions: tx, accountType, onProgress, signal, maxLines = MAX_LINES } = opts;
  const warnings = [];
  let usage = null, serverCheck = null;
  // Statements up to 30 pages fit in one request (the server chunks for the model itself and counts
  // one statement per request). Only a file over the line limit is split.
  const per = maxLines - 2;
  const parts = [];
  for (let i = 0; i < tx.length; i += per) parts.push([i, Math.min(i + per, tx.length)]);
  if (onProgress) onProgress(0, tx.length);
  for (let c = 0; c < parts.length; c++) {
    const [a, b] = parts[c];
    const slice = tx.slice(a, b);
    const { payload, first } = buildPayload({
      ...opts, transactions: slice,
      opening: parts.length === 1 ? opts.opening ?? null : null,
      closing: parts.length === 1 ? opts.closing ?? null : null,
    });
    let res;
    for (let attempt = 0; ; attempt++) {
      try { res = await callApi(payload, { signal }); break; }
      catch (e) {
        // retry only when the server clearly did not process the request
        const retryable = e && [502, 503, 504].includes(e.status);
        if (!retryable || attempt >= 1) throw e;
        await new Promise((r) => setTimeout(r, 1000));
      }
    }
    const matched = matchResults(slice, res && res.transactions, first);
    slice.forEach((t, k) => {
      const r = matched[k];
      t.category = normaliseCategory(r && r.category, accountType);
      t.confidence = r && typeof r.confidence === 'number' ? Math.max(0, Math.min(1, r.confidence)) : 0;
      if (t.category === 'uncategorised') t.confidence = Math.min(t.confidence, 0.3);
      t.suggested = t.category;
    });
    if (res && Array.isArray(res.warnings)) warnings.push(...res.warnings.filter((w) => typeof w === 'string'));
    if (res && res.usage) usage = res.usage;
    if (res && res.balance_check) serverCheck = res.balance_check;
    if (onProgress) onProgress(b, tx.length);
  }
  return { warnings, usage, serverCheck };
}
