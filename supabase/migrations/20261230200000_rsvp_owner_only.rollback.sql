-- ROLLBACK for 20261230200000_rsvp_owner_only. DRAFT — KODE runs it only if the forward migration must be undone.
-- Restores the live #750 body of kil_rsvp (md5 c0c1cd445aa634e19864ac5c29cf5afe). WARNING: that body has the P0 hole (an email or phone match updates the row).
begin;
do $g$
begin
  if (select md5(prosrc) from pg_proc where oid = 'public.kil_rsvp(text,text,text,text,text,boolean,text,text)'::regprocedure) is distinct from '525f12899c2f80061f2b21cb892b7a8b' then
    raise exception 'kil_rsvp is not the 20261230200000 body (md5 525f12899c2f80061f2b21cb892b7a8b); re-read prod before rolling back';
  end if;
end $g$;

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
  if nullif(btrim(coalesce(p_hp, '')), '') is not null then return jsonb_build_object('ok', true); end if;
  if v_dev is null or v_dev !~ '^[a-z0-9-]{8,64}$' then return jsonb_build_object('error', 'bad_device'); end if;
  if v_email is not null and (length(v_email) > 254 or v_email !~ '^[^@[:space:]]+@[^@[:space:]]+\.[^@[:space:]]+$') then return jsonb_build_object('error', 'bad_email'); end if;
  if v_phone is not null and (length(regexp_replace(v_phone, '[^0-9]', '', 'g')) not between 7 and 15 or v_phone !~ '^[0-9+()\-. ]{7,24}$') then return jsonb_build_object('error', 'bad_phone'); end if;
  if p_show_name and v_name is null then return jsonb_build_object('error', 'name_needed'); end if;
  v_key := public.kil_rsvp_contact_key(v_email, v_phone, v_dev);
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
    exception when unique_violation then null;
    end;
    return jsonb_build_object('ok', true);
  end if;
  update public.event_registrations r
     set buyer_email = coalesce(v_email, r.buyer_email),
         buyer_name = coalesce(v_name, r.buyer_name),
         answers = jsonb_strip_nulls(r.answers || jsonb_build_object('source', case when v_src = 'one_tap' then r.answers ->> 'source' else v_src end,
                                                                     'phone', coalesce(v_phone, r.answers ->> 'phone'),
                                                                     'show_name', case when v_name is null then r.answers ->> 'show_name' when p_show_name then 'true' else 'false' end))
   where r.id = v_row;
  begin
    update public.event_registrations r set contact_key = public.kil_rsvp_contact_key(r.buyer_email, r.answers ->> 'phone', r.answers ->> 'device') where r.id = v_row;
  exception when unique_violation then null;
  end;
  return jsonb_build_object('ok', true);
end;
$$;
revoke all on function public.kil_rsvp(text, text, text, text, text, boolean, text, text) from public;
grant execute on function public.kil_rsvp(text, text, text, text, text, boolean, text, text) to anon, authenticated;

do $g$
begin
  if (select md5(prosrc) from pg_proc where oid = 'public.kil_rsvp(text,text,text,text,text,boolean,text,text)'::regprocedure) is distinct from 'c0c1cd445aa634e19864ac5c29cf5afe' then
    raise exception 'rollback did not restore the c0c1cd445aa634e19864ac5c29cf5afe body';
  end if;
end $g$;
commit;
