// node --test tests/nav-logo-reserve.test.cjs
// The nav logo's box is reserved before the PNG loads (Muse via KODE 2026-12-21: a late logo pushed DISCOVER right on every page). Measured in a browser with the logo image delayed 9 s at 1280:
// before the fix the img was 0 wide and DISCOVER sat at x=42, then jumped to x=108 (layout-shift 0.0034, sources v3s-links/v3s-brandtext); after: the img is 66x44 and DISCOVER is at x=108 before AND after, CLS 0.
// At 375 the top nav is display:none (the bottom tab bar is used), so no logo is on screen to shift. jsdom has no layout, so CI pins the source contract that produces the reserved box.
const test = require('node:test'), assert = require('node:assert/strict'), fs = require('node:fs'), path = require('node:path');
const ROOT = path.join(__dirname, '..'), shell = fs.readFileSync(path.join(ROOT, 'keepitil-shell.js'), 'utf8');
const png = (f) => { const b = fs.readFileSync(path.join(ROOT, f)); return { w: b.readUInt32BE(16), h: b.readUInt32BE(20) }; };
const ok = (src) => { const img = (src.match(/<img class="v3s-logo"[^>]*>/) || [''])[0], css = (src.match(/#v3shell-nav \.v3s-logo\{([^}]*)\}/) || ['', ''])[1];
  return /\swidth="66"/.test(img) && /\sheight="44"/.test(img) && /height:44px/.test(css) && /aspect-ratio:3\/2/.test(css); };
test('the shell logo img carries width/height and the CSS an aspect-ratio matching the PNG (150x100 -> 66x44 at the 44px nav height)', () => {
  const p = png('keepitil-x-blue.png'); assert.deepEqual(p, { w: 150, h: 100 }); assert.equal(Math.round(44 * p.w / p.h), 66);
  for (const f of ['logo-blue-nav', 'logo-cyan-nav', 'logo-green-nav', 'logo-neon-nav', 'logo-orange-nav', 'logo-pink-nav', 'logo-red-nav', 'logo-yellow-nav']) assert.deepEqual(png('assets/images/' + f + '.png'), { w: 150, h: 100 }, f + ' (every theme logo shares the ratio)');
  assert.equal(ok(shell), true);
});
test('negative control: dropping the attributes, the aspect-ratio, or changing the ratio each fail the contract', () => {
  for (const [from, to] of [[' width="66" height="44"', ''], ['aspect-ratio:3/2;', ''], ['aspect-ratio:3/2;', 'aspect-ratio:1/1;']]) { assert.ok(shell.includes(from), from); assert.equal(ok(shell.replace(from, to)), false, to || 'removed'); }
});
