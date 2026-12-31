-- DRAFT, NOT APPLIED. KEEPITIL 2.0 T7: a post-event recap (organizer photos + playlist link).
-- A waiting photo sits in the PRIVATE event-media bucket under recap/<uid>/<event slug>/.
-- Only a signed-in (not anonymous) owner of that event can upload there, .jpg names only; recording it also needs a real image/jpeg of at most 5 MB. Approving copies it to the public chat-images bucket and publishes the public.event_media row,
-- so the event Gallery shows it. Two new tables (no API-role access), eight functions, three storage.objects policies for the recap/ prefix; no existing object changes.
-- Needs public.kil_reg_open_event. Rollback: 20261231170000_event_recap.rollback.sql.
begin;
do $g$ begin
  if not exists (select 1 from storage.buckets where id = 'event-media' and not public) then raise exception 'event-media must exist and be private'; end if;
end $g$;
create policy "kil recap pending read own or admin" on storage.objects for select to authenticated
  using (bucket_id = 'event-media' and (storage.foldername(name))[1] = 'recap' and ((storage.foldername(name))[2] = auth.uid()::text or public.is_admin()));
create policy "kil recap pending delete own or admin" on storage.objects for delete to authenticated
  using (bucket_id = 'event-media' and (storage.foldername(name))[1] = 'recap' and ((storage.foldername(name))[2] = auth.uid()::text or public.is_admin()));
create table if not exists public.event_recaps (
  event_id bigint primary key references public.events (id) on delete cascade,
  playlist_url text not null check (playlist_url ~ '^https://[^[:space:]<>"]+$' and length(playlist_url) <= 400)
);
create table if not exists public.event_recap_photos (
  media_id bigint primary key references public.event_media (id) on delete cascade,
  event_id bigint not null references public.events (id) on delete cascade
);
alter table public.event_recaps enable row level security;
alter table public.event_recap_photos enable row level security;
revoke all on public.event_recaps, public.event_recap_photos from anon, authenticated;

-- a public event that has started, else null
create or replace function public.kil_recap_event(p_slug text)
returns bigint language sql stable security definer set search_path = '' as $$
  select e.id from public.events e
   where e.id = public.kil_reg_open_event(p_slug) and coalesce(e.password_protected, false) = false and e.event_password_hash is null and e.starts_at <= now()
$$;
revoke all on function public.kil_recap_event(text) from public, anon, authenticated;

-- the storage policy asks this: may the caller put recap files under this event?
create or replace function public.kil_recap_can_upload(p_slug text)
returns boolean language sql stable security definer set search_path = '' as $$
  select auth.uid() is not null and coalesce(public.kil_row_owned(public.kil_recap_event(p_slug)), false)
$$;
revoke all on function public.kil_recap_can_upload(text) from public, anon, authenticated;
grant execute on function public.kil_recap_can_upload(text) to authenticated;
create policy "kil recap pending upload own event" on storage.objects for insert to authenticated
  with check (bucket_id = 'event-media'
    and (auth.jwt() ->> 'is_anonymous')::boolean is not true
    and array_length(storage.foldername(name), 1) = 3
    and (storage.foldername(name))[1] = 'recap' and (storage.foldername(name))[2] = auth.uid()::text
    and name ~ '/[a-z0-9][a-z0-9._-]{0,120}\.jpg$'
    and public.kil_recap_can_upload((storage.foldername(name))[3]));

-- everyone gets the playlist and the organizer's profile to follow; only the organizer and admins get the photo list (published ones show in the Gallery)
create or replace function public.kil_recap_get(p_slug text)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare v_id bigint := public.kil_recap_event(p_slug); v_own boolean; v_adm boolean;
begin
  if v_id is null then return jsonb_build_object('ok', false); end if;
  v_own := auth.uid() is not null and public.kil_row_owned(v_id);
  v_adm := auth.uid() is not null and coalesce(public.is_admin(), false);
  return jsonb_build_object('ok', true, 'can_edit', v_own, 'can_review', v_adm,
    'playlist_url', (select r.playlist_url from public.event_recaps r where r.event_id = v_id),
    'follow', (select o.profile_slug from public.events e join public.profile_owners o on o.owner_id = e.submitted_by where e.id = v_id order by o.profile_slug limit 1),
    'photos', case when v_own or v_adm then coalesce((select jsonb_agg(jsonb_build_object('id', m.id, 'url', m.media_url, 'status', m.status) order by m.id)
                     from public.event_recap_photos p join public.event_media m on m.id = p.media_id where p.event_id = v_id), '[]'::jsonb) else '[]'::jsonb end);
end;
$$;

create or replace function public.kil_recap_save(p_slug text, p_playlist text)
returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare v_id bigint := public.kil_recap_event(p_slug); v_url text := nullif(btrim(coalesce(p_playlist, '')), '');
begin
  if v_id is null or auth.uid() is null or not public.kil_row_owned(v_id) then return jsonb_build_object('error', 'forbidden'); end if;
  if v_url is null then delete from public.event_recaps r where r.event_id = v_id;
  elsif v_url !~ '^https://[^[:space:]<>"]+$' or length(v_url) > 400 then return jsonb_build_object('error', 'bad_link');
  else insert into public.event_recaps (event_id, playlist_url) values (v_id, v_url) on conflict (event_id) do update set playlist_url = excluded.playlist_url;
  end if;
  return jsonb_build_object('ok', true);
end;
$$;

-- the file must already sit in the caller's own private recap folder; it waits for review
create or replace function public.kil_recap_add(p_slug text, p_path text)
returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare v_id bigint := public.kil_recap_event(p_slug); v_media bigint;
begin
  if v_id is null or auth.uid() is null or not public.kil_row_owned(v_id) then return jsonb_build_object('error', 'forbidden'); end if;
  if p_path is null or p_path !~ ('^recap/' || auth.uid()::text || '/' || p_slug || '/[a-z0-9][a-z0-9._-]{0,120}\.jpg$') then return jsonb_build_object('error', 'bad_file'); end if;
  if not exists (select 1 from storage.objects o where o.bucket_id = 'event-media' and o.name = p_path
                   and o.metadata ->> 'mimetype' = 'image/jpeg' and (o.metadata ->> 'size')::bigint between 1 and 5242880) then
    return jsonb_build_object('error', 'bad_file'); end if;
  if exists (select 1 from public.event_media m where m.media_url = p_path) then return jsonb_build_object('error', 'bad_file'); end if;
  perform 1 from public.events e where e.id = v_id for update;
  if (select count(*) from public.event_recap_photos p where p.event_id = v_id) >= 10 then return jsonb_build_object('error', 'too_many'); end if;
  insert into public.event_media (event_slug, kind, media_url, author_handle, status) values (p_slug, 'image', p_path, public.my_handle(), 'pending_upload') returning id into v_media;
  insert into public.event_recap_photos (media_id, event_id) values (v_media, v_id);
  return jsonb_build_object('ok', true, 'id', v_media);
end;
$$;

-- admin only: p_url is the public copy the admin just made in their own chat-images folder
create or replace function public.kil_recap_approve(p_id bigint, p_url text)
returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare v_path text;
begin
  if auth.uid() is null or not coalesce(public.is_admin(), false) then return jsonb_build_object('error', 'forbidden'); end if;
  if p_url is null or p_url !~ ('^https://ovmqtzjfpzrbzrlkxwgw\.supabase\.co/storage/v1/object/public/chat-images/' || auth.uid()::text || '/event-recaps/[a-z0-9][a-z0-9._-]{0,120}$') then
    return jsonb_build_object('error', 'bad_file'); end if;
  select m.media_url into v_path from public.event_media m join public.event_recap_photos p on p.media_id = m.id where m.id = p_id and m.status = 'pending_upload' for update of m;
  if not found then return jsonb_build_object('error', 'not_waiting'); end if;
  update public.event_media m set media_url = p_url, status = 'published' where m.id = p_id;
  return jsonb_build_object('ok', true, 'path', v_path);
end;
$$;

-- answers the private path of a waiting photo so the page can delete the file too
create or replace function public.kil_recap_remove(p_id bigint)
returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare v_event bigint; v_path text;
begin
  select p.event_id into v_event from public.event_recap_photos p where p.media_id = p_id;
  if v_event is null or auth.uid() is null or not (public.kil_row_owned(v_event) or coalesce(public.is_admin(), false)) then return jsonb_build_object('error', 'forbidden'); end if;
  delete from public.event_media m where m.id = p_id returning case when m.status = 'pending_upload' then m.media_url end into v_path;
  return jsonb_build_object('ok', true, 'path', v_path);
end;
$$;

-- admin review list: every waiting recap photo, oldest first
create or replace function public.kil_recap_queue()
returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  if auth.uid() is null or not coalesce(public.is_admin(), false) then return jsonb_build_object('error', 'forbidden'); end if;
  return jsonb_build_object('ok', true, 'rows', coalesce((select jsonb_agg(x.r order by x.id) from (
    select m.id, jsonb_build_object('id', m.id, 'url', m.media_url, 'status', m.status, 'slug', e.slug, 'title', e.title, 'added_at', m.created_at) as r
      from public.event_recap_photos p join public.event_media m on m.id = p.media_id join public.events e on e.id = p.event_id
     where m.status = 'pending_upload' order by m.id limit 200) x), '[]'::jsonb));
end;
$$;

revoke all on function public.kil_recap_get(text), public.kil_recap_save(text, text), public.kil_recap_add(text, text), public.kil_recap_approve(bigint, text), public.kil_recap_remove(bigint), public.kil_recap_queue() from public, anon, authenticated;
grant execute on function public.kil_recap_get(text) to anon, authenticated;
grant execute on function public.kil_recap_save(text, text), public.kil_recap_add(text, text), public.kil_recap_approve(bigint, text), public.kil_recap_remove(bigint), public.kil_recap_queue() to authenticated;
commit;
