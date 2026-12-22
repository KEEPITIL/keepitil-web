// The SeatGeek plain-card DRAFT, run for real in PGlite on a stand-in events table: apply, then roll back, and every row is byte-identical again.
//   KIL_PGLITE=/path/node_modules/@electric-sql/pglite node --test tests/seatgeek-plain-card.pglite.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
const here = path.dirname(fileURLToPath(import.meta.url));
const rd = (f) => fs.readFileSync(path.join(here, '..', 'db', 'drafts', f), 'utf8');
const dir = process.env.KIL_PGLITE;
let PGlite = null;
if (dir) { PGlite = (await import(pathToFileURL(path.join(dir, 'dist', 'index.js')).href)).PGlite; }
const skip = PGlite ? false : 'set KIL_PGLITE to the @electric-sql/pglite package directory';
const APPLY = (n) => rd('2026-12-21-seatgeek-plain-card.sql').replaceAll(':EXPECTED', String(n));
const ROLLBACK = (n) => rd('2026-12-21-seatgeek-plain-card.rollback.sql').replaceAll(':EXPECTED', String(n));
const PH = 'https://keepitil.com/assets/images/event-placeholder.svg';
async function fresh() {
  const db = new PGlite();
  await db.exec(`create table public.events (id bigint generated always as identity primary key, slug text, source text, source_url text, cover_url text, features jsonb);`);
  const rows = [
    ['a', 'seatgeek', 'https://seatgeek.com/a', 'https://seatgeekimages.com/performers-landscape/a-1/1/huge.jpg', { cover_source: 'performer', ingested_at: '2026-12-20T00:00:00Z', time_tbd: true }],
    ['b', 'seatgeek', 'https://seatgeek.com/b', 'https://seatgeekimages.com/performers-landscape/b-2/2/huge.jpg', { cover_source: 'performer', ingested_at: '2026-12-19T00:00:00Z' }],
    ['c', 'seatgeek', 'https://seatgeek.com/c', PH, { cover_source: 'placeholder', ingested_at: '2026-12-21T00:00:00Z' }],
    ['d', 'organizer', null, 'https://cdn.example.com/own-flyer.jpg', { cover_source: 'upload' }],
    ['e', 'organizer', null, null, null],
  ];
  for (const r of rows) await db.query('insert into public.events (slug, source, source_url, cover_url, features) values ($1,$2,$3,$4,$5)', [r[0], r[1], r[2], r[3], r[4] === null ? null : JSON.stringify(r[4])]);
  return db;
}
const bad = async (db, sql, re) => { await assert.rejects(() => db.exec(sql), re); await db.exec('rollback'); };   // a raise inside begin leaves the transaction aborted until ROLLBACK, as in psql
const snap = async (db) => (await db.query('select id, slug, source, source_url, cover_url, features::text as f from public.events order by id')).rows;

test('apply: only the SeatGeek performer-art rows change; the old values are kept in the row; other rows are untouched', { skip }, async () => {
  const db = await fresh(), before = await snap(db);
  await db.exec(APPLY(2));
  const after = await snap(db);
  for (const i of [0, 1]) {
    assert.equal(after[i].cover_url, PH);
    const f = JSON.parse(after[i].f);
    assert.equal(f.cover_source, 'placeholder'); assert.equal(f.cover_source_prev, 'performer'); assert.equal(f.cover_prev, before[i].cover_url);
    assert.equal(f.ingested_at, JSON.parse(before[i].f).ingested_at, 'other features kept');
  }
  assert.equal(JSON.parse(after[0].f).time_tbd, true, 'time_tbd kept');
  for (const i of [2, 3, 4]) assert.deepEqual(after[i], before[i], 'untouched row ' + i);
  assert.equal((await db.query("select count(*)::int n from public.events where cover_url ilike '%seatgeekimages%'")).rows[0].n, 0);
});
test('apply then rollback restores every row EXACTLY (cover_url, cover_source, every other key), and no leftover keys', { skip }, async () => {
  const db = await fresh(), before = await snap(db);
  await db.exec(APPLY(2)); await db.exec(ROLLBACK(2));
  const after = await snap(db);
  assert.deepEqual(after.map((r) => ({ ...r, f: JSON.parse(r.f) })), before.map((r) => ({ ...r, f: JSON.parse(r.f) })));
  assert.equal((await db.query("select count(*)::int n from public.events where features ? 'cover_prev' or features ? 'cover_source_prev'")).rows[0].n, 0);
});
test('the count guard aborts both scripts when the number is wrong, leaving the table unchanged', { skip }, async () => {
  const db = await fresh(), before = await snap(db);
  await bad(db, APPLY(1327), /expected 1327 rows, updated 2/);
  assert.deepEqual(await snap(db), before);
  await db.exec(APPLY(2)); const mid = await snap(db);
  await bad(db, ROLLBACK(5), /expected 5 rows, restored 2/);
  assert.deepEqual(await snap(db), mid);
});
test('a second apply touches nothing (idempotent), and rollback only touches rows that carry cover_prev', { skip }, async () => {
  const db = await fresh();
  await db.exec(APPLY(2));
  await bad(db, APPLY(2), /updated 0/);
  const mid = await snap(db);
  await db.exec(ROLLBACK(2));
  await bad(db, ROLLBACK(2), /restored 0/);
  assert.notDeepEqual(await snap(db), mid);
});
test('NEGATIVE CONTROL: a rollback that forgot the old cover_source would NOT restore exactly (the exact-restore check can fail)', { skip }, async () => {
  const db = await fresh(), before = await snap(db);
  await db.exec(APPLY(2));
  await db.exec("update public.events set cover_url = features->>'cover_prev' where features ? 'cover_prev'");
  assert.notDeepEqual(await snap(db), before);
});
