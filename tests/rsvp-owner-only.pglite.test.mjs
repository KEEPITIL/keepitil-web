// P0 (Echo on live #750): kil_rsvp may update ONLY the caller's own row (same browser). Migration 20261230200000_rsvp_owner_only.sql (DRAFT),
// run for real in PGlite on the #750 stand-in, starting from the body LIVE on prod (md5 c0c1cd44…, restored byte for byte by the rollback file).
//   KIL_PGLITE=/path/node_modules/@electric-sql/pglite node --test tests/rsvp-owner-only.pglite.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
const here = path.dirname(fileURLToPath(import.meta.url));
const rd = (f) => fs.readFileSync(path.join(here, '..', 'supabase', 'migrations', f), 'utf8');
const dir = process.env.KIL_PGLITE;
let PGlite = null;
if (dir) { PGlite = (await import(pathToFileURL(path.join(dir, 'dist', 'index.js')).href)).PGlite; }
const skip = PGlite ? false : 'set KIL_PGLITE to the @electric-sql/pglite package directory';
const BASE = rd('20261230120000_rsvp_link.sql'), UP = rd('20261230200000_rsvp_owner_only.sql'), RB = rd('20261230200000_rsvp_owner_only.rollback.sql');
const OLD = 'c0c1cd445aa634e19864ac5c29cf5afe', NEW = '525f12899c2f80061f2b21cb892b7a8b';
const A = '11111111-1111-1111-1111-111111111111', B = '22222222-2222-2222-2222-222222222222';
// the same stand-in as tests/rsvp-link.pglite.test.mjs (taken from it, so the two never drift)
const STANDIN = (() => { const s = fs.readFileSync(path.join(here, 'rsvp-link.pglite.test.mjs'), 'utf8'); const a = s.indexOf('const STANDIN = `') + 'const STANDIN = `'.length; return s.slice(a, s.indexOf('`;', a)).replaceAll('${A}', A).replaceAll('${B}', B); })();
// the live prod body: the rollback file's create statement (the rollback restores exactly what prod runs today)
const LIVE = (() => { const a = RB.indexOf('create or replace function public.kil_rsvp('); return RB.slice(a, RB.indexOf('$' + '$;', a) + 3); })();
async function fresh(up = true) { const db = new PGlite(); await db.exec(STANDIN); await db.exec(BASE); await db.exec(LIVE); if (up) await db.exec(UP); return db; }
const md5 = async (db) => (await db.query(`select md5(prosrc) m from pg_proc where oid = 'public.kil_rsvp(text,text,text,text,text,boolean,text,text)'::regprocedure`)).rows[0].m;
const anon = async (db, fn) => { await db.exec('reset role'); await db.exec(`select set_config('request.jwt.claim.sub', '', false)`); await db.exec('set role anon'); try { return await fn(); } finally { await db.exec('reset role'); } };
const rsvp = async (db, a) => (await db.query('select public.kil_rsvp($1, $2, $3, $4, $5, $6, $7, $8) as r', [a.slug ?? 'night', a.device ?? null, a.name ?? null, a.email ?? null, a.phone ?? null, a.show ?? null, a.source ?? 'one_tap', a.hp ?? null])).rows[0].r;
const rows = async (db) => (await db.query('select contact_key, buyer_email, buyer_name, answers from public.event_registrations order by id')).rows;
const names = async (db, slug = 'night') => [...(await anon(db, async () => (await db.query('select public.get_event_going_names($1) as n', [slug])).rows[0].n))];
const dev = (n) => 'dev-' + String(n).padStart(8, '0');
const MAYA = { device: dev(1), name: 'Maya', email: 'maya@x.test', show: false, source: 'link_rsvp' };

test('BEFORE (the live body): another device that knows the email renames the guest and puts her on the public list: the P0', { skip }, async () => {
  const db = await fresh(false); assert.equal(await md5(db), OLD);
  await anon(db, async () => { await rsvp(db, MAYA); await rsvp(db, { device: dev(66), name: 'Pwned', email: 'MAYA@x.test', show: true }); });
  const r = await rows(db); assert.equal(r.length, 1); assert.equal(r[0].buyer_name, 'Pwned'); assert.equal(r[0].answers.show_name, 'true');
  assert.deepEqual(await names(db), ['Pwned']);
});
test('AFTER: an email match from another device answers ok and changes NOTHING (name, email, phone, show_name, source)', { skip }, async () => {
  const db = await fresh(); assert.equal(await md5(db), NEW);
  await anon(db, async () => { assert.deepEqual(await rsvp(db, MAYA), { ok: true }); });
  const before = await rows(db);
  await anon(db, async () => { assert.deepEqual(await rsvp(db, { device: dev(66), name: 'Pwned', email: ' MAYA@X.test', phone: '555-010-9999', show: true, source: 'one_tap_followup' }), { ok: true }); });
  assert.deepEqual(await rows(db), before, 'byte-for-byte the same row');
  assert.deepEqual(await names(db), [], 'show_name stayed false: no name on the public list');
});
test('AFTER: a phone match from another device answers ok and changes nothing; it adds no second row either', { skip }, async () => {
  const db = await fresh();
  await anon(db, async () => { await rsvp(db, { device: dev(2), name: 'Jo', phone: '+1 (555) 010-2000', show: false }); });
  const before = await rows(db);
  await anon(db, async () => { assert.deepEqual(await rsvp(db, { device: dev(77), name: 'Mallory', phone: '15550102000', show: true }), { ok: true }); });
  assert.deepEqual(await rows(db), before); assert.deepEqual(await names(db), []);
});
test('AFTER: show_name never goes false -> true from another device, and never true -> false either (the row is not touched)', { skip }, async () => {
  const db = await fresh();
  await anon(db, async () => { await rsvp(db, { ...MAYA, show: true }); await rsvp(db, { device: dev(66), name: 'Maya', email: 'maya@x.test', show: false }); });
  assert.equal((await rows(db))[0].answers.show_name, 'true'); assert.deepEqual(await names(db), ['Maya']);
});
test('AFTER: a device id that only appears in ANOTHER row\'s answers cannot take it over (contact_key must be d:<device> or that row\'s own owner_key)', { skip }, async () => {
  const db = await fresh();
  // a row whose answers name dev(5) but whose key belongs to a different email (a direct insert can write any answers): not dev(5)'s row
  await db.query(`insert into public.event_registrations (event_id, event_slug, buyer_email, buyer_name, answers) values ((select id from public.events where slug = 'night'), 'night', 'vic@x.test', 'Vic', '{"rsvp":true,"device":"${dev(5)}","owner_key":"e:other@x.test","show_name":"false"}')`);
  const before = await rows(db);
  await anon(db, async () => { assert.deepEqual(await rsvp(db, { device: dev(5), name: 'Owned', email: 'vic@x.test', show: true }), { ok: true }); });
  assert.deepEqual(await rows(db), before);
});
test('AFTER: the SAME browser still updates its own row: tap, then details (key moves to the email), then a later change, then hiding the name', { skip }, async () => {
  const db = await fresh();
  await anon(db, async () => {
    await rsvp(db, { device: dev(1) });                                                                  // tap: d:<device>
    await rsvp(db, { device: dev(1), name: 'Maya', email: 'Maya@X.test', show: true, source: 'link_rsvp' });   // details: moves to e:maya@x.test
  });
  let r = await rows(db); assert.equal(r.length, 1); assert.equal(r[0].contact_key, 'e:maya@x.test'); assert.equal(r[0].answers.owner_key, 'e:maya@x.test');
  assert.deepEqual(await names(db), ['Maya']);
  await anon(db, async () => { await rsvp(db, { device: dev(1), name: 'Maya L', email: 'maya@x.test', show: true, phone: '555-010-2000' }); });
  r = await rows(db); assert.equal(r[0].buyer_name, 'Maya L'); assert.equal(r[0].answers.phone, '555-010-2000');
  await anon(db, async () => { await rsvp(db, { device: dev(1), name: 'Maya L', email: 'maya@x.test', show: false }); });
  assert.equal((await rows(db))[0].answers.show_name, 'false'); assert.deepEqual(await names(db), []);
});
test('AFTER: a first write with an email records owner_key, so the same browser can edit it; a new device + new email is a new guest', { skip }, async () => {
  const db = await fresh();
  await anon(db, async () => { await rsvp(db, { device: dev(3), name: 'Sam', email: 'sam@x.test', show: false }); await rsvp(db, { device: dev(3), name: 'Sam', email: 'sam@x.test', show: true }); });
  let r = await rows(db); assert.equal(r.length, 1); assert.equal(r[0].answers.owner_key, 'e:sam@x.test'); assert.equal(r[0].answers.show_name, 'true');
  await anon(db, async () => { await rsvp(db, { device: dev(4), name: 'Ann', email: 'ann@x.test' }); });
  assert.equal((await rows(db)).length, 2);
});
test('AFTER: a row written BEFORE the fix whose key already moved to an email (no owner_key) reads as "already registered" for every caller', { skip }, async () => {
  const db = await fresh(false);
  await anon(db, async () => { await rsvp(db, { device: dev(1) }); await rsvp(db, MAYA); });
  await db.exec(UP);
  const before = await rows(db); assert.equal(before[0].contact_key, 'e:maya@x.test'); assert.equal(before[0].answers.owner_key, undefined);
  await anon(db, async () => { assert.deepEqual(await rsvp(db, { device: dev(66), name: 'X', email: 'maya@x.test', show: true }), { ok: true }); assert.deepEqual(await rsvp(db, { ...MAYA, show: true }), { ok: true }); });
  assert.deepEqual(await rows(db), before);
});
test('AFTER: the field checks, honeypot and closed-event answers are unchanged', { skip }, async () => {
  const db = await fresh();
  await anon(db, async () => {
    assert.deepEqual(await rsvp(db, { device: 'BAD DEVICE!' }), { error: 'bad_device' });
    assert.deepEqual(await rsvp(db, { device: dev(1), email: 'nope' }), { error: 'bad_email' });
    assert.deepEqual(await rsvp(db, { device: dev(1), email: 'a@x.test', show: true }), { error: 'name_needed' });
    assert.deepEqual(await rsvp(db, { slug: 'secret', device: dev(1) }), { error: 'event_closed' });
    assert.deepEqual(await rsvp(db, { device: dev(1), name: 'Bot', hp: 'x' }), { ok: true });
  });
  assert.equal((await rows(db)).length, 0);
});
test('prechecks: refuses a body that is not the live one and changes nothing; rollback restores c0c1cd44… byte for byte; up / down / up; grants kept', { skip }, async () => {
  const db = await fresh(false);
  await db.exec(BASE);   // the commented repo body: NOT what prod runs
  const before = await md5(db); assert.notEqual(before, OLD);
  await assert.rejects(db.exec(UP), /not the live #750 body/); await db.exec('rollback'); assert.equal(await md5(db), before);
  const d2 = await fresh(); await d2.exec(RB); assert.equal(await md5(d2), OLD); await d2.exec(UP); assert.equal(await md5(d2), NEW);
  await assert.rejects((async () => { const d3 = await fresh(false); await d3.exec(RB); })(), /not the 20261230200000 body/);
  const acl = (await d2.query(`select proacl::text a, prosecdef from pg_proc where proname = 'kil_rsvp'`)).rows[0];
  assert.equal(acl.prosecdef, true); assert.match(acl.a, /anon=X/); assert.match(acl.a, /authenticated=X/); assert.doesNotMatch(acl.a, /(^|[{,])=X/);
});
test('the draft is marked NOT APPLIED, has a rollback, and changes only kil_rsvp (no table, index, trigger or other function)', () => {
  assert.match(UP, /^-- DRAFT — NOT APPLIED/); assert.match(RB, /^-- ROLLBACK for 20261230200000_rsvp_owner_only/);
  const stmts = UP.replace(/--[^\n]*\n/g, '').replace(/\$\$[\s\S]*?\$\$/g, '').replace(/\$g\$[\s\S]*?\$g\$/g, '');
  assert.doesNotMatch(stmts, /alter table|create (unique )?index|create trigger|drop /i);
  assert.equal((stmts.match(/create or replace function/gi) || []).length, 1);
});
