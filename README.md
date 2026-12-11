# statementsort
StatementSort landing page (Heedifi Ltd)

## Placeholders to fill before deploy

| Placeholder | Where | What to put |
|---|---|---|
| `CF_WA_TOKEN_SS` | `data-cf-beacon` attribute near the end of every public page: `index.html`, `privacy.html`, `terms.html`, the guide page and `thanks/index.html` (search the repo for `CF_WA_TOKEN_SS`) | The site token from Cloudflare dashboard > Web Analytics > Add a site (statementsort.heedifi.com) |
| `https://heedifi-api.REPLACE.workers.dev` (`API_BASE`) | First line of the pre-order checkout script near the end of `index.html` (`var API_BASE=...`) | The deployed heedifi-api Worker origin, no trailing slash. The API must allow `https://statementsort.heedifi.com` in CORS (`ALLOWED_ORIGINS`) |

| `https://heedifi-api.REPLACE.workers.dev` in the web app | `app/js/config.js` (`API_BASE`) **and** `connect-src` in the Content-Security-Policy meta tag in `app/index.html` | The same API origin. `app/` is a copy of the app's runtime files: change it in the app's own source folder and copy it again, or edit both places here |

Find every placeholder with: `grep -rn "CF_WA_TOKEN_SS\|heedifi-api.REPLACE" --exclude-dir=.git --exclude-dir=vendor .`

## Analytics

Cloudflare Web Analytics (cookieless, aggregate visit counts) is loaded on the public pages only, not on `/app/`. If a Content-Security-Policy is added to these pages, it must allow `script-src https://static.cloudflareinsights.com` and `connect-src https://cloudflareinsights.com`. The privacy notice (section 3 and 4) describes it.

## Pre-order checkout

Every "Pre-order" button (`a.paylink`) keeps the static Revolut payment link as its `href`, so it works with JavaScript off. With JavaScript, a click sends `POST {API_BASE}/checkout` with JSON `{"product": "ss", "utm_source", "utm_medium", "utm_campaign"}` (each UTM value is the page URL's value or `null`) and goes to the `checkout_url` (https only) in the JSON response. The button shows "Opening secure checkout…" meanwhile. On any error (network, CORS, non-2xx, bad JSON or URL) or after 4 seconds, it falls back to the Revolut link in the `href`. Revolut should redirect to `/thanks/` after payment.

## Web app (`/app/`)

`app/` holds the runtime files of the web app (copied from the app's source folder on 2026-12-11 at 15:33 UTC; no tests, fixtures or package files). It keeps its own strict Content-Security-Policy and `noindex` meta tag, has no analytics beacon, and is excluded from `sitemap.xml` and disallowed in `robots.txt`.
