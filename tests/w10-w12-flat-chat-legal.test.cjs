// Done checklist 2026-11-29, live walk 2026-12-05:
//  item 10 (flat brand): the chat button had a gradient, a box-shadow and a pulsing glow; the send button a gradient.
//  item 12 (tap targets >= 24px): desktop footer legal links measured 15-20px tall at 1366.
// The shell owns both looks (its #kilo-btn rule already beats keepitil-ai.js with !important), so both fixes live there.
// Run: node --test tests/w10-w12-flat-chat-legal.test.cjs
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const S = fs.readFileSync(path.join(__dirname, '..', 'keepitil-shell.js'), 'utf8');
const rulesFor = (src, sel) => { const out = []; for (let i = src.indexOf("'" + sel + '{'); i > -1; i = src.indexOf("'" + sel + '{', i + 1)) out.push(src.slice(i, src.indexOf('}', i))); return out; };
const flat = (r) => /background:#00b4ff!important/.test(r) && /box-shadow:none!important/.test(r) && !/gradient/.test(r);

test('chat button: solid blue, no shadow, no pulse', () => {
  const r = rulesFor(S, '#kilo-btn').find((x) => /right:8px!important/.test(x));
  assert.ok(r, 'the shell owner rule for #kilo-btn');
  assert.ok(flat(r), r);
  assert.match(r, /animation:none!important/);
});
test('send button: solid blue, no shadow', () => {
  const r = rulesFor(S, '#kilo-send');
  assert.equal(r.length, 1);
  assert.ok(flat(r[0]), r[0]);
});
test('desktop footer legal links are at least 24px, and only at >=861px', () => {
  assert.match(S, /'@media\(min-width:861px\)\{#v3-footer \.v3-foot-legal a,#v3-footer \.v3-foot-legal button\.kil-install-link\{display:inline-flex;align-items:center;min-height:24px\}\}'/);
  // the phone rules still win below 861px: the 34px rule and the coarse-pointer 44px rule are untouched
  assert.ok(rulesFor(S, '#v3-footer .v3-foot-legal a').some((r) => /min-height:34px/.test(r)));
  assert.ok(rulesFor(S, '#v3-footer .v3-foot-legal a').some((r) => /min-height:44px/.test(r)));
  assert.ok(rulesFor(S, '#v3-footer .v3-foot-legal button.kil-install-link').some((r) => /min-height:44px/.test(r)));
});
test('the footer Install <button> gets the same targets: 24px desktop, 34px phone, 44px coarse pointer (W12b)', () => {
  assert.match(S, /'@media\(max-width:860px\)\{#v3-footer \.v3-foot-legal button\.kil-install-link\{min-height:34px;/);
  const old = "'@media(min-width:861px){#v3-footer .v3-foot-legal a{display:inline-flex;align-items:center;min-height:24px}}'";
  assert.doesNotMatch(old, /button\.kil-install-link/, 'negative control: the first W12 rule never reached the button');
});
test('NEGATIVE CONTROL: the old gradient rule and a shell without the legal rule would both fail', () => {
  const old = "'#kilo-btn{right:8px!important;border-radius:50%!important;background:linear-gradient(135deg,#00b4ff,#22e39b)!important;display:flex!important}'";
  assert.ok(!flat(rulesFor(old, '#kilo-btn')[0]));
  const noLegal = S.replace(/'@media\(min-width:861px\)\{#v3-footer \.v3-foot-legal a,[^{]*\{[^}]*\}\}'/, "''");
  assert.doesNotMatch(noLegal, /@media\(min-width:861px\)\{#v3-footer \.v3-foot-legal a/);
});
