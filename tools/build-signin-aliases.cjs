// Writes login.html and signin.html: the same sign-in page as apply.html, served at /login and /signin (Joe: no redirects).
// They are byte copies of apply.html except robots (noindex, so only /apply is indexed; the canonical already points at /apply).
// Run: node tools/build-signin-aliases.cjs   (tests/signin-aliases.test.cjs fails when a copy has drifted from apply.html)
'use strict';
const fs = require('fs'), path = require('path');
const ROOT = path.resolve(__dirname, '..');
const ALIASES = ['login.html', 'signin.html'];
function build(apply) {
  if (!/<meta name="robots" content="index,follow">/.test(apply)) throw new Error('apply.html robots meta changed; update tools/build-signin-aliases.cjs');
  return apply.replace('<meta name="robots" content="index,follow">', '<meta name="robots" content="noindex,follow">');
}
module.exports = { build, ALIASES };
if (require.main === module) {
  const out = build(fs.readFileSync(path.join(ROOT, 'apply.html'), 'utf8'));
  for (const f of ALIASES) fs.writeFileSync(path.join(ROOT, f), out);
  console.log('wrote ' + ALIASES.join(', '));
}
