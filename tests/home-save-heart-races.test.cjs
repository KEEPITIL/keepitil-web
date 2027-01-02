'use strict';
// Late and overlapping answers around the home save heart (Echo, #782). Every server reply here is released by hand, in the worst order.
const test = require('node:test'), assert = require('node:assert/strict'), fs = require('node:fs'), path = require('node:path');
const { JSDOM } = require('jsdom');
const SAVED = require('../assets/js/pages/saved-events.js');
const HTML = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');
const SCRIPT = [...HTML.matchAll(/<script>([\s\S]*?)<\/script>/g)].map((m) => m[1]).find((s) => s.includes('window.KIL_SAVED=new Set()'));
const tick = () => new Promise((r) => setTimeout(r, 5));
const A = { user: { id: 'account-a' } }, B = { user: { id: 'account-b' } };
const hold = () => { let resolve; const p = new Promise((r) => { resolve = r; }); p.release = async (v) => { resolve(v); await tick(); }; return p; };

function page() {
  const dom = new JSDOM('<!doctype html><body><div id="evx"><button class="evx-save" data-slug="one" data-title="One"></button><button class="evx-save" data-slug="two" data-title="Two"></button></div></body>', { url: 'https://keepitil.com/', runScripts: 'outside-only' });
  const w = dom.window, loads = [], writes = [], session = hold();
  let auth = null;
  const chain = (p) => { const q = { eq: () => q, maybeSingle: () => q, then: (a, b) => p.then(a, b), catch: (f) => p.catch(f) }; return q; };
  const write = (op, row) => { const p = hold(); p.op = op; p.row = row; writes.push(p); return chain(p); };
  w.supabase = { createClient: () => ({
    auth: { getSession: () => session, onAuthStateChange: (f) => { auth = f; } },
    from: (table) => (table !== 'saved_events' ? { select: () => chain(Promise.resolve({ data: null })), upsert: () => chain(Promise.resolve({})) } : {
      select: () => { const p = hold(); loads.push(p); return chain(p); }, insert: (row) => write('insert', row), delete: () => write('delete') }),
  }) };
  w.eval(SCRIPT);
  const heart = (s) => w.document.querySelector('[data-slug="' + s + '"]');
  return { w, loads, writes, session, as: async (s) => { auth('CHANGE', s); await tick(); }, tap: async (s) => { heart(s).click(); await tick(); }, on: (s) => heart(s).classList.contains('on') };
}
const rows = (...s) => ({ data: s.map((x) => ({ event_slug: x })) });

test('A, signed out, A again: the first load answers last and changes nothing', async () => {
  const p = page();
  await p.as(A); await p.as(null); await p.as(A);
  await p.loads[1].release(rows('two'));
  await p.loads[0].release(rows('one'));
  assert.equal(p.on('two'), true); assert.equal(p.on('one'), false);
});

for (const [name, next] of [['sign-out', null], ['B signs in', B]]) {
  test('a getSession answer that arrives after ' + name + ' is dropped', async () => {
    const p = page();
    await p.as(A); await p.as(next);
    const before = p.loads.length;
    await p.session.release({ data: { session: A } });
    assert.equal(p.loads.length, before, 'no load for the old account');
    await p.loads[0].release(rows('one'));
    assert.equal(p.on('one'), false);
    await p.tap('one');
    assert.deepEqual(p.writes.map((x) => x.row && x.row.user_id), next ? ['account-b'] : []);
  });
}

test('a load that started before a tap cannot undo it; the account\'s answer after the write has the last word', async () => {
  const p = page();
  await p.as(A);
  await p.tap('one');
  await p.loads[0].release(rows());
  assert.equal(p.on('one'), true);
  await p.as(A);   // token refresh: a load while the write is still on its way
  await p.loads[p.loads.length - 1].release(rows());
  assert.equal(p.on('one'), true);
  await p.writes[0].release({ error: null });
  await p.loads[p.loads.length - 1].release(rows('one'));
  assert.equal(p.on('one'), true);
});

test('a second tap while the write is pending sends nothing; another event is not held up', async () => {
  const p = page();
  await p.as(A);
  await p.tap('one'); await p.tap('one'); await p.tap('one');
  assert.equal(p.writes.length, 1);
  await p.tap('two'); assert.equal(p.writes.length, 2);
  await p.writes[0].release({ error: null });
  await p.tap('one'); assert.deepEqual(p.writes.map((x) => x.op), ['insert', 'insert', 'delete']);
});

test('a rejected write puts the heart back and frees it; "already saved" counts as saved', async () => {
  const p = page();
  await p.as(A);
  await p.tap('one'); await p.writes[0].release({ error: { message: 'no' } });
  assert.equal(p.on('one'), false);
  await p.tap('one'); assert.equal(p.writes.length, 2);
  await p.writes[1].release({ error: { code: '23505' } });
  assert.equal(p.on('one'), true);
});

test('a write that answers after an account change touches nothing of the next account', async () => {
  const p = page();
  await p.as(A); await p.tap('one'); await p.as(B);
  assert.equal(p.w.document.querySelector('[data-slug="one"]').hasAttribute('aria-busy'), false);
  await p.writes[0].release({ error: { message: 'no' } });
  assert.equal(p.on('one'), false);
  assert.equal(p.w.document.getElementById('kil-saved-toast'), null);
});

test('Saved tab: an older account\'s reply arriving last does not replace the newer list', async () => {
  const w = new JSDOM('<!doctype html><body><div id="tab-saved"></div></body>').window, replies = [];
  let who = A;
  const sb = { auth: { getSession: () => Promise.resolve({ data: { session: who } }) },
    from: () => ({ select: () => ({ eq: () => ({ order: () => { const h = hold(); replies.push(h); return h; } }) }) }) };
  const first = SAVED.mount(w.document, sb); await tick();
  who = B; const second = SAVED.mount(w.document, sb); await tick();
  await replies[1].release({ data: [{ event_slug: 'b-show', event_title: 'B show' }] });
  await replies[0].release({ data: [{ event_slug: 'a-show', event_title: 'A show' }] });
  await Promise.all([first, second]);
  const text = w.document.getElementById('tab-saved').textContent;
  assert.match(text, /B show/); assert.doesNotMatch(text, /A show/);
});
