// API client: bearer token in sessionStorage (this tab only; security review 1, M1), JSON in and
// out, 401 -> sign in again.
import { API_BASE, isDemo, PRODUCT } from './config.js';

const TOKEN_KEY = 'ss.session';
const EMAIL_KEY = 'ss.email';
let onUnauthorised = () => {};

export function setUnauthorisedHandler(fn) { onUnauthorised = fn; }
const store = {
  get(k) { try { return sessionStorage.getItem(k); } catch { return null; } },
  set(k, v) { try { sessionStorage.setItem(k, v); } catch { /* storage blocked */ } },
  remove(k) { try { sessionStorage.removeItem(k); } catch { /* ignore */ } },
};
// Remove anything an older version left in localStorage.
try { localStorage.removeItem(TOKEN_KEY); localStorage.removeItem(EMAIL_KEY); } catch { /* ignore */ }

export function getToken() { return store.get(TOKEN_KEY); }
export function getEmail() { return store.get(EMAIL_KEY); }
export function clearSession() { store.remove(TOKEN_KEY); store.remove(EMAIL_KEY); }

export class ApiError extends Error {
  // data: the error object from the API ({code, message, ...}), which can carry extra fields such as
  // buy_more (single-statement credits) or consent (the wording to show for start_consent_required).
  constructor(status, code, message, data = null) { super(message || code || 'Request failed'); this.status = status; this.code = code; this.data = data; }
}

async function request(method, path, body, { auth = true, signal } = {}) {
  let status, data;
  if (isDemo()) {
    const { mockFetch } = await import('./mock-api.js');
    ({ status, data } = await mockFetch(method, path, body));
  } else {
    const headers = { Accept: 'application/json' };
    if (body !== undefined) headers['Content-Type'] = 'application/json';
    const token = getToken();
    if (auth && token) headers.Authorization = 'Bearer ' + token;
    let res;
    try {
      res = await fetch(API_BASE + path, {
        method, headers, signal, body: body === undefined ? undefined : JSON.stringify(body),
        credentials: 'omit', cache: 'no-store', referrerPolicy: 'no-referrer',
      });
    } catch (e) {
      if (e.name === 'AbortError') throw e;
      throw new ApiError(0, 'network', 'We could not reach StatementSort. Check your connection and try again.');
    }
    status = res.status;
    data = null;
    if (status !== 204) { try { data = await res.json(); } catch { data = null; } }
  }
  if (status === 401 && auth) {
    clearSession();
    onUnauthorised();
    throw new ApiError(401, 'unauthorised', 'Please sign in again.');
  }
  if (status < 200 || status >= 300) {
    // backend error body: { error: { code, message } } (a plain string code is accepted too)
    const e = data && data.error;
    const code = (e && typeof e === 'object' ? e.code : e) || 'http_' + status;
    throw new ApiError(status, code, e && typeof e === 'object' ? e.message : undefined, e && typeof e === 'object' ? e : null);
  }
  return data;
}

export const api = {
  requestLink: (email) => request('POST', '/auth/request', { email, product: PRODUCT }, { auth: false }),
  async verify(token) {
    const data = await request('POST', '/auth/verify', { token }, { auth: false });
    if (!data || !data.session) throw new ApiError(400, 'invalid_token');
    store.set(TOKEN_KEY, data.session);
    if (data.email) store.set(EMAIL_KEY, data.email);
    return data;
  },
  async logout() { try { await request('POST', '/auth/logout', {}); } finally { clearSession(); } },
  me: () => request('GET', '/me'),
  exportData: () => request('GET', '/me/export'),
  deleteAccount: async () => { await request('DELETE', '/me'); clearSession(); },
  categorise: (payload, opts) => request('POST', '/ss/categorise', payload, opts),
  usage: () => request('GET', '/ss/usage'),
  // Buy another single statement (£9): creates a Revolut checkout and returns {checkout_url}.
  checkout: (body) => request('POST', '/checkout', body, { auth: false }),
  // records that the customer asked to start now (14-day cancellation rules), see POST /me/start
  start: (consentVersion) => request('POST', '/me/start', { product: PRODUCT, confirm: true, ...(consentVersion ? { consent_version: consentVersion } : {}) }),
};
