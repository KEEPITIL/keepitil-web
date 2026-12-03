# connect-webhook: deploy steps (JOE ONLY, not done by any session)

Status: code only. NOT deployed. keepitil-prod holds the LIVE Stripe key, so creating the endpoint and setting its signing secret is Joe-only. Merging the site does not deploy it.

What it does: keeps app_users.payouts_enabled in step with Stripe, so the dashboard payout status and checkout (create-checkout refuses organizers whose payouts_enabled is false) stay correct without anyone running mark_payouts_enabled by hand.

## Steps
1. Deploy the function (no JWT, Stripe does not send one):
   supabase functions deploy connect-webhook --no-verify-jwt --project-ref ovmqtzjfpzrbzrlkxwgw
2. In the Stripe Dashboard, LIVE mode, Developers > Webhooks > Add endpoint:
   - Endpoint URL: https://ovmqtzjfpzrbzrlkxwgw.supabase.co/functions/v1/connect-webhook
   - Listen to events on **Connected accounts** (this is a Connect endpoint, not an Account endpoint)
   - Events to subscribe: account.updated, account.application.deauthorized
3. Copy the endpoint signing secret (whsec_...) and set it as a Supabase secret:
   supabase secrets set STRIPE_CONNECT_WEBHOOK_SECRET=whsec_... --project-ref ovmqtzjfpzrbzrlkxwgw
   (SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY are injected by Supabase.)
4. In Stripe, send a test event to the endpoint: expect HTTP 200 with {"ok":true,...}. A 400 means the secret is wrong; 503 means STRIPE_CONNECT_WEBHOOK_SECRET is not set.
   Do NOT set or change STRIPE_WEBHOOK_SECRET: that is the platform endpoint secret stripe-webhook already uses. Secrets are project-wide.

## Rules it follows
- account.updated: payouts_enabled = charges_enabled AND payouts_enabled AND details_submitted.
- account.application.deauthorized: payouts_enabled = false.
- Any other event: 200, ignored. A failed database write answers 500 so Stripe retries.

## Roll back
Delete the endpoint in Stripe, or supabase functions delete connect-webhook --project-ref ovmqtzjfpzrbzrlkxwgw. Nothing else depends on it; mark_payouts_enabled still works by hand.

## Tests
node --test tests/connect-webhook.test.mjs (no network, no Stripe).
