// KEEPITIL 2.0 T6: invite links. Migration 20261231150000_rsvp_referrals.sql (DRAFT), run for real in PGlite on the #750 stand-in.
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
const UP = rd('20261231150000_rsvp_referrals.sql'), DOWN = rd('20261231150000_rsvp_referrals.rollback.sql');
const dev = (n) => 'dev-' + String(n).padStart(8, '0');
async function as(db, uid, q, a) {
  await db.query("select set_config('request.jwt.claim.sub', $1, false)", [uid || '']);
  await db.exec(uid ? 'set role authenticated' : 'set role anon');
  try { return (await db.query(q, a)).rows[0].r; } finally { await db.exec('reset role'); }
}
const tap = (db, n, email = null, phone = null) => as(db, null, 'select public.kil_rsvp($1,$2,null,$3,$4) as r', ['night', dev(n), email, phone]);
const mine = (db, n) => as(db, null, 'select public.kil_ref_mine($1,$2) as r', ['night', dev(n)]);
const claim = (db, n, code) => as(db, null, 'select public.kil_ref_claim($1,$2,$3) as r', ['night', dev(n), code]);
async function fresh() {
  const db = new PGlite(); await db.exec(STANDIN); await db.exec(rd('20261230120000_rsvp_link.sql')); await db.exec(rd('20261230200000_rsvp_owner_only.sql').replace(/do \$g\$[\s\S]*?end \$g\$;/g, ''));
  await db.exec(rd('20261231120000_rsvp_waitlist.sql')); await db.exec(UP);
  const q = "select public.kil_ref_host('night','guest_list',2,true) as r";
  const owner = (await as(db, A, q)).ok ? A : B; await as(db, owner, q);
  return { db, owner, other: owner === A ? B : A };
}

test('a link appears only for a guest of an event with a reward; friends with a contact count once each', { skip }, async () => {
  const { db, owner } = await fresh();
  assert.deepEqual(await mine(db, 1), { ok: false });
  await tap(db, 1, 'me@x.test'); const l = await mine(db, 1); assert.equal(l.ok, true); assert.equal(l.count, 0); assert.match(l.code, /^[a-z0-9]{12}$/);
  await tap(db, 2, 'two@x.test'); await claim(db, 2, l.code); await claim(db, 2, l.code);
  await tap(db, 3); await claim(db, 3, l.code);
  assert.equal((await mine(db, 1)).count, 1, 'a contactless tap does not count yet');
  await tap(db, 3, null, '555-010-3000'); assert.equal((await mine(db, 1)).count, 2);
  const h = await as(db, owner, "select public.kil_ref_host('night') as r");
  assert.deepEqual(h.reward, { kind: 'guest_list', need: 2 }); assert.deepEqual(h.guests.map((g) => [g.email, g.count]), [['me@x.test', 2]]);
});
test('self-referral is blocked: the same browser, and the sharer\'s own email or phone from another browser', { skip }, async () => {
  const { db } = await fresh();
  await tap(db, 1, 'me@x.test', '555-010-1111'); const l = await mine(db, 1);
  await claim(db, 1, l.code);
  await tap(db, 2, 'ME@x.test'); await claim(db, 2, l.code);
  await tap(db, 3, null, '(555) 010-1111'); await claim(db, 3, l.code);
  assert.equal((await mine(db, 1)).count, 0);
});
test('an old RSVP cannot be claimed, a code from nowhere does nothing, only the host reads or sets', { skip }, async () => {
  const { db, other } = await fresh();
  await tap(db, 1, 'me@x.test'); const l = await mine(db, 1);
  await tap(db, 2, 'old@x.test'); await db.exec("update public.event_registrations set created_at = now() - interval '2 hours' where buyer_email = 'old@x.test'");
  await claim(db, 2, l.code); await tap(db, 4, 'four@x.test'); await claim(db, 4, 'zzzzzzzzzzzz');
  assert.equal((await mine(db, 1)).count, 0);
  assert.deepEqual(await as(db, other, "select public.kil_ref_host('night') as r"), { error: 'forbidden' });
  await db.exec('set role anon'); await assert.rejects(db.query('select * from public.event_referrals'), /permission denied/); await db.exec('reset role');
});
test('rollback removes it and leaves RSVPs', { skip }, async () => {
  const { db } = await fresh(); await tap(db, 1); await db.exec(DOWN);
  assert.equal((await db.query('select count(*)::int n from public.event_registrations')).rows[0].n, 1); await db.exec(UP);
});
