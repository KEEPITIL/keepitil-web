-- DRAFT, NOT APPLIED. KEEPITIL 2.0 T5: artist drop page with a "notify me" list for the artist. Rollback: 20261231140000_artist_drops.rollback.sql.
-- Nothing here sends anything. Two new tables (no API-role access) and eight functions; no existing object changes.
-- Making a drop needs a published ARTIST profile you own (profile_owners + profile_meta). There is no admin-verified artist flag today: an owner can set that type on their own profile.
begin;
create table if not exists public.artist_drops (
  id bigint generated always as identity primary key,
  slug text not null unique check (slug ~ '^[a-z0-9][a-z0-9-]{1,60}$'),
  owner uuid not null,
  title text not null check (length(title) between 2 and 120),
  blurb text check (length(blurb) <= 1000),
  link_url text check (link_url ~ '^https://[^[:space:]<>"]+$' and length(link_url) <= 400),
  drops_at timestamptz,
  closed boolean not null default false,
  created_at timestamptz not null default now()
);
create table if not exists public.drop_signups (
  id bigint generated always as identity primary key,
  drop_id bigint not null references public.artist_drops (id) on delete cascade,
  email text not null,
  name text,
  created_at timestamptz not null default now()
);
create unique index if not exists drop_signups_once on public.drop_signups (drop_id, lower(email));
alter table public.artist_drops enable row level security;
alter table public.drop_signups enable row level security;
revoke all on public.artist_drops, public.drop_signups from anon, authenticated;

-- the caller's published artist profile, or null
create or replace function public.kil_drop_artist(p_uid uuid)
returns text language sql stable security definer set search_path = '' as $$
  select o.profile_slug from public.profile_owners o join public.profile_meta m on m.slug = o.profile_slug
   where o.owner_id = p_uid and m.status = 'published' and (m.entity_category = 'artist' or m.account_type = 'editorial_artist')
   order by o.profile_slug limit 1
$$;

create or replace function public.kil_drop_get(p_slug text)
returns jsonb language sql stable security definer set search_path = '' as $$
  select coalesce((select jsonb_build_object('ok', true, 'title', d.title, 'blurb', d.blurb, 'link_url', d.link_url, 'drops_at', d.drops_at, 'closed', d.closed,
                                             'artist', m.display_name, 'profile', m.slug)
                     from public.artist_drops d join public.profile_meta m on m.slug = public.kil_drop_artist(d.owner) where d.slug = p_slug),
                  jsonb_build_object('error', 'not_found'))
$$;

-- a repeat answers ok like a first time, so the list cannot be probed for an address
create or replace function public.kil_drop_notify(p_slug text, p_email text, p_name text default null, p_hp text default null)
returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare v_id bigint; v_closed boolean; v_email text := lower(nullif(btrim(p_email), ''));
begin
  select d.id, d.closed or public.kil_drop_artist(d.owner) is null into v_id, v_closed from public.artist_drops d where d.slug = p_slug for update;
  if v_id is null or v_closed then return jsonb_build_object('error', 'closed'); end if;
  if nullif(btrim(coalesce(p_hp, '')), '') is not null then return jsonb_build_object('ok', true); end if;
  if v_email is null or length(v_email) > 254 or v_email !~ '^[^@[:space:]]+@[^@[:space:]]+\.[^@[:space:]]+$' then return jsonb_build_object('error', 'bad_email'); end if;
  if (select count(*) from public.drop_signups s where s.drop_id = v_id and s.created_at > now() - interval '1 minute') >= 60
     or (select count(*) from public.drop_signups s where s.drop_id = v_id) >= 20000
     or (select count(*) from public.drop_signups s where lower(s.email) = v_email and s.created_at > now() - interval '1 hour') >= 12
    then return jsonb_build_object('error', 'rate_limited'); end if;
  insert into public.drop_signups (drop_id, email, name) values (v_id, v_email, nullif(left(btrim(coalesce(p_name, '')), 120), ''))
  on conflict do nothing;
  return jsonb_build_object('ok', true);
end;
$$;

-- leaving needs no account and works on a closed list; it always answers ok, so the list cannot be probed
create or replace function public.kil_drop_leave(p_slug text, p_email text)
returns jsonb language plpgsql volatile security definer set search_path = '' as $$
begin
  delete from public.drop_signups s using public.artist_drops d
   where d.id = s.drop_id and d.slug = p_slug and lower(s.email) = lower(btrim(p_email));
  return jsonb_build_object('ok', true);
end;
$$;

create or replace function public.kil_drop_save(p_slug text, p_title text, p_blurb text default null, p_link text default null, p_drops_at timestamptz default null, p_closed boolean default false)
returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare v_owner uuid;
begin
  if auth.uid() is null then return jsonb_build_object('error', 'not_authenticated'); end if;
  if public.kil_drop_artist(auth.uid()) is null then return jsonb_build_object('error', 'artist_needed'); end if;
  select d.owner into v_owner from public.artist_drops d where d.slug = p_slug;
  if v_owner is not null and v_owner <> auth.uid() then return jsonb_build_object('error', 'taken'); end if;
  if v_owner is null and (select count(*) from public.artist_drops d where d.owner = auth.uid()) >= 20 then return jsonb_build_object('error', 'too_many'); end if;
  begin
    insert into public.artist_drops (slug, owner, title, blurb, link_url, drops_at, closed)
    values (p_slug, auth.uid(), btrim(p_title), nullif(btrim(p_blurb), ''), nullif(btrim(p_link), ''), p_drops_at, coalesce(p_closed, false))
    on conflict (slug) do update set title = excluded.title, blurb = excluded.blurb, link_url = excluded.link_url, drops_at = excluded.drops_at, closed = excluded.closed
      where public.artist_drops.owner = excluded.owner;
  exception when check_violation or not_null_violation then return jsonb_build_object('error', 'bad_input');
  end;
  return jsonb_build_object('ok', true);
end;
$$;

create or replace function public.kil_drop_mine()
returns jsonb language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object('slug', d.slug, 'title', d.title, 'blurb', d.blurb, 'link_url', d.link_url, 'drops_at', d.drops_at, 'closed', d.closed,
           'count', (select count(*) from public.drop_signups s where s.drop_id = d.id)) order by d.created_at desc), '[]'::jsonb)
    from public.artist_drops d where d.owner = auth.uid()
$$;

create or replace function public.kil_drop_list(p_slug text)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare v_id bigint;
begin
  select d.id into v_id from public.artist_drops d where d.slug = p_slug and d.owner = auth.uid();
  if v_id is null then return jsonb_build_object('error', 'forbidden'); end if;
  return jsonb_build_object('ok', true, 'rows', coalesce((select jsonb_agg(jsonb_build_object('email', s.email, 'name', s.name, 'at', s.created_at) order by s.created_at)
                                                         from public.drop_signups s where s.drop_id = v_id), '[]'::jsonb));
end;
$$;

-- the artist, or an admin taking a page down; the list goes with it
create or replace function public.kil_drop_delete(p_slug text)
returns jsonb language plpgsql volatile security definer set search_path = '' as $$
begin
  if auth.uid() is null then return jsonb_build_object('error', 'not_authenticated'); end if;
  delete from public.artist_drops d where d.slug = p_slug and (d.owner = auth.uid() or coalesce(public.is_admin(), false));
  if not found then return jsonb_build_object('error', 'forbidden'); end if;
  return jsonb_build_object('ok', true);
end;
$$;

revoke all on function public.kil_drop_get(text), public.kil_drop_notify(text, text, text, text), public.kil_drop_save(text, text, text, text, timestamptz, boolean),
  public.kil_drop_mine(), public.kil_drop_list(text), public.kil_drop_delete(text),
  public.kil_drop_artist(uuid), public.kil_drop_leave(text, text) from public, anon, authenticated;
grant execute on function public.kil_drop_get(text), public.kil_drop_notify(text, text, text, text), public.kil_drop_leave(text, text) to anon, authenticated;
grant execute on function public.kil_drop_save(text, text, text, text, timestamptz, boolean), public.kil_drop_mine(), public.kil_drop_list(text), public.kil_drop_delete(text) to authenticated;
commit;
