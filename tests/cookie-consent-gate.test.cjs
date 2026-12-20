'use strict';
// #169 redone on the current shell (KODE 2026-12-19): GA4 + Clarity load ONLY after a stored Accept; GPC / DNT never load and never see a banner; decline removes the cookies.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const { JSDOM } = require('jsdom');
const ROOT = path.join(__dirname, '..');
const SHELL = fs.readFileSync(path.join(ROOT, 'keepitil-shell.js'), 'utf8');
const A = SHELL.indexOf('function __kilClarityAllowed'), B = SHELL.indexOf('/* gtag() must exist BEFORE');
const C = SHELL.indexOf("var __KIL_CONSENT_KEY"), D = SHELL.indexOf('  try{\n    document.addEventListener(\'click\'');
assert.ok(A > 0 && B > A && C > B && D > C, 'blocks found');
const CODE = SHELL.slice(A, B) + '\n' + SHELL.slice(C, D);

function page({ consent, nav = {}, cookies = '' } = {}) {
  const dom = new JSDOM('<!doctype html><head></head><body></body>', { url: 'https://keepitil.com/', runScripts: 'outside-only', pretendToBeVisual: true });
  const w = dom.window;
  w.innerWidth = 1280;
  Object.keys(nav).forEach((k) => Object.defineProperty(w.navigator, k, { value: nav[k], configurable: true }));
  if (consent) w.localStorage.setItem('kil_cookie_consent', consent);
  if (cookies) cookies.split(';').forEach((c) => { w.document.cookie = c.trim() + '; path=/'; });
  w.eval(CODE);
  const hosts = () => [...w.document.querySelectorAll('script[src]')].map((s) => new URL(s.src).host);
  return { w, hosts, banner: () => w.document.getElementById('kil-consent'), start: () => w.eval('__kilStartAnalytics()') };
}

test('no stored choice: banner with equal Accept / No thanks buttons, and NOTHING loads', () => {
  const p = page(); p.start();
  assert.ok(p.banner()); assert.deepEqual(p.hosts(), []);
  const labels = [...p.banner().querySelectorAll('button')].map((b) => b.textContent);
  assert.deepEqual(labels, ['Accept', 'No thanks']);
});

test('Accept stores kil_cookie_consent=accepted, removes the banner and loads GA4 (and Clarity on desktop)', () => {
  const p = page(); p.start();
  p.banner().querySelector('[data-kil-consent="accepted"]').click();
  assert.equal(p.w.localStorage.getItem('kil_cookie_consent'), 'accepted'); assert.equal(p.banner(), null);
  assert.ok(p.hosts().includes('www.googletagmanager.com'));
});

test('a stored Accept loads on the next visit without a banner', () => {
  const p = page({ consent: 'accepted' }); p.start();
  assert.equal(p.banner(), null); assert.ok(p.hosts().includes('www.googletagmanager.com'));
});

test('No thanks stores declined, loads nothing and removes the analytics cookies', () => {
  const p = page({ cookies: '_ga=GA1.1.1; _ga_ZR36NRE4MT=x; _clck=1; _clsk=2; CLID=3; _cltk=4; keep=1' }); p.start();
  p.banner().querySelector('[data-kil-consent="declined"]').click();
  assert.equal(p.w.localStorage.getItem('kil_cookie_consent'), 'declined'); assert.deepEqual(p.hosts(), []);
  const left = p.w.document.cookie;
  assert.match(left, /keep=1/); assert.doesNotMatch(left, /_ga|_clck|_clsk|CLID|_cltk/);
});

test('a stored decline: no banner, nothing loads, cookies cleared', () => {
  const p = page({ consent: 'declined', cookies: '_ga=1; keep=1' }); p.start();
  assert.equal(p.banner(), null); assert.deepEqual(p.hosts(), []); assert.doesNotMatch(p.w.document.cookie, /_ga/);
});

test('GPC and DNT: no banner, nothing loads, even with a stored Accept', () => {
  for (const nav of [{ globalPrivacyControl: true }, { doNotTrack: '1' }]) {
    for (const consent of [undefined, 'accepted']) {
      const p = page({ nav, consent }); p.start();
      assert.equal(p.banner(), null, JSON.stringify(nav)); assert.deepEqual(p.hosts(), [], JSON.stringify(nav) + consent);
    }
  }
});

test('the shell wires it: load handler starts through the consent gate, never straight into the mount; footer has Cookie settings; privacy page says so', () => {
  assert.match(SHELL, /setTimeout\(__kilStartAnalytics, 0\)/);
  assert.doesNotMatch(SHELL, /setTimeout\(__kilMountAnalytics, 0\)/);
  assert.match(SHELL, /id="kil-cookie-settings"/);
  const priv = fs.readFileSync(path.join(ROOT, 'privacy.html'), 'utf8');
  assert.match(priv, /id="your-choices"/); assert.match(priv, /load only after you tap Accept/);
  for (const f of fs.readdirSync(ROOT).filter((x) => x.endsWith('.html'))) assert.doesNotMatch(fs.readFileSync(path.join(ROOT, f), 'utf8'), /googletagmanager\.com\/gtag|clarity\.ms\/tag/, f + ' loads analytics directly');
});
