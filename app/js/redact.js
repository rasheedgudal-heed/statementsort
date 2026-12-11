// Masking of personal identifiers before anything leaves the browser (security review 1, H1 and M4).
// Pure functions: no DOM. Used by categorise.js (transaction descriptions) and by the fallback
// reader for unknown layouts (app.js), and tested in test/redact.test.mjs.
//
// What is masked, in every line we send:
//  - IBANs (GB29 NWBK 6016 1331 9268 19)             -> "[IBAN ••••6819]"   (last 4 kept)
//  - card-like numbers (13 to 19 digits, spaces/dashes allowed) -> "••••1111" (last 4 kept)
//  - sort codes (12-34-56) when labelled "sort code", or when the digits can't be a date -> "••-••-••"
//  - any other run of 6 or more digits (account numbers, references) -> last 4 kept for 8+ digits,
//    last 2 for 6 or 7 digits ("••••5309", "••••23"). Money amounts (digits followed by .NN) are kept.
//  - full UK postcodes (B14 7SA) -> outward code only ("B14 •••")
//  - text after an "account name", "account number", "sort code", "IBAN" or "BIC" label.
// What is removed from raw statement text (unknown layouts):
//  - on every page, the lines before the first transaction-like line (a date and an amount, an
//    opening-balance line or the table header): that is where the bank prints the account
//    holder's name, address, sort code and account number;
//  - on every page, the lines after the last transaction-like line (footers), except up to two
//    continuation lines of the last transaction;
//  - everything after the last closing-balance line.

export const MASK = '••••';

const MONTHS = 'jan|feb|mar|apr|may|jun|jul|aug|sep|sept|oct|nov|dec|january|february|march|april|june|july|august|september|october|november|december';
const DATE_RE = new RegExp(String.raw`(?:^|[^\d])(?:\d{1,2}[/.-]\d{1,2}(?:[/.-]\d{2,4})?|\d{4}-\d{2}-\d{2}|\d{1,2}(?:st|nd|rd|th)?\s+(?:${MONTHS})\b\.?(?:\s+\d{2,4})?|(?:${MONTHS})\s+\d{1,2}\b)`, 'i');
const MONEY_RE = /(?:^|[^\d.])-?£?\d{1,3}(?:,\d{3})*\.\d{2}(?!\d)|(?:^|[^\d.,])-?£?\d+\.\d{2}(?!\d)/;
const OPEN_RE = /\b(opening balance|start(?:ing)? balance|balance brought forward|brought forward|previous (?:statement )?balance|balance b\/f|balance at start|balance from previous)\b/i;
const CLOSE_RE = /\b(closing balance|end(?:ing)? balance|balance carried forward|carried forward|new balance|balance c\/f|balance at end)\b/i;
const FOOTER_RE = /\b(page \d+ of \d+|continued|registered (?:office|in)|authori[sz]ed by|regulated by|financial services|plc|limited|ltd)\b/i;
const LABEL_RE = /\b(account name|account holder|name of account|account (?:number|no\.?)|acc(?:ount)? no\.?|sort ?code|iban|bic|swift)\b\s*[:.]?/i;

const lineText = (l) => (typeof l === 'string' ? l : l && Array.isArray(l.cells) ? l.cells.map((c) => c.text).join(' | ') : String((l && l.text) || ''));

function keepLast(digits, n) {
  return MASK + digits.slice(-n);
}

/** Could "a-b-c" be a day-month-year date? */
function looksLikeDate(a, b) {
  const d = +a, m = +b;
  return d >= 1 && d <= 31 && m >= 1 && m <= 12;
}

/** Mask account identifiers in one line of text. Idempotent. */
export function maskIdentifiers(text) {
  let s = String(text ?? '');
  // Labels: blank out what follows "Account name:", "Sort code", "IBAN" ... up to a column break.
  s = s.replace(new RegExp(`(${LABEL_RE.source})` + String.raw`\s*([^|]*)`, 'gi'), (m, label, _word, rest) => {
    const r = rest.trim();
    return r && !r.startsWith('•') ? `${label.trimEnd()} ${MASK}${rest.endsWith(' ') ? ' ' : ''}` : m;
  });
  // IBAN: 2 letters, 2 check digits, 11-30 alphanumerics (spaces every 4 allowed).
  s = s.replace(/\b[A-Z]{2}\d{2}(?: ?[A-Z0-9]{4}){2,7}(?: ?[A-Z0-9]{1,3})?\b/g, (m) => {
    const compact = m.replace(/\s/g, '');
    if (!/\d{6,}/.test(compact.slice(4)) && !/[A-Z]{4}/.test(compact.slice(4, 8))) return m;
    return `[IBAN ${MASK}${compact.slice(-4)}]`;
  });
  // Sort codes: nn-nn-nn (or with spaces). Masked when labelled or when they can't be a date.
  s = s.replace(/(sort ?code\s*[:.]?\s*)?(?<![\d-])(\d{2})([- ])(\d{2})\3(\d{2})(?![\d-])/gi, (m, label, a, sep, b) => {
    if (label || !looksLikeDate(a, b) || sep === ' ') return `${label || ''}••-••-••`;
    return m;
  });
  // Card-like numbers: 13-19 digits with optional single spaces or dashes between groups.
  s = s.replace(/(?<![\d.,])\d(?:[ -]?\d){12,18}(?![\d]|[.,]\d{2}\b)/g, (m) => keepLast(m.replace(/\D/g, ''), 4));
  // Any other run of 6+ digits that is not part of a money amount.
  s = s.replace(/(?<![\d.,•])\d{6,}(?![\d]|[.,]\d{2}(?!\d))/g, (m) => keepLast(m, m.length >= 8 ? 4 : 2));
  // Full UK postcodes: keep the outward code only.
  s = s.replace(/\b([A-Z]{1,2}\d[A-Z\d]?) ?(\d[A-Z]{2})\b/g, (m, out) => `${out} •••`);
  return s;
}

/** Does this line look like part of the transaction table? */
export function isTransactionLike(text) {
  const t = lineText(text);
  const money = MONEY_RE.test(t);
  if (money && (DATE_RE.test(t) || OPEN_RE.test(t) || CLOSE_RE.test(t))) return true;
  return /\bdate\b/i.test(t) && /\bbalance\b/i.test(t) && /\b(in|out|paid|money|debit|credit|withdrawal|deposit|payment)s?\b/i.test(t);
}

/**
 * Prepare raw statement lines for sending: drop header and footer blocks, cut after the closing
 * balance, and mask identifiers in what remains.
 * lines: [{page, cells:[{text}]}] (from buildLines) or plain strings (treated as one page).
 * Returns {lines: string[], kept: number, removed: number, masked: number}.
 */
export function prepareRawLines(lines) {
  const items = lines.map((l, i) => ({ i, page: typeof l === 'object' && l && l.page ? l.page : 1, text: lineText(l) }));
  // Last closing-balance line after the first dated transaction: nothing after it is sent.
  // (A summary box above the table can also say "Closing balance", so earlier ones don't count.)
  const firstTx = items.findIndex((x) => DATE_RE.test(x.text) && MONEY_RE.test(x.text) && !OPEN_RE.test(x.text) && !CLOSE_RE.test(x.text));
  let cut = items.length;
  for (let k = items.length - 1; firstTx !== -1 && k > firstTx; k--) {
    if (CLOSE_RE.test(items[k].text) && MONEY_RE.test(items[k].text)) { cut = k + 1; break; }
  }
  const keep = new Set();
  const pages = [...new Set(items.map((x) => x.page))];
  for (const p of pages) {
    const onPage = items.filter((x) => x.page === p && x.i < cut);
    const firstK = onPage.findIndex((x) => isTransactionLike(x.text));
    if (firstK === -1) continue;
    let lastK = -1;
    for (let k = onPage.length - 1; k >= 0; k--) if (isTransactionLike(onPage[k].text) && !/\bdate\b.*\bbalance\b/i.test(onPage[k].text)) { lastK = k; break; }
    if (lastK < firstK) lastK = firstK;
    for (let k = firstK; k <= lastK; k++) keep.add(onPage[k].i);
    // Up to two continuation lines of the last transaction, if they don't look like a footer.
    for (let k = lastK + 1; k <= Math.min(lastK + 2, onPage.length - 1); k++) {
      const t = onPage[k].text;
      if (FOOTER_RE.test(t) || LABEL_RE.test(t) || t.length > 120) break;
      keep.add(onPage[k].i);
    }
  }
  const out = [];
  let masked = 0;
  for (const x of items) {
    if (!keep.has(x.i)) continue;
    const m = maskIdentifiers(x.text);
    if (m !== x.text) masked++;
    out.push(m);
  }
  return { lines: out, kept: out.length, removed: items.length - out.length, masked };
}
