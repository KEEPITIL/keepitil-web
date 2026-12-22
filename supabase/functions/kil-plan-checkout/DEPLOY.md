# kil-plan-checkout

Deploy with `verify_jwt` true, after db/drafts/2026-12-14-plan-orders.sql is applied. Secrets already set: STRIPE_SECRET_KEY, SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY.
Copy `items.mjs` next to `index.ts` (it is the server-side allowlist). Also redeploy `stripe-webhook` (it now marks plan_orders paid).
Then flip the front end on with `window.KIL_FLAGS.payments = true` in assets/js/kil-payments.js (default false).
