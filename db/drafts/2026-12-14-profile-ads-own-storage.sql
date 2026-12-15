-- DRAFT 2026-12-14 (KEEPITIL web, NEXUSMAC), follow-up to 2026-12-14-prime-ads-analytics.sql (applied as kil_prime_ads_analytics). Muse's note: ad images must live on OUR storage, not on any https host.
-- Swaps the check on public.profile_ads.image_url from "any https URL" to "https URL under this project's public chat-images bucket (the bucket profile uploads already use, owner-only folders)". link_url (where the ad goes) stays any https URL.
-- PRECHECK before applying: select id, image_url from public.profile_ads where image_url not like 'https://ovmqtzjfpzrbzrlkxwgw.supabase.co/storage/v1/object/public/chat-images/%';  (must return 0 rows, or those ads are re-uploaded first)
begin;
do $$
declare c record;
begin
  for c in select conname from pg_constraint
            where conrelid = 'public.profile_ads'::regclass and contype = 'c'
              and pg_get_constraintdef(oid) like '%image_url%' and pg_get_constraintdef(oid) not like '%link_url%'
  loop
    execute format('alter table public.profile_ads drop constraint %I', c.conname);
  end loop;
end $$;
alter table public.profile_ads add constraint profile_ads_image_url_ours check (
  image_url like 'https://ovmqtzjfpzrbzrlkxwgw.supabase.co/storage/v1/object/public/chat-images/%'
  and image_url ~* '^https://[^\s<>"'']+$' and length(image_url) <= 600 and position('..' in image_url) = 0);
commit;
