-- PRECHECK for 20261205100000_draft_paid_tiers.sql (read-only, run right BEFORE applying). Expect exactly these two rows with match = true.
-- A false means prod changed since 2026-12-05: stop and rebase the migration on the new definitions.
select p.proname, md5(p.prosrc) = case p.proname when 'kil_publish_own_event' then 'cbd7d4d639977d4819463feeb28510c1' else 'e7252729a23a6863a21a4cfa912c95e4' end as match
from pg_proc p join pg_namespace n on n.oid = p.pronamespace
where n.nspname = 'public' and p.proname in ('kil_publish_own_event', 'kil_update_own_event') order by 1;
-- POSTCHECK (after applying): both md5 values change; grants are untouched by CREATE OR REPLACE (authenticated keeps EXECUTE).
