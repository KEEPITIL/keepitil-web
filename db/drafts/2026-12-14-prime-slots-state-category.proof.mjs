// node db/drafts/2026-12-14-prime-slots-state-category.proof.mjs  (PGlite; not run by CI). Starts from the REAL applied draft, then applies this follow-up and its rollback.
import { PGlite } from '@electric-sql/pglite'; import fs from 'node:fs'; import { fileURLToPath } from 'node:url'; import path from 'node:path';
const here = path.dirname(fileURLToPath(import.meta.url)); const rd = (f) => fs.readFileSync(path.join(here, f), 'utf8');
const d = new PGlite(); let n = 0; const ok = (c, m) => { n++; if (!c) { console.error('FAIL', m); process.exitCode = 1; } else console.log('ok  ', m); };
const A = '00000000-0000-0000-0000-0000000000aa', O = '00000000-0000-0000-0000-000000000001';
const as = async (role, uid, sql) => { await d.exec(`select set_config('test.uid','${uid || ''}',false)`); await d.exec(`set role ${role}`); try { return await d.query(sql); } finally { await d.exec('reset role'); } };
const err = async (role, uid, sql) => { try { await as(role, uid, sql); return null; } catch (e) { return e.message; } };
await d.exec(`create role anon; create role authenticated; create schema auth;
grant usage on schema auth, public to anon, authenticated;
create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('test.uid',true),'')::uuid $$; grant execute on function auth.uid() to anon, authenticated;
create table public.app_admins(user_id uuid); insert into public.app_admins values ('${A}');
create function public.is_admin() returns boolean language sql stable security definer as $$ select exists(select 1 from public.app_admins a where a.user_id = auth.uid()) $$;
create table public.profile_meta(slug text primary key, status text default 'review');
create table public.profile_owners(profile_slug text, owner_id uuid);
insert into public.profile_meta values ('p1','published'),('p2','published'),('p3','published');
insert into public.profile_owners values ('p1','${O}');
grant select on public.profile_meta, public.profile_owners to anon, authenticated;`);
await d.exec(rd('2026-12-14-prime-ads-analytics.sql'));
await d.exec(`insert into public.prime_slots(scope,region,rank,profile_slug,price_cents) values ('county','Orange County, CA',1,'p1',0)`);
ok((await d.query(`select count(*)::int c from public.prime_slots`)).rows[0].c === 1, 'setup: one old-shape row exists before the follow-up');
const pre = await d.exec(rd('2026-12-14-prime-slots-state-category.sql')).then(() => null, (e) => e.message);
await d.exec('rollback').catch(() => {});
ok(/null value|not-null|violates not-null/i.test(pre || ''), 'PRECHECK works: applying with a leftover row fails loudly (state NOT NULL), nothing half-applied');
ok((await d.query(`select count(*)::int c from information_schema.columns where table_name='prime_slots' and column_name in ('state','category')`)).rows[0].c === 0, 'failed apply rolled back completely');
await d.exec(`delete from public.prime_slots`);
await d.exec(rd('2026-12-14-prime-slots-state-category.sql'));
const IN = (c) => `insert into public.prime_slots(${c.cols}) values (${c.vals})`;
const slot = (o) => IN({ cols: 'scope,state,county,city,category,rank,profile_slug,price_cents' + (o.period ? ',period' : ''), vals: `'${o.scope}',${o.state === undefined ? "'CA'" : o.state === null ? 'null' : `'${o.state}'`},${o.county ? `'${o.county}'` : 'null'},${o.city ? `'${o.city}'` : 'null'},'${o.cat || 'venues'}',${o.rank || 1},'${o.slug || 'p1'}',${o.price ?? 1}` + (o.period ? `,'${o.period}'` : '') });
// grid prices
const price = async (s) => (await d.query(`select price_cents p, region r from public.prime_slots where id = (select max(id) from public.prime_slots)`)).rows[0];
await as('authenticated', A, slot({ scope: 'county', county: 'Orange County', rank: 1, price: 1 }));
let r = await price(); ok(r.p === 25000 && r.r === 'Orange County, CA', 'county #1 = $250 from the grid (caller price ignored); region text filled "Orange County, CA"');
await as('authenticated', A, slot({ scope: 'city', county: 'Orange County', city: 'Garden Grove', rank: 5, slug: 'p2', price: 99999, period: 'yearly' }));
r = await price(); ok(r.p === 25000 && r.r === 'Garden Grove, CA', 'city #5 yearly = $250 (25 x 10), region "Garden Grove, CA"');
// state: staff-set price
ok(/state slot needs the arranged price/.test(await err('authenticated', A, slot({ scope: 'state', rank: 1, price: 0 })) || ''), 'state slot with price 0 refused');
ok(/state slot needs the arranged price|null value/i.test(await err('authenticated', A, `insert into public.prime_slots(scope,state,category,rank,profile_slug) values ('state','CA','venues',1,'p1')`) || ''), 'state slot with no price refused');
await as('authenticated', A, slot({ scope: 'state', rank: 1, price: 1234500 }));
r = await price(); ok(r.p === 1234500 && r.r === 'CA', 'state #1 keeps the staff-arranged price (no grid), region "CA"');
await as('authenticated', A, slot({ scope: 'state', state: 'ca', rank: 2, slug: 'p2', price: 500000 }));
ok((await d.query(`select state s from public.prime_slots where rank=2 and scope='state'`)).rows[0].s === 'CA', 'lower-case state is normalised to CA');
// shape rules
for (const [m, o] of [['state with a county', { scope: 'state', county: 'X County', rank: 3, price: 1 }], ['county without a county', { scope: 'county', rank: 3 }], ['city without a city', { scope: 'city', county: 'Orange County', rank: 3 }], ['city without a county', { scope: 'city', city: 'Anaheim', rank: 3 }], ['county scope with a city', { scope: 'county', county: 'Orange County', city: 'Anaheim', rank: 3 }], ['state not 2 letters', { scope: 'county', county: 'Orange County', state: 'CAL', rank: 3 }], ['state digits', { scope: 'county', county: 'Orange County', state: '1A', rank: 3 }], ['unknown category', { scope: 'county', county: 'Orange County', cat: 'weed', rank: 3 }], ['rank 6', { scope: 'county', county: 'Orange County', rank: 6 }], ['old scope', { scope: 'nation', rank: 3, price: 1 }]])
  ok(/check|too long|violates/i.test((await err('authenticated', A, slot({ ...o, slug: 'p3' }))) || ''), 'rejects ' + m);
ok(/null value/i.test((await err('authenticated', A, slot({ scope: 'county', county: 'Orange County', state: null, rank: 3, slug: 'p3' }))) || ''), 'state is required');
for (const c of ['venues', 'brands', 'artists', 'promoters', 'creators', 'marketing-media', 'event-services', 'communities']) ok(!(await err('authenticated', A, slot({ scope: 'county', county: 'Cat ' + c, cat: c, rank: 4, slug: 'p3' }))), 'category accepted: ' + c);
// uniqueness
ok(/duplicate key/.test(await err('authenticated', A, slot({ scope: 'county', county: 'orange county', rank: 1, slug: 'p3' })) || ''), 'same rank, same county, same category: one holder (case-insensitive)');
ok(!(await err('authenticated', A, slot({ scope: 'county', county: 'Orange County', cat: 'brands', rank: 1, slug: 'p3' }))), 'same rank/county but another category is a different slot');
ok(!(await err('authenticated', A, slot({ scope: 'county', state: 'NV', county: 'Orange County', rank: 1, slug: 'p2' }))), 'same county name in another state is a different slot');
ok(/duplicate key/.test(await err('authenticated', A, slot({ scope: 'county', county: 'Orange County', rank: 2, slug: 'p1' })) || ''), 'one slot per profile per area + category');
ok(!(await err('authenticated', A, slot({ scope: 'county', county: 'Orange County', cat: 'brands', rank: 2, slug: 'p1' }))), 'the same profile may hold another category in the same county');
ok(/duplicate key/.test(await err('authenticated', A, slot({ scope: 'state', rank: 1, slug: 'p3', price: 5 })) || ''), 'state #1 of a category has one holder');
// access + earlier behaviour
ok(/row-level security/.test(await err('authenticated', O, slot({ scope: 'county', county: 'Kern County', rank: 1 })) || ''), 'owner still cannot grant themselves a slot');
ok((await as('anon', '', `select count(*)::int c from public.prime_slots where scope='state'`)).rows[0].c === 2, 'public still reads active slots (state rows show as SPONSORED holders)');
ok((await as('anon', '', `select public.is_prime('p1') a`)).rows[0].a === true, 'is_prime still true for any scope');
const PS = (await d.query(`select public.prime_slot_price_cents('county',1,'monthly') a, public.prime_slot_price_cents('city',1,'yearly') b, public.prime_slot_price_cents('state',1,'monthly') c`)).rows[0];
ok(PS.a === 25000 && PS.b === 125000 && PS.c === null, 'price function: grid for county/city, null for state');
// own-storage rule
const AD = (u, p) => `insert into public.profile_ads(profile_slug,placement,image_url) values ('p1','${p}','${u}')`;
const OURS = 'https://ovmqtzjfpzrbzrlkxwgw.supabase.co/storage/v1/object/public/chat-images/u/ads/p1/a.png';
ok(!(await err('authenticated', A, AD(OURS, 'discover'))), 'our storage image accepted');
for (const [m, u] of [['other host', 'https://other.example.com/a.png'], ['look-alike host', 'https://ovmqtzjfpzrbzrlkxwgw.supabase.co.evil.com/storage/v1/object/public/chat-images/a.png'], ['another bucket', 'https://ovmqtzjfpzrbzrlkxwgw.supabase.co/storage/v1/object/public/other/a.png'], ['traversal', 'https://ovmqtzjfpzrbzrlkxwgw.supabase.co/storage/v1/object/public/chat-images/../x.png'], ['http', 'http://ovmqtzjfpzrbzrlkxwgw.supabase.co/storage/v1/object/public/chat-images/a.png']])
  ok(/check/.test((await err('authenticated', A, AD(u, 'connect'))) || ''), 'image rejects ' + m);
// rollback
await d.exec(`delete from public.profile_ads`);
await d.exec(rd('2026-12-14-prime-slots-state-category.rollback.sql'));
ok((await d.query(`select count(*)::int c from public.prime_slots where status='active'`)).rows[0].c > 0, 'rollback keeps the rows that still fit the old rules (dedupes clashes instead of failing)');
const cols = (await d.query(`select column_name c from information_schema.columns where table_name='prime_slots' and table_schema='public'`)).rows.map((x) => x.c);
ok(!['state', 'county', 'city', 'category'].some((c) => cols.includes(c)) && cols.includes('region'), 'rollback: new columns gone, region back');
ok((await d.query(`select count(*)::int c from public.prime_slots where scope='state'`)).rows[0].c === 0, 'rollback: state rows removed');
await d.exec(`delete from public.prime_slots`);
await as('authenticated', A, `insert into public.prime_slots(scope,region,rank,profile_slug,price_cents) values ('county','Orange County, CA',1,'p1',1)`);
ok((await d.query(`select price_cents p from public.prime_slots`)).rows[0].p === 25000, 'rollback: the original insert shape and grid price work again');
ok(/duplicate key/.test(await err('authenticated', A, `insert into public.prime_slots(scope,region,rank,profile_slug,price_cents) values ('county','orange county, ca',1,'p2',1)`) || ''), 'rollback: original one-holder rule is back');
ok(/check/.test((await err('authenticated', A, `insert into public.prime_slots(scope,region,rank,profile_slug,price_cents) values ('state','CA',1,'p2',1)`)) || ''), 'rollback: scope state refused again');
ok(!(await err('authenticated', A, AD('https://other.example.com/a.png', 'event'))), 'rollback: any https image host accepted again (original check)');
console.log(n + ' checks');
