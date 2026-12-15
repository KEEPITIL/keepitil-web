'use strict';
// Portfolio gallery + collaboration posts (General layer), flag OFF by default. Rows use the existing profile_content shape {profile_slug, kind, data}.
const test = require('node:test'), assert = require('node:assert/strict'), fs = require('fs'), path = require('path'), vm = require('vm');
const R = (f) => fs.readFileSync(path.join(__dirname, '..', f), 'utf8'), src = R('assets/js/pages/profile-general.js');
const tick = async () => { for (let i = 0; i < 10; i++) await new Promise((r) => setImmediate(r)); };
function run(on, { port = null, collab = null, uid = null, owner = false } = {}) {
  let touched = 0, box = null; const inserted = [];
  const chain = (rows) => { const c = { select: () => c, eq: () => c, limit: () => Promise.resolve({ data: rows }), delete: () => c, then: (f) => Promise.resolve({ data: rows }).then(f) }; return c; };
  const sb = { auth: { getSession: () => Promise.resolve({ data: { session: uid ? { user: { id: uid } } : null } }) },
    from: (t) => (t === 'profile_content' ? Object.assign(chain([]), { select: () => { let kind; const c = { eq: (k, v) => { if (k === 'kind') kind = v; return c; }, limit: () => Promise.resolve({ data: kind === 'portfolio' ? (port ? [{ data: port }] : []) : (collab ? [{ data: collab }] : []) }) }; return c; }, insert: (r) => { inserted.push(r); return Promise.resolve({}); } }) : chain(owner ? [{ profile_slug: 'mine' }] : [])) };
  const anchor = { parentNode: { insertBefore: (e) => { box = e; } }, nextSibling: null };
  const doc = { readyState: 'complete', getElementById: (id) => (id === 'pfBio' ? anchor : (id === 'kilGenEdit' ? { addEventListener() {} } : null)), querySelector: () => null, createElement: () => ({ style: {}, set innerHTML(v) { this._h = v; }, get innerHTML() { return this._h; } }), addEventListener() {} };
  const w = { KIL_FLAGS: { primeUi: on }, get supabase() { touched++; return { createClient: () => sb }; } };
  vm.runInNewContext(src, { window: w, document: doc, location: { search: '?slug=mine' }, URLSearchParams, Promise }); return { w, get box() { return box; }, get touched() { return touched; }, inserted };
}
test('OFF: inert', async () => { const r = run(false, { port: { items: [{ type: 'photo', url: 'https://a.com/a.png' }] } }); await tick(); assert.equal(r.touched, 0); assert.equal(r.box, null); });
test('cleaners keep only https items, cap counts and lengths, and drop unknown types', () => {
  const r = run(false); const K = r.w.KilGeneral;
  const p = K.cleanPort([{ type: 'photo', url: 'https://a.com/1.png', title: 'x'.repeat(200) }, { type: 'photo', url: 'http://a.com/2.png' }, { type: 'video', url: 'javascript:1' }, { type: 'doc', url: 'https://a.com/d' }, ...Array.from({ length: 20 }, (_, i) => ({ type: 'video', url: 'https://v.com/' + i }))]);
  assert.equal(p.length, 12); assert.equal(p[0].title.length, 80); assert.ok(p.every((i) => /^https:/.test(i.url)));
  const c = K.cleanCollab([{ title: ' Need a DJ ', details: 'd'.repeat(900), link: 'javascript:1' }, { title: '   ' }, ...Array.from({ length: 9 }, (_, i) => ({ title: 'T' + i }))]);
  assert.equal(c.length, 5); assert.equal(c[0].title, 'Need a DJ'); assert.equal(c[0].details.length, 400); assert.equal(c[0].link, '');
});
test('visitor sees the public sections escaped, with no edit button; empty profile shows nothing', async () => {
  let r = run(true, { port: { items: [{ type: 'photo', url: 'https://a.com/a.png', title: '"><script>' }, { type: 'video', url: 'https://v.com/x', title: 'Set' }] }, collab: { posts: [{ title: 'Need <b>lights</b>', details: 'Sat', link: 'https://x.com/c' }] } }); await tick();
  const h = r.box.innerHTML; assert.match(h, /Portfolio/); assert.match(h, /Open for collaboration/); assert.match(h, /Need &lt;b&gt;lights&lt;\/b&gt;/); assert.ok(!/<script/.test(h)); assert.ok(!/kilGenEdit/.test(h)); assert.match(h, /href="https:\/\/x\.com\/c"/);
  r = run(true, {}); await tick(); assert.equal(r.box, null);
});
test('owner gets the edit button; a signed-in non-owner does not', async () => {
  let r = run(true, { uid: 'u', owner: true }); await tick(); assert.match(r.box.innerHTML, /kilGenEdit/);
  r = run(true, { uid: 'u', owner: false, port: { items: [{ type: 'photo', url: 'https://a.com/a.png' }] } }); await tick(); assert.ok(r.box && !/kilGenEdit/.test(r.box.innerHTML));
});
test('save path: https check before write, delete-then-insert per kind, created_by set; profile page loads the module', () => {
  assert.match(src, /Links must start with https:\/\//); assert.match(src, /delete\(\)\.eq\('profile_slug',slug\)\.eq\('kind',kind\)/); assert.match(src, /insert\(\{profile_slug:slug,kind:kind,data:data,created_by:uid\}\)/);
  assert.match(R('profile.html'), /prime-flags\.js[^"]*"><\/script>\s*<script src="\/assets\/js\/pages\/prime-owner\.js[^"]*"><\/script>\s*<script src="\/assets\/js\/pages\/profile-general\.js\?v=h[0-9a-f]{8}"/);
  assert.ok(!/cannabis|weed|service_role/i.test(src));
});
