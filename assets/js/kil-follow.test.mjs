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
async function page({ html, url = 'https://keepitil.com/article/artist/djai/', profiles = [], venues = {}, session = null, stats = { followers: 0, is_following: false }, writeError = false, profileFail = false, names = {}, push, hold = false, holdPush = false, holdStats = false }) {
  const w = new JSDOM(`<!doctype html><html><head></head><body>${html}</body></html>`, { runScripts: 'outside-only', url }).window; wins.push(w);
  const log = { rest: [], rpc: [], writes: [], nav: [] };
  w.fetch = (u) => { u = String(u); log.rest.push(u);
    if (profileFail && /profile_meta/.test(u)) return Promise.resolve({ ok: false, json: () => Promise.resolve({}) });
    const m = /profile_meta\?.*slug=eq\.([^&]+)/.exec(u); if (m) return Promise.resolve({ ok: true, json: () => Promise.resolve(profiles.includes(decodeURIComponent(m[1])) ? [{ slug: decodeURIComponent(m[1]), display_name: names[decodeURIComponent(m[1])] ?? null }] : []) });
    const v = /venues\?.*slug=eq\.([^&]+)/.exec(u); if (v) { const o = venues[decodeURIComponent(v[1])]; return Promise.resolve({ ok: true, json: () => Promise.resolve(o === undefined ? [] : [{ owner_handle: o }]) }); }
    return Promise.resolve({ ok: true, json: () => Promise.resolve([]) }); };
  const held = [], heldPush = [], heldStats = [];
  const q = (op, args) => ({ eq() { return this; }, then(res, rej) { log.writes.push([op, JSON.parse(JSON.stringify(args || {}))]);
    const ans = writeError ? { error: { message: 'x' } } : { error: null };
    if (hold) return new Promise((r) => held.push(() => r(ans))).then(res, rej);
    return Promise.resolve(ans).then(res, rej); } });
  const auth = { listeners: [], fire: (sess) => auth.listeners.forEach((f) => f('SIGNED_IN', sess)) };
  w.supabase = { createClient: () => ({
    auth: { getSession: () => Promise.resolve({ data: { session } }), onAuthStateChange: (f) => { auth.listeners.push(f); return { data: { subscription: { unsubscribe() {} } } }; } },
    rpc: (n, a) => { log.rpc.push([n, JSON.parse(JSON.stringify(a))]);
      if (n === 'kil_follow_push') { if (typeof push !== 'boolean') return Promise.resolve({ data: null, error: { message: 'function does not exist' } }); if (a.p_on !== null) push = a.p_on;
        const ans = { data: push, error: null };
        if (holdPush) return new Promise((r, j) => heldPush.push((how) => (how === 'reject' ? j(new Error('net')) : r(how || ans))));   // the test lets the answer go later
        return Promise.resolve(ans); }
      if (holdStats) { const snap = stats; return new Promise((r) => heldStats.push(() => r({ data: snap }))); }
      return Promise.resolve({ data: stats }); },
    from: (t) => { log.from = t; return { insert: (row) => q('insert:' + t, row), delete: () => q('delete:' + t), select: () => { throw new Error('a follower list must never be read'); } }; } }) };
  w.eval(SRC); w.KilFollow._go = (h) => log.nav.push(h);
  await tick(w, 40);
  const host = w.document.querySelector('[data-kil-follow-artist],[data-kil-follow-venue]');
  return { w, log, host, held, heldPush, auth, setStats: (v) => { stats = v; }, setPush: (v) => { push = v; }, setHoldPush: (v) => { holdPush = v; }, heldStats, setHoldStats: (v) => { holdStats = v; }, btn: () => host.querySelector('.kil-follow-btn'), push: () => host.querySelector('.kil-follow-push'), note: () => host.querySelector('.kil-follow-note').textContent };
}
const ART = (slug) => `<div class="kil-follow" data-kil-follow-artist="${slug}" hidden></div>`;

test('an artist with a published profile: button shows the public count from get_profile_stats; nothing reads the follows table', async () => {
  const p = await page({ html: ART('djai'), profiles: ['djai'], stats: { followers: 7, is_following: true } });
  assert.equal(p.host.hidden, false); assert.equal(p.btn().textContent, 'Follow \u00b7 7', 'signed out is never "Following" even if the RPC said so');
  assert.deepEqual(p.log.rpc, [['get_profile_stats', { p_slug: 'djai' }]]);
  assert.ok(p.log.rest.every((u) => !/\/follows/.test(u)), 'no REST read of follows');
  assert.match(p.log.rest[0], /profile_meta\?select=slug,display_name&status=eq\.published&slug=eq\.djai&limit=1/);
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
  assert.equal(p.btn().textContent, 'Follow organizer \u00b7 1', 'no display name: it says organizer, never a bare Follow that reads as the venue'); assert.deepEqual(p.log.rpc, [['get_profile_stats', { p_slug: 'bleu-hall' }]]);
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
test('venue page names WHO is followed (the owner), artist pages keep plain Follow; a hostile name is plain text, trimmed', async () => {
  const V = '<div class="kil-follow" data-kil-follow-venue hidden></div>';
  let p = await page({ html: V, url: 'https://keepitil.com/venue?v=bleu', venues: { bleu: 'bleu-hall' }, profiles: ['bleu-hall'], names: { 'bleu-hall': 'Bleu Hall Presents' }, stats: { followers: 3, is_following: false } });
  assert.equal(p.btn().textContent, 'Follow Bleu Hall Presents \u00b7 3');
  p = await page({ html: V, url: 'https://keepitil.com/venue?v=bleu', venues: { bleu: 'x' }, profiles: ['x'], names: { x: '<img src=x onerror=alert(1)>' + 'A'.repeat(60) } });
  assert.equal(p.host.querySelector('img'), null); assert.ok(p.btn().textContent.length <= 'Follow '.length + 40); assert.doesNotMatch(p.btn().textContent, /[<>]/);
  const a = await page({ html: ART('djai'), profiles: ['djai'], names: { djai: 'DJ AI' }, stats: { followers: 2, is_following: false } });
  assert.equal(a.btn().textContent, 'Follow \u00b7 2', 'the artist page IS the profile: no name needed');
});
test('push is a SEPARATE yes: following never turns it on; the box shows only for a follower, unticked by default, and writes only on a tick', async () => {
  const p = await page({ html: ART('djai'), profiles: ['djai'], session: { user: { id: 'u-1' } }, stats: { followers: 0, is_following: false }, push: false });
  assert.equal(p.push().hidden, true, 'not following: no push box');
  p.btn().click(); await tick(p.w, 30);
  assert.deepEqual(p.log.writes, [['insert:follows', { profile_slug: 'djai', follower_id: 'u-1' }]], 'the follow writes only the follow row');
  assert.ok(p.log.rpc.every(([n, a]) => n !== 'kil_follow_push' || a.p_on === null), 'following never sets push');
  assert.equal(p.push().hidden, false); assert.equal(p.push().querySelector('input').checked, false, 'off by default');
  const box = p.push().querySelector('input'); box.checked = true; box.dispatchEvent(new p.w.Event('change')); await tick(p.w, 30);
  assert.deepEqual(p.log.rpc.filter(([n, a]) => n === 'kil_follow_push' && a.p_on !== null), [['kil_follow_push', { p_slug: 'djai', p_on: true }]]);
  assert.equal(box.checked, true); assert.match(p.note(), /Push alerts on for this profile/);
  p.btn().click(); await tick(p.w, 30); assert.equal(p.push().hidden, true, 'unfollowed: the box goes');
});
test('push box: hidden while the server has no kil_follow_push (SQL not applied yet) and for a signed-out visitor', async () => {
  const p = await page({ html: ART('djai'), profiles: ['djai'], session: { user: { id: 'u-1' } }, stats: { followers: 1, is_following: true } });
  assert.equal(p.btn().textContent, 'Following \u00b7 1'); assert.equal(p.push().hidden, true);
  const out = await page({ html: ART('djai'), profiles: ['djai'], stats: { followers: 1, is_following: true }, push: true });
  assert.equal(out.push().hidden, true); assert.ok(out.log.rpc.every(([n]) => n !== 'kil_follow_push'), 'signed out: never asked');
  const on = await page({ html: ART('djai'), profiles: ['djai'], session: { user: { id: 'u-1' } }, stats: { followers: 1, is_following: true }, push: true });
  assert.equal(on.push().hidden, false); assert.equal(on.push().querySelector('input').checked, true, 'an earlier yes is shown as ticked');
});
test('DRAFT SQL: push only for followers who said yes; own row only; md5-chained after the #752 escape body; rollback restores it', () => {
  const up = rd('supabase/migrations/20261230180000_follow_push_consent.sql'), down = rd('supabase/migrations/20261230180000_follow_push_consent.rollback.sql');
  assert.match(up, /^-- DRAFT — NOT APPLIED/);
  assert.match(up, /alter table public\.follows add column if not exists notify_push boolean not null default false/);
  assert.match(up, /is distinct from 'f5225773d1a67bb8643ae982a5b2c7df'/, 'precheck: the #752 escape body is live');
  assert.match(up, /select coalesce\(array_agg\(i\.user_id\) filter \(where f2\.notify_push\),'\{\}'\)/);
  assert.match(up, /security definer/i); assert.match(up, /where profile_slug = p_slug and follower_id = auth\.uid\(\)/);
  assert.match(up, /revoke all on function public\.kil_follow_push\(text, boolean\) from public, anon/);
  assert.doesNotMatch(up, /send-email|smtp|resend/i);
  assert.match(down, /is distinct from 'f5225773d1a67bb8643ae982a5b2c7df'|drop function if exists public\.kil_follow_push\(text, boolean\)/);
  assert.match(down, /alter table public\.follows drop column if exists notify_push/);
});
test('account switch (Echo): sign-out or another account resets following + push at once; the new account\'s own answers are read', async () => {
  const p = await page({ html: ART('djai'), profiles: ['djai'], session: { user: { id: 'u-1' } }, stats: { followers: 3, is_following: true }, push: true });
  assert.equal(p.btn().textContent, 'Following \u00b7 3'); assert.equal(p.push().hidden, false); assert.equal(p.push().querySelector('input').checked, true);
  p.setStats({ followers: 3, is_following: true }); p.auth.fire(null); await tick(p.w, 30);
  assert.equal(p.btn().textContent, 'Follow \u00b7 3', 'signed out: never "Following", even though the RPC still says so');
  assert.equal(p.push().hidden, true, 'no push box for nobody');
  p.setStats({ followers: 3, is_following: false }); p.setPush(false); p.auth.fire({ user: { id: 'u-2' } }); await tick(p.w, 30);
  assert.equal(p.btn().textContent, 'Follow \u00b7 3'); assert.equal(p.push().hidden, true, 'u-2 does not follow: no box');
  const n = p.log.rpc.length; p.auth.fire({ user: { id: 'u-2' }, access_token: 'refreshed' }); await tick(p.w, 30);
  assert.equal(p.log.rpc.length, n, 'a token refresh for the same account re-reads nothing');
});
test('a stale answer from the previous account is dropped: a follow write that lands after the switch does not mark the new account as following', async () => {
  const p = await page({ html: ART('djai'), profiles: ['djai'], session: { user: { id: 'u-1' } }, stats: { followers: 1, is_following: false }, push: false, hold: true });
  p.btn().click(); await tick(p.w);
  assert.equal(p.btn().disabled, true); assert.equal(p.held.length, 1);
  p.setStats({ followers: 1, is_following: false }); p.auth.fire({ user: { id: 'u-2' } }); await tick(p.w, 30);
  assert.equal(p.btn().disabled, false, 'the new account can act at once');
  p.held[0](); await tick(p.w, 30);
  assert.equal(p.btn().textContent, 'Follow \u00b7 1', 'u-1\'s write answer is not applied to u-2'); assert.equal(p.btn().getAttribute('aria-pressed'), 'false');
  assert.equal(p.note(), '', 'and no "Following." note for u-2');
  assert.ok(p.log.rpc.every(([n, a]) => n !== 'kil_follow_push' || a.p_on === null));
});
test('a stale push read from the previous account is dropped', async () => {
  const p = await page({ html: ART('djai'), profiles: ['djai'], session: { user: { id: 'u-1' } }, stats: { followers: 1, is_following: true }, push: true });
  // u-1 is following with push on; u-2 signs in and does not follow: whatever u-1's in-flight reads answer, u-2 sees no box
  p.setStats({ followers: 1, is_following: false }); p.auth.fire({ user: { id: 'u-2' } }); await tick(p.w, 30);
  assert.equal(p.push().hidden, true); assert.equal(p.push().querySelector('input').checked, false);
  const src = readFileSync(new URL('assets/js/kil-follow.js', root), 'utf8');
  for (const f of ['function readPush()', 'function stats()', "box.addEventListener('change'", "btn.addEventListener('click'"]) assert.ok(src.slice(src.indexOf(f)).slice(0, 700).includes('g !== gen') || src.slice(src.indexOf(f)).slice(0, 700).includes('g === gen'), f + ' checks the generation');
});
// Echo 12-31 (#757 follow-up): the first .then of readPush and of the checkbox handler dropped a stale answer, but the LAST step still ran for it:
// draw() and box.disabled = false. An old account's answer could so re-enable (and redraw) the box while the new account's own request was in flight.
test('a stale checkbox answer from the previous account never re-enables or redraws the box of the new account', async () => {
  const p = await page({ html: ART('djai'), profiles: ['djai'], session: { user: { id: 'u-1' } }, stats: { followers: 1, is_following: true }, push: false });
  const box = p.push().querySelector('input'); assert.equal(p.push().hidden, false); assert.equal(box.disabled, false);
  p.setHoldPush(true); box.checked = true; box.dispatchEvent(new p.w.Event('change')); await tick(p.w);
  assert.equal(box.disabled, true, 'u-1 is waiting for its answer'); assert.equal(p.heldPush.length, 1);
  // the account changes while u-1's write is in flight; u-2 follows too, push off
  p.setHoldPush(false); p.setPush(false); p.setStats({ followers: 1, is_following: true }); p.auth.fire({ user: { id: 'u-2' } }); await tick(p.w, 30);
  assert.equal(p.push().hidden, false); assert.equal(box.checked, false, 'u-2 sees its own answer');
  // u-2 ticks; its own request is now in flight
  p.setHoldPush(true); box.checked = true; box.dispatchEvent(new p.w.Event('change')); await tick(p.w);
  assert.equal(box.disabled, true); assert.equal(p.heldPush.length, 2);
  // u-1's old answer lands now
  p.heldPush[0](); await tick(p.w, 30);
  assert.equal(box.disabled, true, 'the old answer does not re-enable the box while u-2 is still waiting');
  assert.equal(box.checked, true, 'and does not redraw it (u-2 ticked it)');
  assert.equal(p.note(), '', 'and writes no note');
  p.heldPush[1](); await tick(p.w, 30);
  assert.equal(box.disabled, false); assert.equal(box.checked, true); assert.match(p.note(), /Push alerts on for this profile/);
});
test('the account switch itself unlocks the box: the old account\'s unanswered request does not keep the new account locked out', async () => {
  const p = await page({ html: ART('djai'), profiles: ['djai'], session: { user: { id: 'u-1' } }, stats: { followers: 1, is_following: true }, push: false });
  const box = p.push().querySelector('input');
  p.setHoldPush(true); box.checked = true; box.dispatchEvent(new p.w.Event('change')); await tick(p.w);
  assert.equal(box.disabled, true);
  p.setHoldPush(false); p.setPush(false); p.auth.fire({ user: { id: 'u-2' } }); await tick(p.w, 30);
  assert.equal(p.push().hidden, false); assert.equal(box.disabled, false, 'u-2 can act at once, and u-1\'s answer never arrives');
  assert.equal(box.checked, false);
  p.auth.fire(null); await tick(p.w, 30);
  assert.equal(p.push().hidden, true); assert.equal(box.disabled, false, 'signed out: nothing left locked');
});
test('a stale checkbox answer that FAILS is dropped the same way (rejected promise)', async () => {
  const p = await page({ html: ART('djai'), profiles: ['djai'], session: { user: { id: 'u-1' } }, stats: { followers: 1, is_following: true }, push: false });
  const box = p.push().querySelector('input');
  p.setHoldPush(true); box.checked = true; box.dispatchEvent(new p.w.Event('change')); await tick(p.w);
  p.setHoldPush(false); p.setPush(false); p.auth.fire({ user: { id: 'u-2' } }); await tick(p.w, 30);
  p.setHoldPush(true); box.checked = true; box.dispatchEvent(new p.w.Event('change')); await tick(p.w);
  p.heldPush[0]('reject'); await tick(p.w, 30);
  assert.equal(box.disabled, true); assert.equal(box.checked, true); assert.equal(p.note(), '', 'no "did not go through" for somebody else\'s request');
  p.heldPush[1](); await tick(p.w, 30); assert.equal(box.disabled, false); assert.equal(box.checked, true);
});
test('a stale push READ from the previous account never redraws the box of the new account', async () => {
  // u-1's first push read is still in flight when u-2 signs in
  const p = await page({ html: ART('djai'), profiles: ['djai'], session: { user: { id: 'u-1' } }, stats: { followers: 1, is_following: true }, push: true, holdPush: true });
  assert.equal(p.heldPush.length, 1, 'u-1: the read is waiting'); assert.equal(p.push().hidden, true);
  p.setHoldPush(false); p.setPush(false); p.auth.fire({ user: { id: 'u-2' } }); await tick(p.w, 30);
  const box = p.push().querySelector('input'); assert.equal(p.push().hidden, false); assert.equal(box.checked, false);
  p.setHoldPush(true); box.checked = true; box.dispatchEvent(new p.w.Event('change')); await tick(p.w);
  assert.equal(box.disabled, true); assert.equal(p.heldPush.length, 2);
  p.heldPush[0]({ data: true, error: null }); await tick(p.w, 30);   // u-1's old read answers "push on"
  assert.equal(box.checked, true, 'not redrawn from the old answer'); assert.equal(box.disabled, true, 'u-2 still waiting for its own answer');
  p.heldPush[1](); await tick(p.w, 30); assert.equal(box.disabled, false); assert.equal(box.checked, true);
});
test('same account: the box is locked while its own request is in flight and unlocked after, whatever the answer', async () => {
  const p = await page({ html: ART('djai'), profiles: ['djai'], session: { user: { id: 'u-1' } }, stats: { followers: 1, is_following: true }, push: false });
  const box = p.push().querySelector('input');
  p.setHoldPush(true); box.checked = true; box.dispatchEvent(new p.w.Event('change')); await tick(p.w);
  assert.equal(box.disabled, true);
  p.heldPush[0]('reject'); await tick(p.w, 30);
  assert.equal(box.disabled, false, 'a failed request unlocks the box'); assert.equal(box.checked, false, 'and shows what the server still holds'); assert.match(p.note(), /did not go through/);
  box.checked = true; box.dispatchEvent(new p.w.Event('change')); await tick(p.w); assert.equal(box.disabled, true);
  p.heldPush[1]({ data: null, error: { message: 'x' } }); await tick(p.w, 30);
  assert.equal(box.disabled, false); assert.equal(box.checked, false); assert.match(p.note(), /did not go through/);
});
test('source: the last step of readPush and of the checkbox handler checks the generation before it draws or unlocks', () => {
  const read = SRC.slice(SRC.indexOf('function readPush()'), SRC.indexOf("box.addEventListener('change'"));
  const change = SRC.slice(SRC.indexOf("box.addEventListener('change'"), SRC.indexOf('function draw()'));
  assert.doesNotMatch(read, /\.then\(draw\)/, 'readPush: no unconditional draw');
  assert.doesNotMatch(change, /\.then\(function \(\) \{ box\.disabled = false; draw\(\); \}\)/, 'checkbox: no unconditional unlock');
  for (const [name, part] of [['readPush', read], ['checkbox', change]]) {
    const last = part.slice(part.lastIndexOf('.then('));
    assert.match(last, /g [!=]== gen/, name + ': the last step is generation-checked');
  }
});
test('an old account\'s stats answer does not start a second push read under the new account', async () => {
  const p = await page({ html: ART('djai'), profiles: ['djai'], session: { user: { id: 'u-1' } }, stats: { followers: 1, is_following: true }, push: false });
  // u-2 signs in while its stats read is slow; then u-3 signs in and gets its answers at once
  p.setHoldStats(true); p.auth.fire({ user: { id: 'u-2' } }); await tick(p.w);
  assert.equal(p.heldStats.length, 1);
  p.setHoldStats(false); p.auth.fire({ user: { id: 'u-3' } }); await tick(p.w, 30);
  const reads = () => p.log.rpc.filter(([n, a]) => n === 'kil_follow_push' && a.p_on === null).length;
  const n = reads(); assert.equal(p.push().hidden, false);
  p.heldStats[0](); await tick(p.w, 30);
  assert.equal(reads(), n, 'u-2\'s late stats answer asks nothing more');
});

