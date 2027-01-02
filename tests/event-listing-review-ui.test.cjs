'use strict';
// KEEPITIL review before public listing (finish plan 2026-12-05, KODE option b). kil-listing-review.js is shared by /create-event (done screen + the
// "goes live" sentences), /dashboard (a line per event waiting for KEEPITIL) and /listing-review (the admin queue). Until DRAFT SQL 20261205160000 is
// applied, kil_my_listing_reviews does not exist: mine() is ok:false and every page keeps today's words and behaviour.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const { JSDOM } = require('jsdom');

const ROOT = path.join(__dirname, '..');
const L = require(path.join(ROOT, 'assets', 'js', 'kil-listing-review.js'));
const WIZ = fs.readFileSync(path.join(ROOT, 'create-event.html'), 'utf8');
const DASH = fs.readFileSync(path.join(ROOT, 'dashboard.html'), 'utf8');
const ADMIN = fs.readFileSync(path.join(ROOT, 'listing-review.html'), 'utf8');
const MISSING = { data: null, error: { code: 'PGRST202', message: 'Could not find the function public.kil_my_listing_reviews' } };

function fake(answers) {
  return { calls: [], rpc(name, args) { this.calls.push([name, args]); const a = answers[name]; return Promise.resolve(typeof a === 'function' ? a(args) : (a || MISSING)); } };
}
const tick = () => new Promise((r) => setTimeout(r, 0));

test('mine(): before the SQL (missing function, throw, rejection) it is ok:false; after, a slug map of known states only', async () => {
  assert.deepEqual(await L.mine(fake({})), { ok: false, map: {} });
  assert.deepEqual(await L.mine({ rpc() { throw new Error('boom'); } }), { ok: false, map: {} });
  assert.deepEqual(await L.mine({ rpc() { return Promise.reject(new Error('net')); } }), { ok: false, map: {} });
  const r = await L.mine(fake({ kil_my_listing_reviews: { data: [{ slug: 'a', state: 'pending' }, { slug: 'b', state: 'rejected', note: 'Fix the venue' }, { slug: 'c', state: 'weird' }, null], error: null } }));
  assert.deepEqual(r, { ok: true, map: { a: { state: 'pending', note: '' }, b: { state: 'rejected', note: 'Fix the venue' } } });
});

test('done screen: pending says submitted for review + share by link; unlisted stays link-only; rejected shows the note; approved/none keep the old copy', () => {
  const p = L.doneCopy({ state: 'pending' }, true, false);
  assert.equal(p.h, 'Submitted for KEEPITIL review');
  assert.match(p.p, /works for anyone with its link, so you can share it and set up tickets now/);
  assert.match(p.p, /shows on Discover, search and the homepage calendar after KEEPITIL approves it/);
  assert.match(L.doneCopy({ state: 'pending' }, false, false).p, /stays link-only after KEEPITIL approves it/);
  assert.equal(L.doneCopy({ state: 'pending' }, true, true).h, 'Saved. Still in KEEPITIL review');
  assert.match(L.doneCopy({ state: 'rejected', note: 'Add the venue' }).p, /did not list this event: Add the venue\. Its page still works by direct link/);
  assert.equal(L.doneCopy({ state: 'approved' }), null);
  assert.equal(L.doneCopy(undefined), null);
});

test('afterPublish(): repaints only when the server has the gate and the slug is in review; data goes in as text', async () => {
  const { document } = new JSDOM('<span data-lr-copy="Reviewed words">It goes live as soon as you submit it.</span><b id="i">🎉</b><h2 id="h">You\'re live</h2><p id="p">old</p>').window;
  const els = { icon: document.getElementById('i'), h: document.getElementById('h'), p: document.getElementById('p') };
  await L.afterPublish(fake({}), 'show', true, false, els, document);
  assert.equal(els.h.textContent, "You're live"); assert.equal(document.querySelector('span').textContent, 'It goes live as soon as you submit it.');
  await L.afterPublish(fake({ kil_my_listing_reviews: { data: [{ slug: 'show', state: 'rejected', note: '<img src=x onerror=alert(1)>' }], error: null } }), 'show', true, false, els, document);
  assert.equal(els.h.textContent, 'Saved. Not listed on KEEPITIL');
  assert.equal(document.querySelectorAll('img').length, 0, 'the note is text, not markup');
  assert.equal(document.querySelector('span').textContent, 'Reviewed words');
});

test('dashboard decorate(): a pending card gets the review line and badge; a rejected one gets the note and "Ask for review again"; others untouched', async () => {
  const html = ['p', 'r', 'ok'].map((s) => `<div class="ev" data-slug="${s}"><div class="ev-main"><div class="ev-top"><span class="ev-badge published">Live</span></div><div class="ev-meta">Sat</div></div></div>`).join('');
  const { document } = new JSDOM(`<p><span data-lr-copy="New words">Create your event. It goes live as soon as you submit it.</span></p><div id="list">${html}</div>`).window;
  const list = document.getElementById('list');
  await L.decorate(list, fake({}), document);
  assert.equal(list.querySelectorAll('.lr-line').length, 0, 'before the SQL nothing changes');
  const sb = fake({ kil_my_listing_reviews: { data: [{ slug: 'p', state: 'pending' }, { slug: 'r', state: 'rejected', note: 'Real venue please' }, { slug: 'ok', state: 'approved' }], error: null },
    kil_request_listing_review: (a) => ({ data: { slug: a.p_slug, state: 'pending' }, error: null }) });
  await L.decorate(list, sb, document);
  const card = (s) => list.querySelector(`[data-slug="${s}"]`);
  assert.equal(card('p').querySelector('.ev-badge').textContent, 'In KEEPITIL review');
  assert.equal(card('p').querySelector('.lr-line').textContent, L.PENDING_NOTE);
  assert.match(card('r').querySelector('.lr-line').textContent, /^Not listed on KEEPITIL: Real venue please\./);
  assert.equal(card('ok').querySelector('.lr-line'), null); assert.equal(card('ok').querySelector('.ev-badge').textContent, 'Live');
  assert.equal(document.querySelector('span').textContent, 'New words');
  card('r').querySelector('.lr-again').click(); await tick(); await tick();
  assert.deepEqual(sb.calls.at(-1), ['kil_request_listing_review', { p_slug: 'r' }]);
  assert.equal(card('r').querySelector('.lr-line').textContent, L.PENDING_NOTE);
  await L.decorate(list, sb, document);
  assert.equal(list.querySelectorAll('.lr-line').length, 2, 'a second pass replaces its lines, never stacks them');
});

test('admin queue: non-admins see "team only" and the queue is never asked; before the SQL it says not switched on; approve and reject call the RPC', async () => {
  const { document } = new JSDOM('<div id="q"></div>').window;
  const box = document.getElementById('q');
  const notAdmin = fake({ is_admin: { data: false, error: null } });
  assert.equal(await L.mountQueue(box, notAdmin, document), 'not_admin');
  assert.match(box.textContent, /KEEPITIL team only/); assert.deepEqual(notAdmin.calls.map((c) => c[0]), ['is_admin']);
  assert.equal(await L.mountQueue(box, fake({ is_admin: { data: true, error: null } }), document), 'not_ready');
  assert.match(box.textContent, /not switched on yet/);
  const row = { slug: 'new-show', title: 'New <b>Show</b>', owner_handle: 'org', venue: 'Club', city: 'LA', starts_at: '2026-12-20T04:00:00Z', status: 'published', state: 'pending' };
  const sb = fake({ is_admin: { data: true, error: null }, kil_admin_listing_queue: { data: [row], error: null },
    kil_admin_review_listing: (a) => ({ data: { slug: a.p_slug, state: a.p_decision === 'approve' ? 'approved' : 'rejected' }, error: null }) });
  assert.equal(await L.mountQueue(box, sb, document), 1);
  assert.equal(box.querySelector('.lr-title').textContent, 'New <b>Show</b>'); assert.equal(box.querySelectorAll('b').length, 0);
  assert.equal(box.querySelector('.lr-title').getAttribute('href'), '/event?e=new-show');
  box.querySelector('.lr-reject').click(); await tick();
  assert.ok(!sb.calls.some((c) => c[0] === 'kil_admin_review_listing'), 'reject without a note is stopped in the page');
  assert.match(box.querySelector('.lr-msg').textContent, /Write the note first/);
  box.querySelector('.lr-note').value = 'Add the venue address';
  box.querySelector('.lr-reject').click(); await tick();
  assert.deepEqual(sb.calls.find((c) => c[0] === 'kil_admin_review_listing'), ['kil_admin_review_listing', { p_slug: 'new-show', p_decision: 'reject', p_note: 'Add the venue address' }]);
  await L.mountQueue(box, sb, document); box.querySelector('.lr-approve').click(); await tick();
  assert.deepEqual(sb.calls.filter((c) => c[0] === 'kil_admin_review_listing').at(-1)[1], { p_slug: 'new-show', p_decision: 'approve', p_note: null });
});

test('wiring: the wizard, dashboard and admin page load the module; every "goes live" sentence has its reviewed wording; calls are guarded', () => {
  for (const html of [WIZ, DASH, ADMIN]) assert.match(html, /<script src="\/assets\/js\/kil-listing-review\.js\?v=h[0-9a-f]{8}"><\/script>/);
  const spans = (html) => [...html.matchAll(/<span data-lr-copy="([^"]+)">([^<]+)<\/span>/g)].map((m) => ({ alt: m[1], now: m[2] }));
  // documented later change (live walk KIL-W11, 2026-12-07): the gate lede stopped repeating the panel's sentence, so the wizard has 2 spans, not 3
  assert.equal(spans(WIZ).length, 2); assert.equal(spans(DASH).length, 1);
  for (const s of spans(WIZ).concat(spans(DASH))) { assert.match(s.now, /goes live/); assert.match(s.alt, /after KEEPITIL reviews it/); assert.doesNotMatch(s.alt, /goes live as soon/); }
  assert.match(WIZ, /if\(!moved && window\.KilListingReview && String\(outStatus\|\|''\)==='published'\) KilListingReview\.afterPublish\(supa, newSlug,/);
  assert.match(WIZ, /KilListingReview\.mine\(supa\)\.then\(function\(r\)\{ if\(r\.ok\) KilListingReview\.gateCopy\(document\); \}\);/);
  assert.match(DASH, /return '<div class="ev" data-slug="'\+esc\(d\.slug\)\+'">'\+cov\+/);
  assert.match(DASH, /if\(window\.KilListingReview && supa\) KilListingReview\.decorate\(\$\('list'\), supa\);/);
  assert.match(ADMIN, /<meta name="robots" content="noindex,nofollow"\/>/);
  assert.match(ADMIN, /KilListingReview\.mountQueue\(box, supa, document, 'pending'\)/);
});

test('NEGATIVE CONTROL: an ungated gateCopy call or a decorate that ignores ok:false would change the live pages before the SQL', async () => {
  const { document } = new JSDOM('<span data-lr-copy="X">It goes live as soon as you submit it.</span><div id="l"><div data-slug="a"><span class="ev-badge">Live</span><div class="ev-meta"></div></div></div>').window;
  assert.equal(L.gateCopy(document), 1, 'gateCopy on its own does swap: the gate is the ok check around it');
  assert.equal(document.querySelector('span').textContent, 'X');
  const { document: d2 } = new JSDOM('<span data-lr-copy="X">old</span>').window;
  await L.afterPublish(fake({}), 'a', true, false, {}, d2);
  assert.equal(d2.querySelector('span').textContent, 'old');
  const noGate = WIZ.replace("if(r.ok) KilListingReview.gateCopy(document);", 'KilListingReview.gateCopy(document);');
  assert.doesNotMatch(noGate, /if\(r\.ok\) KilListingReview\.gateCopy\(document\);/);
});
