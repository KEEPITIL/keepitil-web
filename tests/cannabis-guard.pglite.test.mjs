// kil_cannabis_guard: run for real in PGlite on a stand-in of events / ticket_tiers.
//   KIL_PGLITE=/path/node_modules/@electric-sql/pglite node --test tests/cannabis-guard.pglite.test.mjs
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
const UP = rd('20261202160000_cannabis_guard.sql'), RB = rd('20261202160000_cannabis_guard.rollback.sql');
const STANDIN = `
  create table public.events (id bigint generated always as identity primary key, slug text, source text, submitted_by uuid, title text, tagline text, description text, venue text, genres text, status text default 'published');
  create table public.ticket_tiers (id bigint generated always as identity primary key, event_id bigint, name text, description text);
  create function public.is_admin() returns boolean language sql as $$ select coalesce(current_setting('test.admin', true), '') = 'on' $$;
`;
async function fresh(up = true) { const db = new PGlite(); await db.exec(STANDIN); if (up) await db.exec(UP); return db; }
const ins = (db, title, o = {}) => db.query(`insert into public.events (slug, source, submitted_by, title, tagline, description, venue, genres) values ($1,$2,$3,$4,$5,$6,$7,$8) returning id`,
  [title.slice(0, 20), o.source ?? 'organizer', o.by ?? null, title, o.tagline ?? null, o.description ?? null, o.venue ?? null, o.genres ?? null]);
const MSG = /does not host or sell tickets to cannabis events.*findmyweedapp\.com/;
const BAD = ['Cannabis Cup 2026', 'Weed & Wine Night', 'Smoke SESSION at the loft', 'Grand opening: Green Leaf Dispensary', 'THC infused dinner', '4/20 celebration', '420 Party', 'Pre-roll tasting', 'Mary Jane mixer', 'Kush Fest', 'Bong night', 'Cannabinoids 101', 'High Times live', 'Dab bar popup', 'four twenty social', '420-friendly rooftop', 'weeds'];
const OK = ['Stoner rock night', 'CBD yoga', 'Hemp market', '420 Main St block party', 'Tumbleweed Fest', 'Weeden Brothers live', 'Joint venture mixer', 'Edibles-free bake sale', 'Kushner lecture', 'Thcolors art show'];
test('BEFORE the migration nothing is refused (control)', { skip }, async () => { const db = await fresh(false); await ins(db, 'Cannabis Cup'); });
test('title, tagline, description, venue and genres are all judged; every keyword is refused with the friendly message', { skip }, async () => {
  const db = await fresh();
  for (const t of BAD) await assert.rejects(() => ins(db, t), MSG, t);
  for (const k of ['tagline', 'description', 'venue', 'genres']) await assert.rejects(() => ins(db, 'Quiet night', { [k]: 'a cannabis lounge' }), MSG, k);
  assert.equal((await db.query('select count(*)::int n from public.events')).rows[0].n, 0, 'nothing was stored');
});
test('NEGATIVE CONTROLS: look-alikes and legal topics are allowed', { skip }, async () => {
  const db = await fresh(); for (const t of OK) await ins(db, t); assert.equal((await db.query('select count(*)::int n from public.events')).rows[0].n, OK.length);
});
test('edits: changing text to cannabis is refused; an unrelated update (status, other columns) of a clean row passes; moving to published is judged', { skip }, async () => {
  const db = await fresh(); const id = (await ins(db, 'Clean show')).rows[0].id;
  await assert.rejects(() => db.query(`update public.events set description = 'weed lounge' where id = $1`, [id]), MSG);
  await db.query(`update public.events set status = 'draft' where id = $1`, [id]); await db.query(`update public.events set slug = 'x' where id = $1`, [id]);
  await db.exec(`set test.admin = 'on'`); const bad = (await ins(db, 'Cannabis Cup')).rows[0].id; await db.exec(`set test.admin = 'off'`);
  await db.query(`update public.events set slug = 'y' where id = $1`, [bad]);          // published -> published, text unchanged: not judged
  await db.query(`update public.events set status = 'draft' where id = $1`, [bad]);    // hiding a bad row is never blocked
  await assert.rejects(() => db.query(`update public.events set status = 'published' where id = $1`, [bad]), MSG);  // republishing it is judged
});
test('imports (seatgeek/ra/official) and rows with no host are never judged; admins are exempt', { skip }, async () => {
  const db = await fresh(); for (const s of ['seatgeek', 'ra', 'official']) await ins(db, 'Cannabis Cup', { source: s });
  await ins(db, 'Cannabis Cup', { source: 'community', by: '11111111-1111-1111-1111-111111111111' }).then(() => { throw new Error('community+host must be judged'); }, (e) => assert.match(String(e.message), MSG));
  await db.exec(`set test.admin = 'on'`); await ins(db, 'Cannabis Cup');
});
test('ticket tiers on a host event: name and description judged; imported events and clean names pass', { skip }, async () => {
  const db = await fresh(); const host = (await ins(db, 'Clean')).rows[0].id, imp = (await ins(db, 'Clean2', { source: 'seatgeek' })).rows[0].id;
  await db.query(`insert into public.ticket_tiers (event_id, name) values ($1, 'General')`, [host]);
  await assert.rejects(() => db.query(`insert into public.ticket_tiers (event_id, name) values ($1, 'THC dinner')`, [host]), MSG);
  await assert.rejects(() => db.query(`insert into public.ticket_tiers (event_id, name, description) values ($1, 'VIP', 'includes weed')`, [host]), MSG);
  await db.query(`insert into public.ticket_tiers (event_id, name) values ($1, 'Cannabis')`, [imp]);
});
test('ROLLBACK removes everything and lets the same rows through; the migration applies again', { skip }, async () => {
  const db = await fresh(); await db.exec(RB);
  assert.equal((await db.query(`select count(*)::int n from pg_trigger where tgname like 'kil_cannabis%'`)).rows[0].n, 0);
  assert.equal((await db.query(`select to_regprocedure('public.kil_cannabis_text(text)') t`)).rows[0].t, null);
  await ins(db, 'Cannabis Cup'); await db.exec(UP); await assert.rejects(() => ins(db, 'Cannabis Cup 2'), MSG);
});
