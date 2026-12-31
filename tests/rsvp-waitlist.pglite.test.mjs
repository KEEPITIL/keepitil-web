// KEEPITIL 2.0 T4: RSVP cap, waitlist and "still coming?". Migration 20261231120000_rsvp_waitlist.sql (DRAFT), run for real in PGlite on the #750 stand-in.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
const here = path.dirname(fileURLToPath(import.meta.url));
const rd = (f) => fs.readFileSync(path.join(here, '..', 'supabase', 'migrations', f), 'utf8');
const dir = process.env.KIL_PGLITE;
const PGlite = dir ? (await import(pathToFileURL(path.join(dir, 'dist', 'index.js')).href)).PGlite : null;
const skip = PGlite ? false : 'set KIL_PGLITE to the @electric-sql/pglite package directory';
const A = '11111111-1111-1111-1111-111111111111', B = '22222222-2222-2222-2222-222222222222';
const STANDIN = (() => { const s = fs.readFileSync(path.join(here, 'rsvp-link.pglite.test.mjs'), 'utf8'); const a = s.indexOf('const STANDIN = `') + 'const STANDIN = `'.length; return s.slice(a, s.indexOf('`;', a)).replaceAll('${A}', A).replaceAll('${B}', B); })();
const UP = rd('20261231120000_rsvp_waitlist.sql'), DOWN = rd('20261231120000_rsvp_waitlist.rollback.sql');
async function fresh(cap = 2) { const db = new PGlite(); await db.exec(STANDIN); await db.exec(rd('20261230120000_rsvp_link.sql')); await db.exec(rd('20261230200000_rsvp_owner_only.sql').replace(/do \$g\$[\s\S]*?end \$g\$;/g, '')); await db.exec(UP);
  await db.query("update public.events set rsvp_cap = $1, starts_at = now() + interval '3 hours', ends_at = now() + interval '8 hours' where slug = 'night'", [cap]); return db; }
const anon = async (db, q, a) => { await db.exec('set role anon'); try { return (await db.query(q, a)).rows[0]?.r; } finally { await db.exec('reset role'); } };
const dev = (n) => 'dev-' + String(n).padStart(8, '0');
const tap = (db, n) => anon(db, 'select public.kil_rsvp($1, $2) as r', ['night', dev(n)]);
const state = (db, n) => anon(db, 'select public.kil_rsvp_state($1, $2) as r', ['night', dev(n)]);
const join = (db, n, email) => anon(db, 'select public.kil_waitlist_join($1, $2, $3, $4) as r', ['night', dev(n), 'W' + n, email]);
const coming = (db, n, yes) => anon(db, 'select public.kil_rsvp_still_coming($1, $2, $3) as r', ['night', dev(n), yes]);
const count = async (db, t) => (await db.query(`select count(*)::int n from public.${t}`)).rows[0].n;

test('the cap refuses the next tap, and the state says full', { skip }, async () => {
  const db = await fresh(); await tap(db, 1); await tap(db, 2);
  await assert.rejects(tap(db, 3), /event_full/); assert.equal(await count(db, 'event_registrations'), 2);
  const s = await state(db, 3); assert.equal(s.full, true); assert.equal(s.going, false);
});
test('a guest already on the list can still add details when the event is full', { skip }, async () => {
  const db = await fresh(); await tap(db, 1); await tap(db, 2);
  assert.deepEqual(await anon(db, 'select public.kil_rsvp($1,$2,$3,$4) as r', ['night', dev(1), 'Ana', 'ana@x.test']), { ok: true });
});
test('"no" frees the spot and hands it to the longest-waiting guest; "yes" stops the question', { skip }, async () => {
  const db = await fresh(); await tap(db, 1); await tap(db, 2);
  await join(db, 3, 'c@x.test'); await join(db, 4, 'd@x.test'); assert.equal((await state(db, 3)).waitlisted, true);
  assert.equal((await state(db, 1)).ask, true);
  await coming(db, 2, true); assert.equal((await state(db, 2)).ask, false);
  await coming(db, 1, false);
  assert.equal((await state(db, 1)).going, false); assert.equal((await state(db, 3)).going, true); assert.equal((await state(db, 3)).waitlisted, false);
  assert.equal((await state(db, 4)).waitlisted, true); assert.equal(await count(db, 'event_registrations'), 2);
});
test('a waiter who gets in by tapping leaves the waitlist and is never seated twice', { skip }, async () => {
  const db = await fresh(); await tap(db, 1); await tap(db, 2); await join(db, 3, 'c@x.test'); await join(db, 4, 'd@x.test');
  await db.query("update public.events set rsvp_cap = 3 where slug = 'night'"); await tap(db, 3);
  assert.equal((await state(db, 3)).waitlisted, false, 'the tap removed their waitlist row');
  await coming(db, 1, false);
  assert.equal((await state(db, 4)).going, true); assert.equal(await count(db, 'event_registrations'), 3); assert.equal(await count(db, 'event_waitlist'), 0);
});
test('promotion skips waiters who are already in (same browser, or same email from another) and seats the next one', { skip }, async () => {
  const db = await fresh(); await tap(db, 1); await anon(db, 'select public.kil_rsvp($1,$2,$3,$4) as r', ['night', dev(2), 'Bo', 'bo@x.test']);
  await join(db, 2, 'other@x.test'); await join(db, 7, 'bo@x.test'); await join(db, 4, 'd@x.test');
  await coming(db, 1, false);
  assert.equal((await state(db, 4)).going, true); assert.equal((await state(db, 7)).going, false);
  assert.equal(await count(db, 'event_registrations'), 2); assert.equal(await count(db, 'event_waitlist'), 0);
});
test('one browser cannot free another guest\'s spot', { skip }, async () => {
  const db = await fresh(); await tap(db, 1); await coming(db, 9, false); assert.equal(await count(db, 'event_registrations'), 1);
});
test('no cap set: never full', { skip }, async () => {
  const db = await fresh(null); for (let i = 1; i <= 4; i++) await tap(db, i); assert.equal((await state(db, 5)).full, false);
});
test('the waitlist is not readable by the API roles; join needs a contact; only the owner sets the cap', { skip }, async () => {
  const db = await fresh();
  await db.exec('set role anon'); await assert.rejects(db.query('select * from public.event_waitlist'), /permission denied/); await assert.rejects(db.query("select public.kil_set_rsvp_cap('night', 5)"), /permission denied/); await db.exec('reset role');
  assert.deepEqual(await anon(db, 'select public.kil_waitlist_join($1, $2) as r', ['night', dev(3)]), { error: 'contact_needed' });
});
test('the owner reads and sets the cap; another signed-in user cannot', { skip }, async () => {
  const db = await fresh(null);
  const as = async (uid, q) => { await db.exec(`select set_config('request.jwt.claim.sub', '${uid}', false)`); await db.exec('set role authenticated'); try { return (await db.query(q)).rows[0].r; } finally { await db.exec('reset role'); } };
  const owner = (await as(A, "select public.kil_set_rsvp_cap('night', 7) as r")).ok ? A : B, other = owner === A ? B : A;
  await as(owner, "select public.kil_set_rsvp_cap('night', 7) as r");
  assert.deepEqual(await as(owner, "select public.kil_get_rsvp_cap('night') as r"), { ok: true, cap: 7, waiting: 0 });
  assert.deepEqual(await as(other, "select public.kil_set_rsvp_cap('night', 1) as r"), { error: 'forbidden' });
  assert.deepEqual(await as(other, "select public.kil_get_rsvp_cap('night') as r"), { error: 'forbidden' });
});
test('rollback removes it all and leaves RSVPs', { skip }, async () => {
  const db = await fresh(); await tap(db, 1); await db.exec(DOWN);
  assert.equal(await count(db, 'event_registrations'), 1); await tap(db, 2); await tap(db, 3); assert.equal(await count(db, 'event_registrations'), 3);
  await db.exec(UP);
});
