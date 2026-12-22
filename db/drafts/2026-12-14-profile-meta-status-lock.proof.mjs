// node db/drafts/2026-12-14-profile-meta-status-lock.proof.mjs  (PGlite; not run by CI)
// Includes the REAL prod gate public.profile_meta_publish_gate() + profile_meta_publish_gate_trg (read with pg_get_functiondef on 2026-12-14, md5 of prosrc 447de7f1...).
import { PGlite } from '@electric-sql/pglite'; import fs from 'node:fs';
const d = new PGlite(); let n = 0; const ok = (c, m) => { n++; if (!c) { console.error('FAIL', m); process.exitCode = 1; } else console.log('ok  ', m); };
const O = '00000000-0000-0000-0000-000000000001', X = '00000000-0000-0000-0000-000000000002', A = '00000000-0000-0000-0000-0000000000aa';
const as = async (role, uid, sql) => { await d.exec(`select set_config('test.uid','${uid||''}',false)`); await d.exec(`set role ${role}`); try { return await d.query(sql); } finally { await d.exec('reset role'); } };
const err = async (role, uid, sql) => { try { await as(role, uid, sql); return null; } catch (e) { return e.message; } };
await d.exec(`create role anon; create role authenticated; create role svc_role bypassrls; create schema auth;
grant usage on schema auth, public to anon, authenticated, svc_role;
create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('test.uid',true),'')::uuid $$; grant execute on function auth.uid() to anon, authenticated, svc_role;
create table public.app_admins(user_id uuid); insert into public.app_admins values ('${A}');
create function public.is_admin() returns boolean language sql stable security definer as $$ select exists(select 1 from public.app_admins a where a.user_id = auth.uid()) $$;
create table public.profile_meta(slug text primary key, display_name text, account_type text, entity_category text, about text, bio text, avatar_url text, location text,
  socials jsonb, links jsonb, sources jsonb, last_reviewed_at timestamptz, status text default 'review', updated_at timestamptz);
create table public.profile_owners(profile_slug text, owner_id uuid);
alter table public.profile_meta enable row level security;
create policy r on public.profile_meta for select using (true);
create policy w on public.profile_meta for update to authenticated using (exists (select 1 from public.profile_owners o where o.profile_slug = slug and o.owner_id = auth.uid()));
create policy i on public.profile_meta for insert to authenticated with check (exists (select 1 from public.profile_owners o where o.profile_slug = slug and o.owner_id = auth.uid()));
grant select, insert, update on public.profile_meta to anon, authenticated, svc_role; grant select on public.profile_owners to authenticated, svc_role;`);
// the real prod gate, verbatim, and its trigger
await d.exec(String.raw`CREATE OR REPLACE FUNCTION public.profile_meta_publish_gate()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
declare
  extras int;
  missing text[] := '{}';
begin
  if new.status is distinct from 'published' then
    return new;
  end if;
  if tg_op = 'UPDATE' and old.status = 'published' then
    return new;
  end if;

  if nullif(btrim(coalesce(new.display_name,'')),'') is null then
    missing := missing || 'public name'::text; end if;
  if new.account_type is null then
    missing := missing || 'account_type (never NULL)'::text; end if;
  if nullif(btrim(coalesce(new.entity_category,'')),'') is null then
    missing := missing || 'entity category'::text; end if;
  if jsonb_typeof(new.sources) is distinct from 'array'
     or not exists (
       select 1 from jsonb_array_elements(new.sources) s
        where coalesce(s->>'url','') <> '' and (s->>'http_status') = '200'
     ) then
    missing := missing || 'at least one verified source URL returning 200'::text; end if;
  if nullif(btrim(coalesce(new.about, new.bio, '')),'') is null then
    missing := missing || 'short description'::text; end if;
  if new.last_reviewed_at is null then
    missing := missing || 'last_reviewed_at'::text; end if;

  if array_length(missing, 1) is not null then
    raise exception 'profile "%" cannot be published — missing: %', new.slug, array_to_string(missing, ', ')
      using errcode = 'check_violation';
  end if;

  extras := (case when nullif(btrim(coalesce(new.avatar_url,'')),'') is not null then 1 else 0 end)
          + (case when nullif(btrim(coalesce(new.location,'')),'')   is not null then 1 else 0 end)
          + (case when nullif(btrim(coalesce(new.entity_category,'')),'') is not null then 1 else 0 end)
          + (case when coalesce(jsonb_typeof(new.socials),'') = 'object'
                   and (select count(*) from jsonb_object_keys(new.socials)) > 0 then 1 else 0 end)
          + (case when coalesce(jsonb_typeof(new.links),'') = 'array'
                   and jsonb_array_length(new.links) > 0 then 1 else 0 end);

  if extras < 2 then
    raise exception 'profile "%" cannot be published — needs at least 2 of: image, location, genre/industry, relationship, working link (has %)', new.slug, extras
      using errcode = 'check_violation';
  end if;

  return new;
end;
$function$;`);
await d.exec(`create trigger profile_meta_publish_gate_trg before insert or update on public.profile_meta for each row execute function profile_meta_publish_gate()`);
const SRC = `'[{"url":"https://x.example","http_status":"200"}]'::jsonb`;
// a: owner-made listing, ready for owner publish (name, type, category, description, 2 extras) but NO verified source / last_reviewed_at
// b: staff-verified, published; h/r: staff-hidden / removed (verified)
await d.exec(`insert into public.profile_meta(slug,display_name,account_type,entity_category,about,avatar_url,location,status) values ('a','Artist A','artist','artist','About A','u.png','LA','review');
 insert into public.profile_meta(slug,display_name,account_type,entity_category,about,avatar_url,location,sources,last_reviewed_at,status) values
  ('b','Artist B','artist','artist','About B','u.png','LA',${SRC},now(),'published'),
  ('h','Hidden','artist','artist','x','u.png','LA',${SRC},now(),'hidden'),
  ('r','Removed','artist','artist','x','u.png','LA',${SRC},now(),'removed');
 insert into public.profile_owners values ('a','${O}'),('b','${X}'),('h','${O}'),('r','${O}'),('c','${O}'),('m','${O}');`);
const st = async (s) => (await d.query(`select status from public.profile_meta where slug='${s}'`)).rows[0]?.status;
const own = (uid, sql) => as('authenticated', uid, sql);
let e = await err('authenticated', O, `update public.profile_meta set status='published' where slug='a'`);
ok(/cannot be published — missing: at least one verified source URL returning 200, last_reviewed_at/.test(e || ''), 'BEFORE: the prod gate blocks an owner publish (needs verified source + last_reviewed_at)');
await d.exec(fs.readFileSync(new URL('./2026-12-14-profile-meta-status-lock.sql', import.meta.url), 'utf8')); ok(true, 'applies (md5 guard accepts the real gate)');
// instant publish through the relaxed gate
await own(O, `update public.profile_meta set status='published' where slug='a'`);
ok(await st('a') === 'published', 'owner publishes their own ready listing (no verified source / last_reviewed_at needed), immediately');
await own(O, `update public.profile_meta set status='draft' where slug='a'`);
ok(await st('a') === 'draft', 'owner unpublishes (published -> draft)');
await own(O, `update public.profile_meta set status='review' where slug='a'`);
ok(await st('a') === 'review', 'owner can move to review too');
await own(O, `update public.profile_meta set status='published' where slug='a'`);
ok(await st('a') === 'published', 'and publish again');
// the kept requirements still bite owners, with the gate's own words
for (const [field, setv, re] of [['display_name', `null`, /missing: .*public name/], ['account_type', `null`, /missing: .*account_type/], ['entity_category', `null`, /missing: .*entity category/], ['about', `null`, /missing: .*short description/]]) {
  await d.exec(`update public.profile_meta set status='draft' where slug='a'`); await d.exec(`update public.profile_meta set ${field}=${setv}${field === 'about' ? ", bio=null" : ''} where slug='a'`);
  e = await err('authenticated', O, `update public.profile_meta set status='published' where slug='a'`);
  ok(re.test(e || '') && !/verified source|last_reviewed/.test(e || ''), `owner publish still needs ${field}; message names only what is missing`);
  await d.exec(`update public.profile_meta set display_name='Artist A', account_type='artist', entity_category='artist', about='About A' where slug='a'`);
}
await d.exec(`update public.profile_meta set status='draft', avatar_url=null, location=null where slug='a'`);
e = await err('authenticated', O, `update public.profile_meta set status='published' where slug='a'`);
ok(/needs at least 2 of: image, location/.test(e || '') && /has 1/.test(e || ''), 'owner publish still needs 2 extras (category alone is 1)');
await d.exec(`update public.profile_meta set avatar_url='u.png', location='LA' where slug='a'`);
// staff-only values
await own(O, `update public.profile_meta set status='published' where slug='a'`);
await own(O, `update public.profile_meta set status='featured' where slug='a'`);
ok(await st('a') === 'published', 'owner cannot set any other value (featured/hidden/removed...): ignored, no error');
await own(O, `update public.profile_meta set status='hidden' where slug='a'`);
ok(await st('a') === 'published', 'owner cannot hide their own row either (staff-only value)');
await own(O, `update public.profile_meta set status=null where slug='a'`);
ok(await st('a') === 'published', 'owner cannot null it');
// staff-hidden / removed stay locked against the owner
await own(O, `update public.profile_meta set status='published' where slug='h'`);
ok(await st('h') === 'hidden', 'staff-HIDDEN listing: owner re-publish is ignored (even though the owner gate is relaxed)');
await own(O, `update public.profile_meta set status='draft' where slug='h'`);
ok(await st('h') === 'hidden', 'staff-hidden listing: owner cannot move it to draft either');
await own(O, `update public.profile_meta set status='review' where slug='r'`);
ok(await st('r') === 'removed', 'staff-REMOVED listing: owner cannot move it to review');
await own(O, `update public.profile_meta set status='published' where slug='r'`);
ok(await st('r') === 'removed', 'staff-removed listing: owner cannot publish it');
await own(O, `update public.profile_meta set status='draft' where slug='a'`);
await as('authenticated', X, `update public.profile_meta set status='published' where slug='a'`);
ok(await st('a') === 'draft', 'non-owner cannot publish another owner row (RLS)');
await own(O, `update public.profile_meta set display_name='Artist A2' where slug='a'`);
ok((await d.query(`select display_name from public.profile_meta where slug='a'`)).rows[0].display_name === 'Artist A2', 'normal owner edits still work (status untouched)');
// inserts
await own(O, `insert into public.profile_meta(slug, display_name) values ('c','C')`);
ok(await st('c') === 'review', 'owner INSERT without status gets the default review');
await d.exec(`delete from public.profile_meta where slug='c'`);
await own(O, `insert into public.profile_meta(slug, display_name, account_type, entity_category, about, avatar_url, location, status) values ('c','C','venue','venue','d','u.png','LA','published')`);
ok(await st('c') === 'published', 'owner INSERT may start published when the gate is met');
await d.exec(`delete from public.profile_meta where slug='c'`);
await own(O, `insert into public.profile_meta(slug, display_name, status) values ('c','C','featured')`);
ok(await st('c') === 'review', 'owner INSERT with a staff-only value becomes review');
await own(O, `insert into public.profile_meta(slug, display_name) values ('c','C2') on conflict (slug) do update set display_name=excluded.display_name, status=excluded.status`);
ok(await st('c') === 'review', 'upsert carrying a staff-only value cannot set it');
// staff paths are unchanged: the verified-source and last_reviewed_at rules still apply to them
await d.exec(`insert into public.profile_owners values ('a','${A}')`);
e = await err('authenticated', A, `update public.profile_meta set status='published' where slug='a'`);
ok(/verified source URL returning 200, last_reviewed_at/.test(e || ''), 'ADMIN publish still needs verified source + last_reviewed_at (unchanged)');
await d.exec(`insert into public.profile_meta(slug,display_name,account_type,entity_category,about,avatar_url,location,status) values ('m','M','artist','artist','d','u.png','LA','draft') on conflict do nothing`);
await d.exec(`select set_config('test.uid','',false)`);
let nj = null; try { await d.exec(`update public.profile_meta set status='published' where slug='m'`); } catch (x) { nj = x.message; }
ok(/verified source URL returning 200, last_reviewed_at/.test(nj || ''), 'no-JWT (SQL editor / cron / service role) publish still needs verified source + last_reviewed_at (unchanged)');
await d.exec(`update public.profile_meta set sources=${SRC}, last_reviewed_at=now() where slug='m'`);
await d.exec(`update public.profile_meta set status='published' where slug='m'`);
ok(await st('m') === 'published', 'staff publish with a verified source + review date works');
await d.exec(`select set_config('test.uid','',false)`);
await d.exec(`update public.profile_meta set status='published' where slug='h'`);
ok(await st('h') === 'published', 'no-JWT path restores a staff-hidden listing');
await d.exec(`insert into public.app_admins values ('${A}') on conflict do nothing; insert into public.profile_owners values ('b','${A}')`);
await as('authenticated', A, `update public.profile_meta set status='hidden' where slug='b'`);
ok(await st('b') === 'hidden', 'admin who owns the row can set a staff value (hidden)');
await as('svc_role', null, `update public.profile_meta set status='removed' where slug='h'`);
ok(await st('h') === 'removed', 'a server-side role (edge functions) can set any status');
// rollback restores the original gate EXACTLY and the owner-writable status
await d.exec(fs.readFileSync(new URL('./2026-12-14-profile-meta-status-lock.rollback.sql', import.meta.url), 'utf8'));
const md = (await d.query(`select md5(prosrc) m from pg_proc where proname='profile_meta_publish_gate'`)).rows[0].m;
ok(md === '447de7f106e7025e2b9ef8a2d46609ac', 'ROLLBACK restores the original gate function byte-for-byte (md5 447de7f1...)');
ok((await d.query(`select count(*)::int c from pg_trigger where tgname='kil_profile_meta_status_guard'`)).rows[0].c === 0, 'ROLLBACK removes the status guard');
await own(O, `update public.profile_meta set status='draft' where slug='a'`);
e = await err('authenticated', O, `update public.profile_meta set status='published' where slug='a'`);
ok(/verified source URL returning 200, last_reviewed_at/.test(e || ''), 'ROLLBACK: the original gate blocks an owner publish again');
console.log(n + ' checks');
