-- RSVP by link, no account (Joe 12-30, feature A). DRAFT: NOT APPLIED by deploying the website. KODE applies it after the PR merges (Muse PASS + sha256 dump + rollback ready).
-- Rollback: 20261230120000_rsvp_link.rollback.sql.
-- A link RSVP is a public.event_registrations row whose `answers` jsonb carries
--   { rsvp: true, source: 'one_tap' | 'one_tap_followup' | 'link_rsvp', device: <random per-browser id>, phone: '<as typed>', show_name: 'true'|'false' }, buyer_name = first name, buyer_email = email.
--
-- WRITERS OF event_registrations (checked 12-30, repo + prod read-only): (a) assets/js/kil-rsvp.js, the RSVP button: moves to the kil_rsvp() RPC below;
--   (b) assets/js/event-page.js regCapture(), the attendee details asked before a ticket checkout: a direct anon insert, fail-open, password-protected events included
--   (buyers there have the password). No database function and no edge function in the repo inserts rows; account_anonymise_user_refs only rewrites them.
-- WHY THE INSERT POLICY STAYS: dropping it would break (b), any page still cached by Cloudflare (4 h) and any app build that bundles the old script. Instead the guard
--   trigger enforces on EVERY API-role insert what the RPC enforces, so a direct insert gets no more than the RPC would allow:
--     every row: the event must exist and be published (not review/cancelled/archived, listing approved or not under review); event_id is SET from the slug (a mismatched
--       event_id cannot point a row at another event);
--     RSVP rows (answers.rsvp): the event must also be public (not password-protected, no event password) and not over; same shape checks; honeypot; dedupe per contact.
--
-- WHAT THIS ADDS
--   1. event_registrations.contact_key + a partial unique index (event_id, contact_key): one RSVP row per event per person. The key is the normalised email
--      (e:<lower trimmed>), else the phone digits (p:<digits>), else the device (d:<id>). Ticket-flow rows have no key and are not touched.
--   2. kil_rsvp_public_event(slug): the event id when RSVP by link is allowed for it, else null.
--   3. kil_rsvp(...) RPC (SECURITY DEFINER, search_path ''): resolves the event itself, refuses non-public events, checks shapes, drops honeypot hits silently
--      (answers ok, writes nothing), then UPSERTS: a later form from the same device / email / phone updates that person's row instead of adding one.
--   4. kil_rsvp_guard (BEFORE INSERT): the same rules for direct inserts (see above), plus the rate limits for the API roles anon and authenticated
--      (server-side calls are not limited). A direct RSVP insert that duplicates a contact is skipped (no row, no error).
--   5. get_event_going_names(slug): opted-in first names, ONLY for a public, published, not password-protected event; at most 12, one per contact.
--   6. kil_event_customers(slug): the organizer's list, one row per person (contact key), with the phone. Same owner-only gate as before.
-- PRIVACY: event_registrations stays unreadable to anon (RLS has only the INSERT policy). Guest PII reaches only the event's owner (kil_event_customers, kil_row_owned) and,
--   for an opted-in first name, the public through get_event_going_names. Nothing here sends email.

alter table public.event_registrations add column if not exists contact_key text;
create unique index if not exists event_registrations_rsvp_contact_uq on public.event_registrations (event_id, contact_key) where contact_key is not null;
create index if not exists event_registrations_slug_created_idx on public.event_registrations (event_slug, created_at desc);
create index if not exists event_registrations_email_created_idx on public.event_registrations (lower(buyer_email), created_at desc) where buyer_email is not null;

/* published + listing ok: what any API-role row needs */
create or replace function public.kil_reg_open_event(p_slug text)
returns bigint
language sql
stable
security definer
set search_path = ''
as $$
  select e.id from public.events e
   where p_slug ~ '^[a-z0-9][a-z0-9-]{0,200}$' and e.slug = p_slug
     and e.status = 'published' and (e.listing_review is null or e.listing_review = 'approved')
   order by e.id limit 1
$$;
revoke all on function public.kil_reg_open_event(text) from public, anon, authenticated;

/* ...and public, for RSVP by link: no password, not over (ends_at, else start + 12 h) */
create or replace function public.kil_rsvp_public_event(p_slug text)
returns bigint
language sql
stable
security definer
set search_path = ''
as $$
  select e.id from public.events e
   where e.id = public.kil_reg_open_event(p_slug)
     and coalesce(e.password_protected, false) = false and e.event_password_hash is null
     and coalesce(e.ends_at, e.starts_at + interval '12 hours', now() + interval '1 day') > now()
$$;
revoke all on function public.kil_rsvp_public_event(text) from public, anon, authenticated;

/* e:<email> | p:<digits> | d:<device> | null */
create or replace function public.kil_rsvp_contact_key(p_email text, p_phone text, p_device text)
returns text
language sql
immutable
set search_path = ''
as $$
  select coalesce(
    'e:' || nullif(lower(btrim(p_email)), ''),
    'p:' || nullif(regexp_replace(coalesce(p_phone, ''), '[^0-9]', '', 'g'), ''),
    'd:' || nullif(btrim(p_device), ''))
$$;
revoke all on function public.kil_rsvp_contact_key(text, text, text) from public, anon, authenticated;

create or replace function public.kil_rsvp_guard()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_api boolean := coalesce(current_setting('role', true), '') in ('anon', 'authenticated');
  v_ans jsonb := case when jsonb_typeof(new.answers) = 'object' then new.answers else '{}'::jsonb end;
  v_rsvp boolean;
  v_dev text;
  v_phone text;
  v_id bigint;
begin
  v_rsvp := coalesce(v_ans ->> 'rsvp', '') = 'true';
  v_dev := nullif(btrim(v_ans ->> 'device'), '');
  v_phone := v_ans ->> 'phone';
  if v_api then
    /* the event, resolved from the slug: event_id is never taken from the caller */
    v_id := case when v_rsvp then public.kil_rsvp_public_event(new.event_slug) else public.kil_reg_open_event(new.event_slug) end;
    if v_id is null then raise exception 'event_closed' using errcode = 'P0001'; end if;
    new.event_id := v_id;
    if nullif(btrim(coalesce(v_ans ->> 'hp', v_ans ->> 'website', '')), '') is not null then return null; end if;   /* honeypot: skip the row */
    new.answers := v_ans - 'hp' - 'website';
    v_ans := new.answers;
    if new.buyer_name is not null then new.buyer_name := left(btrim(new.buyer_name), 120); end if;
    if new.buyer_email is not null then
      new.buyer_email := left(btrim(new.buyer_email), 254);
      if new.buyer_email !~ '^[^@[:space:]]+@[^@[:space:]]+\.[^@[:space:]]+$' then raise exception 'bad_email' using errcode = 'P0001'; end if;
    end if;
    if v_phone is not null and (length(regexp_replace(v_phone, '[^0-9]', '', 'g')) not between 7 and 15 or v_phone !~ '^[0-9+()\-. ]{7,24}$') then raise exception 'bad_phone' using errcode = 'P0001'; end if;
    if v_ans ? 'show_name' and (v_ans ->> 'show_name') not in ('true', 'false') then raise exception 'bad_show_name' using errcode = 'P0001'; end if;
    if v_dev is not null and v_dev !~ '^[a-z0-9-]{8,64}$' then raise exception 'bad_device' using errcode = 'P0001'; end if;
    /* rate limits: one device, one event: 6 per 10 minutes; one event: 120 per minute; one email: 12 per hour across events */
    if v_dev is not null and (select count(*) from public.event_registrations r where r.event_id = v_id and r.answers ->> 'device' = v_dev and r.created_at > now() - interval '10 minutes') >= 6
      then raise exception 'rate_limited' using errcode = 'P0001'; end if;
    if (select count(*) from public.event_registrations r where r.event_id = v_id and r.created_at > now() - interval '1 minute') >= 120
      then raise exception 'rate_limited' using errcode = 'P0001'; end if;
    if new.buyer_email is not null and (select count(*) from public.event_registrations r where lower(r.buyer_email) = lower(new.buyer_email) and r.created_at > now() - interval '1 hour') >= 12
      then raise exception 'rate_limited' using errcode = 'P0001'; end if;
  end if;
  if v_rsvp then
    new.contact_key := public.kil_rsvp_contact_key(new.buyer_email, v_phone, v_dev);
    /* a direct insert that repeats a contact on this event adds nothing (the RPC updates instead) */
    if v_api and new.contact_key is not null and exists (select 1 from public.event_registrations r where r.event_id = new.event_id and r.contact_key = new.contact_key) then return null; end if;
  else
    new.contact_key := null;
  end if;
  return new;
end;
$$;

drop trigger if exists kil_rsvp_guard on public.event_registrations;
create trigger kil_rsvp_guard before insert on public.event_registrations for each row execute function public.kil_rsvp_guard();

/* The RSVP button's write. Returns {ok:true} or {error:<code>}. */
create or replace function public.kil_rsvp(p_slug text, p_device text, p_name text default null, p_email text default null, p_phone text default null,
                                           p_show_name boolean default null, p_source text default 'one_tap', p_hp text default null)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_id bigint := public.kil_rsvp_public_event(p_slug);
  v_dev text := nullif(btrim(p_device), '');
  v_email text := nullif(btrim(p_email), '');
  v_phone text := nullif(btrim(p_phone), '');
  v_name text := nullif(left(btrim(coalesce(p_name, '')), 120), '');
  v_src text := case when p_source in ('one_tap', 'one_tap_followup', 'link_rsvp') then p_source else 'one_tap' end;
  v_key text;
  v_row bigint;
  v_ans jsonb;
begin
  if v_id is null then return jsonb_build_object('error', 'event_closed'); end if;
  if nullif(btrim(coalesce(p_hp, '')), '') is not null then return jsonb_build_object('ok', true); end if;   /* honeypot: looks done, writes nothing */
  if v_dev is null or v_dev !~ '^[a-z0-9-]{8,64}$' then return jsonb_build_object('error', 'bad_device'); end if;
  if v_email is not null and (length(v_email) > 254 or v_email !~ '^[^@[:space:]]+@[^@[:space:]]+\.[^@[:space:]]+$') then return jsonb_build_object('error', 'bad_email'); end if;
  if v_phone is not null and (length(regexp_replace(v_phone, '[^0-9]', '', 'g')) not between 7 and 15 or v_phone !~ '^[0-9+()\-. ]{7,24}$') then return jsonb_build_object('error', 'bad_phone'); end if;
  if p_show_name and v_name is null then return jsonb_build_object('error', 'name_needed'); end if;
  v_key := public.kil_rsvp_contact_key(v_email, v_phone, v_dev);
  /* the same person: this device's row, or a row with the same email or phone on this event (newest first) */
  select r.id into v_row from public.event_registrations r
   where r.event_id = v_id and r.contact_key is not null
     and (r.contact_key in ('d:' || v_dev, 'e:' || lower(coalesce(v_email, '')), 'p:' || regexp_replace(coalesce(v_phone, ''), '[^0-9]', '', 'g')) or r.answers ->> 'device' = v_dev)
   order by (r.contact_key = v_key) desc, r.created_at desc limit 1
   for update;
  if v_row is null then
    v_ans := jsonb_strip_nulls(jsonb_build_object('rsvp', true, 'source', v_src, 'device', v_dev, 'phone', v_phone,
                                                  'show_name', case when v_name is null then null when p_show_name then 'true' else 'false' end));
    begin
      insert into public.event_registrations (event_id, event_slug, buyer_email, buyer_name, answers) values (v_id, p_slug, v_email, v_name, v_ans);
    exception when unique_violation then null;   /* a parallel tap from the same person already wrote it */
    end;
    /* the guard can also skip a repeat silently: either way this person is on the list once */
    return jsonb_build_object('ok', true);
  end if;
  update public.event_registrations r
     set buyer_email = coalesce(v_email, r.buyer_email),
         buyer_name = coalesce(v_name, r.buyer_name),
         answers = jsonb_strip_nulls(r.answers || jsonb_build_object('source', case when v_src = 'one_tap' then r.answers ->> 'source' else v_src end,
                                                                     'phone', coalesce(v_phone, r.answers ->> 'phone'),
                                                                     'show_name', case when v_name is null then r.answers ->> 'show_name' when p_show_name then 'true' else 'false' end))
   where r.id = v_row;
  /* move the row to its strongest key (email > phone > device) unless another row of this event already holds it */
  begin
    update public.event_registrations r set contact_key = public.kil_rsvp_contact_key(r.buyer_email, r.answers ->> 'phone', r.answers ->> 'device') where r.id = v_row;
  exception when unique_violation then null;
  end;
  return jsonb_build_object('ok', true);
end;
$$;
revoke all on function public.kil_rsvp(text, text, text, text, text, boolean, text, text) from public;
grant execute on function public.kil_rsvp(text, text, text, text, text, boolean, text, text) to anon, authenticated;

create or replace function public.get_event_going_names(p_slug text)
returns text[]
language sql
stable
security definer
set search_path = ''
as $$
  /* only for an event anyone may RSVP to: public, published, not password-protected, not over */
  select coalesce(array_agg(m.first order by m.at desc), '{}'::text[]) from (
    select n.first, n.at from (
      select distinct on (lower(x.first)) x.first, x.at from (
        select distinct on (coalesce(r.contact_key, 'r:' || r.id::text)) split_part(btrim(r.buyer_name), ' ', 1) as first, r.created_at as at
          from public.event_registrations r
         where r.event_id = public.kil_rsvp_public_event(p_slug) and r.answers ->> 'show_name' = 'true' and r.buyer_name is not null
         order by coalesce(r.contact_key, 'r:' || r.id::text), r.created_at desc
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
      /* one row per person: rows sharing a contact key (email, else phone, else device) collapse into one, newest non-empty value of each field; ticket rows with no key stay separate */
      select jsonb_build_object('name', coalesce(p.name, ''), 'email', coalesce(p.email, ''), 'phone', coalesce(p.phone, ''), 'shows_name', coalesce(p.shows_name, false),
                                'tier', 'RSVP', 'quantity', 1, 'checked_in', false, 'at', p.at) as row, p.at as at
        from (
          select coalesce(r.contact_key, 'd:' || (r.answers ->> 'device'), 'r:' || r.id::text) as k,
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
