// Profile > SAVED lists the events saved with the heart (saved_events). Before this the tab only listed saved posts, so a saved event never showed (Grok 2026-11-28).
const test = require('node:test'), assert = require('node:assert/strict'), fs = require('node:fs'), path = require('node:path');
const { JSDOM } = require('jsdom');
const M = require('../assets/js/pages/saved-events.js');
const HTML = '<div id="tab-saved"><div id="saved-coll"></div><div id="saved-grid"></div><div id="saved-empty" style="display:block">Nothing saved yet.</div></div>';
const tick = () => new Promise((r) => setTimeout(r, 5));
function sbWith(rows, { session = true, deleteError = false } = {}) {
  const log = [];
  return { log, auth: { getSession: () => Promise.resolve({ data: { session: session ? { user: { id: 'u1' } } : null } }) },
    from: (t) => ({
      select: () => ({ eq: (c, v) => { log.push(['select', t, c, v]); return { order: () => Promise.resolve({ data: rows }) }; } }),
      delete: () => ({ eq: (c1, v1) => ({ eq: (c2, v2) => { log.push(['delete', t, v1, v2]); return Promise.resolve({ error: deleteError ? { message: 'x' } : null }); } }) }) }) };
}
test('saved events are listed above the posts as links, newest first, and the empty line is hidden', async () => {
  const d = new JSDOM(HTML).window.document;
  const sb = sbWith([{ event_slug: 'a-night', event_title: 'A Night', created_at: 'x' }, { event_slug: 'b-night', event_title: null }]);
  assert.equal(await M.mount(d, sb), true);
  const links = [...d.querySelectorAll('#saved-events a')]; assert.deepEqual(links.map((a) => a.getAttribute('href')), ['/event?e=a-night', '/event?e=b-night']);
  assert.deepEqual(links.map((a) => a.textContent), ['A Night', 'b-night'], 'a missing title falls back to the slug');
  assert.equal(d.getElementById('tab-saved').firstChild.id, 'saved-events'); assert.equal(d.getElementById('saved-empty').style.display, 'none');
  assert.deepEqual(sb.log[0], ['select', 'saved_events', 'user_id', 'u1']);
});
test('titles are text, never markup; a bad slug is not turned into a link (negative controls)', async () => {
  const d = new JSDOM(HTML).window.document;
  await M.mount(d, sbWith([{ event_slug: 'ok-one', event_title: '<img src=x onerror=alert(1)>' }, { event_slug: 'javascript:alert(1)', event_title: 'bad' }, { event_slug: '../x', event_title: 'bad2' }]));
  assert.equal(d.querySelectorAll('#saved-events img').length, 0); assert.equal(d.querySelectorAll('#saved-events a').length, 1); assert.equal(d.querySelector('#saved-events a').textContent, '<img src=x onerror=alert(1)>');
  assert.equal(M.build(d, [{ event_slug: 'javascript:alert(1)' }], () => {}).count, 0, 'control: build itself refuses it');
});
test('nothing saved, or signed out: no section is added and the page is untouched', async () => {
  const d = new JSDOM(HTML).window.document; assert.equal(await M.mount(d, sbWith([])), false); assert.equal(d.getElementById('saved-events'), null); assert.equal(d.getElementById('saved-empty').style.display, 'block');
  const o = new JSDOM(HTML).window.document; assert.equal(await M.mount(o, sbWith([{ event_slug: 'a' }], { session: false })), false); assert.equal(o.getElementById('saved-events'), null);
  assert.equal(await M.mount(new JSDOM('<p></p>').window.document, sbWith([{ event_slug: 'a' }])), false, 'a page without the tab');
});
test('Remove deletes the member\'s own row and drops the line; a failed delete keeps it', async () => {
  const d = new JSDOM(HTML).window.document; const sb = sbWith([{ event_slug: 'a-night', event_title: 'A' }, { event_slug: 'b-night', event_title: 'B' }]);
  await M.mount(d, sb); d.querySelectorAll('#saved-events button')[0].click(); await tick();
  assert.deepEqual(sb.log.filter((l) => l[0] === 'delete')[0], ['delete', 'saved_events', 'u1', 'a-night']); assert.equal(d.querySelectorAll('#saved-events li').length, 1);
  d.querySelector('#saved-events button').click(); await tick(); assert.equal(d.getElementById('saved-events'), null, 'last one removed: the section goes');
  const d2 = new JSDOM(HTML).window.document; await M.mount(d2, sbWith([{ event_slug: 'a', event_title: 'A' }], { deleteError: true })); d2.querySelector('#saved-events button').click(); await tick();
  assert.equal(d2.querySelectorAll('#saved-events li').length, 1); assert.equal(d2.querySelector('#saved-events button').disabled, false);
});
test('profile.html loads it once, stamped, after profile-ig.js', () => {
  const h = fs.readFileSync(path.join(__dirname, '..', 'profile.html'), 'utf8');
  assert.equal((h.match(/saved-events\.js/g) || []).length, 1); assert.match(h, /saved-events\.js\?v=h[0-9a-f]{8}"/); assert.ok(h.indexOf('profile-ig.js') < h.indexOf('saved-events.js'));
});
