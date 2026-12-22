'use strict';
// Free-tier basic info (FINAL-SETUP §3): industry (8), phone, street address, hours. Stored in the profile_categories row (no new column), shown publicly, phone sanitised.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const src = fs.readFileSync(path.join(__dirname, '..', 'assets/js/pages/profile-main.js'), 'utf8');
const grab = (re) => { const m = src.match(re); assert.ok(m, String(re)); return m[0]; };

test('eight industries are offered, in the doc order', () => {
  const line = grab(/var KIL_INDUSTRIES=\[[^\n]*\];/);
  const ctx = {}; vm.createContext(ctx); vm.runInContext(line + ';this.L=KIL_INDUSTRIES.map(function(x){return x[1];}).join("|")', ctx);
  assert.strictEqual(ctx.L, 'Venues|Brands|Artists|Promoters|Creators|Marketing & Media|Event Services|Communities');
});
test('edit form has the Free basic-info fields and saves them with the category details', () => {
  for (const id of ['epInd', 'epPhone', 'epHours', 'epAddr']) assert.ok(src.includes('id="' + id + '"'), id);
  assert.ok(/basic:\{industry:g\('epInd'\),phone:safePhone\(g\('epPhone'\)\),hours:g\('epHours'\),address:g\('epAddr'\)\}/.test(src));
  assert.ok(/var bs=det\.basic\|\|\{\}; sv\('epInd',bs\.industry\)/.test(src));
});
test('phone sanitiser and public renderer: no markup injection, tel: link only for a clean number', () => {
  const sp = grab(/function safePhone\(s\)\{[^\n]*\}/);
  const il = grab(/function indLabel\(k\)\{[^\n]*\}/);
  const ind = grab(/var KIL_INDUSTRIES=\[[^\n]*\];/);
  const esc = grab(/function esc\(s\)\{[^\n]*\}/);
  const rb = src.match(/function renderBasic\(\)\{[\s\S]*?\n\}\n/)[0];
  const els = {}; let host = { parentNode: { insertBefore: (el) => { els.pfBasic = el; } } };
  const run = (basic) => { delete els.pfBasic; const ctx = { PROFILE: { cat_details: { basic } }, document: { getElementById: (id) => (id === 'pfAbout' ? host : els[id] || null), createElement: () => ({ style: {} }) } }; vm.createContext(ctx); vm.runInContext([ind, il, sp, esc, rb, 'renderBasic()'].join('\n'), ctx); return els.pfBasic ? els.pfBasic.innerHTML : ''; };
  const good = run({ industry: 'venues', phone: '(555) 123-4567', address: '1 Main St', hours: 'Mon-Fri 10-6' });
  assert.ok(/Industry:<\/b> Venues/.test(good) && /href="tel:5551234567"/.test(good) && /1 Main St/.test(good) && /Mon-Fri/.test(good));
  const bad = run({ industry: 'x', phone: '<img src=x onerror=1>', address: '<script>1</script>', hours: '"><b>' });
  assert.ok(!/<img|<script|tel:|Industry/.test(bad), bad);
  assert.ok(/&lt;script&gt;/.test(bad));
  assert.strictEqual(run({}), '');
});
