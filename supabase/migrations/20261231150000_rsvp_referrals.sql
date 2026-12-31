-- DRAFT, NOT APPLIED. KEEPITIL 2.0 T6: invite links for free RSVPs. Rewards are a guest-list spot or a comp the host gives by hand: no money, no amounts.
-- Needs 20261231120000_rsvp_waitlist (kil_rsvp_own_row). Three new tables (no API-role access), four functions; no existing object changes. Rollback: 20261231150000_rsvp_referrals.rollback.sql.
begin;
create table if not exists public.event_referral_rewards (
  event_id bigint primary key references public.events (id) on delete cascade,
  kind text not null check (kind in ('guest_list', 'comp')),
  need int not null check (need between 1 and 50)
);
create table if not exists public.event_referral_codes (
  code text primary key,
  event_id bigint not null references public.events (id) on delete cascade,
  device text not null,
  unique (event_id, device)
);
create table if not exists public.event_referrals (
  registration_id bigint primary key references public.event_registrations (id) on delete cascade,
  code text not null references public.event_referral_codes (code) on delete cascade
);
alter table public.event_referral_rewards enable row level security;
alter table public.event_referral_codes enable row level security;
alter table public.event_referrals enable row level security;
revoke all on public.event_referral_rewards, public.event_referral_codes, public.event_referrals from anon, authenticated;

-- Friends that count for one code: still on the list, left an email or phone, one per contact, and never the referrer (same browser, email or phone).
create or replace function public.kil_ref_count(p_code text)
returns int language sql stable security definer set search_path = '' as $$
  select count(distinct coalesce(lower(r.buyer_email), regexp_replace(r.answers ->> 'phone', '[^0-9]', '', 'g')))::int
    from public.event_referral_codes c
    join public.event_referrals f on f.code = c.code
    join public.event_registrations r on r.id = f.registration_id and r.event_id = c.event_id
    left join public.event_registrations me on me.id = public.kil_rsvp_own_row(c.event_id, c.device)
   where c.code = p_code and me.id is not null
     and (r.buyer_email is not null or r.answers ->> 'phone' is not null)
     and r.answers ->> 'device' is distinct from c.device
     and (r.buyer_email is null or lower(r.buyer_email) is distinct from lower(me.buyer_email))
     and (r.answers ->> 'phone' is null or regexp_replace(r.answers ->> 'phone', '[^0-9]', '', 'g') is distinct from regexp_replace(coalesce(me.answers ->> 'phone', ''), '[^0-9]', '', 'g'))
$$;
revoke all on function public.kil_ref_count(text) from public, anon, authenticated;

-- a guest's own invite link; {ok:false} when the host set no reward or this browser has no RSVP
create or replace function public.kil_ref_mine(p_slug text, p_device text)
returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare v_id bigint := public.kil_rsvp_public_event(p_slug); w public.event_referral_rewards%rowtype; v_code text;
begin
  if v_id is null or p_device is null or p_device !~ '^[a-z0-9-]{8,64}$' then return jsonb_build_object('ok', false); end if;
  select * into w from public.event_referral_rewards x where x.event_id = v_id;
  if not found or public.kil_rsvp_own_row(v_id, p_device) is null then return jsonb_build_object('ok', false); end if;
  insert into public.event_referral_codes (code, event_id, device) values (substr(replace(gen_random_uuid()::text, '-', ''), 1, 12), v_id, p_device)
  on conflict (event_id, device) do nothing;
  select c.code into v_code from public.event_referral_codes c where c.event_id = v_id and c.device = p_device;
  return jsonb_build_object('ok', true, 'code', v_code, 'kind', w.kind, 'need', w.need, 'count', public.kil_ref_count(v_code));
end;
$$;

-- a friend who just RSVP'd from an invite link. Only a fresh RSVP by another browser is recorded; the answer never says which.
create or replace function public.kil_ref_claim(p_slug text, p_device text, p_code text)
returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare v_id bigint := public.kil_rsvp_public_event(p_slug); v_row bigint;
begin
  if v_id is null or p_device is null or p_device !~ '^[a-z0-9-]{8,64}$' then return jsonb_build_object('ok', true); end if;
  v_row := public.kil_rsvp_own_row(v_id, p_device);
  insert into public.event_referrals (registration_id, code)
  select r.id, c.code from public.event_registrations r, public.event_referral_codes c
   where r.id = v_row and r.created_at > now() - interval '1 hour' and c.code = p_code and c.event_id = v_id and c.device <> p_device
  on conflict (registration_id) do nothing;
  return jsonb_build_object('ok', true);
end;
$$;

-- host only: set or clear the reward (p_need null clears), and read who has brought whom
create or replace function public.kil_ref_host(p_slug text, p_kind text default null, p_need int default null, p_save boolean default false)
returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare v_id bigint;
begin
  if auth.uid() is null then return jsonb_build_object('error', 'not_authenticated'); end if;
  v_id := public.kil_event_id_for_slug(p_slug);
  if v_id is null or not public.kil_row_owned(v_id) then return jsonb_build_object('error', 'forbidden'); end if;
  if p_save then
    if p_need is null then delete from public.event_referral_rewards x where x.event_id = v_id;
    elsif p_kind is null or p_kind not in ('guest_list', 'comp') or p_need not between 1 and 50 then return jsonb_build_object('error', 'bad_reward');
    else insert into public.event_referral_rewards (event_id, kind, need) values (v_id, p_kind, p_need)
         on conflict (event_id) do update set kind = excluded.kind, need = excluded.need;
    end if;
  end if;
  return jsonb_build_object('ok', true,
    'reward', (select jsonb_build_object('kind', x.kind, 'need', x.need) from public.event_referral_rewards x where x.event_id = v_id),
    'guests', coalesce((select jsonb_agg(jsonb_build_object('name', coalesce(r.buyer_name, ''), 'email', coalesce(r.buyer_email, ''), 'phone', coalesce(r.answers ->> 'phone', ''), 'count', public.kil_ref_count(c.code))
                                         order by public.kil_ref_count(c.code) desc, c.code)
                          from public.event_referral_codes c join public.event_registrations r on r.id = public.kil_rsvp_own_row(c.event_id, c.device)
                         where c.event_id = v_id and public.kil_ref_count(c.code) > 0), '[]'::jsonb));
end;
$$;

revoke all on function public.kil_ref_mine(text, text), public.kil_ref_claim(text, text, text), public.kil_ref_host(text, text, int, boolean) from public, anon, authenticated;
grant execute on function public.kil_ref_mine(text, text), public.kil_ref_claim(text, text, text) to anon, authenticated;
grant execute on function public.kil_ref_host(text, text, int, boolean) to authenticated;
commit;
