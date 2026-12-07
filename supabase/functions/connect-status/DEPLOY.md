# connect-status

**NOT deployed by merging.** Merging this folder changes nothing in production. Deploying it needs the gatekeepers' PASS first.

## What it does

1. Resolves the caller from their own Supabase access token. Signed out or anonymous: 401.
2. Reads the caller's own `app_users` row (`handle, stripe_account_id, payouts_enabled`). No stored account: `{state:"not_connected"}`, no Stripe call, no write.
3. Asks Stripe for that account (`GET /v1/accounts/<id>`) with the platform key.
4. Stores `payouts_enabled = charges_enabled && payouts_enabled && details_submitted` on that one row, only when the stored value differs, and answers `connected` or `needs_action`.
5. With `{"action":"dashboard"}` and a ready account it also returns a one-time Stripe Express dashboard link.

A Stripe 401, 429, 5xx, network error or unreadable body answers `502 {"error":"stripe_unavailable"}` and writes nothing. A stored account that Stripe says is not this platform's (403 or 404 with `account_invalid` or `resource_missing`) answers `{state:"not_connected", stale:true}`, sets the flag to false if it was true, and keeps the stored id. If the platform key is ever swapped for another Stripe account's key, every stored account reads as stale and each caller's flag goes to false. That is correct (checkout could not pay those accounts with that key) and it heals by itself: the ids are kept, so the next call with the right key sets the flag back.

## Before it is deployed

The site already calls it once this change is merged: `/create-event` (when the stored flag is false, or on the way back from Stripe) and `/dashboard`. Until the function exists the call answers 404, the pages read that as "no answer" and show the stored flag as before. No data changes.

## Expected first effect after deploy

Any account whose stored `stripe_account_id` was created in Stripe TEST mode does not exist for the live key. On that organizer's next visit to `/dashboard` (or `/create-event` after coming back from Stripe) the function answers `stale` and sets that one row's `payouts_enabled` to false. The id stays. That organizer then sees "Set up payouts" and needs the next `connect-onboard` to get a live account (the deployed v52 would reuse the dead id).

## Required secrets (names only)

- `STRIPE_SECRET_KEY` (platform secret key, Connect enabled, for the same Stripe account and mode that `create-checkout` charges with)
- `SUPABASE_URL` (injected by Supabase)
- `SUPABASE_ANON_KEY` (injected by Supabase)
- `SUPABASE_SERVICE_ROLE_KEY` (injected by Supabase)

Before deploying, confirm `STRIPE_SECRET_KEY` is set under exactly that name in the project's function secrets (names only, never print the value).

## Deploy

```
supabase functions deploy connect-status --project-ref ovmqtzjfpzrbzrlkxwgw
```

Keep JWT verification ON (the default). Do not pass `--no-verify-jwt`.

## Verify (read-only)

Run these after the deploy. None of them changes data.

1. Preflight: `curl -i -X OPTIONS https://ovmqtzjfpzrbzrlkxwgw.supabase.co/functions/v1/connect-status -H 'Origin: https://keepitil.com' -H 'Access-Control-Request-Method: POST' -H 'Access-Control-Request-Headers: authorization, content-type, apikey, x-client-info'` answers 204 with `access-control-allow-origin: https://keepitil.com`.
2. No session: the same URL with `-X POST` and no `Authorization` header answers 401.
3. Signed in on keepitil.com as an account with NO Stripe account, open `/create-event`. The network panel shows one `connect-status` call answering `{"state":"not_connected"}`. Nothing is written for such an account.
4. Function logs for those calls show no error, and no response body contains a key or an `acct_` id.

A call from an account that HAS a stored Stripe account may write that account's own `payouts_enabled` (to what Stripe reports). That is the function doing its job, so it is not part of the read-only checks. Do it once with a test organizer, after the checks above pass.

## Rollback

Delete the function:

```
supabase functions delete connect-status --project-ref ovmqtzjfpzrbzrlkxwgw
```

The pages treat a missing function (404) as "no answer" and fall back to the stored `payouts_enabled` flag, exactly as before this function existed. No page change is needed to roll back. Flags the function already wrote stay as written; each one matches what Stripe reported at the time.

## Related, not part of this deploy

- `connect-onboard` (this repo holds the NEXT version, also not deployed by merging). Its return URL moves to `/create-event?payouts=done`, where the page calls `connect-status`.
- `connect-webhook` (`account.updated`) is still held. `connect-status` does not need it: the pages pull the state when the organizer comes back from Stripe.

## G14 (2026-12-05): read-only payouts summary. REDEPLOY NEEDED (Joe / Muse PASS: it touches the live Stripe key)

- A body of `{ "action": "summary" }` adds `summary = { available, pending, payouts[<=5] }` to the answer.
- It makes two GETs: `/v1/balance` and `/v1/payouts?limit=5`. Both send `Stripe-Account` set to the caller's own stored `stripe_account_id`, never anything from the request.
- Nothing is created, changed or moved. No secret or schema change.
- The answer carries only amounts, currencies, payout status and arrival date. No payout ids, bank details, descriptors or Stripe error text.
- If either GET fails, the summary is left out and the state answer is unchanged.
- **Backward compatible:**
  - The deployed v2 ignores the unknown action. The dashboard then shows no Payouts panel, which is the state of the site today.
  - Deploying this file is the only step that switches the panel on.
- Tests: `assets/js/connect-status.test.mjs` (19, including the response leak scan over the new answers).
