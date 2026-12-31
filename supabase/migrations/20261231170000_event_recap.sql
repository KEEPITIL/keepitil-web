-- DRAFT, NOT APPLIED. KEEPITIL 2.0 T7: a post-event recap (organizer photos + playlist link).
-- A waiting photo sits in the PRIVATE event-media bucket under recap/<uid>/<event slug>/.
-- Only a signed-in (not anonymous) owner of that event can upload there, .jpg names only; recording it also needs a real image/jpeg of at most 5 MB. Approving copies it to the public chat-images bucket and publishes the public.event_media row,
-- so the event Gallery shows it. Only the recap-publish edge function publishes: an admin claims the photo, the function checks the file's real bytes,
-- kil_recap_publish (service role only) names the public copy, the function uploads the checked bytes there, kil_recap_published shows it.
-- A registered copy that no published row points to (failed publish, removed photo) may be deleted and stays in the review list until it is.
-- A private file that a row still points to cannot be deleted. Three new tables (no API-role access), twelve functions, five storage.objects policies (recap/ and event-recaps/ only); no existing object changes.
-- Needs public.kil_reg_open_event. Rollback: 20261231170000_event_recap.rollback.sql.
begin;
do $g$ begin
  if not exists (select 1 from storage.buckets where id = 'event-media' and not public) then raise exception 'event-media must exist and be private'; end if;
end $g$;
create policy "kil recap pending read own or admin" on storage.objects for select to authenticated
  using (bucket_id = 'event-media' and (storage.foldername(name))[1] = 'recap' and ((storage.foldername(name))[2] = auth.uid()::text or public.is_admin()));
create table if not exists public.event_recaps (
  event_id bigint primary key references public.events (id) on delete cascade,
  playlist_url text not null check (playlist_url ~ '^https://[^[:space:]<>"]+$' and length(playlist_url) <= 400)
);
create table if not exists public.event_recap_photos (
  media_id bigint primary key references public.event_media (id) on delete cascade,
  event_id bigint not null references public.events (id) on delete cascade,
  claim_by uuid, claim_path text, claim_at timestamptz, approved_at timestamptz
);
-- every public copy ever made. No foreign key: the entry must outlive the photo, or a failed takedown would be forgotten
create table if not exists public.event_recap_copies (
  path text primary key,
  event_id bigint not null
);
alter table public.event_recaps enable row level security;
alter table public.event_recap_photos enable row level security;
alter table public.event_recap_copies enable row level security;
revoke all on public.event_recaps, public.event_recap_photos, public.event_recap_copies from anon, authenticated;

-- does a live row still point at this stored file? Live = published, or a recap photo. Anyone may insert a pending event_media row with any URL, so other pending rows do not count
create or replace function public.kil_recap_referenced(p_bucket text, p_name text)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.event_media m where m.media_url =
    case when p_bucket = 'chat-images' then 'https://ovmqtzjfpzrbzrlkxwgw.supabase.co/storage/v1/object/public/chat-images/' || p_name else p_name end
    and (m.status = 'published' or exists (select 1 from public.event_recap_photos p where p.media_id = m.id)))
$$;

-- may the caller delete this public recap copy (when nothing points at it)?
create or replace function public.kil_recap_owns_copy(p_name text)
returns boolean language sql stable security definer set search_path = '' as $$
  select auth.uid() is not null and (coalesce(public.is_admin(), false)
    or exists (select 1 from public.event_recap_copies c where c.path = p_name and public.kil_row_owned(c.event_id)))
$$;
revoke all on function public.kil_recap_referenced(text, text), public.kil_recap_owns_copy(text) from public, anon, authenticated;
grant execute on function public.kil_recap_referenced(text, text), public.kil_recap_owns_copy(text) to authenticated;
create policy "kil recap pending delete own or admin" on storage.objects for delete to authenticated
  using (bucket_id = 'event-media' and (storage.foldername(name))[1] = 'recap' and ((storage.foldername(name))[2] = auth.uid()::text or public.is_admin())
    and not public.kil_recap_referenced(bucket_id, name));
-- storage can only remove what the caller can also select
create policy "kil recap copy read for takedown" on storage.objects for select to authenticated
  using (bucket_id = 'chat-images' and (storage.foldername(name))[2] = 'event-recaps' and public.kil_recap_owns_copy(name));
create policy "kil recap copy delete unreferenced" on storage.objects for delete to authenticated
  using (bucket_id = 'chat-images' and (storage.foldername(name))[2] = 'event-recaps' and public.kil_recap_owns_copy(name)
    and not public.kil_recap_referenced(bucket_id, name));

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
  if exists (select 1 from public.event_media m join public.event_recap_photos p on p.media_id = m.id where m.media_url = p_path) then return jsonb_build_object('error', 'bad_file'); end if;
  perform 1 from public.events e where e.id = v_id for update;
  if (select count(*) from public.event_recap_photos p where p.event_id = v_id) >= 10 then return jsonb_build_object('error', 'too_many'); end if;
  insert into public.event_media (event_slug, kind, media_url, author_handle, status) values (p_slug, 'image', p_path, public.my_handle(), 'pending_upload') returning id into v_media;
  insert into public.event_recap_photos (media_id, event_id) values (v_media, v_id);
  return jsonb_build_object('ok', true, 'id', v_media);
end;
$$;

-- admin only, before anything is read or copied: take a waiting photo. Nothing public exists yet and no public path is named
create or replace function public.kil_recap_claim(p_id bigint)
returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare v_path text; v_by uuid; v_at timestamptz;
begin
  if auth.uid() is null or not coalesce(public.is_admin(), false) then return jsonb_build_object('error', 'forbidden'); end if;
  select m.media_url, p.claim_by, p.claim_at into v_path, v_by, v_at
    from public.event_media m join public.event_recap_photos p on p.media_id = m.id where m.id = p_id and m.status = 'pending_upload' for update;
  if not found then return jsonb_build_object('error', 'not_waiting'); end if;
  if v_by is distinct from auth.uid() and v_at > now() - interval '5 minutes' then return jsonb_build_object('error', 'claimed'); end if;
  update public.event_recap_photos p set claim_by = auth.uid(), claim_path = null, claim_at = now(), approved_at = null where p.media_id = p_id;
  return jsonb_build_object('ok', true, 'path', v_path);
end;
$$;

-- service role only, after the function has checked the file: the approval. Names the public copy and remembers it before it exists
create or replace function public.kil_recap_publish(p_id bigint, p_admin uuid)
returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare v_event bigint; v_by uuid; v_at timestamptz; v_copy text := p_admin::text || '/event-recaps/' || gen_random_uuid()::text || '.jpg';
begin
  select p.event_id, p.claim_by, p.claim_at into v_event, v_by, v_at
    from public.event_media m join public.event_recap_photos p on p.media_id = m.id where m.id = p_id and m.status = 'pending_upload' for update;
  if not found then return jsonb_build_object('error', 'not_waiting'); end if;
  if p_admin is null or v_by is distinct from p_admin or v_at is null or v_at <= now() - interval '5 minutes' then return jsonb_build_object('error', 'claimed'); end if;
  insert into public.event_recap_copies (path, event_id) values (v_copy, v_event);
  update public.event_recap_photos p set claim_path = v_copy, claim_at = now(), approved_at = now() where p.media_id = p_id;
  return jsonb_build_object('ok', true, 'copy', v_copy);
end;
$$;

-- service role only: show the photo, once its public copy is really there
create or replace function public.kil_recap_published(p_id bigint, p_admin uuid, p_copy text)
returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare v_by uuid; v_copy text; v_ok timestamptz;
begin
  select p.claim_by, p.claim_path, p.approved_at into v_by, v_copy, v_ok
    from public.event_media m join public.event_recap_photos p on p.media_id = m.id where m.id = p_id and m.status = 'pending_upload' for update;
  if not found then return jsonb_build_object('error', 'not_waiting'); end if;
  if v_by is distinct from p_admin or v_copy is distinct from p_copy or v_ok is null then return jsonb_build_object('error', 'claimed'); end if;
  if not exists (select 1 from storage.objects o where o.bucket_id = 'chat-images' and o.name = v_copy) then return jsonb_build_object('error', 'bad_file'); end if;
  update public.event_media m set status = 'published', media_url = 'https://ovmqtzjfpzrbzrlkxwgw.supabase.co/storage/v1/object/public/chat-images/' || v_copy where m.id = p_id;
  return jsonb_build_object('ok', true);
end;
$$;

-- service role only, after a failed upload or a lost answer: was it published after all? If not, forget the approval so the copy can be deleted
create or replace function public.kil_recap_abort(p_id bigint, p_copy text)
returns jsonb language plpgsql volatile security definer set search_path = '' as $$
begin
  perform 1 from public.event_media m where m.id = p_id for update;
  if public.kil_recap_referenced('chat-images', p_copy) then return jsonb_build_object('ok', true, 'published', true); end if;
  update public.event_recap_photos p set claim_path = null, claim_at = null, approved_at = null where p.media_id = p_id and p.claim_path = p_copy;
  return jsonb_build_object('ok', true, 'published', false);
end;
$$;

-- takes the photo out of the Gallery and answers which files to delete: the private one (waiting) or the public copy (approved)
create or replace function public.kil_recap_remove(p_id bigint)
returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare v_event bigint; v_url text; v_status text; v_copy text;
  v_base constant text := 'https://ovmqtzjfpzrbzrlkxwgw.supabase.co/storage/v1/object/public/chat-images/';
begin
  select p.event_id into v_event from public.event_recap_photos p where p.media_id = p_id;
  if v_event is null or auth.uid() is null or not (public.kil_row_owned(v_event) or coalesce(public.is_admin(), false)) then return jsonb_build_object('error', 'forbidden'); end if;
  delete from public.event_media m where m.id = p_id returning m.media_url, m.status into v_url, v_status;
  if left(v_url, length(v_base)) = v_base then
    v_copy := substr(v_url, length(v_base) + 1);
    insert into public.event_recap_copies (path, event_id) values (v_copy, v_event) on conflict (path) do nothing;
  end if;
  return jsonb_build_object('ok', true, 'path', case when v_status = 'pending_upload' then v_url end, 'public_path', v_copy);
end;
$$;

-- admin review list: every waiting recap photo, oldest first
create or replace function public.kil_recap_queue()
returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  if auth.uid() is null or not coalesce(public.is_admin(), false) then return jsonb_build_object('error', 'forbidden'); end if;
  return jsonb_build_object('ok', true,
   'stale', coalesce((select jsonb_agg(z.path) from (
    select c.path from public.event_recap_copies c join storage.objects o on o.bucket_id = 'chat-images' and o.name = c.path
     where not public.kil_recap_referenced('chat-images', c.path)
       and not exists (select 1 from public.event_recap_photos p join public.event_media m on m.id = p.media_id
                        where p.claim_path = c.path and m.status = 'pending_upload' and p.claim_at > now() - interval '5 minutes')
     order by c.path limit 100) z), '[]'::jsonb),
   'rows', coalesce((select jsonb_agg(x.r order by x.id) from (
    select m.id, jsonb_build_object('id', m.id, 'url', m.media_url, 'status', m.status, 'slug', e.slug, 'title', e.title, 'added_at', m.created_at) as r
      from public.event_recap_photos p join public.event_media m on m.id = p.media_id join public.events e on e.id = p.event_id
     where m.status = 'pending_upload' order by m.id limit 200) x), '[]'::jsonb));
end;
$$;

revoke all on function public.kil_recap_get(text), public.kil_recap_save(text, text), public.kil_recap_add(text, text), public.kil_recap_claim(bigint), public.kil_recap_publish(bigint, uuid), public.kil_recap_published(bigint, uuid, text), public.kil_recap_abort(bigint, text), public.kil_recap_remove(bigint), public.kil_recap_queue() from public, anon, authenticated;
grant execute on function public.kil_recap_get(text) to anon, authenticated;
grant execute on function public.kil_recap_save(text, text), public.kil_recap_add(text, text), public.kil_recap_claim(bigint), public.kil_recap_remove(bigint), public.kil_recap_queue() to authenticated;
grant execute on function public.kil_recap_publish(bigint, uuid), public.kil_recap_published(bigint, uuid, text), public.kil_recap_abort(bigint, text) to service_role;
commit;
