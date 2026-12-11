// What the signed-in customer has bought, and what the upload screen should show for it.
// Pure functions (no DOM, no fetch), so they are unit-tested in Node (test/plan.test.mjs).
//
// Plans (heedifi-api src/plans.js): subscriptions (ss_founding_quarter, ss_founding_annual,
// ss_practice) and single-statement credits (ss_single, £9, usable straight away, even before launch).

export const SINGLE_PRICE_TEXT = '£9';
export const BUY_MORE_PLAN = 'ss_single';
// Limits for a single-statement credit (heedifi-api SS_CREDIT_MAX_PAGES / SS_CREDIT_MAX_LINES).
export const CREDIT_MAX_PAGES = 15;
export const CREDIT_MAX_LINES = 1000;

const isSs = (e) => e && e.product === 'ss';
export const isCredit = (e) => !!e && e.kind === 'credit';

/**
 * Summarise GET /me entitlements (and GET /ss/usage when available) for the upload screen.
 * Returns {state, subscription, credit, practice, creditsRemaining, needsConsent, consent, limits}
 *   state: 'subscription' | 'credit' | 'no_credits' | 'not_open' | 'none'
 */
export function accessSummary(entitlements, usage = null) {
  const ents = (Array.isArray(entitlements) ? entitlements : []).filter(isSs);
  const subs = ents.filter((e) => !isCredit(e) && e.status === 'active');
  const activeSubs = subs.filter((e) => e.active !== false && e.launched !== false);
  const credits = ents.filter((e) => isCredit(e) && e.status === 'active' && e.active !== false);
  const remaining = usage && usage.credits && typeof usage.credits.remaining === 'number'
    ? usage.credits.remaining
    : credits.reduce((n, e) => n + (typeof e.credits === 'number' ? e.credits : 1), 0);
  const subscription = activeSubs[0] || null;
  const credit = credits.find((e) => !e.access_confirmed_at) || credits[0] || null;
  let state;
  if (subscription) state = 'subscription';
  else if (credits.length && remaining > 0) state = 'credit';
  else if (credits.length) state = 'no_credits';
  else if (subs.length) state = 'not_open';
  else state = 'none';
  // The entitlement the next statement is charged to decides which wording the customer agrees to.
  const target = state === 'subscription' ? subscription : state === 'credit' ? credit : null;
  const needsConsent = !!target && !target.access_confirmed_at;
  return {
    state,
    subscription,
    credit,
    practice: subscription && subscription.practice ? subscription.practice : null,
    creditsRemaining: credits.length ? remaining : 0,
    needsConsent,
    consent: needsConsent && target.start_consent ? target.start_consent : null,
    // Size limits that apply to the next statement.
    limits: state === 'credit'
      ? {
          maxPages: (usage && usage.credits && usage.credits.maxPages) || CREDIT_MAX_PAGES,
          maxLines: (usage && usage.credits && usage.credits.maxLines) || CREDIT_MAX_LINES,
        }
      : null,
  };
}

/** Practice plans: a client label of 1 to 60 characters (initials or the practice's own reference). */
export function validClientLabel(v) {
  const s = String(v || '').replace(/\s+/g, ' ').trim();
  return s.length >= 1 && s.length <= 60 ? s : null;
}

/** One line about what is left, for the account page and the upload screen. */
export function usageLine(usage) {
  if (!usage || typeof usage.used !== 'number') return null;
  if (usage.kind === 'credit') {
    const c = usage.credits || {};
    const left = typeof c.remaining === 'number' ? c.remaining : Math.max(0, (usage.limit || 0) - usage.used);
    return left === 1 ? '1 statement credit left.' : `${left} statement credits left.`;
  }
  if (usage.kind === 'practice' && usage.practice) {
    const n = (usage.practice.clients || []).length;
    return `${usage.used} statements used this quarter across ${n} of ${usage.practice.max_clients} clients (up to ${usage.practice.per_client} per client).`;
  }
  return `${usage.used} of ${usage.limit} statements used this quarter.`;
}

/** Body for POST /checkout when buying another single statement from inside the app. */
export function buyMoreBody(email) {
  const b = { plan: BUY_MORE_PLAN, utm_source: 'app', utm_medium: 'app', utm_campaign: 'buy-more' };
  if (email && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) b.email = email;
  return b;
}
