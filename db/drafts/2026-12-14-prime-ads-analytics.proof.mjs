// node db/drafts/2026-12-14-prime-ads-analytics.proof.mjs  (PGlite; not run by CI)
import { PGlite } from '@electric-sql/pglite'; import fs from 'node:fs'; import { fileURLToPath } from 'node:url'; import path from 'node:path';
const here = path.dirname(fileURLToPath(import.meta.url));
const d = new PGlite(); let n = 0; const ok = (c, m) => { n++; if (!c) { console.error('FAIL', m); process.exitCode = 1; } else console.log('ok  ', m); };
const O = '00000000-0000-0000-0000-000000000001', X = '00000000-0000-0000-0000-000000000002', A = '00000000-0000-0000-0000-0000000000aa';
const as = async (role, uid, sql) => { await d.exec(`select set_config('test.uid','${uid || ''}',false)`); await d.exec(`set role ${role}`); try { return await d.query(sql); } finally { await d.exec('reset role'); } };
const err = async (role, uid, sql) => { try { await as(role, uid, sql); return null; } catch (e) { return e.message; } };
await d.exec(`create role anon; create role authenticated; create schema auth;
grant usage on schema auth, public to anon, authenticated;
create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('test.uid',true),'')::uuid $$; grant execute on function auth.uid() to anon, authenticated;
create table public.app_admins(user_id uuid); insert into public.app_admins values ('${A}');
create function public.is_admin() returns boolean language sql stable security definer as $$ select exists(select 1 from public.app_admins a where a.user_id = auth.uid()) $$;
create table public.profile_meta(slug text primary key, status text default 'review');
create table public.profile_owners(profile_slug text, owner_id uuid);
insert into public.profile_meta values ('mine','published'),('other','published'),('draftp','draft');
insert into public.profile_owners values ('mine','${O}'),('other','${X}');
grant select on public.profile_meta, public.profile_owners to anon, authenticated;`);
await d.exec(fs.readFileSync(path.join(here, '2026-12-14-prime-ads-analytics.sql'), 'utf8'));

// grid
const price = async (s, r, p) => (await d.query(`select public.prime_slot_price_cents('${s}',${r},'${p}') c`)).rows[0].c;
ok(JSON.stringify([1, 2, 3, 4, 5].map((r) => 0 + r)) && (await Promise.all([1, 2, 3, 4, 5].map((r) => price('county', r, 'monthly')))).join() === '25000,20000,15000,10000,5000', 'county monthly $250/$200/$150/$100/$50');
ok((await Promise.all([1, 2, 3, 4, 5].map((r) => price('city', r, 'monthly')))).join() === '12500,10000,7500,5000,2500', 'city monthly $125/$100/$75/$50/$25');
ok((await price('county', 1, 'yearly')) === 250000 && (await price('city', 5, 'yearly')) === 25000, 'yearly = 10x monthly');

// slots: staff only, price comes from the grid
ok(/row-level security/.test(await err('authenticated', O, `insert into public.prime_slots(scope,region,rank,profile_slug,price_cents) values ('county','Orange County, CA',1,'mine',1)`)), 'owner cannot grant themselves a slot');
ok(/row-level security|permission/.test(await err('anon', '', `insert into public.prime_slots(scope,region,rank,profile_slug,price_cents) values ('county','Orange County, CA',1,'mine',1)`)), 'anon cannot insert a slot');
await as('authenticated', A, `insert into public.prime_slots(scope,region,rank,profile_slug,price_cents) values ('county','Orange County, CA',1,'mine',1)`);
ok((await d.query(`select price_cents p from public.prime_slots where profile_slug='mine'`)).rows[0].p === 25000, 'a wrong price from the caller is overwritten by the grid ($250)');
ok(/duplicate key/.test(await err('authenticated', A, `insert into public.prime_slots(scope,region,rank,profile_slug,price_cents) values ('county','orange county, ca',1,'other',0)`)), 'rank 1 of a county has one active holder (case-insensitive region)');
ok(/duplicate key/.test(await err('authenticated', A, `insert into public.prime_slots(scope,region,rank,profile_slug,price_cents) values ('county','Orange County, CA',2,'mine',0)`)), 'one active slot per profile per region');
ok(/check/.test(await err('authenticated', A, `insert into public.prime_slots(scope,region,rank,profile_slug,price_cents) values ('city','Garden Grove, CA',6,'other',0)`)), 'rank 6 rejected');
ok(/violates foreign key/.test(await err('authenticated', A, `insert into public.prime_slots(scope,region,rank,profile_slug,price_cents) values ('city','Garden Grove, CA',1,'nobody',0)`)), 'slot needs a real profile');
ok((await as('anon', '', `select count(*)::int c from public.prime_slots`)).rows[0].c === 1, 'public can read active ranks (shown as SPONSORED)');
ok((await as('anon', '', `select public.is_prime('mine') a, public.is_prime('other') b`)).rows[0].a === true, 'is_prime true for the holder');

// ads
const AD = `insert into public.profile_ads(profile_slug,placement,image_url,link_url,alt) values `;
ok(/Prime feature/.test(await err('authenticated', X, AD + `('other','discover','https://cdn.example.com/a.png',null,'x')`)), 'non-Prime owner cannot add an ad image');
await as('authenticated', O, AD + `('mine','discover','https://cdn.example.com/a.png','https://example.com','My ad')`);
ok(true, 'Prime owner adds an ad image');
ok(/row-level security|Prime feature/.test(await err('authenticated', O, AD + `('other','discover','https://cdn.example.com/b.png',null,null)`)), "owner cannot write another profile's ad");
for (const bad of ['javascript:alert(1)', 'http://x.com/a.png', 'data:image/png;base64,AAAA', 'https://x.com/a b.png']) ok(/check/.test(await err('authenticated', O, AD + `('mine','connect','${bad}',null,null)`)), 'rejects image url ' + bad);
ok(/check/.test(await err('authenticated', O, AD + `('mine','connect','https://x.com/a.png','javascript:1',null)`)), 'rejects javascript: link');
ok(/check/.test(await err('authenticated', O, AD + `('mine','sidebar','https://x.com/a.png',null,null)`)), 'unknown placement rejected');
await as('authenticated', O, `update public.profile_ads set image_url='https://cdn.example.com/new.png' where profile_slug='mine' and placement='discover'`);
ok((await as('anon', '', `select image_url u from public.profile_ads`)).rows[0].u.endsWith('new.png'), 'owner swaps the image from their own account; public sees it');
await as('authenticated', A, `update public.prime_slots set status='ended' where profile_slug='mine'`);
ok((await as('anon', '', `select count(*)::int c from public.profile_ads`)).rows[0].c === 0, 'lapsed Prime: the ad disappears from public at once');
ok(/Prime feature/.test(await err('authenticated', O, `update public.profile_ads set alt='y' where profile_slug='mine'`)), 'lapsed Prime owner cannot edit ads either');
ok((await as('authenticated', O, `select count(*)::int c from public.profile_ads`)).rows[0].c === 1, 'but still sees their own row');
await as('authenticated', A, `update public.profile_ads set alt='staff edit' where profile_slug='mine'`);
ok(true, 'staff can edit any ad');

// analytics
for (const sl of ['mine', 'mine', 'draftp', 'ghost']) await as('anon', '', `select public.track_profile_view('${sl}')`);
ok((await d.query(`select views v from public.profile_views where profile_slug='mine'`)).rows[0].v === 2, 'anon views are counted per day');
ok((await d.query(`select count(*)::int c from public.profile_views`)).rows[0].c === 1, 'unpublished and unknown profiles are not tracked');
ok(/permission denied|row-level/.test(await err('anon', '', `insert into public.profile_views values ('mine','2020-01-01',999)`)), 'no direct writes');
ok(/permission denied/.test(await err('authenticated', O, `update public.profile_views set views=999`)), 'owners cannot edit counts');
ok((await as('authenticated', O, `select * from public.profile_stats('mine',30)`)).rows[0].views === 2, 'owner reads own stats');
ok((await as('authenticated', X, `select * from public.profile_stats('mine',30)`)).rows.length === 0, "another owner reads nothing of someone else's");
ok((await as('authenticated', A, `select * from public.profile_stats('mine',30)`)).rows.length === 1, 'staff read any stats');
ok(/permission denied/.test(await err('anon', '', `select * from public.profile_views`)), 'anon cannot read the table');

// rollback
await d.exec(fs.readFileSync(path.join(here, '2026-12-14-prime-ads-analytics.rollback.sql'), 'utf8'));
const left = (await d.query(`select (select count(*) from pg_class where relname in ('prime_slots','profile_ads','profile_views') and relnamespace='public'::regnamespace)::int t, (select count(*) from pg_proc where proname in ('is_prime','prime_slot_price_cents','prime_slots_price_guard','profile_ads_guard','track_profile_view','profile_stats'))::int f`)).rows[0];
ok(left.t === 0 && left.f === 0, 'rollback removes every table and function');
ok((await d.query(`select count(*)::int c from public.profile_meta`)).rows[0].c === 3, 'existing profile data untouched by apply + rollback');
console.log(n + ' checks');
