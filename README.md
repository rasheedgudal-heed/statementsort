# statementsort
StatementSort landing page (Heedifi Ltd)

## Placeholders to fill before deploy

| Placeholder | Where | What to put |
|---|---|---|
| `CF_WA_TOKEN_SS` | `data-cf-beacon` attribute near the end of every public page: `index.html`, `privacy.html`, `terms.html`, the guide page and `thanks/index.html` (search the repo for `CF_WA_TOKEN_SS`) | The site token from Cloudflare dashboard > Web Analytics > Add a site (statementsort.heedifi.com) |

Find every placeholder with: `grep -rn "CF_WA_TOKEN_SS\|REPLACE" --exclude-dir=.git .`

## Analytics

Cloudflare Web Analytics (cookieless, aggregate visit counts) is loaded on the public pages only, not on `/app/`. If a Content-Security-Policy is added to these pages, it must allow `script-src https://static.cloudflareinsights.com` and `connect-src https://cloudflareinsights.com`. The privacy notice (section 3 and 4) describes it.
