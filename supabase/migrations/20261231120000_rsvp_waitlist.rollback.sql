-- Rollback of 20261231120000_rsvp_waitlist. Drops the waitlist rows and every event's cap; RSVPs themselves stay. Dump event_waitlist first if anyone is on it.
begin;
drop trigger if exists zz_kil_rsvp_cap on public.event_registrations;
drop function if exists public.kil_rsvp_cap();
drop trigger if exists kil_rsvp_leave_waitlist on public.event_registrations;
drop function if exists public.kil_rsvp_leave_waitlist();
drop function if exists public.kil_set_rsvp_cap(text, int);
drop function if exists public.kil_get_rsvp_cap(text);
drop function if exists public.kil_rsvp_still_coming(text, text, boolean);
drop function if exists public.kil_waitlist_join(text, text, text, text, text, boolean, text);
drop function if exists public.kil_rsvp_state(text, text);
drop function if exists public.kil_rsvp_own_row(bigint, text);
drop table if exists public.event_waitlist;
alter table public.events drop column if exists rsvp_cap;
commit;
