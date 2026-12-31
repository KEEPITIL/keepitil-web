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

async function page(body, { app = true, path = '/event?e=x', store = {}, delivery = null } = {}) {
  const dom = new JSDOM(`<!doctype html><html${app ? ' class="kil-app"' : ''}${delivery ? ` data-kil-event-delivery="${delivery}"` : ''}><head></head><body>${body}</body></html>`, { url: 'https://keepitil.com' + path, runScripts: 'outside-only' });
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
const IN = { 'kil-age-gate-v1': '18+' };
test('ticket links (server said in-person): a non-partner outside host becomes ONE "Tickets sold by the organizer" line and the leaving line goes; a partner link stays', async () => {
  const o = { store: IN, delivery: 'in_person' };
  const p = await page('<div id="row"><a class="cta cta-tix" data-kt="ticket_click" href="https://seatgeek.com/e/1">Get tickets</a><a class="cta cta-vip" data-kt="vip_click" href="https://seatgeek.com/e/1">VIP</a></div><p id="ev-leaving">Opens seatgeek.com</p>', o);
  assert.equal(p.d.querySelectorAll('.kil-tix-note').length, 1); assert.equal(p.d.querySelector('.kil-tix-note').textContent, 'Tickets sold by the organizer');
  assert.equal(p.d.getElementById('ev-leaving'), null);
  for (const a of p.d.querySelectorAll('#row a')) assert.equal(shown(p, a), false);
  const q = await page('<a class="cta-tix" id="t" href="https://posh.vip/e/abc">Tickets</a><p id="ev-leaving">x</p>', o);
  assert.ok(shown(q, q.d.getElementById('t'))); assert.ok(q.d.getElementById('ev-leaving')); assert.equal(q.d.querySelector('.kil-tix-note'), null);
  const own = await page('<div id="ev-tixfoot"><button id="tf-buy">Buy tickets</button></div><a class="cta-tix" id="t" href="#sec-tickets">Buy tickets</a>', o);
  assert.ok(shown(own, own.d.getElementById('t'))); assert.ok(shown(own, own.d.getElementById('tf-buy')), 'in-person: the site\'s own Buy (Stripe, in the Safari view) stays');
});
test('3.1.3(e) in-person only (Echo): a server-ONLINE event shows no Buy and no ticket link of any kind, only "Get tickets on keepitil.com" (no link); a tap goes nowhere', async () => {
  const body = '<section id="ev-tickets"><div class="tixrow">GA</div><div class="tixrow free">Free</div></section><div id="ev-tixfoot"><button id="tf-buy">Buy tickets</button></div>'
    + '<a class="cta cta-tix" id="own" href="#sec-tickets">Buy</a><a class="cta-tix" id="pt" href="https://posh.vip/e/1">Tickets</a><a class="cta-tix" id="ext" href="https://seatgeek.com/e/1">Tickets</a><p id="ev-leaving">x</p>';
  const p = await page(body, { store: IN, delivery: 'online' });
  for (const id of ['tf-buy', 'ev-tixfoot', 'own', 'pt', 'ext']) assert.equal(shown(p, p.d.getElementById(id)), false, id);
  assert.equal(shown(p, p.d.querySelector('.tixrow:not(.free)')), false); assert.ok(shown(p, p.d.querySelector('.tixrow.free')), 'free RSVP rows stay');
  const n = p.d.getElementById('kil-online-tix'); assert.equal(n.textContent, 'Get tickets on keepitil.com'); assert.equal(n.querySelector('a'), null); assert.equal(n.closest('a'), null);
  assert.equal(click(p, p.d.getElementById('pt')).defaultPrevented, true); assert.equal(p.d.getElementById('kil-leaving'), null); assert.deepEqual(p.nav, []);
  // page text that SAYS livestream does not matter: only the server answer does
  const t = await page('<div id="ev-venue">Livestream</div><a class="cta-tix" id="x" href="https://seatgeek.com/e/1">x</a>', { store: IN, delivery: 'in_person' });
  assert.equal(shown(t, t.d.getElementById('x')), false); assert.equal(t.d.querySelectorAll('.kil-tix-note').length, 1, 'treated by the server answer (in-person), not the word "Livestream"');
});
test('no server answer yet (or none at all): Buy and outside ticket links are held (fail closed); the answer arriving later releases or blocks them', async () => {
  const body = '<div id="ev-tixfoot"><button id="tf-buy">Buy tickets</button></div><a class="cta-tix" id="pt" href="https://posh.vip/e/1">Tickets</a>';
  const p = await page(body, { store: IN });
  assert.equal(shown(p, p.d.getElementById('tf-buy')), false); assert.equal(p.d.getElementById('pt').style.visibility, 'hidden');
  assert.equal(click(p, p.d.getElementById('pt')).defaultPrevented, true); assert.equal(p.d.getElementById('kil-leaving'), null, 'no way out before the answer');
  p.d.documentElement.setAttribute('data-kil-event-delivery', 'in_person'); p.d.dispatchEvent(new p.w.CustomEvent('kil:event-delivery'));
  assert.ok(shown(p, p.d.getElementById('tf-buy'))); assert.equal(p.d.getElementById('pt').style.visibility, '');
  click(p, p.d.getElementById('pt')); assert.ok(p.d.getElementById('kil-leaving'), 'in-person partner: the leaving note');
  const q = await page(body, { store: IN });
  q.d.documentElement.setAttribute('data-kil-event-delivery', 'online'); q.d.dispatchEvent(new q.w.CustomEvent('kil:event-delivery'));
  assert.equal(shown(q, q.d.getElementById('tf-buy')), false); assert.ok(q.d.getElementById('kil-online-tix'));
});
test('off the event page (Discover cards, profiles): outside ticket buttons are hidden and a tap goes nowhere; site links stay', async () => {
  const p = await page('<div class="evx-actions"><a class="cta-tix" id="pt" href="https://posh.vip/e/1">Tickets</a><a class="cta-tix" id="in" href="/event?e=x">Details</a></div>', { path: '/', store: IN });
  assert.equal(shown(p, p.d.getElementById('pt')), false); assert.ok(shown(p, p.d.getElementById('in')));
  assert.equal(click(p, p.d.getElementById('pt')).defaultPrevented, true); assert.equal(p.d.getElementById('kil-leaving'), null);
});
test('kil-event-policies.js sets the delivery from the SERVER answer: online link -> online; answered with no online link AND a venue on the server record -> in_person; anything else -> unknown', async () => {
  const P = readFileSync(join(root, 'assets/js/kil-event-policies.js'), 'utf8');
  const dom = new JSDOM('<!doctype html><html><body><div id="pol"></div></body></html>', { url: 'https://keepitil.com/event?e=x', runScripts: 'outside-only' }); const w = dom.window; wins.push(w);
  w.eval(P); const K = w.KilEventPolicies; const seen = []; w.document.addEventListener('kil:event-delivery', (e) => seen.push(e.detail.delivery));
  const sb = (ans) => ({ rpc: () => Promise.resolve(ans) });
  const ANS = { age_policy: null, refund_policy: null, online_url: null }, ROW = { venue: 'The Echo', city: 'Los Angeles' };
  const attr = () => w.document.documentElement.getAttribute('data-kil-event-delivery');
  assert.equal(await K.check(sb({ data: { ...ANS, online_url: 'https://stream.example/x' } }), 'x', ROW), 'online');
  assert.equal(await K.check(sb({ data: { ...ANS, age_policy: '21_plus' } }), 'x', ROW), 'in_person'); assert.equal(attr(), 'in_person');
  assert.equal(await K.check(sb({ error: { message: 'nope' } }), 'x', ROW), 'unknown'); assert.equal(attr(), 'unknown', 'a later bad answer takes in_person away again');
  assert.equal(await K.check(sb({ data: null }), 'x', ROW), 'unknown');
  assert.equal(await K.check({ rpc: () => Promise.reject(new Error('net')) }, 'x', ROW), 'unknown');
  await K.load(sb({ data: { ...ANS, online_url: 'https://stream.example/x' } }), 'x', w.document.getElementById('pol'), ROW);
  assert.equal(attr(), 'online');
  assert.deepEqual(seen, ['online', 'in_person', 'unknown', 'unknown', 'unknown', 'online']);
  // Echo 12-31: none of these proves a physical event, so each one holds Buy (unknown), venue or not
  for (const [name, ans] of [['{data:{}}', { data: {} }], ['{data:[]}', { data: [] }], ["{data:{error:'not_found'}}", { data: { error: 'not_found' } }], ['{data:{online_url:0}}', { data: { online_url: 0 } }]]) {
    w.document.documentElement.setAttribute('data-kil-event-delivery', 'in_person');
    assert.equal(await K.check(sb(ans), 'x', ROW), 'unknown', name); assert.equal(attr(), 'unknown', name + ' (attribute)');
  }
  assert.equal(await K.check(sb({ data: { ...ANS } }), 'x'), 'unknown', 'a good answer but no server record: no venue, so not in_person');
  assert.equal(await K.check(sb({ data: { ...ANS } }), 'x', { venue: '  ' }), 'unknown', 'a blank venue is no venue');
  await K.load(sb({ data: { ...ANS } }), 'x', w.document.getElementById('pol')); assert.equal(attr(), 'unknown', 'load without the record');
  await K.load(sb({ data: { ...ANS } }), 'x', w.document.getElementById('pol'), ROW); assert.equal(attr(), 'in_person', 'load with the record');
  const ep = readFileSync(join(root, 'assets/js/event-page.js'), 'utf8');
  assert.match(ep, /if\(!x\.is_external\) window\.KilEventPolicies\.load\(sb, ev\.slug, \$\('ev-policy'\), x\); else window\.KilEventPolicies\.check\(sb, ev\.slug, x\);/, 'imported events get the answer too, and both hand over the server record x');
  assert.doesNotMatch(readFileSync(join(root, 'assets/js/kil-app.js'), 'utf8'), /livestream|webinar|virtual/i, 'no client guess from page words');
  assert.doesNotMatch(P, /livestream|webinar|virtual|zoom/i, 'and none in the policies file either');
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
  const p = await page('<div id="host"></div>', { store: OK, delivery: 'in_person' });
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
  const i = sh.indexOf("_kaLoad('/assets/js/kil-app.js?v="); assert.ok(i > 0, 'the shell loads kil-app.js');
  const block = sh.slice(sh.lastIndexOf('try{ var _de=document.documentElement;', i), i);
  assert.match(block, /if\(_de\.classList\.contains\('kil-app'\) && !window\.__kilAppLoad\)/, 'only in the app');
  assert.match(block, /\/\\bKeepitilApp\\\/\/\.test\(navigator\.userAgent/, 'UA fallback matches the app (appendUserAgent KeepitilApp/1.0)');
  assert.match(block, /if\(_ag!=='18\+'\)\{ _de\.classList\.add\('kil-age-pending'\)/);
  assert.equal((sh.match(/kil-app\.js\?v=/g) || []).length, 1);
  const kv = /kil-app\.js\?v=(\w+)/.exec(sh)[1], sv = /keepitil-shell\.js\?v=(\w+)/.exec(readFileSync(join(root, 'index.html'), 'utf8'))[1];
  assert.equal(kv, sv, 'kil-app.js carries the same stamp as the shell (Duet #753)');
});
// Run the shell's own in-app loader block (copied from keepitil-shell.js, not re-typed) in jsdom with script loads that fail or never start.
function loaderPage({ fail = 0, boots = false } = {}) {
  const sh = readFileSync(join(root, 'keepitil-shell.js'), 'utf8');
  const a = sh.indexOf('try{ var _de=document.documentElement;'), b = sh.indexOf('\n  }catch(e){}', a) + '\n  }catch(e){}'.length;
  const dom = new JSDOM('<!doctype html><html class="kil-app"><head></head><body><main>x</main></body></html>', { url: 'https://keepitil.com/', runScripts: 'outside-only' });
  const w = dom.window; wins.push(w); const loads = []; const timers = [];
  w.setTimeout = (fn, ms) => { timers.push([fn, ms]); return timers.length; };
  const realAppend = w.HTMLHeadElement.prototype.appendChild;
  w.HTMLHeadElement.prototype.appendChild = function (el) {
    if (el.tagName === 'SCRIPT') { loads.push(el.src); if (loads.length <= fail) el.onerror && el.onerror(); else if (boots) w.KilApp = { ready: true }; return el; }
    return realAppend.call(this, el);
  };
  w.eval(sh.slice(a, b));
  const de = w.document.documentElement;
  return { w, loads, timers, pending: () => de.classList.contains('kil-age-pending'), loading: () => de.classList.contains('kil-app-loading'), fail: () => w.document.getElementById('kil-app-fail') };
}
test('fail CLOSED (Duet #756): the page is hidden until kil-app.js has run, even with the 18+ answer already on the device; one retry', () => {
  const p = loaderPage({ fail: 1, boots: true });
  assert.equal(p.loads.length, 2); assert.match(p.loads[1], /kil-app\.js\?v=\w+&r=1$/);
  assert.equal(p.loading(), true, 'hidden from the first frame'); assert.equal(p.w.document.getElementById('kil-app-loading-style').textContent.includes('body>*:not(#kil-app-fail){visibility:hidden!important}'), true);
  p.timers.forEach(([fn]) => fn()); assert.equal(p.fail(), null, 'kil-app ran: the 8 s timer draws nothing');
});
test('fail CLOSED: two failed loads -> "Couldn\u2019t load" + Try again, page stays hidden (no unhide, so no ungated shop / AI / games)', () => {
  const p = loaderPage({ fail: 2 });
  assert.equal(p.loads.length, 2); const o = p.fail(); assert.ok(o, 'the screen is drawn');
  assert.equal(o.querySelector('p').textContent, 'Couldn\u2019t load'); const b = o.querySelector('button'); assert.equal(b.textContent, 'Try again'); assert.equal(b.type, 'button');
  assert.equal(o.getAttribute('role'), 'alert'); assert.equal(o.parentNode, p.w.document.body);
  assert.equal(p.loading(), true, 'still hidden'); assert.equal(p.pending(), true, '18+ gate still pending');
  p.timers.forEach(([fn]) => fn()); assert.equal(p.w.document.querySelectorAll('#kil-app-fail').length, 1, 'never drawn twice');
  assert.match(readFileSync(join(root, 'keepitil-shell.js'), 'utf8'), /b\.addEventListener\('click', function\(\)\{ location\.reload\(\); \}\);/, 'Try again reloads');
  assert.doesNotMatch(readFileSync(join(root, 'keepitil-shell.js'), 'utf8'), /_kaOff|classList\.remove\('kil-age-pending'\)/, 'the shell never unhides on its own');
});
test('fail CLOSED: loaded but not run within 8 s -> the screen; kil-app.js arriving LATE removes it and shows the page normally', async () => {
  const p = loaderPage({ fail: 0, boots: false });
  assert.equal(p.fail(), null); const t = p.timers.find(([, ms]) => ms === 8000); assert.ok(t, 'an 8 s timer'); t[0]();
  assert.ok(p.fail()); assert.equal(p.loading(), true);
  p.w.eval(readFileSync(join(root, 'assets/js/kil-app.js'), 'utf8'));
  await new Promise((r) => (p.w.document.readyState !== 'loading' ? r() : p.w.document.addEventListener('DOMContentLoaded', () => r())));
  assert.equal(p.fail(), null, 'late load: screen removed'); assert.equal(p.loading(), false, 'page shown'); assert.equal(p.w.KilApp.ready, true);
  assert.ok(p.w.document.getElementById('kil-age-gate'), 'and runs normally: the 18+ question is up');
  t[0](); assert.equal(p.fail(), null, 'a later timer does not bring it back');
});
test('script form submits (form.submit / requestSubmit) follow the same route check in the app', async () => {
  const p = await page('<form id="f1" action="/shop/cart"></form><form id="f2" action="/apply"></form><form id="f3"><button id="b3" formaction="https://buy.stripe.com/x">pay</button></form><form id="f4" action="https://www.amazon.com/dp/1"></form>', { path: '/', store: OK });
  const F = p.w.HTMLFormElement.prototype; assert.equal(F.submit.__kilApp, true, 'wrapped at boot'); assert.equal(F.requestSubmit.__kilApp, true);
  const sent = []; F.submit = function () { sent.push(['submit', this.id]); }; F.requestSubmit = function (s) { sent.push(['requestSubmit', this.id, s && s.id]); };
  p.w.KilApp.guardForms(p.w); p.w.KilApp.guardForms(p.w);
  const $ = (id) => p.d.getElementById(id);
  $('f1').submit(); $('f4').submit(); $('f2').submit(); $('f3').requestSubmit($('b3')); $('f1').requestSubmit(); $('f2').requestSubmit();
  assert.deepEqual(sent, [['submit', 'f2'], ['requestSubmit', 'f2', undefined]], '/shop, amazon, and a stripe formaction never go; /apply does');
  $('f2').setAttribute('action', '/games/x'); $('f2').submit(); assert.equal(sent.length, 2, 'an action changed by script is checked at submit time');
});
test('window.open and form submits follow the link rules in the app: hidden pages and store / payment hosts never open; others do', async () => {
  const p = await page('<form id="f1" action="/shop/cart"><button id="b1">go</button></form><form id="f2" action="/apply"></form><form id="f3"><button id="b3" formaction="https://buy.stripe.com/x">pay</button></form>', { path: '/', store: OK });
  const opened = []; p.w.KilApp.guardOpen.call(null, p.w);
  const sub = (f, submitter) => { const ev = new p.w.SubmitEvent('submit', { bubbles: true, cancelable: true, submitter }); f.dispatchEvent(ev); return ev.defaultPrevented; };
  assert.equal(sub(p.d.getElementById('f1')), true, '/shop form blocked'); assert.equal(sub(p.d.getElementById('f2')), false, '/apply allowed');
  assert.equal(sub(p.d.getElementById('f3'), p.d.getElementById('b3')), true, 'a formaction to stripe.com is blocked');
  // window.open: re-wrap a recording open (jsdom has none) to see what goes through
  delete p.w.open; p.w.open = function (u) { opened.push(u); return {}; }; p.w.KilApp.guardOpen(p.w);
  assert.equal(p.w.open('https://www.illestratedlifestyle.com/x'), null); assert.equal(p.w.open('/games/x'), null);
  assert.deepEqual(p.w.open('https://ra.co/events/1'), {}); assert.deepEqual(opened, ['https://ra.co/events/1']);
  p.w.KilApp.guardOpen(p.w); p.w.open('/connect/'); assert.equal(opened.length, 2, 'wrapping twice does not double-wrap');
  const web = await page('<form id="f" action="/shop/"></form>', { app: false });
  assert.equal(sub.call(null, web.d.getElementById('f')), false, 'website: forms untouched');
});
