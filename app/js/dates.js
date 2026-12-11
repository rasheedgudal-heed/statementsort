// Date helpers. Dates are ISO strings 'YYYY-MM-DD'. UK order (day first) by default.

const MONTHS = { jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6, jul: 7, aug: 8, sep: 9, sept: 9, oct: 10, nov: 11, dec: 12 };
const MONTH_NAMES = 'jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sep(?:t(?:ember)?)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?';
const WEEKDAY = '(?:(?:mon|tue|tues|wed|thu|thur|thurs|fri|sat|sun)[a-z]*,?\\s+)?';

const RE_NUM = /^(\d{1,4})[\/.\-](\d{1,2})[\/.\-](\d{2,4})(?:[ T]\d{1,2}:\d{2}(?::\d{2})?(?:\.\d+)?Z?)?$/;
const RE_NAMED = new RegExp(`^${WEEKDAY}(\\d{1,2})(?:st|nd|rd|th)?[\\s\\-.]+(${MONTH_NAMES})\\.?(?:[\\s\\-.,]+(\\d{2}|\\d{4}))?$`, 'i');
// a date at the start of a longer string, e.g. "02 Nov 26 VIS TESCO"
const RE_NAMED_PREFIX = new RegExp(`^${WEEKDAY}(\\d{1,2})(?:st|nd|rd|th)?[\\s\\-.]+(${MONTH_NAMES})\\.?(?:[\\s\\-.,]+(\\d{4}|\\d{2}(?!\\d)))?(?=\\s|$)`, 'i');
const RE_NUM_PREFIX = /^(\d{1,2}[\/.\-]\d{1,2}[\/.\-](?:\d{4}|\d{2}))(?=\s|$)/;

function pad(n) { return String(n).padStart(2, '0'); }
export function iso(y, m, d) { return `${y}-${pad(m)}-${pad(d)}`; }
function valid(y, m, d) {
  if (m < 1 || m > 12 || d < 1 || d > 31) return false;
  const dt = new Date(Date.UTC(y, m - 1, d));
  return dt.getUTCFullYear() === y && dt.getUTCMonth() === m - 1 && dt.getUTCDate() === d;
}
function fullYear(y) { return y < 100 ? 2000 + y : y; }

/**
 * Parse one date string.
 * opts.order: 'dmy' (default, UK) | 'mdy' | 'ymd'
 * opts.period: {start, end} ISO, used to choose a year when the statement leaves it out ("3 Oct").
 * opts.yearHint: fallback year.
 * Returns ISO string or null.
 */
export function parseDate(text, opts = {}) {
  if (!text) return null;
  const s = String(text).trim().replace(/\s+/g, ' ');
  let m = s.match(RE_NUM);
  if (m) {
    let a = +m[1], b = +m[2], c = +m[3];
    let y, mo, d;
    if (m[1].length === 4) { y = a; mo = b; d = c; }
    else if (opts.order === 'mdy') { mo = a; d = b; y = fullYear(c); }
    else { d = a; mo = b; y = fullYear(c); }
    return valid(y, mo, d) ? iso(y, mo, d) : null;
  }
  m = s.match(RE_NAMED);
  if (m) return namedToIso(+m[1], m[2], m[3], opts);
  return null;
}

function namedToIso(d, monText, yText, opts) {
  const mo = MONTHS[monText.slice(0, 4).toLowerCase()] || MONTHS[monText.slice(0, 3).toLowerCase()];
  if (!mo) return null;
  let y = yText ? fullYear(+yText) : inferYear(mo, d, opts);
  if (!y) return null;
  return valid(y, mo, d) ? iso(y, mo, d) : null;
}

/** Year for a day/month with no year, using the statement period if known. */
export function inferYear(mo, d, { period, yearHint } = {}) {
  if (period && period.start && period.end) {
    const ys = +period.start.slice(0, 4), ye = +period.end.slice(0, 4);
    for (const y of [ye, ys]) {
      const v = iso(y, mo, d);
      // allow a week either side (statements sometimes show the previous day's entries)
      if (v >= shift(period.start, -7) && v <= shift(period.end, 7)) return y;
    }
    return ye;
  }
  return yearHint || null;
}

export function shift(isoDate, days) {
  const [y, m, d] = isoDate.split('-').map(Number);
  const t = new Date(Date.UTC(y, m - 1, d + days));
  return iso(t.getUTCFullYear(), t.getUTCMonth() + 1, t.getUTCDate());
}

/** If text starts with a date, return {date, rest}. */
export function splitLeadingDate(text, opts = {}) {
  const s = String(text).trim();
  let m = s.match(RE_NUM_PREFIX);
  if (m) {
    const date = parseDate(m[1], opts);
    if (date) return { date, rest: s.slice(m[0].length).trim() };
  }
  m = s.match(RE_NAMED_PREFIX);
  if (m) {
    const date = namedToIso(+m[1], m[2], m[3], opts);
    if (date) return { date, rest: s.slice(m[0].length).trim() };
  }
  return null;
}

/**
 * Find the statement period in header text lines, e.g.
 * "1 October - 31 October 2026", "01 November to 30 November 2026", "01/07/2026 to 30/09/2026".
 */
export function findPeriod(lines) {
  const tok = new RegExp(`(\\d{1,2})(?:st|nd|rd|th)?\\s+(${MONTH_NAMES})\\.?(?:\\s+(\\d{4}))?|(\\d{1,2})[\\/.\\-](\\d{1,2})[\\/.\\-](\\d{4})`, 'gi');
  for (const line of lines) {
    const found = [];
    let m;
    tok.lastIndex = 0;
    while ((m = tok.exec(line))) {
      if (m[4]) found.push({ d: +m[4], mo: +m[5], y: +m[6] });
      else found.push({ d: +m[1], mo: MONTHS[m[2].slice(0, 3).toLowerCase()], y: m[3] ? +m[3] : null });
    }
    if (found.length >= 2 && /\b(to|until)\b|[-–—]/i.test(line)) {
      const a = found[0], b = found[found.length - 1];
      if (!b.y) continue;
      if (!a.y) a.y = (a.mo > b.mo) ? b.y - 1 : b.y;
      if (valid(a.y, a.mo, a.d) && valid(b.y, b.mo, b.d)) {
        const start = iso(a.y, a.mo, a.d), end = iso(b.y, b.mo, b.d);
        if (start <= end) return { start, end };
      }
    }
  }
  return null;
}

/** Excel serial day number (1900 date system) for an ISO date. */
export function excelSerial(isoDate) {
  const [y, m, d] = isoDate.split('-').map(Number);
  return Math.round((Date.UTC(y, m - 1, d) - Date.UTC(1899, 11, 30)) / 86400000);
}

export function formatDateUK(isoDate) {
  if (!isoDate) return '';
  const [y, m, d] = isoDate.split('-');
  return `${d}/${m}/${y}`;
}
