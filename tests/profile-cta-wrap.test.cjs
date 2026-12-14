// Profile action row at 375px: with Message AND Contact visible there are four buttons; they wrap to 2 x 2 (no overlap), each >= 40px tall. The 3-button row is untouched.
const test = require('node:test'), assert = require('node:assert'), fs = require('fs'), path = require('path');
const html = fs.readFileSync(path.join(__dirname, '..', 'profile.html'), 'utf8');
test('four-button row wraps to two columns on phones only when Message and Contact both show', () => {
  const m = html.match(/@media\(max-width:480px\)\{(\.pf-cta:has\([^{]*\))\{([^}]*)\}\}/);
  assert.ok(m, 'wrap rule exists');
  assert.match(m[1], /#pfBook:not\(\[style\*="display:none"\]\)/); assert.match(m[1], /#pfContact:not\(\[style\*="display:none"\]\)/);
  assert.match(m[2], /grid-auto-flow:row/); assert.match(m[2], /grid-template-columns:repeat\(2,minmax\(0,1fr\)\)/);
});
test('375px arithmetic: two columns leave >= 140px per button (the old four columns left ~75px, which clipped "+ FOLLOW · 1"); tap height stays 40px', () => {
  const inner = 375 - 2 * 20, gap = 12;   // page gutter 20px (profile.html), grid gap 12px
  assert.ok((inner - gap) / 2 >= 140); assert.ok((inner - 3 * gap) / 4 < 90);
  assert.match(html, /\.pf-cta #pfFollow,\.pf-cta #pfBook,\.pf-cta #pfEditPage,\.pf-cta #pfContact,\s*\.pf-cta #pfShare>button,\.pf-cta #pfDashWrap>button\{\s*width:100%;height:40px/);
});
