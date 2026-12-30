-- Rollback of 20261230120000_rsvp_link.sql: removes the guard trigger, the kil_rsvp / names / helper functions and the contact_key column + unique index, restores kil_event_customers to its 20261127172000 body (one row per registration, no phone), drops the two indexes.
drop trigger if exists kil_rsvp_guard on public.event_registrations;
drop function if exists public.kil_rsvp_guard();
drop function if exists public.kil_rsvp(text, text, text, text, text, boolean, text, text);
drop function if exists public.get_event_going_names(text);
drop function if exists public.kil_rsvp_public_event(text);
drop function if exists public.kil_reg_open_event(text);
drop function if exists public.kil_rsvp_contact_key(text, text, text);
drop index if exists public.event_registrations_rsvp_contact_uq;
alter table public.event_registrations drop column if exists contact_key;   -- the RSVP rows themselves stay; only the dedupe key goes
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
      select jsonb_build_object('name', coalesce(r.buyer_name, ''), 'email', coalesce(r.buyer_email, ''), 'tier', 'RSVP', 'quantity', 1, 'checked_in', false, 'at', r.created_at) as row, r.created_at as at
        from public.event_registrations r where r.event_id = v_id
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
drop index if exists public.event_registrations_slug_created_idx;
drop index if exists public.event_registrations_email_created_idx;
