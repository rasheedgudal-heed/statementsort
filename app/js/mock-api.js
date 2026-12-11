// Demo-mode API: same request/response shapes as the real Worker, answered in the browser.
// Categorises with simple keyword rules. Nothing leaves the browser in demo mode.
import { categoriesFor, BY_ID } from './categories.js';
import { STATEMENTS_PER_QUARTER } from './config.js';

const RULES = [
  // [regex, category for self-employment, category for property, confidence]
  [/\b(transfer to|tfr to|tfr from|transfer from|own account|savings|isa)\b/i, 'transfer', 'transfer', 0.85],
  [/\bhmrc\b/i, 'personal', 'personal', 0.7],
  [/\b(tesco|sainsbury|asda|morrisons|aldi|lidl|waitrose|co-op|netflix|spotify|deliveroo|just eat)\b/i, 'personal', 'personal', 0.75],
  [/\b(mortgage|homeward)\b/i, null, 'prop_residential_finance_costs', 0.5],
  [/\b(lettings? fees?|letting agent|management fee)\b/i, 'se_professional_fees', 'prop_professional_fees', 0.85],
  [/\b(landlord ins|insurance|hiscox|aviva|direct line|axa)\b/i, 'se_premises', 'prop_rent_rates_insurance', 0.8],
  [/\b(council tax|business rates|ground rent|service charge)\b/i, 'se_premises', 'prop_rent_rates_insurance', 0.8],
  [/\b(gas safe|safety cert|epc|eicr)\b/i, 'se_other', 'prop_professional_fees', 0.6],
  [/\b(plumbing|heating|electrical|roofing|decorat|b&q|wickes|homebase)\b/i, 'se_repairs', 'prop_repairs', 0.7],
  [/\b(screwfix|travis perkins|toolstation|jewson|selco|howdens|timber)\b/i, 'se_cost_of_goods', 'prop_repairs', 0.8],
  [/\b(shell|bp connect|esso|texaco|fuel|petrol|parking|ncp|trainline|national rail|tfl|uber)\b/i, 'se_travel', 'prop_travel', 0.8],
  [/\b(vodafone|o2|ee limited|three|bt group|bt\b|sky|virgin media|royal mail|stationery|ryman|adobe|microsoft|google workspace)\b/i, 'se_office', 'prop_other', 0.8],
  [/\b(google ads|facebook ads|meta ads|vistaprint|yell)\b/i, 'se_advertising', 'prop_other', 0.85],
  [/\b(accountan|patel & co|solicitor|legal)\b/i, 'se_professional_fees', 'prop_professional_fees', 0.8],
  [/\b(account fee|monthly fee|overdraft|interest charge|charges?)\b/i, 'se_financial_charges', 'prop_other', 0.75],
  [/\b(amazon|amzn|ebay)\b/i, 'se_other', 'prop_other', 0.45],
];
const INCOME_RULES = [
  [/\b(rent|lettings)\b/i, 'income_rental', 0.85],
  [/\b(inv-?\d+|invoice|giro credit|bacs|faster payment from|fpi|ref inv)\b/i, 'income_turnover', 0.75],
  [/\b(refund|deposit return)\b/i, 'transfer', 0.4],
];

function categoriseOne(desc, isIn, accountType) {
  const allowed = new Set(categoriesFor(accountType).map((c) => c.id));
  const prefProp = accountType === 'property';
  if (isIn) {
    if (/\b(transfer from|tfr from)\b/i.test(desc)) return ['transfer', 0.8];
    for (const [re, cat, conf] of INCOME_RULES) {
      let c = cat;
      if (c === 'income_rental' && !allowed.has(c)) c = 'income_other';
      if (c === 'income_turnover' && !allowed.has(c)) c = 'income_rental';
      if (re.test(desc) && allowed.has(c)) return [c, conf];
    }
    return [allowed.has('income_turnover') ? 'income_turnover' : 'income_rental', 0.4];
  }
  for (const [re, se, prop, conf] of RULES) {
    if (!re.test(desc)) continue;
    let c = prefProp ? prop : (se || prop);
    if (accountType === 'both' && /mortgage|letting|landlord|tenant|council tax|gas safe/i.test(desc)) c = prop || se;
    if (c && allowed.has(c)) return [c, conf];
  }
  return [allowed.has('se_other') ? 'se_other' : 'prop_other', 0.3];
}

function delay(ms) { return new Promise((r) => setTimeout(r, ms)); }
const err = (status, code, message) => ({ status, data: { error: { code, message } } });

// Usage and the start-now confirmation live in sessionStorage so a QA tab keeps them across reloads.
const store = {
  get used() { return +(sessionStorage.getItem('ss.demo.used') || 0); },
  set used(v) { sessionStorage.setItem('ss.demo.used', String(v)); },
  get started() { return sessionStorage.getItem('ss.demo.started'); },
  set started(v) { sessionStorage.setItem('ss.demo.started', v); },
};
// ?demo=1&demo_plan=single (a £9 statement credit) or demo_plan=practice (accountants' plan);
// anything else is the founding quarterly subscription.
const DEMO_PLAN = (() => { try { return new URLSearchParams(location.search).get('demo_plan') || ''; } catch { return ''; } })();
const SUB_CONSENT = { version: 'ccr-service-2026-12-11', text: 'I want to start using StatementSort now. I understand that if I cancel within 14 days I may be charged for what I have used, and that I lose my right to cancel once the service has been fully provided.' };
const CREDIT_CONSENT = { version: 'ccr-single-2026-12-12', text: "I want my statement processed now. I understand that the service will be fully performed as soon as my statement is processed, and that I will then lose my right to cancel. If the statement can't be read reliably, my credit is not used." };
const BUY_MORE = { plan: 'ss_single', amount: 900, currency: 'GBP' };
const credits = {
  get bought() { return +(sessionStorage.getItem('ss.demo.credits') || 1); },
  set bought(v) { sessionStorage.setItem('ss.demo.credits', String(v)); },
};
const ENT = () => {
  if (DEMO_PLAN === 'single') {
    return { id: 'demo-credit', product: 'ss', status: 'active', starts: '2026-12-12', ends: '2027-12-12', active: true, launched: false,
      order_id: 'demo-order', amount: 900, currency: 'GBP', access_confirmed_at: store.started || null, start_consent: CREDIT_CONSENT,
      plan: 'ss_single', kind: 'credit', credits: credits.bought, practice: null };
  }
  const practice = DEMO_PLAN === 'practice';
  return { id: 'demo-ent', product: 'ss', status: 'active', starts: '2027-01-22', ends: '2027-04-21', active: true, launched: true,
    order_id: 'demo-order', amount: practice ? 9900 : 1900, currency: 'GBP', access_confirmed_at: store.started || null, start_consent: SUB_CONSENT,
    plan: practice ? 'ss_practice' : 'ss_founding_quarter', kind: 'subscription', credits: null, practice: practice ? { max_clients: 10 } : null };
};
const clientsUsed = () => { try { return JSON.parse(sessionStorage.getItem('ss.demo.clients') || '{}'); } catch { return {}; } };
function usageBody() {
  const ent = ENT();
  if (ent.kind === 'credit') {
    const remaining = Math.max(0, credits.bought - store.used);
    return { used: store.used, limit: credits.bought, max_pages: 30, period_start: ent.starts, period_end: ent.ends, kind: 'credit', plan: 'ss_single',
      credits: { total: credits.bought, remaining, maxPages: 15, maxLines: 1000, maxChars: 120000 }, buy_more: BUY_MORE };
  }
  const out = { used: store.used, limit: ent.practice ? 150 : STATEMENTS_PER_QUARTER, max_pages: 30, period_start: '2027-01-22', period_end: '2027-04-22',
    kind: ent.practice ? 'practice' : 'subscription', plan: ent.plan, credits: { total: 0, remaining: 0, maxPages: 15, maxLines: 1000, maxChars: 120000 }, buy_more: BUY_MORE };
  if (ent.practice) out.practice = { max_clients: 10, per_client: 15, clients: Object.entries(clientsUsed()).map(([label, used]) => ({ label, used })) };
  return out;
}

function toPence(s) {
  const m = String(s).trim().match(/^([+-])?(\d+)\.(\d{2})$/);
  if (!m) return null;
  const p = +m[2] * 100 + +m[3];
  return m[1] === '-' ? -p : p;
}

// Mirrors heedifi-api (src/ss.js, src/auth.js, src/me.js) request and response shapes.
export async function mockFetch(method, path, body) {
  await delay(120);
  if (path === '/auth/request') return { status: 200, data: { ok: true } };
  if (path === '/auth/verify') {
    if (!body || !body.token || body.token === 'expired') return err(400, 'invalid_token', 'This sign-in link is invalid or has expired. Request a new one.');
    return { status: 200, data: { session: 'demo-session-' + Math.random().toString(36).slice(2), email: 'demo@example.com' } };
  }
  if (path === '/auth/logout') return { status: 200, data: { ok: true } };
  if (path === '/me' && method === 'GET') {
    return { status: 200, data: { email: 'demo@example.com', entitlements: [ENT()], settings: { ss: { reminders: false } } } };
  }
  if (path === '/me/start') {
    if (body && body.consent_version && body.consent_version !== ENT().start_consent.version) return err(409, 'consent_version_outdated', 'The wording you agreed to has changed. Please reload the page and confirm again.');
    store.started = new Date().toISOString();
    return { status: 200, data: { entitlements: [ENT()] } };
  }
  if (path === '/ss/usage') return { status: 200, data: usageBody() };
  if (path === '/checkout' && method === 'POST') {
    // Demo/QA only: keep the request so the e2e test can check it, and pretend the payment went through.
    try { sessionStorage.setItem('ss.demo.lastCheckout', JSON.stringify(body)); } catch { /* ignore */ }
    if (!body || body.plan !== 'ss_single') return err(400, 'invalid_plan', 'Unknown plan.');
    credits.bought = credits.bought + 1;
    sessionStorage.removeItem('ss.demo.started'); // a new credit needs its own start-now confirmation
    return { status: 200, data: { checkout_url: location.pathname + location.search + '#/upload', plan: 'ss_single', amount: 900, currency: 'GBP' } };
  }
  if (path === '/me/export') {
    return { status: 200, data: { email: 'demo@example.com', entitlements: [ENT()], ss_usage: [{ usage_date: new Date().toISOString().slice(0, 10), page_count: 3, counted: 1 }],
      note: 'StatementSort never stores your statements or the transactions read from them. Only this usage counter is kept.' } };
  }
  if (path === '/me' && method === 'DELETE') { for (const k of ['used', 'started', 'credits', 'clients']) sessionStorage.removeItem('ss.demo.' + k); return { status: 200, data: { deleted: true } }; }
  if (path === '/ss/categorise') {
    const { lines, account_type: at } = body || {};
    if (!Array.isArray(lines) || !lines.length) return err(400, 'invalid_lines', 'lines must be a non-empty array of text lines.');
    if (lines.length > 3000) return err(413, 'too_many_lines', 'A statement can have at most 3000 lines of text.');
    if (!['self-employment', 'property', 'both'].includes(at)) return err(400, 'invalid_account_type', 'Bad account_type.');
    // Demo/QA only: keep what the app would have sent, so the e2e test can check the masking.
    try { sessionStorage.setItem('ss.demo.lastSent', JSON.stringify({ lines, format: body.format || 'transactions' })); } catch { /* ignore */ }
    const ent = ENT();
    const label = typeof body.client_label === 'string' ? body.client_label.replace(/\s+/g, ' ').trim().toLowerCase() : '';
    if (ent.kind === 'credit') {
      if (lines.length > 1000) return err(413, 'too_many_lines', 'A single statement can have at most 1000 lines of text. Download a shorter date range from your online banking. You have not been charged.');
      if (body.page_count > 15) return err(413, 'too_many_pages', 'A single statement can be at most 15 pages. Download a shorter date range from your online banking. You have not been charged.');
      if (store.used >= credits.bought) return { status: 403, data: { error: { code: 'no_credits', message: 'You have used your statement credit. You can buy another statement for £9.', buy_more: BUY_MORE } } };
    }
    if (ent.practice && !label) return err(400, 'client_label_required', 'Your practice plan needs a client label for each statement (initials or your own reference, not a full name).');
    if (!store.started) {
      return { status: 403, data: { error: { code: 'start_consent_required', message: 'Before you start using StatementSort, please confirm that you want to start now.', consent: ent.start_consent } } };
    }
    if (ent.kind !== 'credit' && !ent.practice && store.used >= STATEMENTS_PER_QUARTER) return { status: 403, data: { error: { code: 'quota_exceeded', message: `You've used all ${STATEMENTS_PER_QUARTER} statements for this quarter.`, buy_more: BUY_MORE } } };
    await delay(200 + lines.length * 3);
    let opening = null, closing = null, net = 0;
    const transactions = [];
    for (const l of lines) {
      const parts = l.split(' | ');
      if (/^opening balance$/i.test(parts[0])) { opening = toPence(parts[1]); continue; }
      if (/^closing balance$/i.test(parts[0])) { closing = toPence(parts[1]); continue; }
      const p = toPence(parts[parts.length - 1]);
      if (p === null || parts.length < 3) continue;
      const desc = parts.slice(1, -1).join(' | ');
      const [category, confidence] = categoriseOne(desc, p > 0, at);
      net += p;
      transactions.push({ date: parts[0], description: desc, amount: Math.abs(p) / 100, direction: p > 0 ? 'in' : 'out',
        category: BY_ID[category] ? category : 'uncategorised', confidence });
    }
    const check = opening === null || closing === null ? 'unavailable' : opening + net === closing ? 'ok' : 'mismatch';
    const counted = transactions.length > 0 && check === 'ok';
    if (counted) store.used = store.used + 1;
    if (counted && ent.practice) { const c = clientsUsed(); c[label] = (c[label] || 0) + 1; sessionStorage.setItem('ss.demo.clients', JSON.stringify(c)); }
    const u = usageBody();
    const res = { transactions, warnings: [], balance_check: check,
      usage: { counted, used: store.used, limit: u.limit, kind: u.kind, plan: u.plan, credits_remaining: u.credits.remaining, ...(label ? { client_label: label } : {}) } };
    if (ent.kind === 'credit' && u.credits.remaining === 0) res.buy_more = BUY_MORE;
    if (opening !== null) res.opening_balance = opening / 100;
    if (closing !== null) res.closing_balance = closing / 100;
    return { status: 200, data: res };
  }
  return err(404, 'not_found', 'Not found.');
}
