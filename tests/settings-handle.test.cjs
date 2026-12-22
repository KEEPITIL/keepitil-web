// Settings > Handle showed a dash for password sign-ups (the handle was read from user_metadata only). settings-handle.js fills a row that still shows the dash.
const test = require('node:test'), assert = require('node:assert/strict'), fs = require('node:fs'), path = require('node:path');
const { JSDOM } = require('jsdom');
const src = fs.readFileSync(path.join(__dirname, '..', 'assets', 'js', 'pages', 'settings-handle.js'), 'utf8');
const settingsHtml = fs.readFileSync(path.join(__dirname, '..', 'settings.html'), 'utf8');
function run({ slug, appHandle, session = true, text = '—' }) {
  const dom = new JSDOM('<div id="acc-handle">' + text + '</div>', { runScripts: 'outside-only' });
  const w = dom.window;
  w.SB = {
    auth: { getSession: () => Promise.resolve({ data: { session: session ? { user: { id: 'u1' } } : null } }) },
    rpc: (n) => Promise.resolve(n === 'my_profile_slug' ? { data: slug || null } : { data: null }),
    from: () => ({ select: () => ({ eq: () => ({ maybeSingle: () => Promise.resolve({ data: appHandle ? { handle: appHandle } : null }) }) }) }),
  };
  w.eval(src);
  return new Promise((r) => setTimeout(() => r(w.document.getElementById('acc-handle').textContent), 30));
}
test('the claimed profile fills the dash', async () => { assert.equal(await run({ slug: 'jane-doe' }), '@jane-doe'); });
test('no profile: a chosen account handle is used, the auto user_<id> name is not', async () => {
  assert.equal(await run({ appHandle: 'janedoe' }), '@janedoe');
  assert.equal(await run({ appHandle: 'user_8780c34f3509' }), '—', 'control: the auto handle is never shown as chosen');
});
test('a handle that is already shown is never replaced; signed out stays a dash', async () => {
  assert.equal(await run({ slug: 'other', text: '@fromMetadata' }), '@fromMetadata');
  assert.equal(await run({ slug: 'jane-doe', session: false }), '—');
});
test('settings.html loads it after settings-main.js, as a stamped external file', () => {
  const m = settingsHtml.indexOf('settings-main.js'), h = settingsHtml.indexOf('settings-handle.js');
  assert.ok(m > 0 && h > m); assert.match(settingsHtml, /settings-handle\.js\?v=h[0-9a-f]{8}"/);
});
