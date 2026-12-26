# stripe-webhook v54: deploy notes

**Not deployed by merging the site.** Live is v53 (snapshot in `docs/money-build/stripe-webhook-v53/index.ts.txt`). This function moves no money itself, but it decides who holds a ticket after a payment, a refund or a dispute on the LIVE Stripe account, so it needs the gate PASS (and Joe's OK for live money paths) before anyone deploys it.

## What changes against v53
| Stripe event | v53 | v54 |
|---|---|---|
| `checkout.session.completed`, ticket order, `payment_status` = `unpaid` (bank debit and other delayed methods) | tickets issued before the money arrives | nothing issued; ledger `awaiting_payment` |
| `checkout.session.async_payment_succeeded` | ignored (so a delayed payment that succeeds never got tickets if v53 had not already issued them) | tickets issued |
| `checkout.session.async_payment_failed` | ignored | ledger `payment_failed` (no tickets were issued) |
| `charge.refunded`, full (`refunded: true`) | every row of the payment refunded | same |
| `charge.refunded`, partial | every row of the payment refunded | only rows named by a succeeded refund's `metadata.order_id` (set by organizer-refund) on the same payment; anything else is recorded `needs_review` and changes nothing |
| `charge.refund.updated` with status `failed` / `canceled` | every row of the payment refunded | the row that refund had refunded goes back to paid |
| `refund.created` / `refund.updated` / `refund.failed` | ignored | same per-row rules |
| `charge.dispute.*` | ignored | recorded on the payment's rows; `charge.dispute.closed` with `lost` releases the seats (and a VS entitlement) like a refund |
| plan payment (kil-plan-checkout) `charge.refunded` full / `charge.dispute.closed` lost | n/a | the plan_orders row is set `cancelled`; for General the tier ends (`free`, no period) only when no other paid General order of the profile remains, otherwise a refunded LATEST period is cut back to its start. Partial refund = ledger `needs_review`, nothing changes. A repeated or early event is a no-op (`plan_refund_duplicate`). A payment that is not a plan payment goes to the ticket / VS rows above, unchanged. A full refund / lost dispute of a General SUBSCRIPTION payment also cancels that order's own Stripe subscription (`subscriptions.cancel`, no proration, no final invoice, idempotency key `kilrefundcancel:<order id>`), only if it is the order's own subscription and not already canceled; partial refunds never cancel. If the cancel fails the ledger says `needs_review` (reason `subscription_cancel_failed`) and the event is still answered 200: cancel that subscription in the Dashboard by hand. Needs the restricted key to allow subscriptions write and charges / invoices read. The order is cancelled first and the tier / subscription steps are idempotent follow-ups, so a redelivered or replayed event finishes whatever a failure left undone. If Stripe cannot be read (invoice or charge retrieve fails) the answer is 500 so Stripe retries; it is never treated as "not a plan payment". |
| refund RPC error | logged, answered 200 (never retried) | answered 500 so Stripe retries (all RPCs idempotent) |
| error text in responses | raw error strings | short codes only; details stay in the function logs |
| every event | nothing kept | one row per event id in `stripe_webhook_events` (outcome, detail, delivery count; oversold tiers flagged) |
| seat holds (sessions from create-checkout v61 carry `metadata.hold_id`) | n/a | hold released after fulfilment, on `checkout.session.expired` and on `async_payment_failed`; a failed release is only logged (holds lapse after 35 min) |

Unchanged on purpose: signature verification (Stripe SDK, same secret), the wifi-remote `remove_ads` licence branch and the VS entry-fee branch (same code, plus a ledger row).

## Order of operations (KODE)
1. Backup, then apply `supabase/migrations/20261203100000_stripe_webhook_v54.sql` (DRAFT; rollback file next to it). v53 and create-checkout v60 keep working with it applied.
   It also creates `ticket_holds` + `kil_hold_tickets` / `kil_release_ticket_hold`, which create-checkout v61 (keepitil.github.io, `.github/internal/supabase/functions/create-checkout`) uses to hold seats while a buyer pays. Deploy v61 only after this migration AND v54.
2. Read-only checks after the migration:
   - `select count(*) from public.stripe_webhook_events;` → 0
   - `select proname from pg_proc where proname in ('refund_ticket_order_row','revert_ticket_refund_row','mark_ticket_dispute','kil_stripe_ledger','kil_hold_tickets','kil_release_ticket_hold');` → 6 rows
   - `select has_function_privilege('authenticated', 'public.refund_ticket_order_row(bigint,text,text,integer)', 'execute');` → false
3. Deploy (verify_jwt stays OFF, Stripe sends no Supabase JWT):
   `supabase functions deploy stripe-webhook --no-verify-jwt --project-ref ovmqtzjfpzrbzrlkxwgw`
   Secrets are the ones v53 already uses: `STRIPE_SECRET_KEY`, `STRIPE_WEBHOOK_SECRET` (plus `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`, injected).
4. In the Stripe Dashboard webhook endpoint for this function, ADD these events (Joe or whoever holds the dashboard): `checkout.session.async_payment_succeeded`, `checkout.session.async_payment_failed`, `checkout.session.expired`, `refund.created`, `refund.updated`, `refund.failed`, `charge.dispute.created`, `charge.dispute.updated`, `charge.dispute.closed`. Keep `checkout.session.completed`, `charge.refunded`, `charge.refund.updated`. Plan refunds and lost plan disputes need only `charge.refunded` and `charge.dispute.closed` (already listed for tickets; nothing new to add, but the endpoint MUST deliver both). Without the new events v54 behaves like v53 minus its bugs; with them it also handles delayed payments, failed refunds and disputes.
5. Verify on live: watch `stripe_webhook_events` and the first real order (outcomes should be `fulfilled`, `refunded_*`, `ignored`; anything `needs_review` or `oversold` goes to Joe). To stop new plan / service checkouts at once, set `KIL_CHECKOUT_PAUSED=1` on `kil-plan-checkout` (the webhook keeps recording payments already in flight).

## Rollback
Redeploy create-checkout v60 (if v61 was deployed), then v53 from the snapshot (copy it to `index.ts` without its first four comment lines, remove `webhook.mjs`, deploy with `--no-verify-jwt`), THEN run the rollback SQL. Rows refunded per-row by v54 stay refunded.

## Known limits (follow-ups, not in this PR)
- The door scanner does not refuse a ticket whose payment is disputed; it only shows `paid` vs other statuses. Disputed rows are recorded (`disputed_at`, `dispute_status`) for that follow-up.
- Overselling: prevented once create-checkout v61 holds seats (the holds live in this migration); until then it is detected and flagged `oversold`. A delayed payment that completes after its hold lapsed can still oversell, which is why v61 offers cards (and wallets) only.
- `remove_ads` and VS sessions still act on `checkout.session.completed` without a `payment_status` check, as in v53 (their checkout settings are outside this PR).

## R12: buyer ticket email (DRAFT, 2026-12-07)
Nothing emailed a buyer before this (checked on keepitil-prod 2026-12-07: v56 sends no email, no trigger on `event_orders`, no SQL sender). A guest buyer without an account had no way to see the ticket they paid for.
- `ticket-email.mjs` builds the email: event, date in the event time zone, place, and each ticket row's tier, admit count, door code (`KIL-` + `qr_token`, the same payload /tickets shows) and a QR drawn as an HTML table. There is no image and no third-party QR host. A "View your tickets" link goes to /tickets.
- `webhook.mjs` asks for it only when `fulfill_ticket_order` INSERTED rows, so a Stripe retry never sends it twice. Resend also gets an idempotency key per session and token set. The outcome goes in the ledger detail as `email`. A failed email never fails the order.
- **OFF until the secret `TICKET_EMAIL_ENABLED=true` is set.** It also needs `RESEND_API_KEY`. From: `KEEPITIL Tickets <noreply@keepitil.com>`, the sender the auth emails use.
- No migration needed: `fulfill_ticket_order` already returns `qr_tokens` for the inserted rows.
- Deploy is KODE's, after Muse PASS. Turning the secret on is Joe's call.
- Tests: `tests/ticket-email.test.mjs`. `qrcode.mjs` is a byte-for-byte copy of `assets/js/vendor/qrcode.js` plus one export line, because the edge function cannot import from `assets/`.

## Refund-before-paid hold (db/drafts/2026-12-27-plan-payment-holds.sql)
A refund or lost dispute that reaches a payment not yet recorded as paid (a renewal refunded before its `invoice.paid`, or a pending initial subscription order refunded before `checkout.session.completed`) answers needs_review AND first writes that payment's ids (invoice, payment_intent, charge, the order's checkout session) to `plan_payment_holds`. `invoice.paid` / `checkout.session.completed` for a held payment grant nothing (ledger needs_review, reason `refunded_before_paid`, HTTP 200). Other invoices and sessions are unaffected; the ticket path is untouched.
**Order matters: apply the SQL BEFORE deploying this webhook.** Without the table every plan `invoice.paid` / checkout answers 500 (fail closed; Stripe retries until the table exists). Rollback: deploy the previous webhook first, then run the `.rollback.sql` (dump first: any held payment is un-held by the drop).

### Atomicity of the hold (db/drafts/2026-12-28-plan-payment-holds-event.sql)
The hold check and the grant are separate statements, so they are made safe by ordering, not by a lock (a Dekker-style fence, provable from two commit points):
1. Refund side: on a not-yet-paid payment it COMMITS the hold (with the refund event) and then looks at the payment AGAIN from scratch (second pass). If the grant landed in between, that second look sees the paid row/order and takes the existing full refund path (cancel only that order; end General only when no other paid General order remains; cancel only that order's own subscription).
2. Paid side: it checks the hold before granting, and RE-CHECKS after granting. A hold found after a grant replays the stored refund event through the same full refund path (idempotent) and answers needs_review `refunded_before_paid` (`after_grant: true`), HTTP 200.
Whichever commit lands first, the other side sees it: if the refund's second read misses the grant, the grant commits after the hold, so the paid re-check sees the hold. There is a brief window where a payment that is being refunded shows as granted, closed by the refund path above (no manual step).
**Apply 2026-12-28-plan-payment-holds-event.sql (adds `event jsonb`, explicit service-role grant) BEFORE deploying.** Rollback: deploy the previous webhook, then run its `.rollback.sql`.

### Every full refund holds; paid handlers settle their own row (no new SQL)
A verified FULL refund or lost dispute of a plan payment now writes the durable hold for that payment's ids BEFORE anything else changes (paid or not), storing only a minimal replay JSON (event id + type, payment ids, amounts, plan metadata) in the existing `event` column. After the grant (`setTier`) `invoice.paid` and checkout re-read their OWN order row: no longer `paid` -> the entitlement is recomputed from the remaining paid General orders (end it when none, else cut back to the start of that payment's period; no period -> needs_review for a human), and a hold on the payment replays the refund. A Stripe retry of a refunded payment's `invoice.paid` is now held instead of re-extending.
