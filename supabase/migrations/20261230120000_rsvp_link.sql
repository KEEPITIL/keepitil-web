-- RSVP by link, no account (Joe 12-30, "Top 2 each", feature A). DRAFT: NOT APPLIED by deploying the website. KODE applies it after the PR merges.
-- Rollback: 20261230120000_rsvp_link.rollback.sql. No new table or column: a link RSVP is a public.event_registrations row (the one-tap RSVP's table) whose `answers` jsonb carries
--   { rsvp: true, source: 'link_rsvp', device: <random per-browser id>, phone: '<digits>', show_name: 'true'|'false' }  and buyer_name = first name, buyer_email = email.
-- WHAT THIS ADDS
--   1. kil_rsvp_guard (BEFORE INSERT): anti-spam for the open anon INSERT policy. Rate limits per device, per event and per email, shape checks on email / phone / show_name, clamps the name.
--      Server-side calls (the server key, the SQL editor) are not limited; only the API roles anon and authenticated are.
--   2. get_event_going_names(slug): the first names of guests who ticked "show my name", for the public event page. First names ONLY (never an email, phone or surname), at most 12.
--   3. kil_event_customers(slug): the organizer's attendee list, one row per PERSON (a tap and its later details form are one device) with the phone. Same owner-only gate as before.
-- PRIVACY: event_registrations stays unreadable to anon (it has only the INSERT policy). Guest PII reaches only the event's owner through kil_event_customers (kil_row_owned) and,
--   for the opted-in first name, the public through get_event_going_names.

create index if not exists event_registrations_slug_created_idx on public.event_registrations (event_slug, created_at desc);
create index if not exists event_registrations_email_created_idx on public.event_registrations (lower(buyer_email), created_at desc) where buyer_email is not null;

create or replace function public.kil_rsvp_guard()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_ans jsonb := case when jsonb_typeof(new.answers) = 'object' then new.answers else '{}'::jsonb end;
  v_dev text := nullif(btrim(v_ans ->> 'device'), '');
  v_phone text := v_ans ->> 'phone';
begin
  /* only the API roles are limited: PostgREST runs them under SET ROLE, so the role setting (not current_user, which is the definer here) tells them apart */
  if coalesce(current_setting('role', true), '') not in ('anon', 'authenticated') then return new; end if;
  new.answers := v_ans;
  if new.buyer_name is not null then new.buyer_name := left(btrim(new.buyer_name), 120); end if;
  if new.buyer_email is not null then
    new.buyer_email := left(btrim(new.buyer_email), 254);
    if new.buyer_email !~ '^[^@[:space:]]+@[^@[:space:]]+\.[^@[:space:]]+$' then raise exception 'bad_email' using errcode = 'P0001'; end if;
  end if;
  if v_phone is not null and (length(regexp_replace(v_phone, '[^0-9]', '', 'g')) not between 7 and 15 or v_phone !~ '^[0-9+()\-. ]{7,24}$') then raise exception 'bad_phone' using errcode = 'P0001'; end if;
  if v_ans ? 'show_name' and (v_ans ->> 'show_name') not in ('true', 'false') then raise exception 'bad_show_name' using errcode = 'P0001'; end if;
  if v_dev is not null and v_dev !~ '^[a-z0-9-]{8,64}$' then raise exception 'bad_device' using errcode = 'P0001'; end if;
  /* rate limits: one device, one event: 6 per 10 minutes; one event: 120 per minute; one email: 12 per hour across events */
  if v_dev is not null and (select count(*) from public.event_registrations r where r.event_slug = new.event_slug and r.answers ->> 'device' = v_dev and r.created_at > now() - interval '10 minutes') >= 6
    then raise exception 'rate_limited' using errcode = 'P0001'; end if;
  if (select count(*) from public.event_registrations r where r.event_slug = new.event_slug and r.created_at > now() - interval '1 minute') >= 120
    then raise exception 'rate_limited' using errcode = 'P0001'; end if;
  if new.buyer_email is not null and (select count(*) from public.event_registrations r where lower(r.buyer_email) = lower(new.buyer_email) and r.created_at > now() - interval '1 hour') >= 12
    then raise exception 'rate_limited' using errcode = 'P0001'; end if;
  return new;
end;
$$;

drop trigger if exists kil_rsvp_guard on public.event_registrations;
create trigger kil_rsvp_guard before insert on public.event_registrations for each row execute function public.kil_rsvp_guard();

create or replace function public.get_event_going_names(p_slug text)
returns text[]
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(array_agg(m.first order by m.at desc), '{}'::text[]) from (
    select n.first, n.at from (
      select distinct on (lower(x.first)) x.first, x.at from (
        select split_part(btrim(r.buyer_name), ' ', 1) as first, r.created_at as at
          from public.event_registrations r
         where p_slug ~ '^[a-z0-9][a-z0-9-]{0,200}$' and r.event_slug = p_slug and r.answers ->> 'show_name' = 'true' and r.buyer_name is not null
      ) x
      where x.first ~ '^[[:alpha:]][[:alpha:]''.-]{0,23}$'
      order by lower(x.first), x.at desc
    ) n
    order by n.at desc limit 12
  ) m
$$;
revoke all on function public.get_event_going_names(text) from public;
grant execute on function public.get_event_going_names(text) to anon, authenticated;

create or replace function public.kil_event_customers(p_slug text)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_id bigint;
begin
  if auth.uid() is null then return jsonb_build_object('error', 'not_authenticated'); end if;
  if p_slug is null or p_slug !~ '^[a-z0-9][a-z0-9-]{0,200}$' then return jsonb_build_object('error', 'bad_slug'); end if;
  v_id := public.kil_event_id_for_slug(p_slug);
  if v_id is null or not public.kil_row_owned(v_id) then return jsonb_build_object('error', 'forbidden'); end if;
  return coalesce((
    select jsonb_agg(x.row order by x.at desc) from (
      /* one row per person: a device's one-tap row and its later details form collapse into one (newest non-empty value of each field); rows with no device stay separate */
      select jsonb_build_object('name', coalesce(p.name, ''), 'email', coalesce(p.email, ''), 'phone', coalesce(p.phone, ''), 'shows_name', coalesce(p.shows_name, false),
                                'tier', 'RSVP', 'quantity', 1, 'checked_in', false, 'at', p.at) as row, p.at as at
        from (
          select coalesce(r.answers ->> 'device', 'r:' || r.id::text) as k,
                 (array_agg(nullif(btrim(r.buyer_name), '') order by r.created_at desc) filter (where nullif(btrim(r.buyer_name), '') is not null))[1] as name,
                 (array_agg(nullif(btrim(r.buyer_email), '') order by r.created_at desc) filter (where nullif(btrim(r.buyer_email), '') is not null))[1] as email,
                 (array_agg(nullif(btrim(r.answers ->> 'phone'), '') order by r.created_at desc) filter (where nullif(btrim(r.answers ->> 'phone'), '') is not null))[1] as phone,
                 bool_or(r.answers ->> 'show_name' = 'true') as shows_name,
                 max(r.created_at) as at
            from public.event_registrations r where r.event_id = v_id group by 1
        ) p
      union all
      select jsonb_build_object('name', coalesce(o.buyer_handle, ''), 'email', coalesce(o.buyer_email, ''), 'tier', coalesce(t.name, ''), 'quantity', coalesce(o.qty, 1),
                                'checked_in', o.checked_in_at is not null, 'at', o.created_at), o.created_at
        from public.event_orders o left join public.ticket_tiers t on t.id = o.tier_id where o.event_id = v_id and o.status = 'paid'
    ) x
  ), '[]'::jsonb);
end;
$$;
revoke all on function public.kil_event_customers(text) from public, anon;
grant execute on function public.kil_event_customers(text) to authenticated;
