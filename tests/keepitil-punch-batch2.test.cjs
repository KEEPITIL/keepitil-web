// KEEPITIL punch list batch 2 (2026-12-11 audit). Run: node --test tests/keepitil-punch-batch2.test.cjs
// 1. Home: every supabase.createClient(url, key) for the same project returns ONE client (no "Multiple GoTrueClient instances detected").
// 2. /connect/ search field is at least 24px tall (it was 19px inside its label).
// 3. The radio volume slider no longer sets the deprecated unprefixed `appearance: slider-vertical` (Chrome warns on every page with the radio).
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const ROOT = process.env.AP_ROOT || path.resolve(__dirname, '..');
const read = (f) => fs.readFileSync(path.join(ROOT, f), 'utf8');
const URL1 = 'https://ovmqtzjfpzrbzrlkxwgw.supabase.co';

function page() {   // a fake library that counts how many real clients get built
  const made = [], w = { supabase: { createClient: (u, k, o) => { const c = { u, k, o, auth: {} }; made.push(c); return c; } } };
  w.window = w; vm.createContext(w); vm.runInContext(read('assets/js/kil-sb-single.js'), w); return { w, made };
}

test('same url + key -> the SAME client, however many callers (home inline x2, events strip, saves, shell, notify)', () => {
  const { w, made } = page();
  const a = w.supabase.createClient(URL1, 'k'), b = w.supabase.createClient(URL1, 'k'), c = w.supabase.createClient(URL1, 'k');
  assert.equal(a, b); assert.equal(b, c); assert.equal(made.length, 1);
});
test('NEGATIVE CONTROLS: another project or key, or a call with its own options, still gets its own client', () => {
  const { w, made } = page();
  const a = w.supabase.createClient(URL1, 'k'), other = w.supabase.createClient('https://other.supabase.co', 'k'), key2 = w.supabase.createClient(URL1, 'k2'), opt = w.supabase.createClient(URL1, 'k', { auth: { persistSession: false } });
  assert.notEqual(a, other); assert.notEqual(a, key2); assert.notEqual(a, opt); assert.equal(made.length, 4);
  assert.deepEqual(made[3].o, { auth: { persistSession: false } }, 'the options reach the library untouched');
});
test('loading the file twice does not wrap it twice; a page without the library does nothing', () => {
  const { w, made } = page(); vm.runInContext(read('assets/js/kil-sb-single.js'), w);
  assert.equal(w.supabase.createClient(URL1, 'k'), w.supabase.createClient(URL1, 'k')); assert.equal(made.length, 1);
  const bare = { window: {} }; bare.window = bare; vm.createContext(bare); vm.runInContext(read('assets/js/kil-sb-single.js'), bare); assert.equal(bare.supabase, undefined);
});
test('home loads it right after the self-hosted library and before every inline caller; it carries a content-hash stamp', () => {
  const h = read('index.html'), lib = h.indexOf('/assets/js/vendor/supabase-js.min.js'), one = h.indexOf('/assets/js/kil-sb-single.js'), firstCall = h.indexOf('supabase.createClient(');
  assert.ok(lib > 0 && one > lib && firstCall > one, 'library, then the one-client file, then the first createClient');
  assert.match(h, /\/assets\/js\/kil-sb-single\.js\?v=h[0-9a-f]{8}"/);
  assert.equal((h.match(/kil-sb-single\.js/g) || []).length, 1);
});
test('/connect/ search: the input is at least 24px tall and the label keeps the bar close to its old height', () => {
  const h = read('connect/index.html');
  assert.match(h, /\.search input\{[^}]*min-height:24px/);
  assert.match(h, /\.search\{flex:1;min-width:200px;[^}]*padding:8px 16px/);
  assert.match(h, /@media \(pointer:coarse\)\{[\s\S]*?\.search\{min-height:44px\}/, 'touch screens keep their 44px bar');
});
test('radio volume slider: the stylesheet text never contains slider-vertical; only a runtime Safari check (CSS.supports font -apple-system-body) appends it', () => {
  const js = read('assets/js/keepitil-radio.js'), lines = js.split('\n').filter((l) => /slider-vertical/.test(l.replace(/\/\*.*?\*\//g, '')));
  assert.equal(lines.length, 1, 'one place only');
  assert.match(lines[0], /CSS\.supports\('font','-apple-system-body'\)/, 'guarded at run time on that same line');
  assert.match(js, /\.kr-volpop \.kr-vol\{'\s*\+\s*'writing-mode:vertical-lr;direction:rtl;width:26px;height:96px/);
  assert.doesNotMatch(js, /@supports[^\n]*slider-vertical/);
});
