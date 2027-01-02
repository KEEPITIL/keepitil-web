# Venue / brand listing: edge functions (DRAFT, nothing deployed)

Merging this does not deploy anything. Order, all after `venue-listing-DRAFT.sql` is applied (Muse check first) and Joe OKs the Stripe objects:

**Live Stripe objects (created 12-13, KEEPITIL account, tax setting Auto, Joe OK'd).** Secret name to price id (price ids are public identifiers, not keys):

| Secret | Price id | Amount |
|---|---|---|
| `STRIPE_PRICE_VENUE_MONTHLY` | `price_1UmPhtGwnCpc8mdOJSV4r4dN` | $10 / month |
| `STRIPE_PRICE_VENUE_YEARLY` | `price_1UmPhtGwnCpc8mdORpSkskTh` | $100 / year |
| `STRIPE_PRICE_BRAND_MONTHLY` | `price_1UmPiiGwnCpc8mdOWBVJ6dRo` | $10 / month |
| `STRIPE_PRICE_BRAND_YEARLY` | `price_1UmPiiGwnCpc8mdOO6KGAKFt` | $100 / year |

**Tiers (Joe 12-13/12-14).** The four prices above are the **General** tier ($10/mo, $100/yr; checkout default, secret names unchanged). **Prime is NOT a flat price and has NO Stripe price ids.** The flat `STRIPE_PRICE_*_PRIME_*` secrets are retired (do not create them; KODE archives the four flat Prime prices in Stripe). Prime is a ranked placement per county or city: 5 ranks each, monthly county #1 $250 / #2 $200 / #3 $150 / #4 $100 / #5 $50, city #1 $125 / #2 $100 / #3 $75 / #4 $50 / #5 $25, yearly = 10x, same grid for venues and brands, statewide NOT sold (random rotation of county/city holders). The grid lives in the DB table `listing_prime_prices` (admin-editable, audited; DRAFT SQL, not applied). `prime-checkout.mjs` builds a Stripe Checkout `price_data` line (product from `STRIPE_PRODUCT_VENUE` / `STRIPE_PRODUCT_BRAND`, unit amount from `listing_prime_amount()`, recurring month/year) with slot metadata (`prime_slot=1`, kind, slug, user_id, area_type, area_key, rank, plan). The webhook calls `primeSlotRpc(event, subscription)` -> `activate_listing_prime_slot`, which re-checks that the user is an active owner and that the charged amount equals the grid; billing never writes ownership. Rank changes: a new checkout or `admin_move_prime_slot`, never the portal price switch. New secrets: `STRIPE_PRODUCT_VENUE`, `STRIPE_PRODUCT_BRAND` (product ids, not prices). Areas: `listing_prime_areas` is an admin-maintained list keyed `st:county` / `st:city` (58 CA counties seeded; an admin adds cities via `admin_set_prime_area`, the venue's own city fills the city key); checkout refuses an area not on the list. Scheduler: `listing_prime_expire()` hourly (pg_cron block in the DRAFT if the extension exists, else any service-role scheduler POSTing `/rest/v1/rpc/listing_prime_expire`). `index.ts` does not route Prime yet (wiring is KODE's call at deploy).

Products: venue `prod_Vo1lfoyCaGJ1mr`, brand `prod_Vo1m9rF6fUZjev`. No amounts live in code. Still to do in Stripe: the Customer Portal and the webhook event subscription (step 4). To undo: archive both products; no subscriptions exist yet.

1. **Stripe (products and prices are done, see above; portal still open)**: one product per listing type (or one shared), each with two recurring USD prices set to Joe's numbers ($10 / month, $100 / year). Enable the Customer Portal (update card, cancel, switch plan).
2. **Secrets**: `STRIPE_PRICE_VENUE_MONTHLY`, `STRIPE_PRICE_VENUE_YEARLY`, `STRIPE_PRICE_BRAND_MONTHLY`, `STRIPE_PRICE_BRAND_YEARLY` (existing `STRIPE_SECRET_KEY`, `STRIPE_WEBHOOK_SECRET`), `OUTBOX_DRAIN_SECRET`, `RESEND_API_KEY`, `LISTING_MAIL_FROM` (optional), `SITE_URL` (optional).
3. **Deploy** `listing-checkout` and `verify-listing-site` (JWT verification ON; they read the user's own token). Deploy `listing-outbox-drain` with JWT verification OFF (it checks `x-drain-secret`) and call it every minute from a scheduler.
4. **Webhook**: add events `customer.subscription.created`, `customer.subscription.updated`, `customer.subscription.deleted` (checkout.session.completed is already on). In `stripe-webhook/index.ts`, before the ticket branch: `const l = listingRpc(event, sub); if (l) { await admin().rpc(l.fn, l.args); return 200 }` (for `checkout.session.completed` retrieve the Subscription first so status and period end are real). `listing-billing.mjs` only maps; it makes no calls.
5. **Flip** `LISTING_CONTROLS` to true in `assets/js/pages/venue-main.js` only after steps 1-4 pass a full test-mode walk (claim, pay, edit, lapse, re-pay).

Phone codes (SMS) stay off in the page until a sender is chosen; the DB function and outbox already carry the `sms` channel.
