-- DRAFT: NOT APPLIED. A $0 ticket tier as a real order: same event_orders row and QR that a paid ticket gets (/tickets, door scanner, dashboard), no Stripe.
-- One function, no table change. Idempotent per account and tier through the existing unique index (stripe_session_id, tier_id): a free order's
-- stripe_session_id is 'free:<tier>:<uid>', never a Stripe id (amount_cents 0, no payment intent).
-- Kill switch: insert/update platform_config free_tickets_enabled = '0'.
begin;

create or replace function public.kil_claim_free_ticket(p_slug text, p_tier_id bigint, p_qty integer default 1, p_uid uuid default null)
 returns jsonb
 language plpgsql
 security definer
 set search_path to ''
as $function$
declare
  uid uuid := auth.uid();
  v_email text; v_handle text; v_event bigint; v_sess text;
  t public.ticket_tiers%rowtype;
  o public.event_orders%rowtype;
begin
  if uid is null then return public.kil_err('not_authenticated', 'Sign in to get your ticket.'); end if;
  if p_uid is not null and p_uid <> uid then return public.kil_err('account_changed', 'You switched accounts, so no ticket was issued. Try again.'); end if;
  select u.email into v_email from auth.users u where u.id = uid and u.email_confirmed_at is not null and coalesce(u.is_anonymous, false) = false;
  if coalesce(v_email, '') = '' then return public.kil_err('email_required', 'Confirm your email to get a ticket.'); end if;
  if exists (select 1 from public.platform_config c where c.key = 'free_tickets_enabled' and c.value = '0') then
    return public.kil_err('not_enabled', 'Free tickets are paused right now.');
  end if;
  if p_qty is null or p_qty < 1 or p_qty > 10 then return public.kil_err('bad_quantity', 'Choose between 1 and 10 tickets.'); end if;
  v_event := public.kil_rsvp_public_event(p_slug);   -- published and approved, no password, not over
  if v_event is null then return public.kil_err('event_closed', 'This event is not open for tickets.'); end if;
  -- the tier row is locked: claims for one tier run one at a time, so capacity and "already have one" cannot race
  select * into t from public.ticket_tiers where id = p_tier_id and event_id = v_event for update;
  if not found then return public.kil_err('tier_not_found', 'That ticket is no longer listed.'); end if;
  if t.price_cents <> 0 then return public.kil_err('not_free', 'That ticket is not free.'); end if;
  v_sess := 'free:' || t.id || ':' || uid;
  select * into o from public.event_orders where stripe_session_id = v_sess and tier_id = t.id;
  if found then
    if o.status <> 'paid' then return public.kil_err('order_closed', 'Your earlier ticket for this event was cancelled. Ask the organizer.'); end if;
    return jsonb_build_object('ok', true, 'already', true, 'order_id', o.id, 'qty', o.qty, 'qr_token', o.qr_token, 'amount_cents', 0);
  end if;
  if (t.sales_start is not null and now() < t.sales_start) or (t.sales_end is not null and now() > t.sales_end) then
    return public.kil_err('not_on_sale', 'This ticket is not available right now.');
  end if;
  if t.qty_total is not null and t.qty_sold + p_qty > t.qty_total then return public.kil_err('sold_out', 'Not enough tickets left.'); end if;
  select au.handle into v_handle from public.app_users au where au.id = uid;
  insert into public.event_orders (event_id, tier_id, buyer_email, buyer_handle, qty, status, amount_cents, stripe_session_id)
  values (v_event, t.id, v_email, v_handle, p_qty, 'paid', 0, v_sess)
  returning * into o;
  if o.qr_token is null then raise exception 'kil_claim_free_ticket: no ticket code was issued'; end if;   -- rolls the order back
  update public.ticket_tiers set qty_sold = qty_sold + p_qty where id = t.id;
  return jsonb_build_object('ok', true, 'already', false, 'order_id', o.id, 'qty', o.qty, 'qr_token', o.qr_token, 'amount_cents', 0);
end;
$function$;

revoke all on function public.kil_claim_free_ticket(text, bigint, integer, uuid) from public, anon;
grant execute on function public.kil_claim_free_ticket(text, bigint, integer, uuid) to authenticated;

commit;
