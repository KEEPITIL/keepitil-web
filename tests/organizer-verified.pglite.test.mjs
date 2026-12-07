// 20261207100000_organizer_verified (DRAFT), run for real in PGlite against a stand-in of keepitil-prod's app_users / profile_owners. Nothing real is touched.
//   KIL_PGLITE=/path/node_modules/@electric-sql/pglite node --test tests/organizer-verified.pglite.test.mjs
// R7 verified-organizer badge: get_organizer_verified(handle) is true only when payouts are set up (payouts_enabled AND stripe_account_id), a profile slug
// belongs to its profile_owners owner only, the stand-in payout guard (prod's kil_block_payout_columns body) stops a member from making themselves verified,
// and the rollback removes the function. Each rule has a NEGATIVE CONTROL.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const MIG = path.join(here, '..', 'supabase', 'migrations');
const rd = (f) => fs.readFileSync(path.join(MIG, f), 'utf8');
const dir = process.env.KIL_PGLITE;
let PGlite = null;
if (dir) { PGlite = (await import(pathToFileURL(path.join(dir, 'dist', 'index.js')).href)).PGlite; }
const skip = PGlite ? false : 'set KIL_PGLITE to the @electric-sql/pglite package directory';

const UP = rd('20261207100000_organizer_verified.sql');
const DOWN = rd('20261207100000_organizer_verified.rollback.sql');
const PRE = rd('20261207100000_organizer_verified.PRECHECK.sql');
const U = { pro: '11111111-1111-1111-1111-111111111111', half: '22222222-2222-2222-2222-222222222222', none: '33333333-3333-3333-3333-333333333333', thief: '44444444-4444-4444-4444-444444444444', owner: '55555555-5555-5555-5555-555555555555' };

// prod's guard body, verbatim (2026-12-07, md5 of pg_get_functiondef a00e9565a63974b78f485e5d2e038e29, also checked by the PRECHECK)
const GUARD = `create or replace function public.kil_block_payout_columns() returns trigger language plpgsql set search_path to '' as $function$
begin
  if tg_op = 'INSERT' then
    if coalesce(new.payouts_enabled, false) is true or new.stripe_account_id is not null then
      if current_user is distinct from ('service' || '_role') then
        raise exception 'payout columns are not member-writable' using errcode = '42501';
      end if;
    end if;
    return new;
  end if;
  if new.payouts_enabled is distinct from old.payouts_enabled
     or new.stripe_account_id is distinct from old.stripe_account_id then
    if current_user in ('anon', 'authenticated') then
      raise exception 'payout columns are not member-writable' using errcode = '42501';
    end if;
  end if;
  return new;
end;
$function$;`;

const STANDIN = `
  create role anon nologin; create role authenticated nologin; create role service_role nologin;
  create schema auth;
  create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
  create table public.app_users (id uuid primary key, handle text, display_name text, payouts_enabled boolean default false, stripe_account_id text);
  create unique index app_users_handle_lower on public.app_users (lower(handle));
  create table public.profile_owners (profile_slug text primary key, owner_id uuid not null);
  ${GUARD}
  create trigger kil_block_payout_columns before insert or update of payouts_enabled, stripe_account_id on public.app_users for each row execute function public.kil_block_payout_columns();
  create function public.mark_payouts_enabled() returns void language sql security definer set search_path to 'public' as $$ update public.app_users set payouts_enabled = true where id = auth.uid(); $$;
  revoke all on function public.mark_payouts_enabled() from public; grant execute on function public.mark_payouts_enabled() to service_role;
  grant usage on schema public to anon, authenticated, service_role;
  grant select (id, handle, payouts_enabled) on public.app_users to authenticated;
  grant insert (id, handle, display_name, payouts_enabled, stripe_account_id), update (handle, display_name, payouts_enabled, stripe_account_id) on public.app_users to authenticated;
  grant all on public.app_users, public.profile_owners to service_role;
  set role service_role;
  insert into public.app_users (id, handle, payouts_enabled, stripe_account_id) values
    ('${U.pro}', 'NightOwl', true, 'acct_test_pro'),       -- finished onboarding
    ('${U.half}', 'halfway', true, null),                  -- flag without an account: not verified
    ('${U.none}', 'nobody', false, 'acct_test_none'),     -- account, payouts not enabled yet
    ('${U.thief}', 'stage-left', true, 'acct_test_thief'), -- verified, and holds the handle a profile slug uses
    ('${U.owner}', 'owner-app', false, null);              -- owns the profile 'stage-left', not verified
  insert into public.profile_owners values ('night-owl', '${U.pro}'), ('stage-left', '${U.owner}');
  reset role;
`;

async function fresh(up = true) { const db = new PGlite(); await db.exec(STANDIN); if (up) await db.exec(UP); return db; }
const v = async (db, h, role = 'anon') => { await db.exec(`set role ${role}`); try { return (await db.query('select public.get_organizer_verified($1) v', [h])).rows[0].v; } finally { await db.exec('reset role'); } };

test('verified only when payouts are fully set up: payouts_enabled AND a Stripe account; any case; anon and signed-in callers get the same answer', { skip }, async () => {
  const db = await fresh();
  assert.equal(await v(db, 'NightOwl'), true); assert.equal(await v(db, 'nightowl'), true, 'case-insensitive like the unique index');
  assert.equal(await v(db, ' nightowl '), true, 'trimmed'); assert.equal(await v(db, 'nightowl', 'authenticated'), true);
  assert.equal(await v(db, 'halfway'), false, 'CONTROL: the flag alone is not enough');
  assert.equal(await v(db, 'nobody'), false, 'CONTROL: an account without payouts is not enough');
  for (const h of ['no-such-handle', '', '   ', null]) assert.equal(await v(db, h), false, 'CONTROL: ' + JSON.stringify(h));
  assert.equal(await v(db, '%'), false, 'CONTROL: no pattern matching');
});

test('a profile slug answers for its profile_owners owner only, never for a member whose app handle borrows that slug (NEGATIVE CONTROL: matching handles only would lend the badge)', { skip }, async () => {
  const db = await fresh();
  assert.equal(await v(db, 'night-owl'), true, 'the profile of a verified owner');
  assert.equal(await v(db, 'stage-left'), false, 'the profile owner is not verified, the handle-borrower is');
  const handlesOnly = UP.replace(/when exists \(select 1 from public\.profile_owners po where po\.profile_slug = p_handle\)/, 'when false');
  assert.notEqual(handlesOnly, UP);
  const db2 = await fresh(false); await db2.exec(handlesOnly);
  assert.equal(await v(db2, 'stage-left'), true, 'CONTROL: without the profile_owners rule the borrower lends the badge');
});

test('it answers one boolean: no account id, no user id; anon/authenticated may call it, PUBLIC may not (grants)', { skip }, async () => {
  const db = await fresh();
  const f = (await db.query(`select pg_get_function_result(p.oid) r, p.prosecdef d, p.provolatile vol, array_to_string(p.proconfig, ',') cfg from pg_proc p where p.proname = 'get_organizer_verified'`)).rows[0];
  assert.deepEqual(f, { r: 'boolean', d: true, vol: 's', cfg: 'search_path=""' });
  const can = async (r) => (await db.query(`select has_function_privilege($1, 'public.get_organizer_verified(text)', 'execute') c`, [r])).rows[0].c;
  assert.equal(await can('anon'), true); assert.equal(await can('authenticated'), true);
  await db.exec('create role stranger nologin'); assert.equal(await can('stranger'), false, 'CONTROL: revoked from PUBLIC');
  assert.doesNotMatch(UP, /returns\s+(table|jsonb|setof)/i); assert.doesNotMatch(UP.replace(/^--.*$/gm, ''), /select\s+u\.stripe_account_id\b/i);
});

test('a member cannot make themselves verified: the payout guard refuses their own update and insert, and mark_payouts_enabled is not theirs (NEGATIVE CONTROL: without the guard they could)', { skip }, async () => {
  const db = await fresh();
  const asMember = async (uid, sql) => { await db.exec(`select set_config('request.jwt.claim.sub', '${uid}', false); set role authenticated`); try { await db.exec(sql); return 'ok'; } catch (e) { return e.message; } finally { await db.exec('reset role'); } };
  assert.match(await asMember(U.owner, `update public.app_users set payouts_enabled = true, stripe_account_id = 'acct_fake' where id = '${U.owner}'`), /not member-writable/);
  assert.match(await asMember('66666666-6666-6666-6666-666666666666', `insert into public.app_users (id, handle, payouts_enabled, stripe_account_id) values ('66666666-6666-6666-6666-666666666666', 'newbie', true, 'acct_x')`), /not member-writable/);
  assert.match(await asMember(U.owner, `select public.mark_payouts_enabled()`), /permission denied/);
  assert.equal(await v(db, 'owner-app'), false); assert.equal(await v(db, 'newbie'), false);
  await db.exec('drop trigger kil_block_payout_columns on public.app_users');
  assert.equal(await asMember(U.owner, `update public.app_users set payouts_enabled = true, stripe_account_id = 'acct_fake' where id = '${U.owner}'`), 'ok');
  assert.equal(await v(db, 'owner-app'), true, 'CONTROL: without the guard a member could self-verify; the PRECHECK pins the guard body and the trigger');
});

test('rollback removes exactly the function; the migration and rollback are each one transaction; the PRECHECK is read-only', { skip }, async () => {
  const db = await fresh();
  await db.exec(DOWN);
  assert.equal((await db.query(`select count(*)::int n from pg_proc where proname = 'get_organizer_verified'`)).rows[0].n, 0);
  assert.equal((await db.query(`select count(*)::int n from public.app_users`)).rows[0].n, 5, 'no row touched');
  await db.exec(UP); await db.exec(UP); assert.equal(await v(db, 'nightowl'), true, 're-runnable (create or replace)');
  for (const s of [UP, DOWN]) { const body = s.replace(/^--.*$/gm, ''); assert.match(body, /^\s*begin;/); assert.match(body, /commit;\s*$/); }
  assert.match(UP, /^-- DRAFT: NOT APPLIED\. Needs Muse PASS/); assert.doesNotMatch(PRE.replace(/^--.*$/gm, ''), /\b(insert|update|delete|create|drop|alter|grant|revoke|truncate)\b/i);
});
