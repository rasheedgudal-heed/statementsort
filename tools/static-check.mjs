// Static launch checks for every HTML page (run in CI on each PR and push to main).
// Fails on: leftover placeholders, missing/weak CSP, inline scripts or styles, banned claims,
// missing company line or VAT line on the home page.
import fs from 'node:fs';
import path from 'node:path';
const root = process.cwd();
const pages = [];
const walk = (d) => { for (const f of fs.readdirSync(d, { withFileTypes: true })) {
  if (['.git', 'node_modules', 'vendor'].includes(f.name)) continue;
  const p = path.join(d, f.name);
  if (f.isDirectory()) walk(p); else if (p.endsWith('.html')) pages.push(p);
} };
walk(root);
let bad = 0;
const fail = (p, m) => { bad++; console.log(`FAIL ${path.relative(root, p)}: ${m}`); };
for (const p of pages) {
  const s = fs.readFileSync(p, 'utf8');
  const rel = path.relative(root, p);
  if (/REPLACE\.workers\.dev|CF_WA_TOKEN_|PLACEHOLDER/.test(s)) fail(p, 'placeholder left');
  const csp = (s.match(/<meta http-equiv="Content-Security-Policy" content="([^"]*)"/) || [])[1];
  if (!csp) fail(p, 'no CSP meta');
  else {
    if (/'unsafe-inline'|'unsafe-eval'/.test(csp)) fail(p, 'CSP allows unsafe-inline/eval');
    if (!/default-src 'none'/.test(csp)) fail(p, "CSP default-src is not 'none'");
  }
  for (const m of s.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script>/g)) {
    if (!/\bsrc=/.test(m[1]) && !/type="application\/ld\+json"/.test(m[1]) && m[2].trim()) fail(p, 'inline script');
  }
  if (/<style\b/.test(s) || /\sstyle="/.test(s)) fail(p, 'inline style');
  if (/\bon(click|load|submit|change)=/i.test(s)) fail(p, 'inline event handler');
  const text = s.replace(/<[^>]+>/g, ' ');
  if (/HMRC[- ]approved|HMRC[- ]recognised|government[- ]approved|endorsed by (HMRC|GOV\.UK)(?! or)/i.test(text) && !/not (affiliated with|endorsed)/i.test(text)) fail(p, 'banned approval claim');
  if (/\bofficial (partner|app|tool) /i.test(text)) fail(p, 'banned "official" claim');
  if (!rel.startsWith('app') && !/17588604/.test(s)) fail(p, 'company number missing');
}
const home = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
if (!home.includes('Heedifi Ltd is not VAT registered')) fail(path.join(root, 'index.html'), 'VAT line missing');
console.log(`${pages.length} pages checked, ${bad} problems`);
process.exit(bad ? 1 : 0);
