// Bank statement converter (16 Dec 2026). Reads a PDF bank statement in this browser with the
// StatementSort reader (/app/js), shows a free preview, and after a £3 payment builds Excel and CSV
// files here. Nothing about the statement is sent anywhere: only the checkout request and the unlock
// check go to our API, and they carry no statement data.
import { extractPdfItems, looksScanned, PdfError, MAX_PAGES } from '/app/js/pdf-extract.js';
import { buildLines, parseStatement } from '/app/js/statement-parser.js';
import { checkBalance } from '/app/js/balance.js';
import { formatPence } from '/app/js/money.js';
import { formatDateUK, excelSerial } from '/app/js/dates.js';

const API = 'https://heedifi-api.heedifi.workers.dev';
const PLAN = 'ss_convert';
const PACK_PLAN = 'ss_convert_20';
const PACK_KEY = 'heedifi_convert_pack';
const PREVIEW_ROWS = 5;
const ST_KEY = 'heedifi_convert_statement';
const KEY_PREFIX = 'heedifi_convert_key:';
const KEY_TTL_MS = 24 * 60 * 60 * 1000;

const $ = (id) => document.getElementById(id);
const root = $('converter');
if (root) init();

function el(tag, attrs, ...kids) {
  const n = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs || {})) {
    if (v === null || v === undefined || v === false) continue;
    if (k === 'class') n.className = v; else if (k === 'text') n.textContent = v; else if (k.startsWith('on')) n.addEventListener(k.slice(2), v); else n.setAttribute(k, v === true ? '' : v);
  }
  for (const k of kids.flat()) if (k !== null && k !== undefined && k !== false) n.append(k.nodeType ? k : document.createTextNode(String(k)));
  return n;
}
function track(ev, detail) { try { if (window.heedifiTrack) window.heedifiTrack(ev, detail || 'converter', true); } catch (e) { /* ignore */ } }

let pdfjsP = null;
function loadPdfJs() {
  if (!pdfjsP) pdfjsP = import('/app/vendor/pdfjs/pdf.min.mjs').then((m) => { m.GlobalWorkerOptions.workerSrc = '/app/vendor/pdfjs/pdf.worker.min.mjs'; return m; });
  return pdfjsP;
}

function view(...nodes) { root.replaceChildren(...nodes); }
function note(kind, title, text) { return el('div', { class: `cv-msg cv-${kind}`, role: kind === 'error' ? 'alert' : 'status' }, el('strong', { text: title }), text ? el('p', { text }) : null); }

// ---------------------------------------------------------------- reading
async function readPdf(file, password) {
  const data = new Uint8Array(await file.arrayBuffer());
  const pdfjs = await loadPdfJs();
  const ex = await extractPdfItems(pdfjs, data, { password });
  if (looksScanned(ex)) throw Object.assign(new Error('scanned'), { code: 'scanned' });
  const parsed = parseStatement(buildLines(ex.items));
  const st = {
    sourceName: file.name, pages: ex.pageCount, period: parsed.period || null, bank: parsed.bankHint || null,
    opening: parsed.opening, closing: parsed.closing, emptyPages: ex.emptyPages || [],
    transactions: parsed.transactions.map((t) => ({ date: t.date || '', description: t.description || '', inPence: t.inPence || 0, outPence: t.outPence || 0, balancePence: t.balancePence ?? null })),
  };
  st.check = checkBalance(st);
  return st;
}

function checkLine(check) {
  if (check.status === 'ok') return ['ok', 'Balances add up', 'Opening balance plus money in minus money out equals the closing balance, to the penny.'];
  if (check.status === 'mismatch') return ['warn', 'Balances do not add up', `There is a difference of ${formatPence(Math.abs(check.difference || 0))}, so some lines may be missing or misread. Check the preview before you pay.`];
  return ['info', 'Balances could not be checked', 'The statement does not show enough balances for a full check. Compare the preview with your statement before you pay.'];
}

// ---------------------------------------------------------------- views
function uploadView(msgNode, onRead) {
  const input = el('input', { type: 'file', id: 'cv-file', accept: 'application/pdf,.pdf', class: 'cv-file' });
  const pw = el('input', { type: 'password', id: 'cv-pw', autocomplete: 'off' });
  const pwWrap = el('div', { class: 'cv-pw', hidden: true }, el('label', { for: 'cv-pw', text: 'PDF password' }), pw);
  const status = el('p', { class: 'cv-status', role: 'status', 'aria-live': 'polite' });
  const btn = el('button', { type: 'button', class: 'btn btn-primary', text: 'Read my statement' });
  const drop = el('label', { for: 'cv-file', class: 'cv-drop' }, el('strong', { text: 'Choose a PDF bank statement' }), el('span', { text: 'or drag it here. It stays on this device.' }));
  async function go(file) {
    if (!file) { status.textContent = 'Choose a PDF statement first.'; return; }
    if (!/\.pdf$/i.test(file.name) && file.type !== 'application/pdf') { status.textContent = 'Please choose a PDF. Already have a CSV? Open it in Excel directly.'; return; }
    btn.disabled = true; status.textContent = 'Reading your statement in this browser…';
    try {
      const st = await readPdf(file, pwWrap.hidden ? undefined : pw.value);
      track('tool_used', 'converter');
      if (!st.transactions.length) {
        btn.disabled = false; status.textContent = '';
        view(uploadView(note('error', "We couldn't find a table of transactions in this PDF", "Nothing was charged. Some bank layouts aren't supported yet: email info@heedifi.com with the bank's name and we'll tell you when it is."), onRead));
        return;
      }
      view((onRead || previewView)(st));
    } catch (err) {
      btn.disabled = false; status.textContent = '';
      if (err instanceof PdfError && (err.code === 'needs_password' || err.code === 'bad_password')) {
        pwWrap.hidden = false; pw.focus();
        status.textContent = err.code === 'bad_password' ? 'That password did not work.' : 'This PDF has a password. Enter it, then choose Read my statement again.';
        return;
      }
      if (err instanceof PdfError && err.code === 'too_many_pages') { status.textContent = `This PDF has more than ${MAX_PAGES} pages. Download a shorter date range from your online banking.`; return; }
      if (err && err.code === 'scanned') { status.textContent = "This looks like a scanned image, so there's no text to read. Download the statement as a PDF from your online banking."; return; }
      console.error(err); status.textContent = 'We could not open this PDF. Try downloading it again from your online banking.';
    }
  }
  input.addEventListener('change', () => go(input.files[0]));
  btn.addEventListener('click', () => go(input.files[0]));
  drop.addEventListener('dragover', (e) => { e.preventDefault(); drop.classList.add('over'); });
  drop.addEventListener('dragleave', () => drop.classList.remove('over'));
  drop.addEventListener('drop', (e) => { e.preventDefault(); drop.classList.remove('over'); const f = e.dataTransfer.files[0]; if (f) go(f); });
  return el('div', { class: 'cv-upload' }, msgNode || null, drop, input, pwWrap, el('p', null, btn), status);
}

function table(rows, more) {
  const tb = el('tbody', null, rows.map((t) => el('tr', null,
    el('td', { text: t.date ? formatDateUK(t.date) : '' }), el('td', { text: t.description }),
    el('td', { class: 'num', text: t.inPence ? formatPence(t.inPence) : '' }), el('td', { class: 'num', text: t.outPence ? formatPence(t.outPence) : '' }),
    el('td', { class: 'num', text: t.balancePence !== null && t.balancePence !== undefined ? formatPence(t.balancePence) : '' }))));
  if (more > 0) tb.append(el('tr', { class: 'cv-more' }, el('td', { colspan: '5', text: `+ ${more} more ${more === 1 ? 'row' : 'rows'} in your download` })));
  return el('div', { class: 'tw' }, el('table', { class: 'cv-table' }, el('caption', { text: 'Preview of your statement' }),
    el('thead', null, el('tr', null, ['Date', 'Description', 'Money in', 'Money out', 'Balance'].map((h) => el('th', { scope: 'col', text: h })))), tb));
}

function summary(st) {
  const [kind, title, text] = checkLine(st.check);
  const n = st.transactions.length;
  return el('div', null,
    el('ul', { class: 'cv-facts' },
      el('li', null, el('strong', { text: String(n) }), ` transaction${n === 1 ? '' : 's'} found`),
      st.period && st.period.start ? el('li', null, 'Period ', el('strong', { text: `${formatDateUK(st.period.start)} to ${formatDateUK(st.period.end)}` })) : null,
      el('li', null, 'Money in ', el('strong', { text: formatPence(st.check.totalIn) }), ', money out ', el('strong', { text: formatPence(st.check.totalOut) })),
      st.bank ? el('li', null, 'Layout recognised: ', el('strong', { text: st.bank })) : null),
    note(kind, title, text),
    st.emptyPages.length ? note('warn', 'Some pages had no text', `Page ${st.emptyPages.join(', ')} had no readable text, so its transactions are missing.`) : null);
}

function previewView(st) {
  const status = el('p', { class: 'cv-status', role: 'status', 'aria-live': 'polite' });
  const pay = el('button', { type: 'button', class: 'btn btn-primary btn-lg', text: 'Download Excel and CSV for £3' });
  pay.addEventListener('click', async () => {
    pay.disabled = true; status.textContent = 'Opening secure checkout…';
    track('checkout_clicked', PLAN);
    try {
      const q = new URLSearchParams(location.search);
      const body = { plan: PLAN, utm_source: q.get('utm_source') || null, utm_medium: q.get('utm_medium') || null, utm_campaign: q.get('utm_campaign') || null };
      const r = await fetch(`${API}/checkout`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, credentials: 'omit', body: JSON.stringify(body) });
      const d = await r.json().catch(() => null);
      if (!r.ok || !d || !d.checkout_url || !d.unlock_key) throw new Error((d && d.message) || 'checkout');
      sessionStorage.setItem(ST_KEY, JSON.stringify({ c: d.checkout_id, st }));
      localStorage.setItem(KEY_PREFIX + d.checkout_id, JSON.stringify({ key: d.unlock_key, at: Date.now() }));
      location.href = d.checkout_url;
    } catch (e) {
      pay.disabled = false; status.textContent = 'Checkout could not open. Please try again, or email info@heedifi.com.';
    }
  });
  const again = el('button', { type: 'button', class: 'linkbtn', text: 'Choose a different statement' });
  again.addEventListener('click', () => view(uploadView()));
  // Bookkeeper pack: spend one credit on this statement (only once the preview has read it).
  const code = el('input', { type: 'text', id: 'cv-code', autocomplete: 'off', spellcheck: 'false', placeholder: 'XXXXX-XXXXX-XXXXX-XXXXX', value: (() => { try { return localStorage.getItem(PACK_KEY) || ''; } catch (e) { return ''; } })() });
  const use = el('button', { type: 'button', class: 'btn btn-secondary', text: 'Use 1 credit' });
  const packStatus = el('p', { class: 'cv-status', role: 'status', 'aria-live': 'polite' });
  use.addEventListener('click', async () => {
    const v = code.value.trim();
    if (!v) { packStatus.textContent = 'Enter the code from your pack email.'; return; }
    use.disabled = true; packStatus.textContent = 'Checking your code…';
    try {
      const r = await fetch(`${API}/convert/pack/use`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, credentials: 'omit', body: JSON.stringify({ code: v }) });
      const d = await r.json().catch(() => null);
      if (!r.ok || !d || !d.ok) { use.disabled = false; packStatus.textContent = (d && d.message) || 'That code did not work. Please try again.'; return; }
      try { localStorage.setItem(PACK_KEY, v); } catch (e) { /* private mode */ }
      track('pack_credit_used', PACK_PLAN);
      view(downloadView(st, null, d));
    } catch (e) { use.disabled = false; packStatus.textContent = 'We could not check your code. Please try again.'; }
  });
  const packBox = el('details', { class: 'cv-code', open: code.value ? true : null },
    el('summary', { text: 'Have a pack code? Use a credit instead' }),
    el('label', { for: 'cv-code', text: 'Pack code (from your email)' }), el('div', { class: 'cv-code-row' }, code, use), packStatus);
  return el('div', { class: 'cv-preview' },
    el('h3', { text: st.sourceName }), summary(st), table(st.transactions.slice(0, PREVIEW_ROWS), st.transactions.length - PREVIEW_ROWS),
    el('div', { class: 'cv-pay' }, pay, el('p', { class: 'fine' }, 'One payment, no subscription, no account. Secure card payment by Revolut. Full refund on request within 14 days if the file is wrong or won\'t open. ', el('a', { href: '/terms.html#converter', text: 'Terms' }), '.'), status),
    packBox, el('p', null, again));
}

// ---------------------------------------------------------------- after payment
function cleanup(c) {
  sessionStorage.removeItem(ST_KEY);
  if (c) localStorage.removeItem(KEY_PREFIX + c);
}
function expireOldKeys() {
  for (let i = localStorage.length - 1; i >= 0; i--) {
    const k = localStorage.key(i);
    if (!k || !k.startsWith(KEY_PREFIX)) continue;
    try { const v = JSON.parse(localStorage.getItem(k)); if (!v || Date.now() - v.at > KEY_TTL_MS) localStorage.removeItem(k); } catch (e) { localStorage.removeItem(k); }
  }
}

async function unlock(c, key) {
  for (let i = 0; i < 30; i++) {
    const r = await fetch(`${API}/convert/unlock`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, credentials: 'omit', body: JSON.stringify({ c, key }) });
    const d = await r.json().catch(() => null);
    if (r.ok && d && d.paid) return { ok: true };
    if (!r.ok) return { ok: false, message: (d && d.message) || 'We could not confirm this payment.' };
    await new Promise((res) => setTimeout(res, 2000));
  }
  return { ok: false, message: "Your payment hasn't been confirmed yet. Refresh this page in a minute. If you paid and it still doesn't work, email info@heedifi.com." };
}

function baseName(n) { return String(n || 'statement').replace(/\.[^.]+$/, '').replace(/[^\w\-]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 60) || 'statement'; }
function csvCell(v) {
  let t = String(v ?? '');
  if (/^[=+\-@\t\r]/.test(t) && !/^-?\d+(\.\d+)?$/.test(t)) t = "'" + t;
  return /[",\r\n]/.test(t) ? '"' + t.replace(/"/g, '""') + '"' : t;
}
const dec = (p) => (p / 100).toFixed(2);
// CSV layouts, checked 17 Dec 2026 against each tool's own help page:
// Xero (central.xero.com "Import a bank statement in CSV format"): one signed Amount column, header row
//   allowed, DD/MM/YYYY; fields Date, Amount, Payee, Description, Reference.
// QuickBooks Online (Intuit "Format CSV files in Excel to get bank transactions into QuickBooks"):
//   3-column Date, Description, Amount; payments negative; dd/mm/yyyy recommended.
// FreeAgent ("Format a CSV file to upload a bank statement"): NO header row; dd/mm/yyyy, Amount
//   (money out negative, no commas), Description; no quote marks, one line per description.
const amt = (t) => dec((t.inPence || 0) - (t.outPence || 0));
const ukDate = (t) => (t.date ? formatDateUK(t.date) : '');
const bal = (t) => (t.balancePence !== null && t.balancePence !== undefined ? dec(t.balancePence) : '');
export const CSV_PRESETS = {
  standard: { label: 'Standard (all columns)', suffix: '', header: ['Date', 'Description', 'Money in', 'Money out', 'Amount', 'Balance'],
    row: (t) => [ukDate(t), t.description, t.inPence ? dec(t.inPence) : '', t.outPence ? dec(t.outPence) : '', amt(t), bal(t)] },
  xero: { label: 'Xero bank statement import', suffix: '-xero', header: ['Date', 'Amount', 'Payee', 'Description', 'Reference'],
    row: (t) => [ukDate(t), amt(t), t.description.slice(0, 255), t.description, ''] },
  qbo: { label: 'QuickBooks Online (3-column)', suffix: '-quickbooks', header: ['Date', 'Description', 'Amount'],
    row: (t) => [ukDate(t), t.description, amt(t)] },
  freeagent: { label: 'FreeAgent bank statement upload', suffix: '-freeagent', header: null, plain: true,
    row: (t) => [ukDate(t), amt(t), freeAgentText(t.description)] },
};
// FreeAgent rejects quote marks and line breaks; commas would split the column, so they become spaces.
function freeAgentText(v) {
  return String(v ?? '').replace(/["\r\n,]+/g, ' ').replace(/^[=+@\t]+/, '').replace(/\s+/g, ' ').trim();
}
function buildCsv(st, preset = 'standard') {
  const p = CSV_PRESETS[preset] || CSV_PRESETS.standard;
  const rows = st.transactions.map(p.row);
  if (p.header) rows.unshift(p.header);
  const body = rows.map((r) => (p.plain ? r.join(',') : r.map(csvCell).join(','))).join('\r\n') + '\r\n';
  // The byte-order mark helps Excel read £ and accents; import tools can take it as part of the first header.
  return preset === 'standard' ? '﻿' + body : body;
}
async function buildXlsx(st) {
  const XLSX = await import('/app/vendor/xlsx/xlsx.mjs');
  const GBP = '£#,##0.00;-£#,##0.00', DATE = 'dd/mm/yyyy';
  const s = (v) => ({ t: 's', v: String(v ?? '') });
  const n = (v, z) => ({ t: 'n', v, z });
  const rows = [['Date', 'Description', 'Money in', 'Money out', 'Amount', 'Balance'].map(s)];
  for (const t of st.transactions) {
    rows.push([t.date ? n(excelSerial(t.date), DATE) : s(''), s(t.description), t.inPence ? n(t.inPence / 100, GBP) : s(''), t.outPence ? n(t.outPence / 100, GBP) : s(''),
      n(((t.inPence || 0) - (t.outPence || 0)) / 100, GBP), t.balancePence !== null && t.balancePence !== undefined ? n(t.balancePence / 100, GBP) : s('')]);
  }
  const ws = XLSX.utils.aoa_to_sheet(rows);
  ws['!cols'] = [{ wch: 12 }, { wch: 48 }, { wch: 12 }, { wch: 12 }, { wch: 12 }, { wch: 12 }];
  ws['!autofilter'] = { ref: XLSX.utils.encode_range({ s: { r: 0, c: 0 }, e: { r: rows.length - 1, c: 5 } }) };
  const [, title, text] = checkLine(st.check);
  const info = XLSX.utils.aoa_to_sheet([
    [s('Source file'), s(st.sourceName)], [s('Transactions'), n(st.transactions.length)],
    [s('Money in'), n(st.check.totalIn / 100, GBP)], [s('Money out'), n(st.check.totalOut / 100, GBP)],
    [s('Opening balance'), st.check.opening !== null ? n(st.check.opening / 100, GBP) : s('')], [s('Closing balance'), st.check.closing !== null ? n(st.check.closing / 100, GBP) : s('')],
    [s('Balance check'), s(`${title}. ${text}`)], [s('Made by'), s('Bank statement converter, StatementSort by Heedifi Ltd (statementsort.heedifi.com). Read in your browser; never uploaded.')],
  ]);
  info['!cols'] = [{ wch: 18 }, { wch: 90 }];
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, 'Transactions');
  XLSX.utils.book_append_sheet(wb, info, 'Summary');
  return XLSX.write(wb, { bookType: 'xlsx', type: 'array', compression: true });
}
function save(blob, name) {
  const a = el('a', { href: URL.createObjectURL(blob), download: name });
  document.body.append(a); a.click(); setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 1000);
}

function downloadView(st, c, pack) {
  const status = el('p', { class: 'cv-status', role: 'status', 'aria-live': 'polite' });
  const fmt = el('select', { id: 'cv-fmt' }, Object.entries(CSV_PRESETS).map(([k, p]) => el('option', { value: k, text: p.label })));
  const x = el('button', { type: 'button', class: 'btn btn-primary btn-lg', text: 'Download Excel (.xlsx)' });
  const v = el('button', { type: 'button', class: 'btn btn-secondary btn-lg', text: 'Download CSV' });
  x.addEventListener('click', async () => { x.disabled = true; try { save(new Blob([await buildXlsx(st)], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }), `${baseName(st.sourceName)}.xlsx`); status.textContent = 'Excel file downloaded.'; track('download', 'xlsx'); } catch (e) { console.error(e); status.textContent = 'The Excel file could not be made. Try the CSV.'; } x.disabled = false; });
  v.addEventListener('click', () => { const k = fmt.value; save(new Blob([buildCsv(st, k)], { type: 'text/csv;charset=utf-8' }), `${baseName(st.sourceName)}${CSV_PRESETS[k].suffix}.csv`); status.textContent = 'CSV file downloaded.'; track('download', k === 'standard' ? 'csv' : `csv_${k}`); });
  const done = el('button', { type: 'button', class: 'linkbtn', text: 'Finished: clear it from this browser' });
  done.addEventListener('click', () => { cleanup(c); view(el('div', null, note('ok', 'Cleared', 'Nothing about your statement is left in this browser.')), uploadView()); });
  const head = pack
    ? note('ok', 'Your files are ready', `1 credit used. ${pack.left} of ${pack.credits} left on your pack. The files are made here in your browser: download them before you leave this page.`)
    : note('ok', 'Paid: your files are ready', 'They are made here in your browser. You can download them again from this page for 24 hours.');
  return el('div', { class: 'cv-done' }, head,
    summary(st), el('div', { class: 'cv-fmt' }, el('label', { for: 'cv-fmt', text: 'CSV layout' }), fmt), el('div', { class: 'cv-dl' }, x, v), status, el('p', null, done));
}

async function resume(c) {
  const saved = (() => { try { return JSON.parse(sessionStorage.getItem(ST_KEY)); } catch (e) { return null; } })();
  const k = (() => { try { return JSON.parse(localStorage.getItem(KEY_PREFIX + c)); } catch (e) { return null; } })();
  if (!k) { view(note('error', 'We could not find this payment in this browser', 'Open the converter in the browser you paid with. If you need help, email info@heedifi.com with your order reference from the Revolut receipt.'), uploadView()); return; }
  view(note('info', 'Confirming your payment…', 'This usually takes a few seconds.'));
  const u = await unlock(c, k.key);
  if (!u.ok) { view(note('error', 'Payment not confirmed', u.message), uploadView()); return; }
  if (saved && saved.c === c && saved.st) { view(downloadView(saved.st, c)); return; }
  // Paid, but this tab no longer holds the statement: read it again (nothing is stored on our side).
  view(uploadView(note('info', 'Paid: add your statement again', 'For your privacy we only kept it in the tab you paid from. Choose the same PDF and your downloads appear straight away.'), (st) => downloadView(st, c)));
}

async function buyPack(btn, status) {
  btn.disabled = true; status.textContent = 'Opening secure checkout…';
  track('checkout_clicked', PACK_PLAN);
  try {
    const q = new URLSearchParams(location.search);
    const body = { plan: PACK_PLAN, utm_source: q.get('utm_source') || null, utm_medium: q.get('utm_medium') || null, utm_campaign: q.get('utm_campaign') || null };
    const r = await fetch(`${API}/checkout`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, credentials: 'omit', body: JSON.stringify(body) });
    const d = await r.json().catch(() => null);
    if (!r.ok || !d || !d.checkout_url) throw new Error('checkout');
    location.href = d.checkout_url;
  } catch (e) {
    btn.disabled = false; status.textContent = 'Checkout could not open. Please try again, or email info@heedifi.com.';
  }
}
function initPackBox() {
  const btn = document.getElementById('cv-pack-buy');
  const status = document.getElementById('cv-pack-status');
  if (btn && status) btn.addEventListener('click', () => buyPack(btn, status));
}

function init() {
  expireOldKeys();
  initPackBox();
  if (new URLSearchParams(location.search).get('pack') === 'paid') {
    view(uploadView(note('ok', 'Thanks: your pack code is on its way', 'We have emailed your code to the address you paid with (check spam if it isn\'t there in a few minutes). Choose a statement, check the preview, then enter the code to use a credit.')));
    return;
  }
  const c = new URLSearchParams(location.search).get('c');
  if (c && /^[A-Za-z0-9_-]{8,40}$/.test(c)) resume(c); else view(uploadView());
}
