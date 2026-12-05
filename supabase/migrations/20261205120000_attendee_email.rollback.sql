-- Rollback for 20261205120000_attendee_email.sql (DRAFT). Everything it added is new, so the rollback removes it.
-- WARNING: dropping organizer_email_optouts forgets who unsubscribed. Export it first if any sends went out:
--   copy (select * from public.organizer_email_optouts) to stdout with csv header;
drop function if exists public.kil_email_optout(text, text);
drop function if exists public.kil_attendee_email_finish(uuid, int, int);
drop function if exists public.kil_attendee_email_prepare(text, text, text);
drop function if exists public.kil_attendee_email_count(text);
drop function if exists public.kil_attendee_email_list(bigint, text);
drop table if exists public.organizer_email_optouts;
drop table if exists public.organizer_email_sends;
