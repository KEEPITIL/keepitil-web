'use strict';
// Profile Saved tab around sign-in changes (Echo, #782). Replies are released by hand.
const test = require('node:test'), assert = require('node:assert/strict');
const { JSDOM } = require('jsdom');
const SAVED = require('../assets/js/pages/saved-events.js');
const tick = () => new Promise((r) => setTimeout(r, 5));
const A = { user: { id: 'account-a' } }, B = { user: { id: 'account-b' } };
const hold = () => { let resolve; const p = new Promise((r) => { resolve = r; }); p.release = async (v) => { resolve(v); await tick(); }; return p; };
const rows = (who) => ({ data: [{ event_slug: who.toLowerCase() + '-show'   /* the page only links lower-case slugs */, event_title: who + ' private show' }] });

function page() {
  const w = new JSDOM('<!doctype html><body><div id="tab-saved"><p id="saved-empty">Nothing saved yet.</p></div></body>').window, reads = [], deletes = [];
  let who = null, cb = null;
  const sb = { auth: { getSession: () => Promise.resolve({ data: { session: who } }), onAuthStateChange: (f) => { cb = f; } },
    from: () => ({ select: () => ({ eq: () => ({ order: () => { const h = hold(); reads.push(h); return h; } }) }),
      delete: () => ({ eq: () => ({ eq: () => { const h = hold(); deletes.push(h); return h; } }) }) }) };
  SAVED.watch(w.document, sb);
  return { w, reads, deletes, as: (s) => { who = s; cb(s ? 'SIGNED_IN' : 'SIGNED_OUT', s); }, text: () => w.document.getElementById('tab-saved').textContent };
}

test('A\'s read resolving between the sign-out callback and anything queued draws nothing', async () => {
  const p = page(); p.as(A); await tick();
  const first = p.reads[0];
  p.as(null);
  first.release(rows('A'));   // lands before any timer runs
  await tick();
  assert.doesNotMatch(p.text(), /A private show/);
});

test('A\'s list leaves the page in the same tick as sign-out; B then sees only B', async () => {
  const p = page(); p.as(A); await tick(); await p.reads[0].release(rows('A'));
  assert.match(p.text(), /A private show/);
  p.as(null); assert.doesNotMatch(p.text(), /A private show/);
  p.as(B); await tick(); await p.reads[1].release(rows('B'));
  assert.match(p.text(), /B private show/); assert.doesNotMatch(p.text(), /A private show/);
});

test('a signed-out mount removes rows that are somehow still on the page', async () => {
  const p = page(); p.w.document.getElementById('tab-saved').insertAdjacentHTML('afterbegin', '<section id="saved-events">A private show</section>');
  await SAVED.mount(p.w.document, { auth: { getSession: () => Promise.resolve({ data: { session: null } }) } });
  assert.doesNotMatch(p.text(), /A private show/);
});

test('A signs out and back in: the old read answers last and is ignored; an old Remove touches nothing', async () => {
  const p = page(); p.as(A); await tick(); await p.reads[0].release(rows('old'));
  p.w.document.querySelector('#saved-events button').click(); await tick();
  p.as(A); await tick();   // same account again: nothing changes
  assert.equal(p.reads.length, 1);
  p.as(null); p.as(A); await tick();
  await p.reads[1].release(rows('new'));
  await p.deletes[0].release({ error: null });
  assert.match(p.text(), /new private show/);
});
