// StatementSort single-page app. Hash routes: #/signin #/verify?token= #/upload #/review #/account
import { h, clear, id, downloadBlob } from './dom.js';
import { api, getToken, getEmail, setUnauthorisedHandler, ApiError } from './api.js';
import { isDemo, STATEMENTS_PER_QUARTER, PRIVACY_URL, TERMS_URL, SUPPORT_EMAIL } from './config.js';
import { CATEGORIES, GROUPS, BY_ID, categoriesFor, labelFor, LOW_CONFIDENCE } from './categories.js';
import { buildLines, parseStatement } from './statement-parser.js';
import { prepareRawLines } from './redact.js';
import { extractPdfItems, looksScanned, MAX_BYTES, MAX_PAGES, PdfError } from './pdf-extract.js';
import { parseCSV, findHeaderRow, guessMapping, guessDateOrder, csvToStatement } from './csv.js';
import { checkBalance } from './balance.js';
import { categoriseAll } from './categorise.js';
import { formatPence, parsePence } from './money.js';
import { formatDateUK, parseDate } from './dates.js';
import { categoryTotals, buildCsv, downloadName, workbookBytes, DISCLAIMER } from './export.js';
import { accessSummary, validClientLabel, usageLine, buyMoreBody, SINGLE_PRICE_TEXT } from './plan.js';

// Consumer Contracts Regulations wording (see heedifi-api src/consent.js for why the services
// formulation is used). The API sends the current text with GET /me; this copy is the fallback.
const START_TEXT = 'I want to start using StatementSort now. I understand that if I cancel within 14 days I may be charged for what I have used, and that I lose my right to cancel once the service has been fully provided.';

const main = document.getElementById('main');
const state = { statement: null, flash: null, firstRender: true };

// ------------------------------------------------------------------ routing

function parseRoute() {
  // magic links arrive as /app/#token=... (backend) or /app/#/verify?token=...
  const legacy = location.hash.match(/^#token=([^&]+)/);
  if (legacy) return { path: 'verify', params: new URLSearchParams({ token: decodeURIComponent(legacy[1]) }) };
  const raw = location.hash.replace(/^#\/?/, '');
  const [path, query] = raw.split('?');
  return { path: path || '', params: new URLSearchParams(query || '') };
}

export function go(path) {
  if (location.hash === '#/' + path) render(); else location.hash = '#/' + path;
}

function render() {
  const { path, params } = parseRoute();
  const signedIn = !!getToken();
  const open = ['signin', 'verify'];
  let route = path;
  if (!route) route = signedIn ? 'upload' : 'signin';
  if (!open.includes(route) && !signedIn) route = 'signin';
  if (route === 'signin' && signedIn && path === 'signin') route = 'upload';

  document.getElementById('nav').hidden = !signedIn;
  for (const a of document.querySelectorAll('#nav a')) {
    if (a.dataset.route === route || (route === 'review' && a.dataset.route === 'upload')) a.setAttribute('aria-current', 'page');
    else a.removeAttribute('aria-current');
  }
  const views = { signin: signinView, verify: verifyView, upload: uploadView, review: reviewView, account: accountView };
  const view = (views[route] || notFoundView)(params);
  clear(main).appendChild(view);
  const h1 = main.querySelector('h1');
  if (h1) {
    h1.setAttribute('tabindex', '-1');
    document.title = h1.textContent + ' – StatementSort';
    if (!state.firstRender) h1.focus();
  }
  state.firstRender = false;
  window.scrollTo(0, 0);
}

function page(...children) { return h('div', { class: 'wrap' }, ...children); }
function widePage(...children) { return h('div', { class: 'wrap wide' }, ...children); }

function msg(kind, title, ...body) {
  const icons = { ok: '✓', warn: '!', err: '✕', info: 'i' };
  return h('div', { class: `msg ${kind}` },
    title ? h('h2', null, h('span', { class: 'icon', 'aria-hidden': 'true' }, icons[kind] || ''), title) : null,
    ...body.map((b) => (typeof b === 'string' ? h('p', null, b) : b)));
}

function flashMessage() {
  const f = state.flash; state.flash = null;
  if (!f) return null;
  return h('div', { role: 'status' }, msg(f.kind, f.title, f.text));
}

function notFoundView() {
  return page(h('h1', null, 'Page not found'), h('p', null, h('a', { href: '#/upload' }, 'Go to StatementSort')));
}

// ------------------------------------------------------------------ buying another statement

/**
 * "Buy another statement (£9)": POST /checkout {plan: 'ss_single', email} and go to Revolut's page.
 * The credit is emailed and added to this account as soon as the payment is confirmed.
 */
function buyMoreBlock(lead) {
  const out = h('div', { role: 'status', 'aria-live': 'polite' });
  const button = h('button', { class: 'btn btn-primary', type: 'button', 'data-buy-more': '1', on: { click: buy } }, `Buy another statement (${SINGLE_PRICE_TEXT})`);
  async function buy() {
    button.disabled = true; button.textContent = 'Opening checkout…';
    try {
      const res = await api.checkout(buyMoreBody(getEmail()));
      if (!res || !res.checkout_url) throw new ApiError(502, 'checkout_unavailable');
      location.assign(res.checkout_url);
      if (isDemo()) { state.flash = { kind: 'ok', title: 'Demo: payment confirmed', text: 'A new statement credit was added.' }; render(); }
    } catch (err) {
      clear(out).appendChild(msg('err', null, err.status === 429 ? 'Too many attempts. Please wait a few minutes and try again.'
        : 'We could not open the checkout. Please try again, or buy from the StatementSort home page.'));
      button.disabled = false; button.textContent = `Buy another statement (${SINGLE_PRICE_TEXT})`;
    }
  }
  return h('div', { class: 'buy-more' },
    lead ? h('p', null, lead) : null,
    h('div', { class: 'actions' }, button),
    h('p', { class: 'fine' }, 'One statement, processed straight away. Pay with Revolut; we email you as soon as the payment is confirmed. Heedifi Ltd is not VAT registered; no VAT is charged.'),
    out);
}

// ------------------------------------------------------------------ sign in

function signinView() {
  const emailId = id('email');
  const status = h('div', { role: 'status', 'aria-live': 'polite' });
  const input = h('input', { type: 'email', id: emailId, name: 'email', autocomplete: 'email', required: true, spellcheck: 'false' });
  const button = h('button', { class: 'btn btn-primary', type: 'submit' }, 'Email me a sign-in link');
  const form = h('form', { class: 'card', novalidate: true, on: { submit: onSubmit } },
    h('div', { class: 'field' }, h('label', { for: emailId }, 'Email address'),
      h('span', { class: 'hint', id: emailId + '-hint' }, 'Use the email address you paid with.'), input),
    button);
  input.setAttribute('aria-describedby', emailId + '-hint');

  async function onSubmit(e) {
    e.preventDefault();
    const email = input.value.trim();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      input.setAttribute('aria-invalid', 'true');
      clear(status).appendChild(msg('err', null, 'Enter an email address in the right format, like name@example.com.'));
      input.focus();
      return;
    }
    input.removeAttribute('aria-invalid');
    button.disabled = true; button.textContent = 'Sending…';
    try {
      await api.requestLink(email);
      clear(status).appendChild(msg('ok', 'Check your email',
        'If this email address has a StatementSort subscription or statement credit, we have sent it a sign-in link. The link works once and expires after 15 minutes.',
        'Nothing after a few minutes? Check your spam folder, or try again.',
        isDemo() ? h('p', null, 'Demo mode: no email is sent. ', h('a', { href: '#/verify?token=demo' }, 'Open the demo sign-in link')) : null));
    } catch (err) {
      const text = err.status === 429 ? 'Too many attempts. Please wait a few minutes and try again.'
        : err.code === 'network' ? err.message : 'Something went wrong. Please try again.';
      clear(status).appendChild(msg('err', null, text));
    } finally {
      button.disabled = false; button.textContent = 'Email me a sign-in link';
    }
  }

  return page(
    h('h1', null, 'Sign in to StatementSort'),
    flashMessage(),
    h('p', { class: 'lede' }, 'We will email you a link to sign in. No password needed.'),
    form, status,
    h('p', { class: 'fine' }, 'Not a customer yet? ', h('a', { href: '/' }, 'See how StatementSort works and pricing'), '.'));
}

function verifyView(params) {
  const token = params.get('token');
  const box = h('div', { role: 'status', 'aria-live': 'polite' }, h('p', null, 'Signing you in…'));
  const view = page(h('h1', null, 'Signing in'), box);
  // remove the token from the address bar and history straight away
  history.replaceState(null, '', location.pathname + location.search + '#/verify');
  (async () => {
    try {
      if (!token) throw new ApiError(400, 'invalid_token');
      await api.verify(token);
      state.flash = null;
      go('upload');
    } catch (err) {
      clear(box).appendChild(msg('err', 'This sign-in link has not worked',
        err.code === 'network' ? err.message : 'It may have expired or already been used. Sign-in links work once and last 15 minutes.',
        h('p', null, h('a', { href: '#/signin' }, 'Get a new sign-in link'))));
    }
  })();
  return view;
}

setUnauthorisedHandler(() => {
  state.flash = { kind: 'info', title: 'Please sign in again', text: 'Your session has ended.' };
  go('signin');
});

// ------------------------------------------------------------------ upload

function uploadView() {
  const formId = id('up');
  const status = h('div', { role: 'status', 'aria-live': 'polite', class: 'progress-wrap' });
  const alertBox = h('div', { role: 'alert' });
  const progress = h('progress', { max: 100, value: 0, hidden: true, 'aria-label': 'Progress' });
  const fileId = id('file');
  const fileInput = h('input', { type: 'file', id: fileId, name: 'statement', accept: '.pdf,.csv,application/pdf,text/csv', 'aria-describedby': fileId + '-hint' });
  const fileName = h('p', { class: 'file-name', 'aria-live': 'polite' });
  const pwId = id('pw');
  const pwInput = h('input', { type: 'password', id: pwId, autocomplete: 'off' });
  const pwField = h('div', { class: 'field', hidden: true },
    h('label', { for: pwId }, 'PDF password'),
    h('span', { class: 'hint' }, 'Your bank set a password on this file. It is only used in your browser to open it.'), pwInput);
  const submit = h('button', { class: 'btn btn-primary', type: 'submit' }, 'Read statement');
  const drop = h('label', { class: 'drop', for: fileId },
    h('b', null, 'Choose a PDF or CSV statement'),
    h('span', { class: 'hint', id: fileId + '-hint' }, `Up to ${MAX_PAGES} pages and 15 MB. Download it from your online banking. Scans and photos can't be read.`),
    fileInput, fileName);
  let dropped = null;
  fileInput.addEventListener('change', () => { dropped = null; showName(); });
  for (const ev of ['dragenter', 'dragover']) drop.addEventListener(ev, (e) => { e.preventDefault(); drop.classList.add('over'); });
  for (const ev of ['dragleave', 'drop']) drop.addEventListener(ev, () => drop.classList.remove('over'));
  drop.addEventListener('drop', (e) => {
    e.preventDefault();
    if (e.dataTransfer && e.dataTransfer.files && e.dataTransfer.files[0]) { dropped = e.dataTransfer.files[0]; showName(); }
  });
  function showName() {
    const f = dropped || fileInput.files[0];
    fileName.textContent = f ? `Selected: ${f.name}` : '';
    pwField.hidden = true; pwInput.value = '';
    clear(alertBox);
  }

  const typeName = 'acct-' + formId;
  const choice = (value, title, hint, checked) => h('label', { class: 'choice' },
    h('input', { type: 'radio', name: typeName, value, checked }), h('span', null, h('b', null, title), hint));
  const fieldset = h('fieldset', null,
    h('legend', null, 'What is this account used for?'),
    h('div', { class: 'choices' },
      choice('self-employment', 'Self-employment', 'Sole trader. Expense headings from SA103.', true),
      choice('property', 'UK property', 'Landlord. Expense headings from SA105.', false),
      choice('both', 'Both', 'The account has business and rental transactions.', false)));

  // Starting the service: record the customer's request to start now (14-day cancellation rules).
  const startId = id('start');
  const startBox = h('input', { type: 'checkbox', id: startId });
  const startLabel = h('span', null, ' ' + START_TEXT);
  const startHint = h('p', { class: 'hint' }, 'We will email you a copy of this confirmation. If you would rather keep your full right to cancel, wait until 14 days after your order before you start.');
  const startField = h('div', { class: 'field consent', hidden: true },
    h('label', { for: startId }, startBox, startLabel),
    startHint);
  let needsStart = false;
  let consentVersion;
  let access = null;
  const entNotice = h('div');
  // Practice plan: every statement is tagged with a client label (initials or the practice's reference).
  const clientId = id('client');
  const clientInput = h('input', { type: 'text', id: clientId, name: 'client_label', maxlength: 60, autocomplete: 'off', spellcheck: 'false', 'aria-describedby': clientId + '-hint' });
  const clientList = h('datalist', { id: clientId + '-list' });
  clientInput.setAttribute('list', clientId + '-list');
  const clientField = h('div', { class: 'field', hidden: true },
    h('label', { for: clientId }, 'Client'),
    h('span', { class: 'hint', id: clientId + '-hint' }, 'Initials or your own client reference, not a full name. Your plan covers up to 10 clients a quarter, 15 statements each.'),
    clientInput, clientList);
  const showConsent = (c) => {
    needsStart = true; startField.hidden = false; startBox.checked = false;
    if (c && c.text) { startLabel.textContent = ' ' + c.text; consentVersion = c.version; }
    const credit = c && /single/.test(String(c.version || ''));
    startHint.textContent = credit
      ? "We will email you a copy of this confirmation. You can still cancel for a full refund until your statement is processed."
      : 'We will email you a copy of this confirmation. If you would rather keep your full right to cancel, wait until 14 days after your order before you start.';
  };
  const meReady = Promise.allSettled([api.me(), api.usage()]).then(([m, u]) => {
    if (m.status === 'rejected') return;
    const me = m.value;
    const usage = u.status === 'fulfilled' ? u.value : null;
    access = accessSummary(me && me.entitlements, usage);
    if (access.state === 'none') {
      clear(entNotice).appendChild(msg('warn', 'No active subscription or statement credit found', 'This account does not have an active StatementSort subscription or statement credit, so statements cannot be categorised.',
        buyMoreBlock('Need one statement sorted now? Buy a single statement and it is processed straight away.'), h('p', null, h('a', { href: '/' }, 'See all plans'))));
    } else if (access.state === 'not_open') {
      clear(entNotice).appendChild(msg('info', "StatementSort hasn't opened yet", "Your subscription starts when StatementSort opens. We'll email you when it does.",
        buyMoreBlock('Need one statement sorted before then? A single statement is processed straight away.')));
    } else if (access.state === 'no_credits') {
      clear(entNotice).appendChild(msg('info', "You've used your statement credit", buyMoreBlock(null)));
    } else if (access.state === 'credit') {
      clear(entNotice).appendChild(msg('info', access.creditsRemaining === 1 ? 'You have 1 statement credit' : `You have ${access.creditsRemaining} statement credits`,
        `A single statement can be up to ${access.limits.maxPages} pages. If we can't read it reliably, your credit is not used.`));
    } else if (usage && usage.kind === 'subscription' && usage.used >= usage.limit) {
      clear(entNotice).appendChild(msg('info', 'You have used all your statements for this quarter', buyMoreBlock('Need another one now? Buy a single statement.')));
    }
    if (access.practice) {
      clientField.hidden = false;
      clear(clientList);
      for (const c of (usage && usage.practice && usage.practice.clients) || []) clientList.appendChild(h('option', { value: c.label }));
    }
    if (access.needsConsent) showConsent(access.consent);
  }).catch(() => { /* the server checks again when categorising */ }).finally(() => { form.dataset.ready = '1'; });
  async function confirmStart() {
    if (!needsStart) return;
    if (!startBox.checked) throw new Error('start not confirmed');
    await api.start(consentVersion);
    needsStart = false; startField.hidden = true;
  }

  const form = h('form', { id: formId, novalidate: true, on: { submit: onSubmit } },
    fieldset, clientField, h('div', { class: 'field' }, drop), pwField, startField, h('div', { class: 'actions' }, submit));

  const busy = (on) => { submit.disabled = on; fileInput.disabled = on; for (const r of fieldset.querySelectorAll('input')) r.disabled = on; };
  const setStatus = (text, pct) => {
    progress.hidden = pct === null || pct === undefined;
    if (pct === 'busy') progress.removeAttribute('value');
    else if (pct !== null && pct !== undefined) progress.value = pct;
    clear(status).append(h('p', null, text), progress);
  };
  const fail = (title, ...body) => { clear(status); clear(alertBox).appendChild(msg('err', title, ...body)); busy(false); };
  const notCharged = 'You have not been charged for this statement.';

  async function onSubmit(e) {
    e.preventDefault();
    clear(alertBox);
    const file = dropped || fileInput.files[0];
    const accountType = form.querySelector(`input[name="${typeName}"]:checked`).value;
    await meReady;
    if (!file) { fail('Choose a statement file', 'Select a PDF or CSV file to continue.'); fileInput.focus(); return; }
    if (access && access.practice && !validClientLabel(clientInput.value)) {
      clientInput.setAttribute('aria-invalid', 'true');
      fail('Enter a client', 'Type the client\'s initials or your own reference for them (up to 60 characters).'); clientInput.focus(); return;
    }
    clientInput.removeAttribute('aria-invalid');
    if (needsStart && !startBox.checked) { fail('Confirm you want to start now', 'Tick the box above the Read statement button to start using StatementSort.'); startBox.focus(); return; }
    if (file.size > MAX_BYTES) { fail('This file is too big', `It is ${(file.size / 1048576).toFixed(1)} MB. The limit is 15 MB.`, notCharged); return; }
    const isPdf = /\.pdf$/i.test(file.name) || file.type === 'application/pdf';
    const isCsv = /\.(csv|txt)$/i.test(file.name) || /csv/.test(file.type);
    if (!isPdf && !isCsv) { fail('We can only read PDF or CSV files', 'Download your statement from your online banking as a PDF or CSV.', notCharged); return; }
    busy(true);
    try {
      if (isPdf) await handlePdf(file, accountType);
      else await handleCsv(file, accountType);
    } catch (err) {
      if (err instanceof ApiError) return apiFail(err);
      console.error(err);
      fail('Something went wrong reading this file', 'Please try again. If it keeps happening, email ' + SUPPORT_EMAIL + '.', notCharged);
    }
  }

  function apiFail(err) {
    if (err.status === 401) return;
    const d = err.data || {};
    if (err.code === 'no_credits') return fail("You've used your statement credit", notCharged, buyMoreBlock('Buy another statement to process this one.'));
    if (err.code === 'quota_exceeded') return fail('You have used all your statements for this quarter',
      `Your subscription includes ${STATEMENTS_PER_QUARTER} statements a quarter. Your allowance resets at the start of your next quarter.`,
      d.buy_more ? buyMoreBlock('Need this one now? Buy a single statement.') : null);
    if (err.code === 'client_label_required') {
      clientField.hidden = false;
      return fail('Enter a client', err.message || 'Your practice plan needs a client label for each statement.', notCharged);
    }
    if (err.code === 'client_quota_exceeded' || err.code === 'client_limit') return fail('Practice allowance reached', err.message, notCharged);
    if (err.code === 'attempt_limit') return fail('Too many statements tried this quarter', `Please email ${SUPPORT_EMAIL} and we will help.`);
    if (err.code === 'not_launched') return fail("StatementSort hasn't opened yet", "We'll email you as soon as it opens.", notCharged);
    if (err.code === 'start_consent_required' || err.code === 'consent_version_outdated') {
      showConsent(d.consent || (access && access.consent));
      return fail('Confirm you want to start now', 'Tick the box above the Read statement button to start using StatementSort.', notCharged);
    }
    if (err.code === 'rate_limited' || err.status === 429) return fail('Too many requests', 'Please wait a few minutes and try again.', notCharged);
    if (err.status === 413) return fail('This statement is too large to categorise', (err.code === 'too_many_lines' || err.code === 'too_many_pages') && err.message ? err.message : `Try a shorter date range (up to ${MAX_PAGES} pages).`, notCharged);
    if (err.status === 402 || err.status === 403) return fail('No active subscription or statement credit',
      'This account does not have an active StatementSort subscription or statement credit.', notCharged,
      buyMoreBlock('Need one statement sorted now?'), h('p', null, h('a', { href: '/' }, 'See all plans')));
    if (err.code === 'network') return fail('Could not reach StatementSort', err.message, notCharged);
    return fail('Categorising failed', 'Please try again in a minute.', notCharged);
  }

  async function handlePdf(file, accountType) {
    setStatus('Opening your PDF…', 0);
    const data = new Uint8Array(await file.arrayBuffer());
    const pdfjs = await loadPdfJs();
    let ex;
    try {
      ex = await extractPdfItems(pdfjs, data, {
        password: pwField.hidden ? undefined : pwInput.value,
        onProgress: (p, n) => setStatus(`Reading page ${p} of ${n}…`, Math.round((p / n) * 40)),
      });
    } catch (err) {
      if (err instanceof PdfError) {
        if (err.code === 'needs_password' || err.code === 'bad_password') {
          pwField.hidden = false; busy(false); clear(status);
          clear(alertBox).appendChild(msg('warn', err.code === 'bad_password' ? 'That password did not work' : 'This PDF has a password',
            'Enter the password your bank gave you, then choose Read statement again.'));
          pwInput.focus();
          return;
        }
        if (err.code === 'too_many_pages') return fail('This statement is too long', `It has ${err.pageCount} pages. StatementSort reads up to ${MAX_PAGES} pages. Download a shorter date range from your online banking.`, notCharged);
        return fail('We could not open this PDF', 'The file may be damaged. Try downloading it again from your online banking.', notCharged);
      }
      throw err;
    }
    if (access && access.limits && ex.pageCount > access.limits.maxPages) {
      return fail('This statement is too long for a single statement', `It has ${ex.pageCount} pages. A single statement can be up to ${access.limits.maxPages} pages. Download a shorter date range from your online banking.`, notCharged);
    }
    if (looksScanned(ex)) {
      return fail("We can't read this PDF",
        "It looks like a scanned image or photo, so there's no text in it for us to read. StatementSort only reads statements downloaded from online banking.",
        'Download the statement as a PDF or CSV from your bank\'s website or app and try again.', notCharged);
    }
    setStatus('Finding transactions…', 45);
    const lines = buildLines(ex.items);
    const parsed = parseStatement(lines);
    let st = {
      sourceName: file.name, source: 'pdf', pages: ex.pageCount, accountType, period: parsed.period,
      transactions: parsed.transactions, opening: parsed.opening, closing: parsed.closing,
      bankHint: parsed.bankHint, warnings: parsed.warnings.slice(), emptyPages: ex.emptyPages,
    };
    if (!st.transactions.length) {
      // Our layout reader found no table. Nothing is sent unless the user sees exactly what would
      // be sent (header removed, identifiers masked) and chooses to send it.
      const prepared = prepareRawLines(lines);
      prepared.lines = prepared.lines.slice(0, 3000).map((l) => l.slice(0, 500));
      if (!prepared.lines.length) {
        return fail("We couldn't find any transactions in this PDF",
          'We could read the text but could not find a table of transactions in it. Try a CSV download from your bank instead.', notCharged);
      }
      clear(status); busy(false);
      const view = rawPreviewView(prepared, { fileName: file.name, bankHint: parsed.bankHint, pages: ex.pageCount, accountType }, async () => {
        clear(main).appendChild(uploadShell);
        busy(true);
        try {
          await confirmStart();
          setStatus('Reading the lines you approved…', 'busy');
          const res = await api.categorise({
            lines: prepared.lines, format: 'raw',
            bank_hint: parsed.bankHint, account_type: accountType, page_count: ex.pageCount,
            ...clientPart(),
          });
          if (res && res.usage) st.usage = res.usage;
          st.transactions = fromApiTransactions(res && res.transactions, accountType);
          if (res && res.opening_balance !== undefined && res.opening_balance !== null) st.opening = parsePence(String(res.opening_balance));
          if (res && res.closing_balance !== undefined && res.closing_balance !== null) st.closing = parsePence(String(res.closing_balance));
          st.rawMode = true;
          if (!st.transactions.length) {
            return fail("We couldn't find any transactions in this PDF",
              'We could read the text but could not find a table of transactions in it. Try a CSV download from your bank instead.', notCharged);
          }
          await finish(st);
        } catch (err) {
          if (err instanceof ApiError) apiFail(err);
          else { console.error(err); fail('Something went wrong', 'Please try again.', notCharged); }
        }
      }, () => {
        clear(main).appendChild(uploadShell); busy(false); clear(status);
        clear(alertBox).appendChild(msg('info', 'Nothing was sent', 'Download a CSV of the same period from your online banking and choose it here instead.'));
      });
      clear(main).appendChild(view);
      view.querySelector('h1').focus();
      return;
    }
    await finish(st);
  }

  async function handleCsv(file, accountType) {
    setStatus('Reading your CSV…', null);
    const text = await file.text();
    const rows = parseCSV(text);
    if (rows.length < 2) return fail('This CSV looks empty', 'Check you downloaded the right file.', notCharged);
    clear(status); busy(false);
    const view = csvMappingView(rows, file.name, accountType, async (st) => {
      clear(main).appendChild(uploadShell);
      busy(true);
      try { await finish(st); } catch (err) { if (err instanceof ApiError) apiFail(err); else { console.error(err); fail('Something went wrong', 'Please try again.', notCharged); } }
    }, () => { clear(main).appendChild(uploadShell); busy(false); clear(status); });
    clear(main).appendChild(view);
    view.querySelector('h1').focus();
  }

  function clientPart() {
    const v = access && access.practice ? validClientLabel(clientInput.value) : null;
    return v ? { client_label: v } : {};
  }

  async function finish(st) {
    st.check = checkBalance(st);
    markGaps(st);
    if (st.rawMode) {
      st.check.rawMode = true;
    } else {
      await confirmStart();
      setStatus(`Categorising ${st.transactions.length} transactions. This usually takes under a minute…`, 'busy');
      const ok = st.check.status === 'ok';
      if (access && access.limits && st.transactions.length + 2 > access.limits.maxLines) {
        return fail('This statement is too long for a single statement', `It has ${st.transactions.length} transactions. A single statement can have up to ${access.limits.maxLines - 2}. Download a shorter date range from your online banking.`, notCharged);
      }
      const label = clientPart();
      const r = await categoriseAll((payload, o) => api.categorise({ ...payload, ...label }, o), {
        transactions: st.transactions, accountType: st.accountType, bankHint: st.bankHint || null, pages: st.pages || null,
        // balances go only with a statement that passed our check, so the server counts exactly those
        opening: ok ? st.check.opening : null, closing: ok ? st.check.closing : null,
        onProgress: (done, total) => { if (done && done < total) setStatus(`Categorising ${done} of ${total} transactions…`, Math.round((done / total) * 100)); },
      });
      st.warnings.push(...r.warnings);
      st.usage = r.usage;
    }
    st.counted = st.usage ? !!st.usage.counted : st.check.status === 'ok';
    state.statement = st;
    busy(false);
    go('review');
  }

  const uploadShell = page(
    h('h1', null, 'Convert a statement'),
    flashMessage(), entNotice,
    h('div', { class: 'notice' },
      h('strong', null, 'Your file stays on your device.'),
      h('p', null, 'We read it in your browser and send only the date, description and amount of each transaction for categorising, with account, card and sort-code numbers masked. We don\'t store them. If we can\'t read the layout, we show you exactly what would be sent and only send it if you agree.'),
      h('p', { class: 'fine' }, "If we can't read a statement reliably, the balance check flags it and it doesn't count towards your allowance or use your statement credit.")),
    form, alertBox, status,
    h('p', { class: 'fine' }, 'Categories are suggestions, not tax advice. You can change any of them before you download.'));
  return uploadShell;
}

let pdfjsPromise = null;
function loadPdfJs() {
  if (!pdfjsPromise) {
    pdfjsPromise = import('../vendor/pdfjs/pdf.min.mjs').then((m) => {
      m.GlobalWorkerOptions.workerSrc = new URL('../vendor/pdfjs/pdf.worker.min.mjs', import.meta.url).href;
      return m;
    });
  }
  return pdfjsPromise;
}

function fromApiTransactions(list, accountType) {
  if (!Array.isArray(list)) return [];
  return list.map((r) => {
    const a = Math.abs(parsePence(String(r.amount)) || 0);
    const b = r.balance === undefined || r.balance === null ? null : parsePence(String(r.balance));
    const cat = BY_ID[r.category] && categoriesFor(accountType).some((c) => c.id === r.category) ? r.category : 'uncategorised';
    return {
      date: parseDate(String(r.date || '')) || null, description: String(r.description || ''),
      inPence: r.direction === 'in' ? a : 0, outPence: r.direction === 'in' ? 0 : a, balancePence: b,
      category: cat, suggested: cat, confidence: typeof r.confidence === 'number' ? r.confidence : 0,
    };
  });
}

function markGaps(st) {
  for (const t of st.transactions) t.flagged = false;
  for (const g of st.check.gaps) for (let k = g.from; k <= g.to; k++) if (st.transactions[k]) st.transactions[k].flagged = true;
}

// ------------------------------------------------------------------ unknown layout: check before sending

function rawPreviewView(prepared, meta, onSend, onCancel) {
  const sendBtn = h('button', { class: 'btn btn-primary', type: 'button' }, 'Send these lines for categorising');
  sendBtn.addEventListener('click', () => { sendBtn.disabled = true; onSend(); });
  const list = h('ol', { class: 'raw-lines' }, prepared.lines.map((l) => h('li', null, l)));
  return page(
    h('h1', null, 'Check what will be sent'),
    h('p', { class: 'lede' }, `We couldn't read the layout of ${meta.fileName} in your browser. To read it, we would send the lines below to our AI provider (Anthropic) for this one request. Nothing has been sent yet.`),
    h('div', { class: 'notice' },
      h('strong', null, 'What we removed and masked'),
      h('p', null, `We removed ${prepared.removed} ${prepared.removed === 1 ? 'line' : 'lines'}: the header with your name, address and account details, and page footers. In the ${prepared.kept} remaining ${prepared.kept === 1 ? 'line' : 'lines'} we masked sort codes, account and card numbers, IBANs, other long numbers and postcodes (shown as •). Descriptions can still include payee names, as printed by your bank.`),
      h('p', { class: 'fine' }, `Also sent: the number of pages (${meta.pages}), the account type you chose${meta.bankHint ? ` and the bank name we found (${meta.bankHint})` : ''}. We don't store any of it.`)),
    h('h2', null, `The ${prepared.kept} ${prepared.kept === 1 ? 'line' : 'lines'} that would be sent`),
    h('div', { class: 'table-wrap raw-wrap', tabindex: 0, role: 'region', 'aria-label': 'Lines that would be sent' }, list),
    h('div', { class: 'actions' },
      sendBtn,
      h('button', { class: 'btn btn-secondary', type: 'button', on: { click: onCancel } }, "Don't send: I'll use a CSV")),
    h('p', { class: 'fine' }, "If anything above shouldn't be sent, choose Don't send. A CSV download from your bank is read entirely in your browser."));
}

// ------------------------------------------------------------------ CSV column mapping

function csvMappingView(rows, fileName, accountType, onDone, onCancel) {
  let headerIdx = findHeaderRow(rows);
  const headerFound = headerIdx !== -1;
  if (!headerFound) headerIdx = 0;
  const alertBox = h('div', { role: 'alert' });
  const previewBox = h('div');
  const selects = {};
  const fields = h('div', { class: 'mapping' });
  let mapping = guessMapping(rows[headerIdx]);
  const amountMode = () => form.querySelector('input[name=amode]:checked').value;

  const headerSel = h('select', { id: id('hdr') });
  for (let i = 0; i < Math.min(rows.length, 15); i++) headerSel.appendChild(h('option', { value: i, selected: i === headerIdx }, `Row ${i + 1}: ${rows[i].slice(0, 4).join(', ').slice(0, 60)}`));
  headerSel.addEventListener('change', () => { headerIdx = +headerSel.value; mapping = guessMapping(rows[headerIdx]); buildFields(); });

  const dateOrder = h('select', { id: id('dord') },
    h('option', { value: 'dmy' }, 'Day first (31/01/2026)'), h('option', { value: 'mdy' }, 'Month first (01/31/2026)'));

  function colSelect(key, label, optional) {
    const sid = id('col');
    const sel = h('select', { id: sid });
    sel.appendChild(h('option', { value: -1 }, optional ? 'None' : 'Choose a column'));
    rows[headerIdx].forEach((name, i) => sel.appendChild(h('option', { value: i, selected: mapping[key] === i }, name || `Column ${i + 1}`)));
    selects[key] = sel;
    sel.addEventListener('change', updatePreview);
    return h('div', { class: 'field', dataset: { key } }, h('label', { for: sid }, label, optional ? h('span', { class: 'hint' }, 'Optional') : null), sel);
  }

  const modeBox = h('fieldset', null, h('legend', null, 'How does this file show money in and out?'),
    h('div', { class: 'choices' },
      ...[['signed', 'One amount column: money out has a minus sign'], ['positive-out', 'One amount column: money out is positive, money in has a minus sign'], ['split', 'Separate money in and money out columns']]
        .map(([v, t]) => h('label', { class: 'choice' }, h('input', { type: 'radio', name: 'amode', value: v }), h('span', null, t)))));
  modeBox.addEventListener('change', buildFields);

  function buildFields() {
    clear(fields);
    for (const k of Object.keys(selects)) delete selects[k];
    const m = amountMode();
    fields.append(colSelect('date', 'Date'), colSelect('description', 'Description'), colSelect('extra', 'Extra detail (added to description)', true));
    if (m === 'split') fields.append(colSelect('in', 'Money in'), colSelect('out', 'Money out'));
    else fields.append(colSelect('amount', 'Amount'));
    fields.append(colSelect('balance', 'Balance', true));
    const dv = rows.slice(headerIdx + 1, headerIdx + 60).map((r) => r[mapping.date] || '');
    dateOrder.value = guessDateOrder(dv);
    updatePreview();
  }

  function currentMapping() {
    const m = { date: -1, description: -1, extra: -1, amount: -1, in: -1, out: -1, balance: -1 };
    for (const [k, s] of Object.entries(selects)) m[k] = +s.value;
    return m;
  }

  function updatePreview() {
    const m = currentMapping();
    const cols = rows[headerIdx];
    const sample = rows.slice(headerIdx + 1, headerIdx + 6);
    const used = Object.entries(m).filter(([, v]) => v >= 0);
    const names = { date: 'Date', description: 'Description', extra: 'Extra', amount: 'Amount', in: 'Money in', out: 'Money out', balance: 'Balance' };
    clear(previewBox).appendChild(h('div', { class: 'table-wrap', tabindex: 0, role: 'region', 'aria-label': 'Preview of your file' }, h('table', { class: 'preview' },
      h('caption', null, 'First rows of your file, with the columns you chose'),
      h('thead', null, h('tr', null, used.map(([k, v]) => h('th', { scope: 'col' }, `${names[k]} (${cols[v] || 'column ' + (v + 1)})`)))),
      h('tbody', null, sample.map((r) => h('tr', null, used.map(([, v]) => h('td', null, r[v] ?? ''))))))));
  }

  const form = h('form', { novalidate: true, on: { submit: onSubmit } },
    headerFound ? null : h('div', { class: 'field' }, h('label', { for: headerSel.id }, 'Which row has the column names?'), headerSel),
    modeBox, fields,
    h('div', { class: 'field' }, h('label', { for: dateOrder.id }, 'Date format'), dateOrder),
    previewBox, alertBox,
    h('div', { class: 'actions' },
      h('button', { class: 'btn btn-primary', type: 'submit' }, 'Continue'),
      h('button', { class: 'btn btn-secondary', type: 'button', on: { click: onCancel } }, 'Choose a different file')));

  const initialMode = mapping.amount >= 0 ? 'signed' : (mapping.in >= 0 || mapping.out >= 0) ? 'split' : 'signed';
  form.querySelector(`input[name=amode][value="${initialMode}"]`).checked = true;
  buildFields();

  function onSubmit(e) {
    e.preventDefault();
    const m = currentMapping();
    const mode = amountMode();
    const missing = [];
    if (m.date < 0) missing.push('Date');
    if (m.description < 0) missing.push('Description');
    if (mode === 'split' && m.in < 0 && m.out < 0) missing.push('Money in or Money out');
    if (mode !== 'split' && m.amount < 0) missing.push('Amount');
    if (missing.length) { clear(alertBox).appendChild(msg('err', 'Choose the missing columns', missing.join(', '))); return; }
    if (mode === 'split') m.amount = -1;
    const res = csvToStatement(rows, headerIdx, m, { dateOrder: dateOrder.value, amountSign: mode === 'positive-out' ? 'positive-out' : 'negative-out' });
    if (!res.transactions.length) {
      clear(alertBox).appendChild(msg('err', 'No transactions found with these columns', 'Check the date and amount columns, and the date format.'));
      return;
    }
    onDone({
      sourceName: fileName, source: 'csv', pages: null, accountType, period: res.transactions.length
        ? { start: res.transactions[0].date, end: res.transactions[res.transactions.length - 1].date } : null,
      transactions: res.transactions, opening: null, closing: null, bankHint: null,
      warnings: res.skipped.length ? [`skipped_rows:${res.skipped.map((s) => s.row).join(',')}`] : [],
      skipped: res.skipped,
    });
  }

  return page(
    h('h1', null, 'Check the columns'),
    h('p', { class: 'lede' }, `We matched the columns in ${fileName}. Check them, then continue.`),
    h('div', { class: 'notice' }, h('strong', null, 'Your file stays on your device.'), h('p', null, 'Only the date, description and amount of each transaction are sent for categorising, with account, card and sort-code numbers masked. We don\'t store them.')),
    form);
}

// ------------------------------------------------------------------ review

function merchantKey(desc) {
  return String(desc).toUpperCase()
    .replace(/^(CARD PAYMENT TO|DIRECT DEBIT TO|BILL PAYMENT TO|FASTER PAYMENT FROM|BANK GIRO CREDIT|VIS|DD|BP|SO|FPI|FPO|CR|POS|CONTACTLESS)\s+/g, '')
    .split(/\s+/).filter((w) => w && !/\d/.test(w) && !['ON', 'REF', 'BCC', 'CLP'].includes(w)).slice(0, 3).join(' ');
}

function countedText(u) {
  if (!u.counted) return u.kind === 'credit' ? 'Your statement credit was not used.' : "This statement didn't count towards your allowance.";
  if (u.kind === 'credit') return `This statement used a statement credit (${u.credits_remaining === 1 ? '1 credit' : (u.credits_remaining || 0) + ' credits'} left).`;
  if (u.kind === 'practice') return `This statement counts towards your practice allowance${u.client_label ? ' for client ' + u.client_label : ''}: ${u.used} of ${u.limit} used this quarter.`;
  return `This statement counts towards your allowance: ${u.used} of ${u.limit || STATEMENTS_PER_QUARTER} used this quarter.`;
}
function notCountedText(u) {
  if (u && u.kind === 'credit') return "This statement doesn't use your statement credit.";
  if (u && u.kind === 'practice') return "This statement doesn't count towards your practice allowance.";
  return "This statement doesn't count towards your " + STATEMENTS_PER_QUARTER + ' statements.';
}

function reviewView() {
  const st = state.statement;
  if (!st) {
    return page(h('h1', null, 'No statement open'),
      h('p', null, 'Statements are only kept in this browser tab while you work on them. If you reloaded the page, choose the file again.'),
      h('p', null, h('a', { class: 'btn btn-primary', href: '#/upload' }, 'Convert a statement')));
  }
  const tx = st.transactions;
  const allowed = categoriesFor(st.accountType);
  const bannerBox = h('div', { id: 'balance-check', role: 'status', 'aria-live': 'polite' });
  const countBox = h('p', { class: 'count', role: 'status', 'aria-live': 'polite' });
  const similarBox = h('div', { class: 'similar', role: 'status', 'aria-live': 'polite' });
  const totalsBox = h('div');

  // ---- select template (cloned per row: fast for long statements)
  const tmpl = h('select');
  for (const g of Object.keys(GROUPS)) {
    const opts = allowed.filter((c) => c.group === g);
    if (!opts.length) continue;
    tmpl.appendChild(h('optgroup', { label: GROUPS[g] }, opts.map((c) => h('option', { value: c.id }, c.label))));
  }

  // ---- balance check banner
  function renderBanner() {
    const c = st.check;
    const sum = (o, i, out, close) => `Opening balance ${formatPence(o)} + money in ${formatPence(i)} − money out ${formatPence(out)} = ${formatPence(o + i - out)}` + (close !== undefined ? `, and the closing balance is ${formatPence(close)}.` : '.');
    let box;
    if (c.status === 'ok') {
      box = msg('ok', 'Balance check passed',
        sum(c.opening, c.totalIn, c.totalOut) + ' That matches the closing balance to the penny.',
        c.balancesChecked > 1 ? `We also checked the running balance at ${c.balancesChecked} points on the statement.` : null,
        st.usage && typeof st.usage.used === 'number' ? countedText(st.usage) : null,
        st.usage && st.usage.kind === 'credit' && st.usage.credits_remaining === 0 ? buyMoreBlock('Have another statement? Buy another single statement.') : null);
    } else if (c.status === 'mismatch') {
      const items = c.gaps.slice(0, 6).map((g) => {
        const a = tx[g.from], b = tx[g.to];
        const where = g.end ? `after row ${g.to + 1} (${formatDateUK(b.date)}), before the closing balance` : g.from === g.to ? `at row ${g.from + 1} (${formatDateUK(a.date)})` : `between rows ${g.from + 1} and ${g.to + 1} (${formatDateUK(a.date)} to ${formatDateUK(b.date)})`;
        return h('li', null, `${formatPence(Math.abs(g.difference))} unaccounted for ${where}.`,
          g.swapped !== null ? ` Row ${g.swapped + 1} may be in the wrong column (money in instead of money out, or the other way round).` : ' A transaction here is probably missing or misread.');
      });
      box = msg('warn', "Balance check didn't match",
        sum(c.opening, c.totalIn, c.totalOut, c.closing) + ` Difference: ${formatPence(Math.abs(c.difference ?? 0))}.`,
        items.length ? h('ul', null, items) : null,
        items.length ? h('p', null, h('button', { class: 'btn-link', type: 'button', on: { click: () => { flagOnly.checked = true; applyFilters(); flagOnly.focus(); } } }, 'Show only these rows')) : null,
        h('p', null, h('strong', null, notCountedText(st.usage)),
          ' You can still review and download it, but compare it with your statement first.'));
      if (st.usage && st.usage.counted) box.appendChild(h('p', { class: 'fine' }, 'It was counted when it was first read, before you changed the balances. Email ' + SUPPORT_EMAIL + ' if that is wrong.'));
    } else {
      box = msg('warn', "We couldn't check the balance",
        st.source === 'csv' ? 'Your CSV has no balance column we could use.' : "We couldn't find an opening and closing balance on the statement.",
        'Enter them below to run the check yourself.',
        h('p', null, h('strong', null, notCountedText(st.usage))));
    }
    if (c.openingDerived || c.closingDerived) box.appendChild(h('p', { class: 'fine' }, 'The ' + [c.openingDerived ? 'opening' : null, c.closingDerived ? 'closing' : null].filter(Boolean).join(' and ') + ' balance was worked out from the running balance on the first or last row.'));
    if (st.rawMode) box.appendChild(h('p', { class: 'fine' }, 'This layout was read by our fallback reader, so check every row carefully.'));
    clear(bannerBox).appendChild(box);
    flagWrap.hidden = !c.gaps.length;
    if (!c.gaps.length) flagOnly.checked = false;
  }

  // ---- manual opening/closing
  const openId = id('open'), closeId = id('close');
  const openIn = h('input', { type: 'text', inputmode: 'decimal', id: openId, value: st.check.opening !== null ? (st.check.opening / 100).toFixed(2) : '' });
  const closeIn = h('input', { type: 'text', inputmode: 'decimal', id: closeId, value: st.check.closing !== null ? (st.check.closing / 100).toFixed(2) : '' });
  const editErr = h('div', { role: 'alert' });
  const edit = h('details', { class: 'edit', open: st.check.status === 'unverifiable' },
    h('summary', null, 'Change the opening or closing balance'),
    h('form', { class: 'inline-fields', novalidate: true, on: { submit: (e) => {
      e.preventDefault();
      const o = parsePence(openIn.value), c = parsePence(closeIn.value);
      if (o === null || c === null) { clear(editErr).appendChild(msg('err', null, 'Enter both balances as amounts, like 1234.56 or -45.10 if overdrawn.')); return; }
      clear(editErr);
      st.opening = o; st.closing = c;
      st.check = checkBalance(st); markGaps(st);
      renderBanner(); refreshRows();
    } } },
      h('div', null, h('label', { for: openId }, 'Opening balance (£)'), openIn),
      h('div', null, h('label', { for: closeId }, 'Closing balance (£)'), closeIn),
      h('button', { class: 'btn btn-secondary', type: 'submit' }, 'Check again')),
    editErr);

  // ---- filters
  const qId = id('q'), catId = id('fc'), dirId = id('fd'), lowId = id('fl'), flagId = id('ff');
  const q = h('input', { type: 'search', id: qId });
  const catF = h('select', { id: catId }, h('option', { value: '' }, 'All categories'));
  for (const c of allowed) catF.appendChild(h('option', { value: c.id }, c.label));
  const dirF = h('select', { id: dirId }, h('option', { value: '' }, 'In and out'), h('option', { value: 'in' }, 'Money in'), h('option', { value: 'out' }, 'Money out'));
  const lowOnly = h('input', { type: 'checkbox', id: lowId });
  const flagOnly = h('input', { type: 'checkbox', id: flagId });
  const flagWrap = h('div', { class: 'f check', hidden: !st.check.gaps.length }, flagOnly, h('label', { for: flagId }, 'Near balance gaps'));
  for (const el of [q, catF, dirF, lowOnly, flagOnly]) el.addEventListener(el === q ? 'input' : 'change', applyFilters);
  const toolbar = h('div', { class: 'toolbar', role: 'search', 'aria-label': 'Filter transactions' },
    h('div', { class: 'f' }, h('label', { for: qId }, 'Search descriptions'), q),
    h('div', { class: 'f' }, h('label', { for: catId }, 'Category'), catF),
    h('div', { class: 'f' }, h('label', { for: dirId }, 'Direction'), dirF),
    h('div', { class: 'f check' }, lowOnly, h('label', { for: lowId }, 'Needs checking')),
    flagWrap);

  // ---- table
  const tbody = h('tbody');
  const rowEls = [];
  tx.forEach((t, i) => {
    const sel = tmpl.cloneNode(true);
    sel.value = t.category;
    sel.setAttribute('aria-label', `Category for row ${i + 1}, ${t.description.slice(0, 60)}`);
    const badges = h('div');
    sel.addEventListener('change', () => onCategoryChange(i, sel.value));
    const tr = h('tr', null,
      h('td', { class: 'rownum', 'data-label': 'Row' }, String(i + 1)),
      h('td', { class: 'date', 'data-label': 'Date' }, formatDateUK(t.date)),
      h('td', { class: 'desc' }, t.description),
      h('td', { class: 'num', 'data-label': 'Money in' }, t.inPence ? formatPence(t.inPence) : ''),
      h('td', { class: 'num', 'data-label': 'Money out' }, t.outPence ? formatPence(t.outPence) : ''),
      h('td', { class: 'num bal', 'data-label': 'Balance' }, t.balancePence !== null && t.balancePence !== undefined ? formatPence(t.balancePence) : ''),
      h('td', { class: 'cat', 'data-label': 'Category' }, sel, badges));
    rowEls.push({ tr, sel, badges });
    tbody.appendChild(tr);
  });
  const table = h('table', { class: 'tx' },
    h('caption', { class: 'sr-only' }, 'Transactions with suggested categories'),
    h('thead', null, h('tr', null,
      h('th', { scope: 'col' }, h('span', { class: 'sr-only' }, 'Row'), '#'),
      h('th', { scope: 'col' }, 'Date'), h('th', { scope: 'col' }, 'Description'),
      h('th', { scope: 'col', class: 'num' }, 'Money in'), h('th', { scope: 'col', class: 'num' }, 'Money out'),
      h('th', { scope: 'col', class: 'num' }, 'Balance'), h('th', { scope: 'col' }, 'Suggested category'))),
    tbody);

  function needsCheck(t) { return !t.reviewed && (t.confidence < LOW_CONFIDENCE || t.category === 'uncategorised'); }

  function refreshRow(i) {
    const t = tx[i], r = rowEls[i];
    r.tr.classList.toggle('low', needsCheck(t));
    r.tr.classList.toggle('flag', !!t.flagged);
    const b = [];
    if (needsCheck(t)) b.push(h('span', { class: 'badge low' }, 'Check', h('span', { class: 'sr-only' }, ': low-confidence suggestion')));
    if (t.flagged) b.push(h('span', { class: 'badge gap' }, 'Balance gap', h('span', { class: 'sr-only' }, ': near a balance check difference')));
    if (t.category !== t.suggested) b.push(h('span', { class: 'badge changed' }, 'Changed'));
    clear(r.badges).append(...b);
  }
  function refreshRows() { tx.forEach((_, i) => refreshRow(i)); applyFilters(); renderTotals(); }

  function applyFilters() {
    const text = q.value.trim().toLowerCase();
    let shown = 0;
    tx.forEach((t, i) => {
      const ok = (!text || t.description.toLowerCase().includes(text))
        && (!catF.value || t.category === catF.value)
        && (!dirF.value || (dirF.value === 'in' ? t.inPence > 0 : t.outPence > 0))
        && (!lowOnly.checked || needsCheck(t))
        && (!flagOnly.checked || t.flagged);
      rowEls[i].tr.hidden = !ok;
      if (ok) shown++;
    });
    countBox.textContent = shown === tx.length ? `Showing all ${tx.length} transactions. ${tx.filter(needsCheck).length} need checking.` : `Showing ${shown} of ${tx.length} transactions.`;
  }

  function onCategoryChange(i, value) {
    const t = tx[i];
    t.category = value; t.reviewed = true;
    refreshRow(i); renderTotals();
    const key = merchantKey(t.description);
    const similar = key.length >= 3 ? tx.map((x, k) => k).filter((k) => k !== i && !tx[k].reviewed && tx[k].category !== value
      && merchantKey(tx[k].description) === key && (tx[k].inPence > 0) === (t.inPence > 0)) : [];
    clear(similarBox);
    if (similar.length) {
      similarBox.append(
        h('span', null, `${similar.length} other ${similar.length === 1 ? 'row looks' : 'rows look'} like “${key}”. `),
        h('button', { class: 'btn btn-secondary', type: 'button', on: { click: () => {
          for (const k of similar) { tx[k].category = value; tx[k].reviewed = true; rowEls[k].sel.value = value; refreshRow(k); }
          clear(similarBox).append(`Changed ${similar.length} more ${similar.length === 1 ? 'row' : 'rows'} to “${labelFor(value)}”.`);
          renderTotals(); applyFilters();
        } } }, `Use “${labelFor(value)}” for ${similar.length === 1 ? 'it' : 'them'} too`));
    }
  }

  function renderTotals() {
    const totals = categoryTotals(tx);
    clear(totalsBox).appendChild(h('div', { class: 'table-wrap', tabindex: 0, role: 'region', 'aria-label': 'Totals by category' }, h('table', { class: 'totals' },
      h('caption', null, 'Totals by category'),
      h('thead', null, h('tr', null, h('th', { scope: 'col' }, 'Category'), h('th', { scope: 'col' }, 'Form and box'),
        h('th', { scope: 'col', class: 'num' }, 'Money in'), h('th', { scope: 'col', class: 'num' }, 'Money out'), h('th', { scope: 'col', class: 'num' }, 'Rows'))),
      h('tbody', null, totals.map((e) => h('tr', null, h('td', null, labelFor(e.id)), h('td', null, BY_ID[e.id].form),
        h('td', { class: 'num' }, e.inPence ? formatPence(e.inPence) : ''), h('td', { class: 'num' }, e.outPence ? formatPence(e.outPence) : ''), h('td', { class: 'num' }, String(e.count))))),
      h('tfoot', null, h('tr', null, h('td', null, 'Total'), h('td'), h('td', { class: 'num' }, formatPence(st.check.totalIn)), h('td', { class: 'num' }, formatPence(st.check.totalOut)), h('td', { class: 'num' }, String(tx.length)))))));
  }

  // ---- downloads
  const dlStatus = h('div', { role: 'status', 'aria-live': 'polite' });
  async function dlXlsx(e) {
    const btn = e.currentTarget; btn.disabled = true;
    try {
      const XLSX = await import('../vendor/xlsx/xlsx.mjs');
      const bytes = workbookBytes(XLSX, st);
      downloadBlob(new Blob([bytes], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }), downloadName(st.sourceName, 'xlsx'));
      dlStatus.textContent = 'Excel file downloaded.';
    } catch (err) { console.error(err); dlStatus.textContent = 'Sorry, the Excel file could not be made. Try the CSV download.'; }
    finally { btn.disabled = false; }
  }
  function dlCsv() {
    downloadBlob(new Blob([buildCsv(st)], { type: 'text/csv;charset=utf-8' }), downloadName(st.sourceName, 'csv'));
    dlStatus.textContent = 'CSV file downloaded.';
  }

  const skippedNote = st.skipped && st.skipped.length
    ? msg('warn', `${st.skipped.length} ${st.skipped.length === 1 ? 'row was' : 'rows were'} skipped`, `We couldn't read the date or amount on CSV ${st.skipped.length === 1 ? 'row' : 'rows'} ${st.skipped.slice(0, 12).map((s) => s.row).join(', ')}${st.skipped.length > 12 ? '…' : ''}. Check them in your file.`) : null;
  const emptyNote = st.emptyPages && st.emptyPages.length
    ? msg('warn', 'Some pages had no text', `Page ${st.emptyPages.join(', ')} had no readable text (it may be a scanned image). Transactions on it are missing.`) : null;

  const typeLabel = { 'self-employment': 'Self-employment (SA103)', property: 'UK property (SA105)', both: 'Self-employment and UK property' }[st.accountType];
  const view = widePage(
    h('h1', null, 'Check your transactions'),
    h('ul', { class: 'meta' },
      h('li', null, h('b', null, 'File: '), st.sourceName),
      st.period ? h('li', null, h('b', null, 'Period: '), `${formatDateUK(st.period.start)} to ${formatDateUK(st.period.end)}`) : null,
      h('li', null, h('b', null, 'Transactions: '), String(tx.length)),
      h('li', null, h('b', null, 'Categories: '), typeLabel)),
    bannerBox, edit, skippedNote, emptyNote,
    h('h2', null, 'Transactions'),
    h('p', { class: 'fine' }, 'Each category is a suggestion. Rows marked “Check” are ones we are less sure about. Change any category before you download.'),
    toolbar, countBox, similarBox,
    h('div', { class: 'table-wrap' }, table),
    h('h2', { id: 'download' }, 'Download'),
    totalsBox,
    h('div', { class: 'actions' },
      h('button', { class: 'btn btn-primary', type: 'button', on: { click: dlXlsx } }, 'Download Excel (.xlsx)'),
      h('button', { class: 'btn btn-secondary', type: 'button', on: { click: dlCsv } }, 'Download CSV')),
    dlStatus,
    h('div', { class: 'notice' }, h('strong', null, 'Not tax advice. Not affiliated with HMRC.'),
      h('p', null, DISCLAIMER[0] + ' ' + DISCLAIMER[2])),
    h('p', null, h('button', { class: 'btn btn-secondary', type: 'button', on: { click: () => {
      if (!confirm('Close this statement? Anything you have not downloaded will be lost.')) return;
      state.statement = null; go('upload');
    } } }, 'Convert another statement')));

  renderBanner();
  refreshRows();
  return view;
}

window.addEventListener('beforeunload', (e) => { if (state.statement) { e.preventDefault(); e.returnValue = ''; } });

// ------------------------------------------------------------------ account

function planName(ent) {
  if (ent.plan === 'ss_founding_annual') return 'StatementSort founding annual (4 quarters)';
  if (ent.plan === 'ss_practice') return 'StatementSort founding practice (up to 10 clients)';
  return 'StatementSort';
}

function accountView() {
  const body = h('div', { 'aria-busy': 'true' }, h('p', null, 'Loading your account…'));
  const view = page(h('h1', null, 'Your account'), flashMessage(), body);
  (async () => {
    let me = null, usage = null, loadErr = null;
    try {
      const [m, u] = await Promise.allSettled([api.me(), api.usage()]);
      if (m.status === 'rejected') throw m.reason;
      me = m.value; usage = u.status === 'fulfilled' ? u.value : null;
    } catch (err) { if (err.status === 401) return; loadErr = err; }
    body.removeAttribute('aria-busy');
    clear(body);
    if (loadErr) body.appendChild(msg('err', 'We could not load your account', loadErr.code === 'network' ? loadErr.message : 'Please try again later.'));
    const email = (me && me.email) || getEmail() || '';
    const ents = me && Array.isArray(me.entitlements) ? me.entitlements.filter((e) => e.product === 'ss') : [];
    const ent = ents.find((e) => e.kind !== 'credit' && e.status === 'active') || ents.find((e) => e.kind !== 'credit') || null;
    const creditEnts = ents.filter((e) => e.kind === 'credit' && e.status === 'active');
    const creditLeft = usage && usage.credits && typeof usage.credits.remaining === 'number' ? usage.credits.remaining : null;
    const creditBlock = creditEnts.length
      ? [h('h3', null, 'Single statements'),
        h('p', { 'data-credits': '1' }, creditLeft === null ? `${creditEnts.length} single-statement purchase${creditEnts.length === 1 ? '' : 's'}.` : (creditLeft === 1 ? '1 statement credit left' : `${creditLeft} statement credits left`) + `, use by ${formatDateUK(String(creditEnts.map((e) => e.ends).sort().pop()).slice(0, 10))}.`),
        buyMoreBlock(null)]
      : [buyMoreBlock('Need one statement sorted now? Buy a single statement.')];
    const practiceBlock = usage && usage.practice
      ? [h('p', null, usageLine(usage)),
        usage.practice.clients.length
          ? h('ul', { class: 'clients' }, usage.practice.clients.map((c) => h('li', null, `${c.label}: ${c.used} of ${usage.practice.per_client}`)))
          : h('p', { class: 'fine' }, 'No client statements yet this quarter.')]
      : null;
    const usageBlock = practiceBlock ? practiceBlock : usage && typeof usage.used === 'number' && usage.kind !== 'credit'
      ? [h('p', null, h('b', null, `${usage.used} of ${usage.limit || STATEMENTS_PER_QUARTER}`), ' statements used this quarter',
          usage.period_end ? ` (resets after ${formatDateUK(usage.period_end)})` : '', '.'),
        (() => { const m = h('div', { class: 'meter', role: 'img', 'aria-label': `${usage.used} of ${usage.limit || STATEMENTS_PER_QUARTER} statements used` }, h('span')); m.firstChild.style.width = Math.min(100, (usage.used / (usage.limit || STATEMENTS_PER_QUARTER)) * 100) + '%'; return m; })(),
        h('p', { class: 'fine' }, "Statements that fail the balance check, or that we can't read, don't count.")]
      : usage && usage.kind === 'credit' ? [] : [h('p', null, 'Usage for this quarter is not available right now.')];

    body.append(
      h('section', { class: 'card', 'aria-labelledby': 'acc-sub' },
        h('h2', { id: 'acc-sub' }, 'Subscription'),
        h('dl', { class: 'facts' },
          h('dt', null, 'Email'), h('dd', null, email),
          h('dt', null, 'Plan'), h('dd', null, ent ? `${planName(ent)}${ent.launched === false ? ' (starts when StatementSort opens)' : ent.ends ? ', paid until ' + formatDateUK(String(ent.ends).slice(0, 10)) : ''}` : creditEnts.length ? 'Single statements' : 'No active StatementSort subscription found')),
        ...usageBlock, ...creditBlock),
      h('section', { class: 'card', 'aria-labelledby': 'acc-data' },
        h('h2', { id: 'acc-data' }, 'Your data'),
        h('p', null, "We keep your email address, subscription and a count of statements used (date and number of pages, and on the practice plan the client label you typed). We don't keep your statements or transactions."),
        h('div', { class: 'actions' }, h('button', { class: 'btn btn-secondary', type: 'button', on: { click: exportData } }, 'Download my data (JSON)')),
        h('div', { role: 'status', 'aria-live': 'polite', id: 'export-status' })),
      h('section', { class: 'card', 'aria-labelledby': 'acc-del' },
        h('h2', { id: 'acc-del' }, 'Delete account'),
        h('p', null, 'This permanently deletes your account and sign-in details. It cannot be undone.'),
        h('div', { class: 'actions' }, h('button', { class: 'btn btn-danger', type: 'button', on: { click: () => dialog.showModal() } }, 'Delete my account'))),
      h('div', { class: 'actions' }, h('button', { class: 'btn btn-secondary', type: 'button', on: { click: signOut } }, 'Sign out')),
      h('p', null, h('a', { href: PRIVACY_URL }, 'Privacy notice'), ' · ', h('a', { href: TERMS_URL }, 'Terms'), ' · ', h('a', { href: 'mailto:' + SUPPORT_EMAIL }, SUPPORT_EMAIL)));
  })();

  async function exportData() {
    const out = document.getElementById('export-status');
    try {
      const data = await api.exportData();
      downloadBlob(new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' }), 'statementsort-my-data.json');
      out.textContent = 'Your data has been downloaded.';
    } catch (err) { if (err.status !== 401) out.textContent = 'Sorry, we could not export your data. Please try again.'; }
  }

  async function signOut() {
    try { await api.logout(); } catch { /* signed out locally anyway */ }
    state.statement = null;
    state.flash = { kind: 'ok', title: 'You have signed out', text: '' };
    go('signin');
  }

  const confirmId = id('confirm');
  const confirmBox = h('input', { type: 'checkbox', id: confirmId });
  const delErr = h('div', { role: 'alert' });
  const delBtn = h('button', { class: 'btn btn-danger solid', type: 'button', on: { click: async () => {
    if (!confirmBox.checked) { clear(delErr).appendChild(msg('err', null, 'Tick the box to confirm.')); confirmBox.focus(); return; }
    delBtn.disabled = true;
    try {
      await api.deleteAccount();
      dialog.close(); state.statement = null;
      state.flash = { kind: 'ok', title: 'Your account has been deleted', text: 'We have deleted your account and sign-in details.' };
      go('signin');
    } catch (err) { delBtn.disabled = false; if (err.status !== 401) clear(delErr).appendChild(msg('err', null, 'Sorry, we could not delete your account. Please try again or email ' + SUPPORT_EMAIL + '.')); }
  } } }, 'Delete my account');
  const dialog = h('dialog', { 'aria-labelledby': 'del-title' },
    h('h2', { id: 'del-title' }, 'Delete your account?'),
    h('p', null, 'Your account, sign-in details and usage history will be deleted straight away. If you still have time left on your subscription, it ends now. To ask about a refund, email ', h('a', { href: 'mailto:' + SUPPORT_EMAIL }, SUPPORT_EMAIL), ' before deleting.'),
    h('p', { class: 'fine' }, 'We keep payment records (including your email address) for 6 years from the order date, because the law requires it.'),
    h('div', { class: 'consent' }, h('label', { for: confirmId }, confirmBox, ' I understand this cannot be undone')),
    delErr,
    h('div', { class: 'actions' }, delBtn, h('button', { class: 'btn btn-secondary', type: 'button', on: { click: () => dialog.close() } }, 'Cancel')));
  view.appendChild(dialog);
  return view;
}

// ------------------------------------------------------------------ start

if (isDemo()) document.getElementById('demo-banner').hidden = false;
window.addEventListener('hashchange', render);
render();
