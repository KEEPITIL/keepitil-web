// node --test assets/js/kil-follow.test.mjs
// Follow on artist + venue pages (assets/js/kil-follow.js): follows a REAL published profile only (else no button), shows the public
// count, signed-out goes to sign-in, signed-in toggles its own follows row, follower lists are never read, no email anywhere.
import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, existsSync } from 'node:fs';
import { JSDOM } from 'jsdom';

const root = new URL('../../', import.meta.url);
const rd = (p) => readFileSync(new URL(p, root), 'utf8');
const SRC = rd('assets/js/kil-follow.js');
const wins = []; after(() => wins.forEach((w) => { try { w.close(); } catch (e) { /* closed */ } }));
const tick = (w, ms = 15) => new Promise((r) => w.setTimeout(r, ms));

// profiles: published profile slugs. venues: slug -> owner_handle (published). session: null or {user:{id}}.
async function page({ html, url = 'https://keepitil.com/article/artist/djai/', profiles = [], venues = {}, session = null, stats = { followers: 0, is_following: false }, writeError = false, profileFail = false }) {
  const w = new JSDOM(`<!doctype html><html><head></head><body>${html}</body></html>`, { runScripts: 'outside-only', url }).window; wins.push(w);
  const log = { rest: [], rpc: [], writes: [], nav: [] };
  w.fetch = (u) => { u = String(u); log.rest.push(u);
    if (profileFail && /profile_meta/.test(u)) return Promise.resolve({ ok: false, json: () => Promise.resolve({}) });
    const m = /profile_meta\?.*slug=eq\.([^&]+)/.exec(u); if (m) return Promise.resolve({ ok: true, json: () => Promise.resolve(profiles.includes(decodeURIComponent(m[1])) ? [{ slug: decodeURIComponent(m[1]) }] : []) });
    const v = /venues\?.*slug=eq\.([^&]+)/.exec(u); if (v) { const o = venues[decodeURIComponent(v[1])]; return Promise.resolve({ ok: true, json: () => Promise.resolve(o === undefined ? [] : [{ owner_handle: o }]) }); }
    return Promise.resolve({ ok: true, json: () => Promise.resolve([]) }); };
  const q = (op, args) => ({ eq() { return this; }, then(res, rej) { log.writes.push([op, JSON.parse(JSON.stringify(args || {}))]); return Promise.resolve(writeError ? { error: { message: 'x' } } : { error: null }).then(res, rej); } });
  w.supabase = { createClient: () => ({
    auth: { getSession: () => Promise.resolve({ data: { session } }) },
    rpc: (n, a) => { log.rpc.push([n, JSON.parse(JSON.stringify(a))]); return Promise.resolve({ data: stats }); },
    from: (t) => { log.from = t; return { insert: (row) => q('insert:' + t, row), delete: () => q('delete:' + t), select: () => { throw new Error('a follower list must never be read'); } }; } }) };
  w.eval(SRC); w.KilFollow._go = (h) => log.nav.push(h);
  await tick(w, 40);
  const host = w.document.querySelector('[data-kil-follow-artist],[data-kil-follow-venue]');
  return { w, log, host, btn: () => host.querySelector('.kil-follow-btn'), note: () => host.querySelector('.kil-follow-note').textContent };
}
const ART = (slug) => `<div class="kil-follow" data-kil-follow-artist="${slug}" hidden></div>`;

test('an artist with a published profile: button shows the public count from get_profile_stats; nothing reads the follows table', async () => {
  const p = await page({ html: ART('djai'), profiles: ['djai'], stats: { followers: 7, is_following: true } });
  assert.equal(p.host.hidden, false); assert.equal(p.btn().textContent, 'Follow \u00b7 7', 'signed out is never "Following" even if the RPC said so');
  assert.deepEqual(p.log.rpc, [['get_profile_stats', { p_slug: 'djai' }]]);
  assert.ok(p.log.rest.every((u) => !/\/follows/.test(u)), 'no REST read of follows');
  assert.match(p.log.rest[0], /profile_meta\?select=slug&status=eq\.published&slug=eq\.djai&limit=1/);
});
test('no published profile (or the check fails): no button at all, no fake follow', async () => {
  for (const o of [{ profiles: [] }, { profiles: ['djai'], profileFail: true }]) {
    const p = await page({ html: ART('djai'), ...o });
    assert.equal(p.host.hidden, true); assert.equal(p.btn(), null); assert.deepEqual(p.log.rpc, []);
  }
  const bad = await page({ html: ART('../x?y'), profiles: ['../x?y'] });
  assert.equal(bad.btn(), null); assert.deepEqual(bad.log.rest, [], 'an unsafe slug is never sent');
});
test('signed out: tapping goes to sign-in and comes back here; nothing is written', async () => {
  const p = await page({ html: ART('djai'), profiles: ['djai'] });
  p.btn().click(); await tick(p.w);
  assert.deepEqual(p.log.nav, ['/login?next=%2Farticle%2Fartist%2Fdjai%2F']); assert.deepEqual(p.log.writes, []);
  assert.match(p.note(), /Sign in to follow/);
});
test('signed in: follow inserts ONLY the member\'s own row; unfollow deletes it; count and pressed state follow along', async () => {
  const p = await page({ html: ART('djai'), profiles: ['djai'], session: { user: { id: 'u-1' } }, stats: { followers: 2, is_following: false } });
  assert.equal(p.btn().textContent, 'Follow \u00b7 2'); assert.equal(p.btn().getAttribute('aria-pressed'), 'false');
  p.btn().click(); await tick(p.w);
  assert.deepEqual(p.log.writes[0], ['insert:follows', { profile_slug: 'djai', follower_id: 'u-1' }]);
  assert.equal(p.btn().textContent, 'Following \u00b7 3'); assert.equal(p.btn().getAttribute('aria-pressed'), 'true'); assert.match(p.note(), /notifications/);
  p.btn().click(); await tick(p.w);
  assert.equal(p.log.writes[1][0], 'delete:follows'); assert.equal(p.btn().textContent, 'Follow \u00b7 2');
});
test('a failed write changes nothing and says so', async () => {
  const p = await page({ html: ART('djai'), profiles: ['djai'], session: { user: { id: 'u-1' } }, stats: { followers: 2, is_following: false }, writeError: true });
  p.btn().click(); await tick(p.w);
  assert.equal(p.btn().textContent, 'Follow \u00b7 2'); assert.match(p.note(), /did not go through/); assert.equal(p.btn().disabled, false);
});
test('venue page: follows the venue\'s owner profile (from ?v=), only when that owner is a published profile', async () => {
  const V = '<div class="kil-follow" data-kil-follow-venue hidden></div>';
  let p = await page({ html: V, url: 'https://keepitil.com/venue?v=bleu', venues: { bleu: 'bleu-hall' }, profiles: ['bleu-hall'], stats: { followers: 1, is_following: false } });
  assert.equal(p.btn().textContent, 'Follow \u00b7 1'); assert.deepEqual(p.log.rpc, [['get_profile_stats', { p_slug: 'bleu-hall' }]]);
  assert.match(p.log.rest[0], /venues\?select=owner_handle&status=eq\.published&slug=eq\.bleu/);
  p = await page({ html: V, url: 'https://keepitil.com/venue?v=bleu', venues: { bleu: null } }); assert.equal(p.btn(), null, 'no owner: nothing to follow');
  p = await page({ html: V, url: 'https://keepitil.com/venue?v=bleu', venues: { bleu: 'ghost' }, profiles: [] }); assert.equal(p.btn(), null, 'owner without a published profile');
  p = await page({ html: V, url: 'https://keepitil.com/venue?v=bleu', venues: {} }); assert.equal(p.btn(), null, 'draft or missing venue');
});
test('pages: the venue page and every artist page mount it with their own slug; the script is loaded', () => {
  const venue = rd('venue.html'); assert.match(venue, /<div class="kil-follow" data-kil-follow-venue hidden><\/div>/); assert.match(venue, /src="\/assets\/js\/kil-follow\.js\?v=h[0-9a-f]+" defer/);
  const dirs = readdirSync(new URL('article/artist/', root)).filter((d) => existsSync(new URL(`article/artist/${d}/index.html`, root)));
  assert.ok(dirs.length >= 16);
  for (const d of dirs) { const h = rd(`article/artist/${d}/index.html`); assert.ok(h.includes(`data-kil-follow-artist="${d}"`), d); assert.match(h, /src="\/assets\/js\/kil-follow\.js\?v=h[0-9a-f]{8}" defer/, d); }
});
test('guards: no email, no follower list read, text set with textContent only', () => {
  assert.doesNotMatch(SRC, /send-email|mailto:|resend|sendgrid|smtp|digest/i);
  assert.doesNotMatch(SRC, /from\('follows'\)\.select|\/rest\/v1\/follows/);
  assert.doesNotMatch(SRC, /innerHTML|outerHTML|insertAdjacentHTML|document\.write/);
  assert.equal(SRC.match(/from\('follows'\)/g).length, 2, 'insert + delete only');
});
