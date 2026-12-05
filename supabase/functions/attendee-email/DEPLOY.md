# attendee-email: DRAFT, NOT DEPLOYED (G15)

An organizer emails the attendees of their own event from /dashboard → Attendees → Email attendees.
The dashboard form stays hidden until step 1 is applied (it only shows once `kil_attendee_email_count` answers).

## Order (each step needs its gate)

1. **SQL: Muse PASS first.** Apply `supabase/migrations/20261205120000_attendee_email.sql` to keepitil-prod.
   - Before applying, record its sha256 and dump the current state of the five function names (none should exist).
   - Rollback is `20261205120000_attendee_email.rollback.sql`. Export `organizer_email_optouts` first if any rows exist: those are people who unsubscribed.
   - Proof: `KIL_PGLITE=$PWD/node_modules/@electric-sql/pglite node --test tests/attendee-email.pglite.test.mjs`.
2. **Secrets (Joe or KODE):**
   - `RESEND_API_KEY` (the one `profile-inquiry` already uses).
   - `ATTENDEE_EMAIL_FROM` = a sender on a Resend-verified domain, e.g. `KEEPITIL Events <events@keepitil.com>`.
   - `ATTENDEE_EMAIL_SECRET` = a fresh random string. It signs unsubscribe links. If it is ever changed, every link already sent stops working, so set it once.
3. **Deploy** with `verify_jwt = false`: the unsubscribe link has no session. The send path checks the caller's JWT itself through `kil_attendee_email_prepare`.
4. **Switch on:** set `ATTENDEE_EMAIL_ENABLED=1`. Until then a send answers 503 `not_enabled`. Unsubscribe links keep working either way.

## What it guarantees (tested)

- **Who gets it:**
  - Only that event's paid buyers and RSVPs, lower-cased and de-duplicated.
  - Never pending or refunded orders, followers, or other events.
  - One email per person, so nobody sees another attendee's address.
- **Who can send:**
  - The event's owner only. The RPC runs with the organizer's own JWT and is never called with the service role.
  - Anon cannot execute it.
- **Limits:**
  - 3 sends per event and 10 per organizer per 24 h.
  - At most 2,000 recipients per send.
  - Subject 3–120 characters on one line; a CR/LF header-injection attempt is refused.
  - Message 10–5,000 characters.
- **Opt-out:**
  - Every email has a visible "Stop emails from <organizer>" link.
  - Every email also carries RFC 8058 `List-Unsubscribe` and `List-Unsubscribe-Post` One-Click headers.
  - The link is HMAC-signed over the address and the organizer, so it cannot be edited to unsubscribe someone else.
  - An opt-out applies to that organizer only.
- **Reply-to:** the organizer's public booking email (`profile_meta.book_email`) when set. It is never their sign-in address.
- **Privacy:** the browser cannot read or write either table, including the send log and the opt-out list. Supabase's default grants are revoked explicitly.

## Check after switching on (read-only)

```sql
select status, recipients, sent, failed, created_at, finished_at from public.organizer_email_sends order by created_at desc limit 5;
select count(*) from public.organizer_email_optouts;
```
