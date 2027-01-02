'use strict';
// Home save heart (Echo privacy finding on #782): signed out saves nothing anywhere; a heart only stays filled when the account write succeeded.
const test = require('node:test'), assert = require('node:assert/strict'), fs = require('node:fs'), path = require('node:path');
const { JSDOM } = require('jsdom');
const HTML = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');
const SCRIPT = [...HTML.matchAll(/<script>([\s\S]*?)<\/script>/g)].map((m) => m[1]).find((s) => s.includes('window.KIL_SAVED=new Set()'));
const tick = () => new Promise((r) => setTimeout(r, 10));

function page({ user = null, fail = false, noStorage = false } = {}) {
  const dom = new JSDOM('<!doctype html><body><div id="evx"><button class="evx-save" data-slug="show-one" data-title="Show one" data-ev=\'{"title":"Show one"}\'></button></div></body>', { url: 'https://keepitil.com/', runScripts: 'outside-only' });
  const w = dom.window, inserts = [], local = [];
  let onAuth = null;
  if (noStorage) Object.defineProperty(w, 'localStorage', { get() { throw new Error('storage disabled'); } });
  w.KILEvents = { add: (k, o) => local.push([k, o.title]), remove() {}, join() {} };
  const query = { select: () => query, eq: () => query, maybeSingle: () => query, then: (ok) => Promise.resolve({ data: [] }).then(ok), catch: () => query };
  w.supabase = { createClient: () => ({
    auth: { getSession: () => Promise.resolve({ data: { session: user ? { user: { id: user } } : null } }), onAuthStateChange: (f) => { onAuth = f; } },
    from: () => ({ select: () => { let who = null; const q = { eq: (c, v) => { who = v; return q; }, maybeSingle: () => query,   // the account answers with what was written to it
        then: (ok) => Promise.resolve({ data: fail ? [] : inserts.filter((r) => r.user_id === who) }).then(ok), catch: () => q }; return q; }, upsert: () => query, delete: () => query,
      insert: (row) => { inserts.push(row); return Promise.resolve({ error: fail ? { message: 'no' } : null }); } }),
  }) };
  w.eval(SCRIPT);
  const heart = w.document.querySelector('.evx-save');
  return { w, inserts, local, heart, tap: () => heart.click(), login: (id) => onAuth('SIGNED_IN', { user: { id } }), logout: () => onAuth('SIGNED_OUT', null),
    toast: () => { const t = w.document.getElementById('kil-saved-toast'); return t && !t.hidden ? t.textContent : ''; } };
}

test('signed out: the tap asks to log in, fills nothing and stores nothing; whoever logs in next gets nothing', async () => {
  const p = page(); await tick();
  p.tap(); await tick();
  assert.equal(p.toast(), 'Log in to save this event');
  assert.equal(p.heart.classList.contains('on'), false);
  assert.equal(p.w.localStorage.length, 0); assert.deepEqual(p.local, []);
  p.login('account-b'); await tick();
  assert.deepEqual(p.inserts, []);
});

test('A signs out and B logs in: A\'s filled heart is emptied and nothing is written for B', async () => {
  const p = page({ user: 'account-a' }); await tick();
  p.tap(); await tick();
  assert.equal(p.heart.classList.contains('on'), true);
  p.logout(); assert.equal(p.heart.classList.contains('on'), false);
  p.login('account-b'); await tick();
  assert.equal(p.heart.classList.contains('on'), false);
  assert.deepEqual(p.inserts.map((r) => r.user_id), ['account-a']);
});

test('storage disabled: signed out there is no "Saved" and no filled heart', async () => {
  const p = page({ noStorage: true }); await tick();
  p.tap(); await tick();
  assert.doesNotMatch(p.toast(), /saved/i); assert.equal(p.heart.classList.contains('on'), false);
});

test('a failed account save empties the heart again and says so', async () => {
  const p = page({ user: 'account-a', fail: true }); await tick();
  p.tap(); await tick();
  assert.equal(p.heart.classList.contains('on'), false);
  assert.equal(p.toast(), "Couldn't save that just now. Try again.");
  assert.deepEqual(p.local, []);
});
