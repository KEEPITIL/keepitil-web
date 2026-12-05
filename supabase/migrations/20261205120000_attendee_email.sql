-- DRAFT, NOT APPLIED (NEXUSMAC 2026-12-05). G15: an organizer emails the attendees of their OWN event (a real send, not a clipboard template).
-- Apply only after Muse PASS; rollback = 20261205120000_attendee_email.rollback.sql. Proof: tests/attendee-email.pglite.test.mjs.
--
-- Who gets it: the event's attendees only, the same people the guest list shows (kil_event_guestlist): PAID orders and free RSVPs of that one event.
-- Pending, refunded and cancelled orders do not. Nobody outside the event (no followers, no other events) ever does.
-- Opt-out: an address that unsubscribed from this organizer (organizer_email_optouts, written only by the attendee-email function after it checks the
-- signed unsubscribe link) is left out of every later send from that organizer.
-- Limits: 3 sends per event and 10 per organizer per 24 h, at most 2,000 recipients per send, subject 3-120 and message 10-5,000 characters.
-- Both tables have RLS on and NO policies: the browser cannot read or write them; only these SECURITY DEFINER functions and the service role can.

create table if not exists public.organizer_email_sends (
  id          uuid primary key default gen_random_uuid(),
  event_id    bigint not null references public.events(id) on delete cascade,
  sender      uuid not null,
  owner_handle text not null,
  subject     text not null,
  body        text not null,
  recipients  int not null default 0,
  sent        int not null default 0,
  failed      int not null default 0,
  status      text not null default 'queued' check (status in ('queued', 'sent', 'partial', 'failed')),
  created_at  timestamptz not null default now(),
  finished_at timestamptz
);
create index if not exists organizer_email_sends_event_at on public.organizer_email_sends (event_id, created_at desc);
create index if not exists organizer_email_sends_sender_at on public.organizer_email_sends (sender, created_at desc);
alter table public.organizer_email_sends enable row level security;
revoke all on public.organizer_email_sends from anon, authenticated;   -- Supabase grants new tables to both by default; RLS alone would still hide rows

create table if not exists public.organizer_email_optouts (
  email        text not null,
  owner_handle text not null,
  created_at   timestamptz not null default now(),
  primary key (email, owner_handle)
);
alter table public.organizer_email_optouts enable row level security;
revoke all on public.organizer_email_optouts from anon, authenticated;

-- the event's attendees who can be emailed: paid orders + RSVPs, valid address, lower-cased, de-duplicated, minus this organizer's opt-outs
create or replace function public.kil_attendee_email_list(p_event bigint, p_owner text)
returns setof text language sql stable security definer set search_path = public as $$
  select distinct x.email from (
    select lower(btrim(o.buyer_email)) as email from public.event_orders o where o.event_id = p_event and o.status = 'paid'
    union all
    select lower(btrim(r.buyer_email)) from public.event_registrations r where r.event_id = p_event
  ) x
  where x.email ~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' and char_length(x.email) <= 254
    and not exists (select 1 from public.organizer_email_optouts u where u.email = x.email and u.owner_handle = p_owner)
$$;
revoke all on function public.kil_attendee_email_list(bigint, text) from public, anon, authenticated;

-- How many people a send would reach (the dashboard shows it before the organizer sends). Owner only.
create or replace function public.kil_attendee_email_count(p_slug text)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare v_id bigint; v_owner text;
begin
  if auth.uid() is null then return public.kil_err('not_authenticated', 'Sign in first.'); end if;
  if p_slug is null or p_slug !~ '^[a-z0-9][a-z0-9-]{0,200}$' then return public.kil_err('bad_slug', 'Missing event.'); end if;
  v_id := public.kil_event_id_for_slug(p_slug);
  if v_id is null or not public.kil_row_owned(v_id) then return public.kil_err('forbidden', 'This is not your event.'); end if;
  select e.owner_handle into v_owner from public.events e where e.id = v_id;
  return jsonb_build_object('ok', true, 'recipients', (select count(*) from public.kil_attendee_email_list(v_id, v_owner)));
end $$;
revoke all on function public.kil_attendee_email_count(text) from public, anon;
grant execute on function public.kil_attendee_email_count(text) to authenticated;

-- Checks + logs one send and returns its recipients. Called by the attendee-email function WITH THE ORGANIZER'S OWN JWT, so auth.uid() is the organizer.
create or replace function public.kil_attendee_email_prepare(p_slug text, p_subject text, p_body text)
returns jsonb language plpgsql volatile security definer set search_path = public as $$
declare v_id bigint; v_owner text; v_title text; v_starts timestamptz; v_tz text; v_list text[]; v_send uuid;
        v_subject text := btrim(coalesce(p_subject, '')); v_body text := btrim(coalesce(p_body, ''));
begin
  if auth.uid() is null then return public.kil_err('not_authenticated', 'Sign in first.'); end if;
  if p_slug is null or p_slug !~ '^[a-z0-9][a-z0-9-]{0,200}$' then return public.kil_err('bad_slug', 'Missing event.'); end if;
  v_id := public.kil_event_id_for_slug(p_slug);
  if v_id is null or not public.kil_row_owned(v_id) then return public.kil_err('forbidden', 'This is not your event.'); end if;
  if char_length(v_subject) < 3 or char_length(v_subject) > 120 or v_subject ~ '[\r\n]' then
    return public.kil_err('bad_subject', 'Write a subject of 3 to 120 characters on one line.');
  end if;
  if char_length(v_body) < 10 or char_length(v_body) > 5000 then return public.kil_err('bad_body', 'Write a message of 10 to 5,000 characters.'); end if;
  if (select count(*) from public.organizer_email_sends s where s.event_id = v_id and s.created_at > now() - interval '24 hours') >= 3 then
    return public.kil_err('rate_limited', 'You can email this event''s attendees 3 times a day. Try again tomorrow.');
  end if;
  if (select count(*) from public.organizer_email_sends s where s.sender = auth.uid() and s.created_at > now() - interval '24 hours') >= 10 then
    return public.kil_err('rate_limited', 'You can send 10 attendee emails a day. Try again tomorrow.');
  end if;
  select e.owner_handle, e.title, e.starts_at, coalesce(e.tz, 'America/Los_Angeles') into v_owner, v_title, v_starts, v_tz from public.events e where e.id = v_id;
  select array_agg(m order by m) into v_list from public.kil_attendee_email_list(v_id, v_owner) m;
  if v_list is null or array_length(v_list, 1) is null then return public.kil_err('no_recipients', 'Nobody to email yet: this event has no attendees with an email address.'); end if;
  if array_length(v_list, 1) > 2000 then return public.kil_err('too_many', 'This event has more than 2,000 attendees. Email info@keepitil.com and we will send it for you.'); end if;
  insert into public.organizer_email_sends (event_id, sender, owner_handle, subject, body, recipients)
  values (v_id, auth.uid(), v_owner, v_subject, v_body, array_length(v_list, 1)) returning id into v_send;
  return jsonb_build_object('ok', true, 'send_id', v_send, 'recipients', to_jsonb(v_list),
    'event', jsonb_build_object('slug', p_slug, 'title', v_title, 'owner_handle', v_owner, 'starts_at', v_starts, 'tz', v_tz),
    'subject', v_subject, 'body', v_body);
end $$;
revoke all on function public.kil_attendee_email_prepare(text, text, text) from public, anon;
grant execute on function public.kil_attendee_email_prepare(text, text, text) to authenticated;

-- The function records what Resend accepted. Service role only.
create or replace function public.kil_attendee_email_finish(p_send uuid, p_sent int, p_failed int)
returns jsonb language plpgsql volatile security definer set search_path = public as $$
begin
  update public.organizer_email_sends
     set sent = greatest(coalesce(p_sent, 0), 0), failed = greatest(coalesce(p_failed, 0), 0), finished_at = now(),
         status = case when coalesce(p_sent, 0) <= 0 then 'failed' when coalesce(p_failed, 0) > 0 then 'partial' else 'sent' end
   where id = p_send and finished_at is null;
  return jsonb_build_object('ok', found);
end $$;
revoke all on function public.kil_attendee_email_finish(uuid, int, int) from public, anon, authenticated;   -- the server key keeps Supabase's default execute grant

-- A verified unsubscribe (the function checks the signed link first). Service role only. Idempotent.
create or replace function public.kil_email_optout(p_email text, p_owner text)
returns jsonb language plpgsql volatile security definer set search_path = public as $$
declare v_email text := lower(btrim(coalesce(p_email, '')));
begin
  if v_email !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' or coalesce(btrim(p_owner), '') = '' then return public.kil_err('bad_request', 'Bad unsubscribe link.'); end if;
  insert into public.organizer_email_optouts (email, owner_handle) values (v_email, btrim(p_owner)) on conflict do nothing;
  return jsonb_build_object('ok', true);
end $$;
revoke all on function public.kil_email_optout(text, text) from public, anon, authenticated;   -- server key only (Supabase default grant)
