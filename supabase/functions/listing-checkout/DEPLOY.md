# Venue / brand listing: edge functions (DRAFT, nothing deployed)

Merging this does not deploy anything. Order, all after `venue-listing-DRAFT.sql` is applied (Muse check first) and Joe OKs the Stripe objects:

1. **Stripe (test mode first)**: one product per listing type (or one shared), each with two recurring USD prices set to Joe's numbers ($10 / month, $100 / year). Enable the Customer Portal (update card, cancel, switch plan).
2. **Secrets**: `STRIPE_PRICE_VENUE_MONTHLY`, `STRIPE_PRICE_VENUE_YEARLY`, `STRIPE_PRICE_BRAND_MONTHLY`, `STRIPE_PRICE_BRAND_YEARLY` (existing `STRIPE_SECRET_KEY`, `STRIPE_WEBHOOK_SECRET`), `OUTBOX_DRAIN_SECRET`, `RESEND_API_KEY`, `LISTING_MAIL_FROM` (optional), `SITE_URL` (optional).
3. **Deploy** `listing-checkout` and `verify-listing-site` (JWT verification ON; they read the user's own token). Deploy `listing-outbox-drain` with JWT verification OFF (it checks `x-drain-secret`) and call it every minute from a scheduler.
4. **Webhook**: add events `customer.subscription.created`, `customer.subscription.updated`, `customer.subscription.deleted` (checkout.session.completed is already on). In `stripe-webhook/index.ts`, before the ticket branch: `const l = listingRpc(event, sub); if (l) { await admin().rpc(l.fn, l.args); return 200 }` (for `checkout.session.completed` retrieve the Subscription first so status and period end are real). `listing-billing.mjs` only maps; it makes no calls.
5. **Flip** `LISTING_CONTROLS` to true in `assets/js/pages/venue-main.js` only after steps 1-4 pass a full test-mode walk (claim, pay, edit, lapse, re-pay).

Phone codes (SMS) stay off in the page until a sender is chosen; the DB function and outbox already carry the `sms` channel.
