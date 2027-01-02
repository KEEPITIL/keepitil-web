'use strict';
// A shared device (Echo, #782): A saves while signed in, signs out, B signs in. B's profile shows none of A's events.
const test = require('node:test'), assert = require('node:assert/strict'), fs = require('node:fs'), path = require('node:path'), vm = require('node:vm');
const { JSDOM } = require('jsdom');
const read = (f) => fs.readFileSync(path.join(__dirname, '..', f), 'utf8');
const STORE = read('assets/js/keepitil-events-store.js'), PROFILE = read('assets/js/pages/profile-main.js'), SAVED = require('../assets/js/pages/saved-events.js');
const KEY = 'sb-x-auth-token', as = (w, id) => (id ? w.localStorage.setItem(KEY, JSON.stringify({ user: { id } })) : w.localStorage.removeItem(KEY));
const page = () => new JSDOM('<!doctype html><body><div id="shows-list"></div><div id="tab-saved"></div></body>', { url: 'https://keepitil.com/profile', runScripts: 'outside-only' }).window;

test('the profile events list never reads the device saved list, and A\'s device lists are gone for B', () => {
  const w = page(); as(w, 'account-a');
  w.eval(STORE);
  w.localStorage.setItem('kil-saved-events', JSON.stringify([{ title: 'A saved show', month: 'JAN', day: '2' }]));
  w.KILEvents.add('joined', { title: 'A joined show', month: 'JAN', day: '3' });
  as(w, null); as(w, 'account-b');
  w.eval(STORE);   // B's page load
  assert.equal(w.localStorage.getItem('kil-saved-events'), null);
  const feed = PROFILE.slice(PROFILE.indexOf('function readEvStore('), PROFILE.indexOf('/* ── MY TICKETS carousel'));
  assert.ok(!feed.includes('kil-saved-events'));
  Object.assign(w, { CAN_EDIT: () => true, GT_SHOWS: [], EV_FILTER: 'all', esc: String, KH: (u) => u, evFromArr: (x) => x, evFlyer: (o) => '<p>' + o.title + '</p>' });
  w.eval(feed + ';renderShows();');
  assert.doesNotMatch(w.document.getElementById('shows-list').textContent, /A (saved|joined) show/);
});

test('signing out empties the device lists before anything reads them', () => {
  const w = page(); as(w, 'account-a'); w.eval(STORE);
  w.KILEvents.add('joined', { title: 'A joined show', month: 'JAN', day: '3' });
  assert.equal(w.KILEvents.list('joined').length, 1);
  as(w, null);
  assert.deepEqual([...w.KILEvents.list('joined')], []);
});

test('the Saved tab asks the account for its own rows only', async () => {
  const w = page(), rows = [{ user_id: 'account-a', event_slug: 'a-show', event_title: 'A saved show' }];
  const sb = { auth: { getSession: () => Promise.resolve({ data: { session: { user: { id: 'account-b' } } } }) },
    from: () => ({ select: () => ({ eq: (col, v) => ({ order: () => Promise.resolve({ data: rows.filter((r) => r[col] === v) }) }) }) }) };
  await SAVED.mount(w.document, sb);
  assert.doesNotMatch(w.document.getElementById('tab-saved').textContent, /A saved show/);
});
