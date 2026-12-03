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
| refund RPC error | logged, answered 200 (never retried) | answered 500 so Stripe retries (all RPCs idempotent) |
| error text in responses | raw error strings | short codes only; details stay in the function logs |
| every event | nothing kept | one row per event id in `stripe_webhook_events` (outcome, detail, delivery count; oversold tiers flagged) |

Unchanged on purpose: signature verification (Stripe SDK, same secret), the wifi-remote `remove_ads` licence branch and the VS entry-fee branch (same code, plus a ledger row).

## Order of operations (KODE)
1. Backup, then apply `supabase/migrations/20261203100000_stripe_webhook_v54.sql` (DRAFT; rollback file next to it). v53 keeps working with it applied.
2. Read-only checks after the migration:
   - `select count(*) from public.stripe_webhook_events;` → 0
   - `select proname from pg_proc where proname in ('refund_ticket_order_row','revert_ticket_refund_row','mark_ticket_dispute','kil_stripe_ledger');` → 4 rows
   - `select has_function_privilege('authenticated', 'public.refund_ticket_order_row(bigint,text,text,integer)', 'execute');` → false
3. Deploy (verify_jwt stays OFF, Stripe sends no Supabase JWT):
   `supabase functions deploy stripe-webhook --no-verify-jwt --project-ref ovmqtzjfpzrbzrlkxwgw`
   Secrets are the ones v53 already uses: `STRIPE_SECRET_KEY`, `STRIPE_WEBHOOK_SECRET` (plus `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`, injected).
4. In the Stripe Dashboard webhook endpoint for this function, ADD these events (Joe or whoever holds the dashboard): `checkout.session.async_payment_succeeded`, `checkout.session.async_payment_failed`, `refund.created`, `refund.updated`, `refund.failed`, `charge.dispute.created`, `charge.dispute.updated`, `charge.dispute.closed`. Keep `checkout.session.completed`, `charge.refunded`, `charge.refund.updated`. Without the new events v54 behaves like v53 minus its bugs; with them it also handles delayed payments, failed refunds and disputes.
5. Verify in TEST mode first (a test-mode endpoint pointed at the same function with the test secret, or the Stripe CLI `stripe trigger checkout.session.completed` against a test deployment), then watch `stripe_webhook_events` for the first live events: outcomes should be `fulfilled`, `refunded_*`, `ignored`; anything `needs_review` or `oversold` goes to Joe.

## Rollback
Redeploy v53 from the snapshot (copy it to `index.ts` without its first four comment lines, remove `webhook.mjs`, deploy with `--no-verify-jwt`), THEN run the rollback SQL. Rows refunded per-row by v54 stay refunded.

## Known limits (follow-ups, not in this PR)
- The door scanner does not refuse a ticket whose payment is disputed; it only shows `paid` vs other statuses. Disputed rows are recorded (`disputed_at`, `dispute_status`) for that follow-up.
- Overselling is detected and flagged, not prevented: create-checkout has no seat holds yet (planned in create-checkout v61).
- `remove_ads` and VS sessions still act on `checkout.session.completed` without a `payment_status` check, as in v53 (their checkout settings are outside this PR).
