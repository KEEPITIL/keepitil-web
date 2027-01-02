// R7 verified-organizer badge, the page side (assets/js/kil-verified.js) in jsdom: a "Verified" pill on the event page's HOST bar and under the profile
// name ONLY when rpc('get_organizer_verified') answers true; nothing, and no error, on false / an error / a missing function (before the DRAFT SQL is applied).
// Each rule has a NEGATIVE CONTROL. SQL side: tests/organizer-verified.pglite.test.mjs.   node --test tests/verified-badge.test.cjs
const test = require('node:test'), assert = require('node:assert/strict'), fs = require('fs'), path = require('path');
const { JSDOM } = require('jsdom');
const R = (f) => fs.readFileSync(path.join(__dirname, '..', f), 'utf8');
const SRC = R('assets/js/kil-verified.js');
const load = (src = SRC) => { const dom = new JSDOM('<!doctype html><div id="ev-host"><span>HOST</span> <a href="/profile?slug=x">X</a></div><div class="col"><h1 id="pfName">Name</h1><div id="pfHandle">@x</div></div>', { runScripts: 'outside-only' }); dom.window.eval(src); return dom.window; };
const sb = (answer, calls = []) => ({ rpc: (fn, args) => { calls.push([fn, args]); return typeof answer === 'function' ? answer() : Promise.resolve(answer); } });

test('event HOST bar: true draws one pill inside the bar, with the screen-reader word "organizer"; a second mount does not stack', async () => {
  const w = load(), el = w.document.getElementById('ev-host'), calls = [];
  assert.equal(await w.KilVerified.mount(el, sb({ data: true, error: null }, calls), 'NightOwl'), true);
  assert.equal(JSON.stringify(calls), JSON.stringify([['get_organizer_verified', { p_handle: 'NightOwl' }]]), 'one call, the handle as given (the args object is built in the page realm)');
  const p = el.querySelectorAll('.kil-verified'); assert.equal(p.length, 1); assert.equal(p[0].textContent, '✓Verified organizer'); assert.match(p[0].title, /Stripe/);
  assert.equal(p[0].firstChild.getAttribute('aria-hidden'), 'true', 'the check mark is not read out');
  await w.KilVerified.mount(el, sb({ data: true }), 'NightOwl'); assert.equal(el.querySelectorAll('.kil-verified').length, 1);
});
test('profile: {after:true} puts the pill right after the h1 (whose text the page rewrites), so a rename keeps it', async () => {
  const w = load(), h1 = w.document.getElementById('pfName');
  assert.equal(await w.KilVerified.mount(h1, sb({ data: true }), 'night-owl', { after: true }), true);
  assert.equal(h1.nextElementSibling.className, 'kil-verified'); assert.equal(h1.querySelector('.kil-verified'), null);
  h1.textContent = 'New name'; assert.equal(h1.nextElementSibling.className, 'kil-verified');
  await w.KilVerified.mount(h1, sb({ data: true }), 'night-owl', { after: true }); assert.equal(w.document.querySelectorAll('.kil-verified').length, 1);
});
test('NEGATIVE CONTROLS: false, null, "true" as text, an error (function not applied yet), a rejected call, a throwing client, no handle, no client: no pill, no throw', async () => {
  const cases = [{ data: false }, { data: null }, { data: 'true' }, { data: true, error: { code: 'PGRST202', message: 'Could not find the function' } }, null];
  for (const c of cases) { const w = load(), el = w.document.getElementById('ev-host'); assert.equal(await w.KilVerified.mount(el, sb(c), 'x'), false, JSON.stringify(c)); assert.equal(el.querySelector('.kil-verified'), null); }
  const w = load(), el = w.document.getElementById('ev-host');
  assert.equal(await w.KilVerified.mount(el, sb(() => Promise.reject(new Error('offline'))), 'x'), false);
  assert.equal(await w.KilVerified.mount(el, { rpc() { throw new Error('boom'); } }, 'x'), false);
  const calls = []; for (const h of ['', '  ', null, undefined]) assert.equal(await w.KilVerified.mount(el, sb({ data: true }, calls), h), false); assert.equal(calls.length, 0, 'no call without a handle');
  assert.equal(await w.KilVerified.mount(el, null, 'x'), false); assert.equal(await w.KilVerified.mount(null, sb({ data: true }), 'x'), false);
  assert.equal(el.querySelector('.kil-verified'), null);
});
test('a pill drawn earlier is taken away when the answer turns false (a later re-mount, e.g. after sign-in)', async () => {
  const w = load(), h1 = w.document.getElementById('pfName');
  await w.KilVerified.mount(h1, sb({ data: true }), 'a', { after: true }); assert.ok(w.document.querySelector('.kil-verified'));
  await w.KilVerified.mount(h1, sb({ data: false }), 'a', { after: true }); assert.equal(w.document.querySelector('.kil-verified'), null);
});
test('NEGATIVE CONTROL: a copy that accepts any truthy answer draws a pill for the text "true"; the shipped one does not', async () => {
  const loose = SRC.replace('r.data === true', '!!r.data'); assert.notEqual(loose, SRC);
  const w = load(loose), el = w.document.getElementById('ev-host'); assert.equal(await w.KilVerified.mount(el, sb({ data: 'true' }), 'x'), true);
});
test('wired: the event page mounts it on the HOST bar with the host handle; the profile pill mounts on load from the page globals, after profile-main.js', () => {
  assert.match(R('assets/js/event-page.js'), /_vp=function\(h\)\{ try\{ if\(window\.KilVerified\) window\.KilVerified\.mount\(_hb,sb,h\); \}catch/);
  assert.match(R('assets/js/event-page.js'), /_vp\(d\.slug\); \} else _vp\(x\.owner_handle\); \}\)\.catch/);
  assert.doesNotMatch(R('assets/js/pages/profile-main.js'), /KilVerified/, 'profile-main.js stays byte-identical (tests/profile-inline-scripts.test.cjs): the profile pill mounts from kil-verified.js itself');
  const ev = R('event.html'), a = ev.indexOf('<script src="/assets/js/kil-verified.js?v=h'), b = ev.indexOf('<script src="/assets/js/event-page.js');
  assert.ok(a > 0 && a < b, 'event.html: kil-verified.js loads before the page code that calls it');
  const pr = R('profile.html'), c = pr.indexOf('<script src="/assets/js/pages/profile-main.js'), d = pr.indexOf('<script src="/assets/js/kil-verified.js?v=h');
  assert.ok(c > 0 && d > c, 'profile.html: kil-verified.js loads AFTER profile-main.js, whose SB and PROFILE_SLUG it reads');
  assert.doesNotMatch(SRC, /innerHTML|setAttribute\('style'|fetch\(|localStorage/, 'DOM built with text nodes and CSSOM only');
});
test('autoProfile: on the profile page (#pfName + SB + PROFILE_SLUG globals) it mounts under the name with the slug; NEGATIVE CONTROLS: no h1, no client, no slug, an event page: nothing', async () => {
  const calls = [];
  const w = load(); w.SB = sb({ data: true }, calls); w.PROFILE_SLUG = 'night-owl';
  assert.equal(await w.KilVerified.autoProfile(w), true); assert.equal(JSON.stringify(calls), JSON.stringify([['get_organizer_verified', { p_handle: 'night-owl' }]]));
  assert.equal(w.document.getElementById('pfName').nextElementSibling.className, 'kil-verified');
  for (const [k, v] of [['SB', null], ['PROFILE_SLUG', ''], ['PROFILE_SLUG', 42]]) { const x = load(); x.SB = sb({ data: true }); x.PROFILE_SLUG = 'a'; x[k] = v; assert.equal(await x.KilVerified.autoProfile(x), false, k); assert.equal(x.document.querySelector('.kil-verified'), null); }
  const e = new JSDOM('<div id="ev-host"></div>', { runScripts: 'outside-only' }).window; e.SB = sb({ data: true }); e.PROFILE_SLUG = 'a'; e.eval(SRC); assert.equal(await e.KilVerified.autoProfile(e), false, 'no #pfName: not the profile page');
});
test('autoProfile runs by itself when the file loads after the page globals exist (the profile.html order)', async () => {
  const dom = new JSDOM('<h1 id="pfName">N</h1><div id="pfHandle"></div>', { runScripts: 'outside-only' }); const w = dom.window;
  w.SB = { rpc: () => Promise.resolve({ data: true }) }; w.PROFILE_SLUG = 'night-owl'; w.eval(SRC);
  await new Promise((r) => setTimeout(r, 20)); assert.equal(w.document.querySelectorAll('.kil-verified').length, 1);
});
