// node --test assets/js/earn-on-create.test.mjs   (jsdom)
//
// Joe's structure ruling 2026-12-07: the nav is Discover, Connect, Create, Culture, Profile. The Earn
// lanes (affiliate and referral partner programmes) live INSIDE /create/ as the #earn section, and
// /earn/ forwards there so old links keep working. Creator rewards stay removed (Joe 2026-12-05).
// Replaces earn-cleanup.test.mjs, whose page no longer exists; the Kit and Shop rules it guarded
// (Joe 2026-11-20: Kit is a slide INSIDE the carousel; Shop is reached from it) are checked here.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { JSDOM } from 'jsdom';

const read = (p) => readFileSync(new URL('../../' + p, import.meta.url), 'utf8');
const CREATE = read('create/index.html');
const STUB = read('earn/index.html');
const PAINT = read('assets/js/pages/create-earn.js');
const markup = (h) => h.replace(/<!--[\s\S]*?-->/g, '').replace(/<script\b[^>]*>[\s\S]*?<\/script>/g, '').replace(/<style\b[^>]*>[\s\S]*?<\/style>/g, '');

export function earnProblems(html) {
  const out = [];
  const doc = new JSDOM(markup(html)).window.document;
  const sec = doc.getElementById('earn');
  if (!sec) return ['no #earn section on /create/'];
  const hub = doc.getElementById('createHub');
  if (!hub || !(hub.compareDocumentPosition(sec) & 4)) out.push('#earn is not after the Create hub');
  if ((sec.querySelector('h2') || {}).textContent !== 'EARN') out.push('heading is not EARN');
  const lanes = [...sec.querySelectorAll('.earn-lane b')].map((b) => b.textContent.trim());
  if (JSON.stringify(lanes) !== '["Affiliate","Referral"]') out.push('lanes: ' + lanes.join(','));
  if (/creator rewards?|rewards rail/i.test(sec.textContent)) out.push('creator rewards copy is back');
  const grid = sec.querySelector('#affGrid');
  if (!grid) { out.push('no #affGrid carousel'); return out; }
  const kit = grid.querySelector('#kitAffiliate');
  if (!kit) out.push('Kit is not a slide inside #affGrid');
  else {
    if (kit.getAttribute('href') !== 'https://partners.kit.com/9goaxz09kexk') out.push('Kit href changed');
    if (!/\bsponsored\b/.test(kit.getAttribute('rel') || '')) out.push('Kit lost rel=sponsored');
    if (!/Affiliate link/.test(kit.textContent)) out.push('Kit disclosure missing');
  }
  if ((html.match(/partners\.kit\.com/g) || []).length !== 1) out.push('Kit link count != 1');
  const shop = grid.querySelector('#earnShopCard');
  if (!shop || shop.getAttribute('href') !== '/shop/') out.push('Shop slide missing from the carousel');
  if (doc.querySelectorAll('.aff-card').length !== grid.querySelectorAll('.aff-card').length) out.push('an affiliate card sits outside the carousel');
  if (!/<script src="\/assets\/js\/pages\/create-earn\.js\?v=h[0-9a-f]{8}"><\/script>/.test(html)) out.push('create-earn.js is not loaded');
  return out;
}

export function stubProblems(html) {
  const out = [];
  if (!/<link rel="canonical" href="https:\/\/keepitil\.com\/create\/">/.test(html)) out.push('canonical is not /create/');
  if (!/<meta http-equiv="refresh" content="0; url=https:\/\/keepitil\.com\/create\/#earn">/.test(html)) out.push('no meta refresh to /create/#earn');
  if (!/<meta name="robots" content="noindex, follow">/.test(html)) out.push('not noindex');
  if (!/kil-redirect\.js\?v=h[0-9a-f]{8}" data-to="https:\/\/keepitil\.com\/create\/#earn"/.test(html)) out.push('no kil-redirect to /create/#earn');
  if (/id="affGrid"|HOW YOU EARN|keepitil-shell\.js/.test(html)) out.push('still the old Earn page');
  return out;
}

/* Runs create-earn.js against the real /create/ markup with a fake sponsor catalog. */
function paintRun(src, html) {
  const dom = new JSDOM(markup(html), { runScripts: 'outside-only', url: 'https://keepitil.com/create/' });
  const w = dom.window;
  const cards = { freecash: 'Freecash', distrokid: 'DistroKid', posh: null, amazon: 'Amazon', 'keepitil-store': 'Store' };
  w.KIL_SPONSORS = {
    byId: (id) => (cards[id] ? { id, active: true, href: 'https://example.test/' + id } : { id, active: false }),
    card: (n, cls, o) => '<a class="' + cls + '" data-sp="' + o.sponsor.id + '" rel="noopener sponsored nofollow" href="' + o.sponsor.href + '">' + cards[o.sponsor.id] + '</a>',
  };
  w.eval(src);
  w.document.dispatchEvent(new w.Event('kil:sponsors-updated'));   // a second paint, as when the catalog changes
  return [...w.document.querySelectorAll('#affGrid > a')].map((a) => a.id || a.getAttribute('data-sp'));
}

test('/create/ has the EARN section after the hub: Affiliate and Referral lanes, Kit and Shop inside the carousel, no creator rewards', () => {
  assert.deepEqual(earnProblems(CREATE), []);
});

test('the partner paint draws active partners in order and keeps the Kit and Shop slides after a repaint', () => {
  assert.deepEqual(paintRun(PAINT, CREATE), ['freecash', 'distrokid', 'amazon', 'keepitil-store', 'kitAffiliate', 'earnShopCard']);
});

test('/earn/ forwards to /create/#earn (canonical, meta refresh, script) and is noindex', () => {
  assert.deepEqual(stubProblems(STUB), []);
});

test('no page links the retired /earn/ as a nav item, and the 404 list says Profile', () => {
  assert.doesNotMatch(read('keepitil-shell.js').slice(read('keepitil-shell.js').indexOf('var DESTINATIONS=['), read('keepitil-shell.js').indexOf('\n];', read('keepitil-shell.js').indexOf('var DESTINATIONS=['))).replace(/\/\*[\s\S]*?\*\//g, ''), /\/earn\//);
  assert.match(read('404.html'), /<a href="\/profile" [^>]*>Profile<\/a>/);
  assert.doesNotMatch(read('404.html'), /href="\/earn\/"/);
});

test('NEGATIVE CONTROLS: the checks catch a missing section, Kit outside the carousel, a dropped slide and the old Earn page', () => {
  assert.deepEqual(earnProblems('<main><section id="createHub"></section></main>'), ['no #earn section on /create/']);
  const kitOut = CREATE.replace(/(<a class="aff-card" id="kitAffiliate"[\s\S]*?<\/a>)\s*/, '').replace('<section id="earn"', '<a class="aff-card" id="kitAffiliate" href="https://partners.kit.com/9goaxz09kexk" rel="noopener sponsored">Affiliate link</a><section id="earn"');
  const k = earnProblems(kitOut);
  assert.ok(k.includes('Kit is not a slide inside #affGrid') && k.includes('an affiliate card sits outside the carousel'), k);
  assert.ok(earnProblems(CREATE.replace('<b>Referral</b>', '<b>Creator rewards</b>')).some((x) => /lanes|rewards/.test(x)));
  const noKeep = PAINT.replace('KEEP_SLIDES.forEach(function(n){ grid.appendChild(n); });', '');
  assert.ok(!paintRun(noKeep, CREATE).includes('kitAffiliate'), 'a repaint without the re-append drops Kit');
  const s = stubProblems('<!DOCTYPE html><title>EARN</title><div id="affGrid"></div><script src="/keepitil-shell.js?v=20261207a" defer></script>');
  assert.ok(s.includes('canonical is not /create/') && s.includes('still the old Earn page'), s);
});
