-- DRAFT, NOT APPLIED. KEEPITIL 2.0 T4: vibe tags on events for Discover. Rollback: 20261231130000_event_vibes.rollback.sql.
begin;
alter table public.events add column if not exists vibe_tags text[]
  check (vibe_tags is null or (vibe_tags <@ array['chill','high-energy','underground','outdoor','late-night','all-ages','18-plus','21-plus']::text[] and cardinality(vibe_tags) <= 4));
grant select (vibe_tags) on public.events to anon, authenticated;

-- seeded by an admin (or the event's own host); empty list clears
create or replace function public.kil_set_event_vibes(p_slug text, p_tags text[])
returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare v_id bigint; v_tags text[];
begin
  if auth.uid() is null then return jsonb_build_object('error', 'not_authenticated'); end if;
  v_id := public.kil_event_id_for_slug(p_slug);
  if v_id is null or not (coalesce(public.is_admin(), false) or coalesce(public.kil_row_owned(v_id), false)) then return jsonb_build_object('error', 'forbidden'); end if;
  select nullif(coalesce(array_agg(distinct t order by t), '{}'), '{}') into v_tags from unnest(p_tags) t;
  begin
    update public.events set vibe_tags = v_tags where id = v_id;
  exception when check_violation then return jsonb_build_object('error', 'bad_tags');
  end;
  return jsonb_build_object('ok', true);
end;
$$;
revoke all on function public.kil_set_event_vibes(text, text[]) from public, anon;
grant execute on function public.kil_set_event_vibes(text, text[]) to authenticated;
commit;
