// The site inside the KEEPITIL iOS app (html.kil-app, keepitil-app #103): sign-in buttons, 18+ gate, ticket links, hidden shop / AI / games links.
// On the website (no html.kil-app) the file must do nothing.   node --test assets/js/kil-app.test.mjs
import { createRequire } from 'node:module';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import test, { after } from 'node:test';
import assert from 'node:assert/strict';
const require = createRequire(import.meta.url);
const { JSDOM } = require('jsdom');
const root = join(dirname(fileURLToPath(import.meta.url)), '../..');
const SRC = readFileSync(join(root, 'assets/js/kil-app.js'), 'utf8');
const wins = [];
after(() => { for (const w of wins) w.close(); });

async function page(body, { app = true, path = '/event?e=x', store = {} } = {}) {
  const dom = new JSDOM(`<!doctype html><html${app ? ' class="kil-app"' : ''}><head></head><body>${body}</body></html>`, { url: 'https://keepitil.com' + path, runScripts: 'outside-only' });
  const w = dom.window; wins.push(w);
  for (const [k, v] of Object.entries(store)) w.localStorage.setItem(k, v);
  const nav = []; w.__nav = nav;
  w.eval(SRC.replace(/location\.href = url/g, 'window.__nav.push(url)').replace("location.replace('/')", "window.__nav.push('replace:/')"));
  if (w.document.readyState === 'loading') await new Promise((r) => w.document.addEventListener('DOMContentLoaded', r));
  return { w, d: w.document, nav };
}
const click = (p, el) => { const ev = new p.w.MouseEvent('click', { bubbles: true, cancelable: true }); el.dispatchEvent(ev); return ev; };
const shown = (p, el) => p.w.getComputedStyle(el).display !== 'none';
const OK = { 'kil-age-gate-v1': '18+' };

test('on the website (no html.kil-app) nothing changes: no style, no gate, links and buttons stay', async () => {
  const p = await page('<button id="btn-google">G</button><a id="s" href="/shop/">Shop</a><a class="cta-tix" href="https://seatgeek.com/e/1">Tickets</a>', { app: false });
  assert.equal(p.d.getElementById('kil-app-style'), null); assert.equal(p.d.getElementById('kil-age-gate'), null);
  assert.ok(shown(p, p.d.getElementById('btn-google'))); assert.ok(shown(p, p.d.getElementById('s'))); assert.equal(p.d.querySelector('.kil-tix-note'), null);
  assert.equal(click(p, p.d.getElementById('s')).defaultPrevented, false);
});
test('sign-in in the app is email + password only: Google, Apple and the "or" divider are hidden', async () => {
  const p = await page('<input id="login-id"><div>or</div><div class="social-login"><button id="btn-google">Google</button><button id="btn-apple">Apple</button></div>', { path: '/login', store: OK });
  for (const id of ['btn-google', 'btn-apple']) assert.equal(shown(p, p.d.getElementById(id)), false, id);
  assert.equal(shown(p, p.d.querySelector('.social-login')), false); assert.ok(p.d.querySelector('.social-login').previousElementSibling.classList.contains('kil-social-or'));
  assert.ok(shown(p, p.d.getElementById('login-id')));
});
test('18+ gate: first use shows it over a hidden page; "18 or older" is remembered; "under 18" is a dead end; an answered device never sees it', async () => {
  const p = await page('<main id="m">x</main>', { path: '/' });
  const g = p.d.getElementById('kil-age-gate'); assert.ok(g); assert.ok(p.d.documentElement.classList.contains('kil-age-pending'));
  assert.equal(g.getAttribute('role'), 'dialog'); assert.match(g.textContent, /Are you 18 or older\?/);
  const [yes, no] = g.querySelectorAll('button'); click(p, yes);
  assert.equal(p.w.localStorage.getItem('kil-age-gate-v1'), '18+'); assert.equal(p.d.getElementById('kil-age-gate'), null); assert.ok(!p.d.documentElement.classList.contains('kil-age-pending'));
  const u = await page('<main>x</main>', { path: '/' }); click(u, u.d.querySelectorAll('#kil-age-gate button')[1]);
  assert.equal(u.w.localStorage.getItem('kil-age-gate-v1'), 'under'); assert.match(u.d.getElementById('kil-age-gate').textContent, /can't use the app/); assert.equal(u.d.querySelectorAll('#kil-age-gate button').length, 0);
  const again = await page('<main>x</main>', { path: '/', store: { 'kil-age-gate-v1': 'under' } }); assert.ok(again.d.getElementById('kil-age-gate'), 'under 18 comes back on every page');
  const done = await page('<main>x</main>', { path: '/', store: OK }); assert.equal(done.d.getElementById('kil-age-gate'), null); assert.ok(!done.d.documentElement.classList.contains('kil-age-pending'));
});
test('ticket links: a non-partner outside host becomes ONE "Tickets sold by the organizer" line and the leaving line goes; a partner link stays', async () => {
  const p = await page('<div id="row"><a class="cta cta-tix" data-kt="ticket_click" href="https://seatgeek.com/e/1">Get tickets</a><a class="cta cta-vip" data-kt="vip_click" href="https://seatgeek.com/e/1">VIP</a></div><p id="ev-leaving">Opens seatgeek.com</p>', { store: OK });
  assert.equal(p.d.querySelectorAll('.kil-tix-note').length, 1); assert.equal(p.d.querySelector('.kil-tix-note').textContent, 'Tickets sold by the organizer');
  assert.equal(p.d.getElementById('ev-leaving'), null);
  for (const a of p.d.querySelectorAll('#row a')) assert.equal(shown(p, a), false);
  const q = await page('<a class="cta-tix" id="t" href="https://posh.vip/e/abc">Tickets</a><p id="ev-leaving">x</p>', { store: OK });
  assert.ok(shown(q, q.d.getElementById('t'))); assert.ok(q.d.getElementById('ev-leaving')); assert.equal(q.d.querySelector('.kil-tix-note'), null);
  const own = await page('<a class="cta-tix" id="t" href="#sec-tickets">Buy tickets</a>', { store: OK }); assert.ok(shown(own, own.d.getElementById('t')), 'the site\'s own checkout button stays');
  const online = await page('<div id="ev-venue">Livestream</div><a class="cta-tix" id="t" href="https://seatgeek.com/e/1">x</a>', { store: OK }); assert.ok(shown(online, online.d.getElementById('t')), 'online events are left alone');
});
test('partner interstitial: first tap asks (Cancel stays, Continue goes and is remembered per partner); look-alike hosts are not partners', async () => {
  const p = await page('<a class="cta-tix" id="t" href="https://www.eventbrite.com/e/1">Tickets</a>', { store: OK });
  assert.equal(click(p, p.d.getElementById('t')).defaultPrevented, true);
  const box = p.d.getElementById('kil-leaving'); assert.ok(box); assert.match(box.textContent, /sold by Eventbrite\. KEEPITIL does not process that payment\./);
  click(p, [...box.querySelectorAll('button')].find((b) => b.textContent === 'Cancel')); assert.equal(p.d.getElementById('kil-leaving'), null); assert.deepEqual(p.nav, []);
  click(p, p.d.getElementById('t')); click(p, [...p.d.querySelectorAll('#kil-leaving button')].find((b) => b.textContent === 'Continue'));
  assert.deepEqual(p.nav, ['https://www.eventbrite.com/e/1']); assert.equal(p.w.localStorage.getItem('kil-partner-ok:Eventbrite'), '1');
  click(p, p.d.getElementById('t')); assert.equal(p.d.getElementById('kil-leaving'), null); assert.deepEqual(p.nav, ['https://www.eventbrite.com/e/1', 'https://www.eventbrite.com/e/1'], 'second time: straight through');
  const K = p.w.KilApp;
  for (const h of ['https://evilposh.vip/x', 'https://posh.vip.evil.example/x', 'http://posh.vip/x', 'https://u:p@posh.vip/x', 'https://posh.vip:8443/x']) assert.equal(K.partnerFor(h), null, h);
  for (const [h, n] of [['https://posh.vip/e', 'Posh'], ['https://ra.co/events/1', 'Resident Advisor'], ['https://dice.fm/event/x', 'DICE']]) assert.equal(K.partnerFor(h), n);
});
test('shop, services, early access, games, Earn, the app catalog, store/affiliate hosts and the AI chat are hidden in the app; a tap does nothing; their pages go home', async () => {
  const links = ['/shop/', '/services', '/early-access', '/games/aow/', '/earn/', '/app/', '/apps/', 'https://keepitil.com/shop/x', 'https://www.illestratedlifestyle.com/collections/all', 'https://x.myshopify.com/', 'https://buy.stripe.com/abc', 'https://www.amazon.com/?tag=x', 'https://freecash.com/r/x'];
  const keep = ['/apply', '/event?e=x', '/connect/', '/radio/', 'https://ra.co/x', '/approve'];
  const p = await page(links.map((h, i) => `<a id="h${i}" href="${h}">x</a>`).join('') + keep.map((h, i) => `<a id="k${i}" href="${h}">y</a>`).join('') + '<div id="kilo-btn">AI</div>', { path: '/', store: OK });
  links.forEach((h, i) => { assert.equal(shown(p, p.d.getElementById('h' + i)), false, h); assert.equal(click(p, p.d.getElementById('h' + i)).defaultPrevented, true, h); });
  keep.forEach((h, i) => assert.ok(shown(p, p.d.getElementById('k' + i)), h));
  assert.equal(shown(p, p.d.getElementById('kilo-btn')), false, 'Echo AI chat hidden');
  for (const path of ['/shop/', '/games/', '/earn/', '/app/', '/early-access']) assert.deepEqual((await page('', { path, store: OK })).nav, ['replace:/'], path);
  assert.deepEqual((await page('', { path: '/apply', store: OK })).nav, [], '/apply is not /app');
});
test('links added later (the event page renders after load) are handled too', async () => {
  const p = await page('<div id="host"></div>', { store: OK });
  const a = p.d.createElement('a'); a.className = 'cta-tix'; a.href = 'https://ticketmaster.com/e/1'; a.textContent = 'Tickets'; p.d.getElementById('host').appendChild(a);
  const s = p.d.createElement('a'); s.href = '/shop/'; p.d.getElementById('host').appendChild(s);
  await new Promise((r) => setTimeout(r, 0));
  assert.equal(p.d.querySelectorAll('.kil-tix-note').length, 1); assert.equal(shown(p, s), false);
});
test('source guards: no HTML string sinks, no third-party calls, no CAPTCHA, the default app-config.json is a narrow-only v1 answer', async () => {
  assert.doesNotMatch(SRC, /innerHTML|outerHTML|insertAdjacentHTML|document\.write|fetch\(|XMLHttpRequest|eval\(/);
  const cfg = JSON.parse(readFileSync(join(root, 'app-config.json'), 'utf8'));
  assert.deepEqual(cfg, { v: 1, safeMode: false, blockedPaths: [], message: '' });
});
test('the shared shell loads kil-app.js only inside the app (html.kil-app, or the KeepitilApp user agent) and hides the page until the 18+ answer', () => {
  const sh = readFileSync(join(root, 'keepitil-shell.js'), 'utf8');
  const i = sh.indexOf("_ka.src='/assets/js/kil-app.js?v="); assert.ok(i > 0, 'the shell loads kil-app.js');
  const block = sh.slice(sh.lastIndexOf('try{ var _de=document.documentElement;', i), i);
  assert.match(block, /if\(_de\.classList\.contains\('kil-app'\) && !window\.__kilAppLoad\)/, 'only in the app');
  assert.match(block, /\/\\bKeepitilApp\\\/\/\.test\(navigator\.userAgent/, 'UA fallback matches the app (appendUserAgent KeepitilApp/1.0)');
  assert.match(block, /if\(_ag!=='18\+'\)\{ _de\.classList\.add\('kil-age-pending'\)/);
  assert.equal((sh.match(/kil-app\.js\?v=/g) || []).length, 1);
});
