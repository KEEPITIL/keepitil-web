-- DRAFT, NOT APPLIED. KEEPITIL 2.0 T4: RSVP cap + waitlist and the "still coming?" tap. Rollback: 20261231120000_rsvp_waitlist.rollback.sql.
-- Needs 20261230120000_rsvp_link and 20261230200000_rsvp_owner_only. Changes no existing function; adds one column, one table, one trigger and four functions.
begin;

alter table public.events add column if not exists rsvp_cap int check (rsvp_cap is null or rsvp_cap between 1 and 100000);

create table if not exists public.event_waitlist (
  id bigint generated always as identity primary key,
  event_id bigint not null references public.events (id) on delete cascade,
  device text not null,
  name text, email text, phone text,
  show_name boolean not null default false,
  created_at timestamptz not null default now(),
  unique (event_id, device)
);
alter table public.event_waitlist enable row level security;
revoke all on public.event_waitlist from anon, authenticated;

-- runs after kil_rsvp_guard (triggers fire by name); the event row lock makes two last-spot taps take turns
create or replace function public.kil_rsvp_cap()
returns trigger language plpgsql security definer set search_path = '' as $$
declare v_cap int;
begin
  if coalesce(new.answers ->> 'rsvp', '') <> 'true' or coalesce(current_setting('role', true), '') not in ('anon', 'authenticated') then return new; end if;
  select e.rsvp_cap into v_cap from public.events e where e.id = new.event_id for update;
  if v_cap is not null and (select count(*) from public.event_registrations r where r.event_id = new.event_id and r.answers ->> 'rsvp' = 'true') >= v_cap
    then raise exception 'event_full' using errcode = 'P0001'; end if;
  return new;
end;
$$;
revoke all on function public.kil_rsvp_cap() from public, anon, authenticated;
drop trigger if exists zz_kil_rsvp_cap on public.event_registrations;
create trigger zz_kil_rsvp_cap before insert on public.event_registrations for each row execute function public.kil_rsvp_cap();

-- whoever gets an RSVP row leaves the waitlist
create or replace function public.kil_rsvp_leave_waitlist()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if new.answers ->> 'rsvp' = 'true' then
    delete from public.event_waitlist w where w.event_id = new.event_id and w.device = new.answers ->> 'device';
  end if;
  return null;
end;
$$;
revoke all on function public.kil_rsvp_leave_waitlist() from public, anon, authenticated;
drop trigger if exists kil_rsvp_leave_waitlist on public.event_registrations;
create trigger kil_rsvp_leave_waitlist after insert on public.event_registrations for each row execute function public.kil_rsvp_leave_waitlist();

-- this browser's own RSVP row (same ownership rule as kil_rsvp)
create or replace function public.kil_rsvp_own_row(p_event bigint, p_device text)
returns bigint language sql stable security definer set search_path = '' as $$
  select r.id from public.event_registrations r
   where r.event_id = p_event and r.answers ->> 'device' = p_device and (r.contact_key = 'd:' || p_device or r.contact_key = r.answers ->> 'owner_key')
   order by r.created_at desc limit 1
$$;
revoke all on function public.kil_rsvp_own_row(bigint, text) from public, anon, authenticated;

create or replace function public.kil_rsvp_state(p_slug text, p_device text)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare v_id bigint := public.kil_rsvp_public_event(p_slug); v_e record; v_row bigint;
begin
  if v_id is null or p_device is null or p_device !~ '^[a-z0-9-]{8,64}$' then return jsonb_build_object('error', 'event_closed'); end if;
  select e.rsvp_cap, e.starts_at into v_e from public.events e where e.id = v_id;
  v_row := public.kil_rsvp_own_row(v_id, p_device);
  return jsonb_build_object(
    'full', v_e.rsvp_cap is not null and (select count(*) from public.event_registrations r where r.event_id = v_id and r.answers ->> 'rsvp' = 'true') >= v_e.rsvp_cap,
    'going', v_row is not null,
    'waitlisted', exists (select 1 from public.event_waitlist w where w.event_id = v_id and w.device = p_device),
    'ask', v_row is not null and v_e.starts_at > now() and v_e.starts_at <= now() + interval '24 hours'
           and not exists (select 1 from public.event_registrations r where r.id = v_row and r.answers ? 'confirmed_at'));
end;
$$;

create or replace function public.kil_waitlist_join(p_slug text, p_device text, p_name text default null, p_email text default null, p_phone text default null,
                                                    p_show_name boolean default false, p_hp text default null)
returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare
  v_id bigint := public.kil_rsvp_public_event(p_slug);
  v_email text := nullif(btrim(p_email), ''); v_phone text := nullif(btrim(p_phone), ''); v_name text := nullif(left(btrim(coalesce(p_name, '')), 120), '');
begin
  if v_id is null then return jsonb_build_object('error', 'event_closed'); end if;
  if nullif(btrim(coalesce(p_hp, '')), '') is not null then return jsonb_build_object('ok', true); end if;
  if p_device is null or p_device !~ '^[a-z0-9-]{8,64}$' then return jsonb_build_object('error', 'bad_device'); end if;
  if v_email is null and v_phone is null then return jsonb_build_object('error', 'contact_needed'); end if;
  if v_email is not null and (length(v_email) > 254 or v_email !~ '^[^@[:space:]]+@[^@[:space:]]+\.[^@[:space:]]+$') then return jsonb_build_object('error', 'bad_email'); end if;
  if v_phone is not null and (length(regexp_replace(v_phone, '[^0-9]', '', 'g')) not between 7 and 15 or v_phone !~ '^[0-9+()\-. ]{7,24}$') then return jsonb_build_object('error', 'bad_phone'); end if;
  if (select count(*) from public.event_waitlist w where w.event_id = v_id and w.created_at > now() - interval '1 minute') >= 60
     or (select count(*) from public.event_waitlist w where w.event_id = v_id) >= 2000 then return jsonb_build_object('error', 'rate_limited'); end if;
  insert into public.event_waitlist (event_id, device, name, email, phone, show_name)
  values (v_id, p_device, v_name, v_email, v_phone, coalesce(p_show_name, false) and v_name is not null)
  on conflict (event_id, device) do update set name = excluded.name, email = excluded.email, phone = excluded.phone, show_name = excluded.show_name;
  return jsonb_build_object('ok', true);
end;
$$;

-- "Still coming?": yes marks it; no frees the spot and gives it to the longest-waiting guest. Also leaves the waitlist.
create or replace function public.kil_rsvp_still_coming(p_slug text, p_device text, p_coming boolean)
returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare v_id bigint := public.kil_rsvp_public_event(p_slug); v_row bigint; v_n int; w public.event_waitlist%rowtype;
begin
  if v_id is null or p_device is null or p_device !~ '^[a-z0-9-]{8,64}$' or p_coming is null then return jsonb_build_object('error', 'event_closed'); end if;
  perform 1 from public.events e where e.id = v_id for update;
  if not p_coming then delete from public.event_waitlist x where x.event_id = v_id and x.device = p_device; end if;
  v_row := public.kil_rsvp_own_row(v_id, p_device);
  if v_row is null then return jsonb_build_object('ok', true); end if;
  if p_coming then
    update public.event_registrations r set answers = r.answers || jsonb_build_object('confirmed_at', now()) where r.id = v_row;
    return jsonb_build_object('ok', true);
  end if;
  delete from public.event_registrations r where r.id = v_row;
  -- walk the queue until one insert really adds a guest; a waiter who is already in is dropped, never seated twice
  for w in select * from public.event_waitlist x where x.event_id = v_id order by x.created_at, x.id loop
    if public.kil_rsvp_own_row(v_id, w.device) is not null then
      delete from public.event_waitlist x where x.id = w.id;
      continue;
    end if;
    begin
      insert into public.event_registrations (event_id, event_slug, buyer_email, buyer_name, answers)
      values (v_id, p_slug, w.email, w.name, jsonb_strip_nulls(jsonb_build_object('rsvp', true, 'source', 'link_rsvp', 'device', w.device, 'phone', w.phone,
              'show_name', case when w.name is null then null when w.show_name then 'true' else 'false' end,
              'owner_key', public.kil_rsvp_contact_key(w.email, w.phone, w.device))));
      get diagnostics v_n = row_count;
    exception
      when unique_violation then v_n := 0;
      when others then continue;   /* rate limit and the like: this guest stays on the waitlist, try the next */
    end;
    delete from public.event_waitlist x where x.id = w.id;   /* seated, or their email / phone is already on the list */
    exit when v_n > 0;
  end loop;
  return jsonb_build_object('ok', true);
end;
$$;

create or replace function public.kil_set_rsvp_cap(p_slug text, p_cap int)
returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare v_id bigint;
begin
  if auth.uid() is null then return jsonb_build_object('error', 'not_authenticated'); end if;
  v_id := public.kil_event_id_for_slug(p_slug);
  if v_id is null or not public.kil_row_owned(v_id) then return jsonb_build_object('error', 'forbidden'); end if;
  if p_cap is not null and p_cap not between 1 and 100000 then return jsonb_build_object('error', 'bad_cap'); end if;
  update public.events set rsvp_cap = p_cap where id = v_id;
  return jsonb_build_object('ok', true, 'waiting', (select count(*) from public.event_waitlist w where w.event_id = v_id));
end;
$$;

-- the host's view of the limit (the dashboard shows the control only when this answers)
create or replace function public.kil_get_rsvp_cap(p_slug text)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare v_id bigint;
begin
  if auth.uid() is null then return jsonb_build_object('error', 'not_authenticated'); end if;
  v_id := public.kil_event_id_for_slug(p_slug);
  if v_id is null or not public.kil_row_owned(v_id) then return jsonb_build_object('error', 'forbidden'); end if;
  return jsonb_build_object('ok', true, 'cap', (select e.rsvp_cap from public.events e where e.id = v_id),
                            'waiting', (select count(*) from public.event_waitlist w where w.event_id = v_id));
end;
$$;

revoke all on function public.kil_get_rsvp_cap(text) from public, anon;
grant execute on function public.kil_get_rsvp_cap(text) to authenticated;
revoke all on function public.kil_rsvp_state(text, text) from public;
revoke all on function public.kil_waitlist_join(text, text, text, text, text, boolean, text) from public;
revoke all on function public.kil_rsvp_still_coming(text, text, boolean) from public;
revoke all on function public.kil_set_rsvp_cap(text, int) from public, anon;
grant execute on function public.kil_rsvp_state(text, text) to anon, authenticated;
grant execute on function public.kil_waitlist_join(text, text, text, text, text, boolean, text) to anon, authenticated;
grant execute on function public.kil_rsvp_still_coming(text, text, boolean) to anon, authenticated;
grant execute on function public.kil_set_rsvp_cap(text, int) to authenticated;
commit;
