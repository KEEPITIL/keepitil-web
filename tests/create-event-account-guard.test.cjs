'use strict';
// Echo 2027-01-02: nothing chained after an event save may be sent once the account has changed. Runs the real create-event.html page code.
const test = require('node:test'), assert = require('node:assert/strict'), fs = require('node:fs'), path = require('node:path');
const { JSDOM, VirtualConsole } = require('jsdom');
const read = (f) => fs.readFileSync(path.join(__dirname, '..', f), 'utf8');
const tick = (ms = 20) => new Promise((r) => setTimeout(r, ms));
const MOVED = /You switched accounts while saving, so some changes were not saved/;
const EXPIRED = 'Your session expired. Sign in again to finish saving this event. Not saved: time zone, host.';

async function page({ hostsLate = false } = {}) {
  const o = { user: 'a', calls: [], cbs: [], save: null, hosts: [] };
  const answer = (data) => Promise.resolve({ data, error: null });
  const query = () => { const q = new Proxy(function () {}, { get: (_t, k) => (k === 'then' ? (f) => f({ data: [], error: null }) : () => q) }); return q; };
  const sb = {
    auth: { getSession: async () => ({ data: { session: o.user ? { user: { id: o.user, email: o.user + '@example.test', user_metadata: {} }, access_token: 't' } : null } }), getUser: async () => ({ data: { user: { id: o.user } } }),
      onAuthStateChange: (f) => { o.cbs.push(f); return { data: { subscription: { unsubscribe() {} } } }; } },
    from: query, storage: { from: query },
    rpc: (n, a) => { o.calls.push([n, a]);
      if (n === 'kil_publish_own_event') return new Promise((r) => { o.save = () => r({ data: { slug: 'night', id: 1, status: 'published' }, error: null }); });
      if (n === 'kil_my_hosts') return hostsLate ? new Promise((r) => o.hosts.push(() => r({ data: { hosts: [{ slug: o.user + '-crew', name: 'Crew' }] } }))) : answer({ hosts: [{ slug: 'a-crew', name: 'Crew' }] });
      if (n === 'kil_set_event_host') return answer({ slug: a.p_slug, host: a.p_host });
      return answer({}); }
  };
  const html = read('create-event.html').replace(/<script\b[^>]*\bsrc=[^>]*><\/script>/g, '');
  const dom = new JSDOM(html, { url: 'http://localhost/create-event', runScripts: 'dangerously', virtualConsole: new VirtualConsole(), beforeParse(w) {
    w.supabase = { createClient: () => sb }; w.scrollTo = () => {}; w.matchMedia = () => ({ matches: false, addEventListener() {} }); w.HTMLElement.prototype.scrollIntoView = () => {};
    for (const f of ['kil-tz', 'kil-host-studio']) w.eval(read('assets/js/' + f + '.js'));
  } });
  const w = dom.window, $ = (id) => w.document.getElementById(id);
  await tick(60);
  const go = async () => { $('title-inline').textContent = 'Night'; $('venue').value = 'Hall'; $('youtube_url').value = 'https://youtu.be/dQw4w9WgXcQ'; $('starts_at').value = '2027-03-01T21:00';
    $('form').dispatchEvent(new w.Event('submit', { cancelable: true, bubbles: true })); await tick(); assert.ok(o.save, 'the event save was sent: ' + $('msg').textContent); };
  const to = (id) => { o.user = id; o.cbs.forEach((f) => f(id ? 'SIGNED_IN' : 'SIGNED_OUT', id ? { user: { id } } : null)); };
  const after = () => o.calls.map((c) => c[0]).filter((n) => n === 'kil_set_my_event_tz' || n === 'kil_set_event_host');
  return { o, w, $, go, to, after, close: () => w.close() };
}

test('same account: time zone and host are saved and no switch warning appears', async () => {
  const p = await page(); p.$('hostSel').value = 'a-crew'; await p.go(); p.o.save(); await tick(60);
  assert.deepEqual(p.after(), ['kil_set_my_event_tz', 'kil_set_event_host']); assert.doesNotMatch(p.$('doneP').textContent, MOVED); p.close();
});
for (const [name, moves] of [['to B', ['b']], ['to B and back', ['b', 'a']]]) {
  test('account changes during the save (' + name + '): no time zone, no host, and the page says so', async () => {
    const p = await page(); p.$('hostSel').value = 'a-crew'; await p.go(); for (const id of moves) { p.to(id); await tick(); } p.o.save(); await tick(60);
    assert.deepEqual(p.after(), []); assert.match(p.$('doneP').textContent, MOVED); p.close();
  });
}
for (const [name, moves] of [['refresh failed', [null]], ['same user signs in again', [null, 'a']]]) {
  test('session ends during the save (' + name + '): nothing is sent, and it is called an expired session with what was not saved', async () => {
    const p = await page(); p.$('hostSel').value = 'a-crew'; await p.go(); for (const id of moves) { p.to(id); await tick(); } p.o.save(); await tick(60);
    assert.deepEqual(p.after(), []); assert.equal(p.$('doneP').textContent, EXPIRED); p.close();
  });
}
test('a refreshed token for the same user changes nothing', async () => {
  const p = await page(); p.$('hostSel').value = 'a-crew'; await p.go(); p.o.cbs.forEach((f) => f('TOKEN_REFRESHED', { user: { id: 'a' }, access_token: 'new' })); p.o.save(); await tick(60);
  assert.deepEqual(p.after(), ['kil_set_my_event_tz', 'kil_set_event_host']); p.close();
});
test('submitted before the host switch existed, B\'s switch loads before the save completes: nothing is sent under B', async () => {
  const p = await page({ hostsLate: true }); assert.equal(p.$('hostSel'), null); await p.go();
  p.to('b'); await tick(); p.o.hosts[p.o.hosts.length - 1](); await tick(); assert.ok(p.$('hostSel'));
  p.o.save(); await tick(60);
  assert.deepEqual(p.after(), []); assert.match(p.$('doneP').textContent, MOVED); p.close();
});
test('a save answer counts only with exactly matching ids, and ok true when present', async () => {
  const make = require('../assets/js/kil-host-studio.js');
  const run = async (reply) => {
    const w = new JSDOM('<form id="form"><div><select id="orgSel"><option value="me">@me</option></select></div></form>', { url: 'http://localhost/x' }).window, hs = make(w);
    const sb = { auth: { getSession: async () => ({ data: { session: { user: { id: 'a' } } } }) }, rpc: async (n) => (n === 'kil_my_hosts' ? { data: { hosts: [{ slug: 'crew' }] } } : { data: reply }) };
    await hs.mount(sb, null); w.document.getElementById('hostSel').value = 'crew'; return (await hs.afterSave(sb, ['e'])) === '';
  };
  for (const bad of [{ ok: true }, { ok: true, slug: 'x', host: 'crew' }, { ok: true, slug: 'e', host: 'other' }, { ok: 0, slug: 'e', host: 'crew' }, { ok: 'yes', slug: 'e', host: 'crew' }, { slug: 'e' }]) assert.equal(await run(bad), false, JSON.stringify(bad));
  for (const good of [{ slug: 'e', host: 'crew' }, { ok: true, slug: 'e', host: 'crew' }]) assert.equal(await run(good), true);
});
