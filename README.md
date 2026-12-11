# statementsort
StatementSort landing page (Heedifi Ltd)

## Placeholders to fill before deploy

| Placeholder | Where | What to put |
|---|---|---|
| `CF_WA_TOKEN_SS` | `data-cf-beacon` attribute near the end of every public page: `index.html`, `privacy.html`, `terms.html`, the guide page, `thanks/index.html` and `thanks/single/index.html` (search the repo for `CF_WA_TOKEN_SS`) | The site token from Cloudflare dashboard > Web Analytics > Add a site (statementsort.heedifi.com) |
| `https://heedifi-api.REPLACE.workers.dev` (`API_BASE`) | `js/landing.js`, at the top (`var HEEDIFI_API_BASE=...`, used by the checkout buttons and the waitlist form), **and** `connect-src` in the Content-Security-Policy meta tag at the top of every public page (`https://heedifi-api.REPLACE.workers.dev/checkout` **and** `https://heedifi-api.REPLACE.workers.dev/waitlist`) | The deployed heedifi-api Worker origin, no trailing slash. The API must allow `https://statementsort.heedifi.com` in CORS (`ALLOWED_ORIGINS`) |

| `https://heedifi-api.REPLACE.workers.dev` in the web app | `app/js/config.js` (`API_BASE`) **and** `connect-src` in the Content-Security-Policy meta tag in `app/index.html` | The same API origin. `app/` is a copy of the app's runtime files: change it in the app's own source folder and copy it again, or edit both places here |

Find every placeholder with: `grep -rn "CF_WA_TOKEN_SS\|heedifi-api.REPLACE" --exclude-dir=.git --exclude-dir=vendor .`

## Analytics

Cloudflare Web Analytics (cookieless, aggregate visit counts) is loaded on the public pages only, not on `/app/`. The privacy notice (cookies and providers sections) describes it.

## Content-Security-Policy (security review 1, M1)

The app shares this origin, so the public pages carry a strict CSP `<meta>` tag (GitHub Pages cannot send headers). There are **no inline scripts or styles**: styles are in `css/landing.css`, `css/doc.css` (privacy, terms, thanks) and `css/guide.css`; scripts in `js/landing.js` (waitlist source tag, waitlist form, pre-order checkout). The JSON-LD block on the guide page is data, not script, and is allowed. The policy allows only:

- `script-src 'self' https://static.cloudflareinsights.com` (our files and the analytics beacon)
- `style-src 'self'`, `img-src 'self' data:`
- `connect-src 'self' https://cloudflareinsights.com <API>/checkout <API>/waitlist <Google Form formResponse URL>` (exact paths, so a script cannot send data anywhere else)
- `form-action <Google Form formResponse URL>`, `base-uri 'none'`, `object-src 'none'`

If you change the API origin, the Google Form or add a third-party script, update the meta tag on **every** page (`grep -rln Content-Security-Policy --include=*.html . | grep -v app/`). Do not add inline `<script>`, `<style>`, `style=` or `on...=` attributes: they will be blocked.

## Product update 1 (12 Dec 2026)

- **Pricing:** four cards: founding quarter £19 (`data-plan="ss_founding_quarter"`), founding annual £69 for four quarters (`ss_founding_annual`), founding practice £99 for the first quarter, up to 10 clients x 15 statements (`ss_practice`), and standard. The API's price table decides the amounts.
- **Instant single statement:** a separate box `#instant` under the pricing ("Need one statement sorted now? £9, instant"), linked from the hero, with a button `data-plan="ss_single"`. It is live before launch: the API emails a sign-in link straight away. After paying, Revolut returns to `/thanks/single/`.
- **No static Revolut payment links exist for £69, £99 or £9 yet**, so those buttons' `href` (used with JavaScript off, or when the API can't be reached) is an email to info@heedifi.com. Create payment links in Revolut and put them in the `href`s if you want a card fallback (and map them in the API's `REVOLUT_PRODUCT_RULES` / price table).
- **VAT line** everywhere: "Heedifi Ltd is not VAT registered; no VAT is charged."
- **Waitlist:** posts JSON to `{API}/waitlist` (double opt-in: "check your inbox"), falling back to the Google Form if the API can't be reached (network error, 6-second timeout, 5xx); 400/429 show the API's message. Same fields and `source` behaviour. Import Google Form sign-ups with `POST /admin/waitlist/import?product=ss` and then delete them from the sheet, as the privacy notice says.
- **Terms:** section 3 lists the three founding plans; new section 14 for single statements (credit valid 12 months, start-now wording, no cancellation once processed, credit not used if unreadable). Title is now "Pre-order and single statement terms".
- **Privacy notice** (marked `<!-- updated 2026-12-12 product -->`): waitlist in our own database with double opt-in, Google Forms only as fallback, retention; usage records now include credit use and, on the practice plan, the client label.
- **`app/`** copied again from `statementsort-app` (plans, credits, buy-more button, practice client field).

## Pre-order checkout

Every "Pre-order" button (`a.paylink`) keeps the static Revolut payment link as its `href`, so it works with JavaScript off. With JavaScript, a click sends `POST {API_BASE}/checkout` with JSON `{"product": "ss", "plan" (from the button's `data-plan`, if any), "utm_source", "utm_medium", "utm_campaign"}` (each UTM value is the page URL's value or `null`) and goes to the `checkout_url` (https only) in the JSON response. The button shows "Opening secure checkout…" meanwhile. On any error (network, CORS, non-2xx, bad JSON or URL) or after 4 seconds, it falls back to the Revolut link in the `href`. Revolut should redirect to `/thanks/` after payment.

## Web app (`/app/`)

`app/` holds the runtime files of the web app (copied again from the app's source folder on 2026-12-12 for product update 1; no tests, fixtures, package files or `dev-server.mjs`). The app keeps its session token in `sessionStorage`, and its CSP no longer allows localhost. It keeps its own strict Content-Security-Policy and `noindex` meta tag, has no analytics beacon, and is excluded from `sitemap.xml` and disallowed in `robots.txt`.

## Privacy notice and terms (updated 2026-12-11)

Sections changed after security and GDPR review 1 are marked `<!-- updated 2026-12-11 product -->` in `privacy.html`, `terms.html`, `index.html`. The `CONFIRM` lines for Ops were all resolved by the Ops review of 12 Dec 2026 (below) and removed. On narrow screens the privacy tables stack (`table.stack` with `data-label` cells) instead of scrolling sideways.

## Ops review of privacy and terms (12 Dec 2026)

Final decisions, applied to `privacy.html`, `terms.html`, `index.html`, `thanks/index.html` and the app (`app/` re-copied from the app source):

- **ICO:** no registration number is published. The privacy notice says "Heedifi Ltd has paid the data protection fee to the Information Commissioner's Office (ICO)."
- **Hosting:** GitHub Pages. GitHub, Inc. (US) is in the providers table (it receives visitors' IP addresses in its server logs when serving the pages) and in the international transfers sentence.
- **Transfers:** Resend is certified under the EU-US Data Privacy Framework and its UK Extension (stated). Cloudflare, Google and GitHub, and Anthropic, keep the either/or safeguard (UK Addendum to the EU SCCs, or the UK Extension to the DPF where certified). Notion is no longer listed as a recipient: it is mentioned only as an internal tool that receives no customer personal data.
- **Workers Logs retention:** "up to 7 days".
- **Security:** "strong, unique passwords, with two-step verification on our key accounts as we enable it".
- **Cancellation:** full refund for any cancellation within the 14 days, even after the customer asked to start, with no pro-rata charge, for StatementSort quarter, annual and practice plans (single £9 statements keep their own wording in section 14: no cancellation once processed). Terms section 6 rewritten (also sections 7 and 8, the short version, the landing page's pre-order box and the thanks page). The start-now box now says exactly "I want to start using StatementSort now." (API consent version `ccr-service-2026-12-12`).
