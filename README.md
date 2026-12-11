# statementsort
StatementSort landing page (Heedifi Ltd)

## Placeholders to fill before deploy

| Placeholder | Where | What to put |
|---|---|---|
| `CF_WA_TOKEN_SS` | `data-cf-beacon` attribute near the end of every public page: `index.html`, `privacy.html`, `terms.html`, the guide page and `thanks/index.html` (search the repo for `CF_WA_TOKEN_SS`) | The site token from Cloudflare dashboard > Web Analytics > Add a site (statementsort.heedifi.com) |
| `https://heedifi-api.REPLACE.workers.dev` (`API_BASE`) | `js/landing.js`, in the pre-order checkout part (`var API_BASE=...`), **and** `connect-src` in the Content-Security-Policy meta tag at the top of every public page (`https://heedifi-api.REPLACE.workers.dev/checkout`) | The deployed heedifi-api Worker origin, no trailing slash. The API must allow `https://statementsort.heedifi.com` in CORS (`ALLOWED_ORIGINS`) |

| `https://heedifi-api.REPLACE.workers.dev` in the web app | `app/js/config.js` (`API_BASE`) **and** `connect-src` in the Content-Security-Policy meta tag in `app/index.html` | The same API origin. `app/` is a copy of the app's runtime files: change it in the app's own source folder and copy it again, or edit both places here |

Find every placeholder with: `grep -rn "CF_WA_TOKEN_SS\|heedifi-api.REPLACE" --exclude-dir=.git --exclude-dir=vendor .`

## Analytics

Cloudflare Web Analytics (cookieless, aggregate visit counts) is loaded on the public pages only, not on `/app/`. The privacy notice (cookies and providers sections) describes it.

## Content-Security-Policy (security review 1, M1)

The app shares this origin, so the public pages carry a strict CSP `<meta>` tag (GitHub Pages cannot send headers). There are **no inline scripts or styles**: styles are in `css/landing.css`, `css/doc.css` (privacy, terms, thanks) and `css/guide.css`; scripts in `js/landing.js` (waitlist source tag, waitlist form, pre-order checkout). The JSON-LD block on the guide page is data, not script, and is allowed. The policy allows only:

- `script-src 'self' https://static.cloudflareinsights.com` (our files and the analytics beacon)
- `style-src 'self'`, `img-src 'self' data:`
- `connect-src 'self' https://cloudflareinsights.com <API>/checkout <Google Form formResponse URL>` (exact paths, so a script cannot send data anywhere else)
- `form-action <Google Form formResponse URL>`, `base-uri 'none'`, `object-src 'none'`

If you change the API origin, the Google Form or add a third-party script, update the meta tag on **every** page (`grep -rln Content-Security-Policy --include=*.html . | grep -v app/`). Do not add inline `<script>`, `<style>`, `style=` or `on...=` attributes: they will be blocked.

## Pre-order checkout

Every "Pre-order" button (`a.paylink`) keeps the static Revolut payment link as its `href`, so it works with JavaScript off. With JavaScript, a click sends `POST {API_BASE}/checkout` with JSON `{"product": "ss", "utm_source", "utm_medium", "utm_campaign"}` (each UTM value is the page URL's value or `null`) and goes to the `checkout_url` (https only) in the JSON response. The button shows "Opening secure checkout…" meanwhile. On any error (network, CORS, non-2xx, bad JSON or URL) or after 4 seconds, it falls back to the Revolut link in the `href`. Revolut should redirect to `/thanks/` after payment.

## Web app (`/app/`)

`app/` holds the runtime files of the web app (copied again from the app's source folder on 2026-12-11 after security review 1; no tests, fixtures, package files or `dev-server.mjs`). The app keeps its session token in `sessionStorage`, and its CSP no longer allows localhost. It keeps its own strict Content-Security-Policy and `noindex` meta tag, has no analytics beacon, and is excluded from `sitemap.xml` and disallowed in `robots.txt`.

## Privacy notice and terms (updated 2026-12-11)

Sections changed after security and GDPR review 1 are marked `<!-- updated 2026-12-11 product -->` in `privacy.html`, `terms.html`, `index.html`. Lines marked `CONFIRM` are for Ops to check before publishing. On narrow screens the privacy tables stack (`table.stack` with `data-label` cells) instead of scrolling sideways.
