# Send Email Hook: per-app From for auth emails (DRAFT, NOT deployed, hook NOT enabled)

Why: the project has ONE SMTP sender ("KEEPITIL <noreply@keepitil.com>"). The per-app branded bodies and subjects are already applied on keepitil-prod (Go templates, brand chosen by the prefix of `redirect_to`). A Supabase Auth **Send Email Hook** lets the same emails go out with a per-app From. This function is that hook.

Merging this PR changes nothing in production: nothing is deployed, no secret is set, the hook stays off, SMTP keeps sending.

## What it does
`supabase/functions/auth-send-email/`
- `hook.mjs`: verifies the Standard Webhooks signature (`webhook-id`, `webhook-timestamp` within 5 min, `webhook-signature` v1 HMAC-SHA256 with `SEND_EMAIL_HOOK_SECRET`), reads `user` + `email_data`, builds the link, renders, sends. Any failure is a 4xx/5xx JSON `{"error":{"http_code":N,"message":"code"}}`, so Supabase surfaces it. Logs only a fixed code (`auth-send-email bad_signature`), never an address, token, link or secret.
- `brand.mjs`: the ONE source of truth for the branded HTML, text and subjects (ported from `gen.py`). `tests/auth-send-email.test.mjs` compares it with the Go-rendered HTML for 4 brands x 5 types (`tests/fixtures/auth-email-go/`), so the Go templates and this file cannot drift unnoticed. Always sends both `html` and `text`.
- Brand = prefix of `email_data.redirect_to`, same rules as the Go preamble: `https://findmyweedapp.com` or `https://keepitil.com/app/findmyweed` (the drop-in still served there; same rule as the live dashboard templates since 11-29) -> Find My Weed; `https://keepitil.com/join` or `.../app/tuitea` -> TUITEA; `.../games/kwars` -> KWARS; anything else -> KEEPITIL. (Like the Go templates the prefixes have no trailing slash, so `.../app/tuiteax` also counts as TUITEA. Harmless, kept identical on purpose.)

### The link
`{AUTH BASE}/auth/v1/verify?token={token_hash}&type={email_action_type}&redirect_to={redirect_to}` (token and redirect URL-encoded). **The base is the auth server (`SUPABASE_URL`, `https://<ref>.supabase.co`), not `email_data.site_url`.** `site_url` is the app's Site URL (keepitil.com) and has no `/auth/v1/verify`. Override with `AUTH_BASE_URL` only if the project uses a custom auth domain.
- TUITEA recovery goes to `https://keepitil.com/app/tuitea/password/?token_hash={token_hash}&type=recovery` (as in the Go template). Every other brand/type uses the verify link.
- `email_change` with Secure Email Change on sends TWO emails: the CURRENT address gets `token_hash_new`, the NEW address gets `token_hash` (Supabase's field names are historical; see the [hook docs](https://supabase.com/docs/guides/auth/auth-hooks/send-email-hook)). With it off, only the new address gets one.
- `reauthentication` (not in the Go templates today) sends the 6-digit code, branded, no link.

### Who sends, from where
Joe chose **Cloudflare Email Sending** for findmyweedapp.com (Workers Paid, $5/mo).
| Brand | From | Provider |
|---|---|---|
| KEEPITIL, TUITEA, KWARS | `<Brand> <noreply@keepitil.com>` | Resend REST (`RESEND_API_KEY`) |
| Find My Weed | `Find My Weed <noreply@findmyweedapp.com>`, `reply_to` `info@findmyweedapp.com` (Email Routing live) (override `FMW_FROM_ADDRESS`, `FMW_REPLY_TO`) | **Cloudflare Email Sending REST only**, used whenever `CF_ACCOUNT_ID` + `CF_EMAIL_TOKEN` are set |
| Find My Weed, CF secrets missing OR its send fails / is rate limited | `Find My Weed <noreply@keepitil.com>` via Resend | fallback, so a FMW email is never lost |

Cloudflare request: `POST https://api.cloudflare.com/client/v4/accounts/{CF_ACCOUNT_ID}/email/sending/send`, `Authorization: Bearer {CF_EMAIL_TOKEN}` (token permission: Email Sending: Edit), body `{ from: {address, name}, to, subject, html, text, reply_to }`.
Outcomes: `delivered` / `queued` = sent. A `permanent_bounces` entry (or a recipient dropped by the suppression list with nothing delivered) is **non-retryable**: the hook returns 422 `permanent_bounce` and does NOT resend through the fallback. HTTP 429 is a **rate limit**: the KEEPITIL Resend sender takes the email; with no fallback the hook returns 429 `rate_limited`. Any other failure falls back, else 502.

**DMARC `p=reject` is on the findmyweedapp.com root and only Cloudflare Email Sending is authorised for it.** So nothing may ever send From @findmyweedapp.com via Resend: there is no Resend option for FMW (`FMW_MAIL_PROVIDER` and `FMW_RESEND_API_KEY` no longer exist), the fallback is From `keepitil.com` (which has its own SPF/DKIM/DMARC), and the Resend adapter itself refuses any `@findmyweedapp.com` (or subdomain) From. Tests prove all three.

## Secret redaction (standing rule)
Any read of Supabase project config or auth settings (the Management API config/auth GET, or any other config endpoint) must redact `smtp_pass` and every key ending `_secret`, `_key` or `_token` (and any OAuth client secret) **before anything is printed or written to disk**. Compare only the keys you need, in memory; never save a full config/auth response, never paste one into chat, a note or a PR. Template-only patches and rollbacks contain only the `mailer_*` template and subject keys. (One line of history: on 2026-11-29 four scratch config dumps held the SMTP password in plaintext; they were deleted and rotating the key was recommended.)

## Secrets Joe sets (names only; values never go in this repo or in chat)
Supabase Dashboard > Edge Functions > Secrets (project keepitil-prod):
- `SEND_EMAIL_HOOK_SECRET`: the `v1,whsec_...` value Supabase shows when the hook is created.
- `RESEND_API_KEY`: the key the SMTP sender already uses.
- Find My Weed (Cloudflare): `CF_ACCOUNT_ID` and `CF_EMAIL_TOKEN` (an API token with Email Sending: Edit). Without them FMW mail goes from keepitil.com (fallback).
- Optional: `FMW_FROM_ADDRESS`, `FMW_REPLY_TO`, `AUTH_BASE_URL`.
`SUPABASE_URL` is injected by Supabase.

## Go live (later, Joe's go; each step reversible)
1. Set the secrets above (hook secret comes from step 3: create the hook first, copy the secret, then set it, then enable).
2. `supabase functions deploy auth-send-email --no-verify-jwt --project-ref <keepitil-prod ref>`.
3. Dashboard > Authentication > Hooks > Send Email > **HTTPS/Edge Function** > pick `auth-send-email`, generate the secret, **leave it disabled**, save.
4. Dry run: send a magic link to a test address with the hook still off (SMTP path works), then enable the hook and repeat with a Find My Weed redirect and a TUITEA recovery. Check each From, subject and button link, and that the link signs in.
5. Keep SMTP settings as they are. They are the fallback path whenever the hook is off.

## Disable / rollback (instant)
Dashboard > Authentication > Hooks > Send Email > turn the hook **off**. Auth goes straight back to the SMTP sender and the Go templates already applied. No deploy needed. A bad deploy of the function alone does nothing while the hook is off.

## findmyweedapp.com DNS (done by Grok / KODE on Cloudflare)
findmyweedapp.com is onboarded on Cloudflare Email Sending (root domain, enabled, DNS configured, 1,000/day) and DMARC is `p=reject` on the root. Nothing to add for this PR. Before enabling the hook, send one test from the hook and confirm SPF, DKIM and DMARC all show `pass` in the received message headers. Because of `p=reject`, any FMW mail that is not sent through Cloudflare from this domain would be rejected, which is why Resend is never used for it.

## Tests
`node --test tests/auth-send-email.test.mjs` (no network, no secrets): signature reject (wrong secret, tamper, stale, missing, wrong version), each brand x type routing and link, From selection, Cloudflare default, bounce / suppressed / 429 handling, fallback (not configured and failed at send time), two-email `email_change`, and a log capture proving no address, token, link or secret is logged. It is wired into `.github/workflows/node-tests.yml`, so CI runs it.
