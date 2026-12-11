// The one place to change the API address. (Also update connect-src in the CSP meta tag in index.html.)
const LOCAL = ['localhost', '127.0.0.1', '[::1]'].includes(location.hostname);

export const API_BASE = LOCAL ? 'http://localhost:8787' : 'https://heedifi-api.REPLACE.workers.dev';

// Demo mode (?demo=1) runs a mocked API in the browser. It is only allowed on local hosts unless
// this is switched on (for a QA preview), because it would otherwise let anyone use the app free.
export const ALLOW_DEMO_ON_ANY_HOST = false;

export const PRODUCT = 'ss';
export const STATEMENTS_PER_QUARTER = 15;
export const PRIVACY_URL = '/privacy.html';
export const TERMS_URL = '/terms.html';
export const SUPPORT_EMAIL = 'info@heedifi.com';

export function isDemo() {
  const on = new URLSearchParams(location.search).get('demo') === '1';
  return on && (LOCAL || ALLOW_DEMO_ON_ANY_HOST);
}
