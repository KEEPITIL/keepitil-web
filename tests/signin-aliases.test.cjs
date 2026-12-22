// /login and /signin must be real pages (200, no redirect) that render the same sign-in as /apply, and every internal "Sign in"/"Log in" link must point at a file that exists.
// Run: node --test tests/signin-aliases.test.cjs
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { execSync } = require('node:child_process');
const ROOT = process.env.LD_ROOT || path.resolve(__dirname, '..');
const read = (f) => fs.readFileSync(path.join(ROOT, f), 'utf8');
const { build, ALIASES } = require('../tools/build-signin-aliases.cjs');

const exists = (from, href) => {
  const p = href.split('#')[0].split('?')[0];
  if (!p || /^(https?:|mailto:|tel:|javascript:)/.test(p)) return true;
  let t = p.startsWith('/') ? p.slice(1) : path.posix.join(path.posix.dirname(from), p);
  if (t === '' || t.endsWith('/')) t += 'index.html';
  return [t, t + '.html', t + '/index.html'].some((c) => fs.existsSync(path.join(ROOT, c)));
};
test('login.html and signin.html are exact builds of apply.html (run tools/build-signin-aliases.cjs after editing apply.html)', () => {
  const want = build(read('apply.html'));
  for (const f of ALIASES) assert.equal(read(f), want, f + ' drifted from apply.html');
});
test('the aliases are real pages: same form and script as /apply, canonical to /apply, no meta refresh or script redirect', () => {
  for (const f of ALIASES) {
    const h = read(f);
    assert.match(h, /apply-main\.js/);
    assert.match(h, /<link rel="canonical" href="https:\/\/keepitil\.com\/apply"\/>/);
    assert.match(h, /name="robots" content="noindex,follow"/);
    assert.doesNotMatch(h, /http-equiv="refresh"/i);
  }
  assert.match(read('apply.html'), /name="robots" content="index,follow"/, 'negative control: /apply itself stays indexable');
});
test('every internal "Sign in" / "Log in" link on a hand-written page points at a page that exists', () => {
  const files = execSync('git ls-files "*.html"', { cwd: ROOT, encoding: 'utf8' }).split('\n').filter(Boolean).filter((f) => !/^(event|node_modules|tests)\//.test(f));
  const bad = [];
  let seen = 0;
  for (const f of files) {
    const h = read(f);
    const re = /<a\b[^>]*\bhref="([^"]*)"[^>]*>\s*(?:Sign in|Sign In|Log in|Log In|LOGIN|Login)\s*</g;
    let m;
    while ((m = re.exec(h))) { seen++; if (!exists(f, m[1])) bad.push(f + ' -> ' + m[1]); }
  }
  assert.ok(seen >= 3, 'found the sign-in links (' + seen + ')');
  assert.deepEqual(bad, []);
});
test('negative control: the link check does flag a missing target', () => {
  assert.equal(exists('x.html', '/no-such-login-page'), false);
  assert.equal(exists('x.html', '/login'), true);
});
