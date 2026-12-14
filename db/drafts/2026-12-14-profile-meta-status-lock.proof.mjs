// node db/drafts/2026-12-14-profile-meta-status-lock.proof.mjs  (PGlite; not run by CI)
import { PGlite } from '@electric-sql/pglite'; import fs from 'node:fs';
const d = new PGlite(); let n = 0; const ok = (c, m) => { n++; if (!c) { console.error('FAIL', m); process.exitCode = 1; } else console.log('ok  ', m); };
const O = '00000000-0000-0000-0000-000000000001', X = '00000000-0000-0000-0000-000000000002', A = '00000000-0000-0000-0000-0000000000aa';
const as = async (role, uid, sql) => { await d.exec(`select set_config('test.uid','${uid||''}',false)`); await d.exec(`set role ${role}`); try { return await d.query(sql); } finally { await d.exec('reset role'); } };
await d.exec(`create role anon; create role authenticated; create role svc_role bypassrls; create schema auth;
grant usage on schema auth, public to anon, authenticated, svc_role;
create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('test.uid',true),'')::uuid $$; grant execute on function auth.uid() to anon, authenticated, svc_role;
create table public.app_admins(user_id uuid); insert into public.app_admins values ('${A}');
create function public.is_admin() returns boolean language sql stable security definer as $$ select exists(select 1 from public.app_admins a where a.user_id = auth.uid()) $$;
create table public.profile_meta(slug text primary key, display_name text, status text default 'review', updated_at timestamptz);
create table public.profile_owners(profile_slug text, owner_id uuid);
alter table public.profile_meta enable row level security;
create policy r on public.profile_meta for select using (true);
create policy w on public.profile_meta for update to authenticated using (exists (select 1 from public.profile_owners o where o.profile_slug = slug and o.owner_id = auth.uid()));
create policy i on public.profile_meta for insert to authenticated with check (exists (select 1 from public.profile_owners o where o.profile_slug = slug and o.owner_id = auth.uid()));
grant select, insert, update on public.profile_meta to anon, authenticated, svc_role; grant select on public.profile_owners to authenticated, svc_role;
insert into public.profile_meta values ('a','Artist A','review',now()), ('b','Artist B','published',now());
insert into public.profile_owners values ('a','${O}'), ('b','${X}'), ('c','${O}');`);
const st = async (s) => (await d.query(`select status from public.profile_meta where slug='${s}'`)).rows[0]?.status;
const own = (uid, sql) => as('authenticated', uid, sql);
await d.exec(`insert into public.profile_meta values ('h','Hidden',  'hidden',  now()), ('r','Removed','removed', now());
  insert into public.profile_owners values ('h','${O}'), ('r','${O}');`);
await own(O, `update public.profile_meta set status='published' where slug='h'`);
ok(await st('h') === 'published', 'BEFORE: owner re-publishes a staff-hidden listing (the hole)');
await d.exec(`update public.profile_meta set status='hidden' where slug='h'`);
await d.exec(fs.readFileSync(new URL('./2026-12-14-profile-meta-status-lock.sql', import.meta.url), 'utf8')); ok(true, 'applies');
// instant publish: the owner's own row, review/draft <-> published
await own(O, `update public.profile_meta set status='published' where slug='a'`);
ok(await st('a') === 'published', 'owner publishes their own listing (review -> published), immediately');
await own(O, `update public.profile_meta set status='draft' where slug='a'`);
ok(await st('a') === 'draft', 'owner unpublishes (published -> draft)');
await own(O, `update public.profile_meta set status='review' where slug='a'`);
ok(await st('a') === 'review', 'owner can move to review too');
await own(O, `update public.profile_meta set status='published' where slug='a'`);
ok(await st('a') === 'published', 'and publish again');
// staff-only values
await own(O, `update public.profile_meta set status='featured' where slug='a'`);
ok(await st('a') === 'published', 'owner cannot set any other value (featured/hidden/removed...): ignored, no error');
await own(O, `update public.profile_meta set status='hidden' where slug='a'`);
ok(await st('a') === 'published', 'owner cannot hide their own row either (staff-only value)');
await own(O, `update public.profile_meta set status=null where slug='a'`);
ok(await st('a') === 'published', 'owner cannot null it');
// a listing staff hid or removed cannot be re-published (or moved) by its owner
await own(O, `update public.profile_meta set status='published' where slug='h'`);
ok(await st('h') === 'hidden', 'staff-HIDDEN listing: owner re-publish is ignored');
await own(O, `update public.profile_meta set status='draft' where slug='h'`);
ok(await st('h') === 'hidden', 'staff-hidden listing: owner cannot move it to draft either');
await own(O, `update public.profile_meta set status='review' where slug='r'`);
ok(await st('r') === 'removed', 'staff-REMOVED listing: owner cannot move it to review');
await own(O, `update public.profile_meta set status='published' where slug='r'`);
ok(await st('r') === 'removed', 'staff-removed listing: owner cannot publish it');
// ownership is still the RLS policy: a non-owner cannot publish someone else's row
await as('authenticated', X, `update public.profile_meta set status='published' where slug='a'`);
await own(O, `update public.profile_meta set status='draft' where slug='a'`);
await as('authenticated', X, `update public.profile_meta set status='published' where slug='a'`);
ok(await st('a') === 'draft', 'non-owner cannot publish another owner row (RLS)');
// edits and inserts
await own(O, `update public.profile_meta set display_name='Artist A2' where slug='a'`);
ok((await d.query(`select display_name from public.profile_meta where slug='a'`)).rows[0].display_name === 'Artist A2', 'normal owner edits still work (status untouched)');
await own(O, `insert into public.profile_meta(slug, display_name) values ('c','C')`);
ok(await st('c') === 'review', 'owner INSERT without status gets the default review');
await d.exec(`delete from public.profile_meta where slug='c'`);
await own(O, `insert into public.profile_meta(slug, display_name, status) values ('c','C','published')`);
ok(await st('c') === 'published', 'owner INSERT may start published (instant publish)');
await d.exec(`delete from public.profile_meta where slug='c'`);
await own(O, `insert into public.profile_meta(slug, display_name, status) values ('c','C','featured')`);
ok(await st('c') === 'review', 'owner INSERT with a staff-only value becomes review');
await own(O, `insert into public.profile_meta(slug, display_name) values ('c','C2') on conflict (slug) do update set display_name=excluded.display_name, status=excluded.status`);
ok(await st('c') === 'review', 'upsert carrying a staff-only value cannot set it');
// staff paths
await d.exec(`insert into public.app_admins values ('${A}') on conflict do nothing; insert into public.profile_owners values ('b','${A}');`);
// NOTE: prod has no admin RLS policy on profile_meta, so an admin reaches a row through RLS only as its owner; the is_admin() bypass lifts the status limit.
await as('authenticated', A, `update public.profile_meta set status='hidden' where slug='b'`);
ok(await st('b') === 'hidden', 'admin (is_admin) who owns the row can set a staff value (hidden)');
await d.exec(`update public.profile_meta set status='published' where slug='h'`);
ok(await st('h') === 'published', 'no-JWT path (SQL editor / cron / MCP apply) restores a staff-hidden listing');
await as('svc_role', null, `update public.profile_meta set status='removed' where slug='h'`);
ok(await st('h') === 'removed', 'service_role can set any status');
await d.exec(fs.readFileSync(new URL('./2026-12-14-profile-meta-status-lock.rollback.sql', import.meta.url), 'utf8'));
await own(O, `update public.profile_meta set status='published' where slug='r'`);
ok(await st('r') === 'published', 'ROLLBACK restores the old behaviour');
console.log(n + ' checks');
