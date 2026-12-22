#!/usr/bin/env node
// Prerender the homepage hero counters (Events / Venues / Cities) from the same RPC the page script uses (discovery_page_stats).
// A counter whose value is 0 or missing is left out entirely: no dash, no zero. Idempotent. node scripts/build-home-stats.mjs [--file index.html]
import fs from 'node:fs';
const file = process.argv.includes('--file') ? process.argv[process.argv.indexOf('--file') + 1] : 'index.html';
const U = 'https://ovmqtzjfpzrbzrlkxwgw.supabase.co';
export const fmtN = (n) => { n = Number(n) || 0; return n >= 1000 ? (n / 1000).toFixed(n >= 10000 ? 0 : 1).replace(/\.0$/, '') + 'K' : String(n); };
export function renderStats(html, st) {
  const items = [['dEV', 'Events', st.events], ['dVE', 'Venues', st.venues], ['dCI', 'Cities', st.cities]];
  const inner = items.filter(([, , v]) => Number(v) > 0).map(([id, l, v]) => `          <div class="stat"><b id="${id}">${fmtN(v)}</b><span>${l}</span></div>\n`).join('');
  const re = /(<div class="hero-stats" aria-label="KEEPITIL at a glance">\n)[\s\S]*?(        <\/div>)/;
  if (!re.test(html)) throw new Error('hero-stats block not found');
  return html.replace(re, (m, a, b) => a + inner + b);
}
if (import.meta.url === 'file://' + process.argv[1]) {
  const html = fs.readFileSync(file, 'utf8');
  const K = (html.match(/eyJ[A-Za-z0-9._-]{60,}/) || [])[0];
  const r = await fetch(U + '/rest/v1/rpc/discovery_page_stats', { method: 'POST', headers: { apikey: K, Authorization: 'Bearer ' + K, 'Content-Type': 'application/json' }, body: '{}' });
  if (!r.ok) { console.error('stats http ' + r.status + ': index.html left as is'); process.exit(0); }
  const d = await r.json(); const st = Array.isArray(d) ? d[0] : d;
  if (!st) { console.error('no stats: left as is'); process.exit(0); }
  const out = renderStats(html, st);
  if (out !== html) { fs.writeFileSync(file, out); console.log('home stats updated'); } else console.log('home stats unchanged');
}
