# Venue / brand listing: edge functions (DRAFT, nothing deployed)

Merging this does not deploy anything. Order, all after `venue-listing-DRAFT.sql` is applied (Muse check first) and Joe OKs the Stripe objects:

**Live Stripe objects (created 12-13, KEEPITIL account, tax setting Auto, Joe OK'd).** Secret name to price id (price ids are public identifiers, not keys):

| Secret | Price id | Amount |
|---|---|---|
| `STRIPE_PRICE_VENUE_MONTHLY` | `price_1UmPhtGwnCpc8mdOJSV4r4dN` | $10 / month |
| `STRIPE_PRICE_VENUE_YEARLY` | `price_1UmPhtGwnCpc8mdORpSkskTh` | $100 / year |
| `STRIPE_PRICE_BRAND_MONTHLY` | `price_1UmPiiGwnCpc8mdOWBVJ6dRo` | $10 / month |
| `STRIPE_PRICE_BRAND_YEARLY` | `price_1UmPiiGwnCpc8mdOO6KGAKFt` | $100 / year |

**Tiers (Joe 12-13: "add tiers").** The four prices above are the **General** tier (checkout default, secret names unchanged). **Prime is NOT a flat price.** Joe's latest word (12-13): Prime pricing is "based on ranking by county and city", so Prime is a ranked placement per area with a price grid still to come. See plan section 13 (DRAFT, not applied). The flat `STRIPE_PRICE_*_PRIME_*` secrets below are placeholders only and stay UNSET; do not create or wire flat Prime prices. A Prime checkout returns 503 until the grid exists. The webhook must pass `priceMapFromEnv(Deno.env.toObject())` as the third argument of `listingRpc`, so the tier follows the subscription's current price (a Customer Portal switch Prime to General drops the ads and nothing else). Placeholder names: `STRIPE_PRICE_VENUE_PRIME_MONTHLY`, `STRIPE_PRICE_VENUE_PRIME_YEARLY`, `STRIPE_PRICE_BRAND_PRIME_MONTHLY`, `STRIPE_PRICE_BRAND_PRIME_YEARLY`.

| Secret | Live price id | Amount |
|---|---|---|
| `STRIPE_PRICE_VENUE_PRIME_MONTHLY` | `price_1UmTgUGwnCpc8mdOlndZfni4` | $25 / month |
| `STRIPE_PRICE_VENUE_PRIME_YEARLY` | `price_1UmTgwGwnCpc8mdOjFdAw7Nb` | $250 / year |
| `STRIPE_PRICE_BRAND_PRIME_MONTHLY` | `price_1UmThhGwnCpc8mdOGPdzzR5Z` | $25 / month |
| `STRIPE_PRICE_BRAND_PRIME_YEARLY` | `price_1UmTi3GwnCpc8mdOT8dnDe35` | $250 / year |

The webhook maps tier and interval by **price id**, never by product (`priceMapFromEnv`), so General and Prime prices sharing a product are told apart correctly. It must pass `priceMapFromEnv(Deno.env.toObject())` as the third argument of `listingRpc` so the tier follows the subscription's current price (a Customer Portal switch Prime to General drops the ads and nothing else). Upgrades/downgrades on an existing subscription go through the Customer Portal (enable "update subscription" with the General and Prime prices), not a second checkout.

Products: venue `prod_Vo1lfoyCaGJ1mr`, brand `prod_Vo1m9rF6fUZjev`. No amounts live in code. Still to do in Stripe: the Customer Portal and the webhook event subscription (step 4). To undo: archive both products; no subscriptions exist yet.

1. **Stripe (products and prices are done, see above; portal still open)**: one product per listing type (or one shared), each with two recurring USD prices set to Joe's numbers ($10 / month, $100 / year). Enable the Customer Portal (update card, cancel, switch plan).
2. **Secrets**: `STRIPE_PRICE_VENUE_MONTHLY`, `STRIPE_PRICE_VENUE_YEARLY`, `STRIPE_PRICE_BRAND_MONTHLY`, `STRIPE_PRICE_BRAND_YEARLY` (existing `STRIPE_SECRET_KEY`, `STRIPE_WEBHOOK_SECRET`), `OUTBOX_DRAIN_SECRET`, `RESEND_API_KEY`, `LISTING_MAIL_FROM` (optional), `SITE_URL` (optional).
3. **Deploy** `listing-checkout` and `verify-listing-site` (JWT verification ON; they read the user's own token). Deploy `listing-outbox-drain` with JWT verification OFF (it checks `x-drain-secret`) and call it every minute from a scheduler.
4. **Webhook**: add events `customer.subscription.created`, `customer.subscription.updated`, `customer.subscription.deleted` (checkout.session.completed is already on). In `stripe-webhook/index.ts`, before the ticket branch: `const l = listingRpc(event, sub); if (l) { await admin().rpc(l.fn, l.args); return 200 }` (for `checkout.session.completed` retrieve the Subscription first so status and period end are real). `listing-billing.mjs` only maps; it makes no calls.
5. **Flip** `LISTING_CONTROLS` to true in `assets/js/pages/venue-main.js` only after steps 1-4 pass a full test-mode walk (claim, pay, edit, lapse, re-pay).

Phone codes (SMS) stay off in the page until a sender is chosen; the DB function and outbox already carry the `sms` channel.
