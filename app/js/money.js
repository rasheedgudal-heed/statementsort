// Money helpers. All amounts are integer pence. Never multiply floats.

// A cell that looks like a statement amount: 1,234.56 / £12.00 / -12.00 / 12.00- / 12.00 D / 12.00 OD / 12.00 CR / (12.00)
export const MONEY_CELL_RE = /^[-−–(]?\s?£?\s?\d{1,3}(?:,\d{3})*\.\d{2}\)?(?:\s?(?:CR|DR|OD|D|-))?$|^[-−–(]?\s?£?\s?\d+\.\d{2}\)?(?:\s?(?:CR|DR|OD|D|-))?$/i;

export function isMoneyCell(text) {
  return MONEY_CELL_RE.test(String(text).trim());
}

/**
 * Parse a money string into integer pence. Returns null if it isn't money.
 * Overdrawn markers (leading/trailing minus, brackets, D, DR, OD) give a negative number.
 * strict = require exactly two decimals (PDF cells); loose allows "12", "12.5" (CSV cells).
 */
export function parsePence(input, { strict = false } = {}) {
  if (input === null || input === undefined) return null;
  if (typeof input === 'number') {
    if (!Number.isFinite(input)) return null;
    return Math.round(input * 100);
  }
  let s = String(input).trim().replace(/[ \s]+/g, ' ');
  if (!s) return null;
  let neg = false;
  if (/^\(.*\)$/.test(s)) { neg = true; s = s.slice(1, -1).trim(); }
  const suffix = s.match(/\s?(CR|DR|OD|D|-)$/i);
  if (suffix) {
    const k = suffix[1].toUpperCase();
    if (k !== 'CR') neg = true;
    s = s.slice(0, suffix.index).trim();
  }
  if (/^[-−–]/.test(s)) { neg = !neg; s = s.slice(1).trim(); }
  if (/^\+/.test(s)) s = s.slice(1).trim();
  s = s.replace(/^(GBP|£)\s?/i, '').replace(/\s?GBP$/i, '');
  if (/^[-−–]/.test(s)) { neg = !neg; s = s.slice(1).trim(); }
  const re = strict ? /^(\d{1,3}(?:,\d{3})+|\d+)\.(\d{2})$/ : /^(\d{1,3}(?:,\d{3})+|\d+)(?:\.(\d{1,2}))?$/;
  const m = s.match(re);
  if (!m) return null;
  const pounds = parseInt(m[1].replace(/,/g, ''), 10);
  const frac = m[2] === undefined ? 0 : parseInt(m[2].padEnd(2, '0'), 10);
  const p = pounds * 100 + frac;
  return neg ? -p : p;
}

/** Decimal string for an API/CSV: 1234 -> "12.34", -5 -> "-0.05" */
export function penceToDecimal(p) {
  const neg = p < 0; const a = Math.abs(p);
  return (neg ? '-' : '') + Math.floor(a / 100) + '.' + String(a % 100).padStart(2, '0');
}

/** Display: £1,234.56 / -£1,234.56 */
export function formatPence(p, { sign = false } = {}) {
  if (p === null || p === undefined) return '';
  const neg = p < 0; const a = Math.abs(p);
  const pounds = Math.floor(a / 100).toLocaleString('en-GB');
  const s = '£' + pounds + '.' + String(a % 100).padStart(2, '0');
  if (neg) return '-' + s;
  return sign && p > 0 ? '+' + s : s;
}
