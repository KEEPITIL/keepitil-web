// KEEPITIL — Stripe webhook v54. NOT deployed by merging the site; see DEPLOY.md (gate PASS + migration first).
// v15: restored the event-ticket branch that the 2026-07-25 wifi-remote rewrite dropped.
// v16 (KODE 2026-08-05): + VS competition entry fees. Branch order is remove_ads → vs_entry → event tickets.
// v54 (NEXUSMAC 2026-12-03): tickets, refunds and disputes move to webhook.mjs (tested); signature check, (A) and (B) are v53's code.
//
// Fulfilment for BOTH money paths is one atomic SQL function with index-enforced idempotency,
// so a Stripe retry can neither double-sell a ticket nor grant two competition entitlements.
import Stripe from "npm:stripe@16";
import { createClient } from "npm:@supabase/supabase-js@2";
import { classify, handle } from "./webhook.mjs";
import { planOrderId, handlePlanOrder, invoiceOrderId, handleInvoicePaid, planRefundCandidate, handlePlanRefund } from "./plan-order.mjs";
import { makePlanDb } from "./plan-db.mjs";
import { makeTicketEmailSender } from "./ticket-email.mjs";

const CHARS = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
function generateCode(): string {
  let out = "";
  for (let g = 0; g < 3; g++) {
    for (let i = 0; i < 4; i++) out += CHARS[Math.floor(Math.random() * CHARS.length)];
    if (g < 2) out += "-";
  }
  return out;
}

function admin() {
  return createClient(
    Deno.env.get("SUPABASE_URL")!,
    Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,
  );
}

// one ledger row per Stripe event id; a failed ledger write never blocks fulfilment
async function ledger(event: Stripe.Event, outcome: string, detail: Record<string, unknown>) {
  try {
    const { error } = await admin().rpc("kil_stripe_ledger", {
      p_event_id: event.id, p_type: event.type, p_livemode: !!event.livemode,
      p_created: typeof event.created === "number" ? event.created : null,
      p_outcome: outcome, p_detail: detail ?? {},
    });
    if (error) console.error("ledger write failed", error.message, event.id);
  } catch (e) {
    console.error("ledger write failed", String(e), event.id);
  }
}

const planDb = () => makePlanDb(admin());   // the real UPDATE statements live in plan-db.mjs (proved against Postgres in tests/webhook-plan-sql.pglite.test.mjs)
// Everything handlePlanRefund needs; also used by the paid handlers to replay a stored refund event when they find a hold on the payment they just granted.
function refundDeps(stripe: Stripe) {
  const pd = planDb();
  return {
    getCharge: async (id: string) => { try { return await stripe.charges.retrieve(id); } catch (_e) { return null; } },
    getInvoice: async (id: string) => { try { return await stripe.invoices.retrieve(id); } catch (_e) { return null; } },
    getSubscription: async (id: string) => { try { return await stripe.subscriptions.retrieve(id); } catch (_e) { return null; } },
    // no proration, no final invoice, no refund: the money was already returned; the key makes a retried event cancel at most once
    cancelSubscription: (id: string, key: string) => stripe.subscriptions.cancel(id, { prorate: false, invoice_now: false }, { idempotencyKey: key }),
    holdPayment: (refs: string[], orderId: number | null, reason: string, ev: unknown) => pd.holdPayment(refs, orderId, reason, ev),
    findByInvoice: (id: string) => pd.findByInvoice(id), getOrder: (id: number) => pd.getOrder(id), cancelOrder: (id: number) => pd.cancelOrder(id),
    otherPaidGeneral: (slug: string, ex: number) => pd.otherPaidGeneral(slug, ex), endTier: (slug: string) => pd.endTier(slug),
    shortenTo: (slug: string, a: string, b: string, now: string) => pd.shortenTo(slug, a, b, now), now: () => Date.now(),
  };
}
async function setPlanTier(slug: string, untilIso: string) { await planDb().setTier(slug, untilIso); }

Deno.serve(async (req) => {
  const sig = req.headers.get("stripe-signature");
  const body = await req.text();
  const stripe = new Stripe(Deno.env.get("STRIPE_SECRET_KEY")!, { apiVersion: "2024-06-20" });

  let event: Stripe.Event;
  try {
    event = await stripe.webhooks.constructEventAsync(
      body,
      sig!,
      Deno.env.get("STRIPE_WEBHOOK_SECRET")!,
    );
  } catch (_err) {
    return new Response("Webhook signature verification failed", { status: 400 });
  }

  // Live only (Joe: no test mode): an event that is not livemode:true is recorded and ignored, with no effect at all.
  if (event.livemode !== true) {
    await ledger(event, "ignored_non_live", { type: event.type, livemode: event.livemode ?? null });
    return new Response("ok", { status: 200 });
  }

  const kind = classify(event);
  // ── (G) subscription renewals: invoice.paid with the plan metadata records a new paid plan_orders row (idempotent on stripe_invoice_id) and extends plan_paid_until.
  if (invoiceOrderId(event) != null) {
    try {
      const supabase = admin();
      const res = await handleInvoicePaid(event, {
        findOrder: (id: number) => planDb().findOrder(id),
        heldPayment: (refs: string[]) => planDb().heldPayment(refs),
        reconcileRefund: (ev: unknown) => handlePlanRefund(ev, refundDeps(stripe)),
        findByInvoice: (id: string) => planDb().findByInvoice(id),
        otherPaidGeneral: (slug: string, ex: number) => planDb().otherPaidGeneral(slug, ex), endTier: (slug: string) => planDb().endTier(slug),
        shortenTo: (slug: string, a: string, b: string, now: string) => planDb().shortenTo(slug, a, b, now), now: () => Date.now(),
        insertInvoiceOrder: async (row: Record<string, unknown>) => {
          const { error } = await supabase.from("plan_orders").insert(row);
          if (error) { if (error.code === "23505") return 0; throw new Error(error.message); }   // unique stripe_invoice_id: this invoice was already recorded
          return 1;
        },
        setTier: setPlanTier,
      });
      await ledger(event, res!.outcome, { invoice: (event.data.object as Stripe.Invoice).id, ...(res!.detail ?? {}) });
      return new Response("ok", { status: 200 });
    } catch (e) {
      console.error("plan invoice handler error", String(e));
      return new Response("handler error", { status: 500 });
    }
  }
  // ── (F) KEEPITIL plan / service payment (kil-plan-checkout): metadata.plan_order_id. Records the payment; no tier column exists on profile_meta, so nothing else changes.
  if (planOrderId(event) != null) {
    try {
      const supabase = admin();
      const res = await handlePlanOrder(event, {
        markPaid: (id: number, amount: number | null, sessionId: string, meta: Record<string, string> | null) => planDb().markPaid(id, amount, sessionId, meta),
        linkSubscription: (id: number, sub: string) => planDb().linkSubscription(id, sub),
        heldPayment: (refs: string[]) => planDb().heldPayment(refs),
        reconcileRefund: (ev: unknown) => handlePlanRefund(ev, refundDeps(stripe)),
        getOrder: (id: number) => planDb().getOrder(id),
        otherPaidGeneral: (slug: string, ex: number) => planDb().otherPaidGeneral(slug, ex), endTier: (slug: string) => planDb().endTier(slug),
        periodEnd: async (session: Stripe.Checkout.Session) => {
          if (typeof session.subscription !== "string") return null;
          try { return (await stripe.subscriptions.retrieve(session.subscription)).current_period_end; } catch (_e) { return null; }
        },
        setTier: setPlanTier,
      });
      await ledger(event, res!.outcome, { session: (event.data.object as Stripe.Checkout.Session).id, ...(res!.detail ?? {}) });
      return new Response("ok", { status: 200 });
    } catch (e) {
      console.error("plan order handler error", String(e));
      return new Response("handler error", { status: 500 });   // Stripe retries; the update is idempotent
    }
  }
  // ── (H) a FULL refund or LOST dispute of a plan payment cancels that order and ends / trims the General entitlement; partial = needs_review; anything that is not a plan payment returns null and falls through to (C)-(E) unchanged.
  if (planRefundCandidate(event)) {
    try {
      const res = await handlePlanRefund(event, refundDeps(stripe));
      if (res) { await ledger(event, res.outcome, res.detail ?? {}); return new Response("ok", { status: 200 }); }
    } catch (e) {
      console.error("plan refund handler error", String(e));
      return new Response("handler error", { status: 500 });   // Stripe retries; every statement is idempotent
    }
  }
  try {
    // ── (A) wifi-remote licence — UNCHANGED from v53 ──────────────────────────
    if (kind === "remove_ads") {
      const session = event.data.object as Stripe.Checkout.Session;
      const supabase = admin();

      let code = generateCode();
      // Extremely unlikely collision, but guard anyway.
      for (let attempt = 0; attempt < 5; attempt++) {
        const { data: existing } = await supabase
          .from("wifi_remote_licenses")
          .select("id")
          .eq("code", code)
          .maybeSingle();
        if (!existing) break;
        code = generateCode();
      }

      await supabase.from("wifi_remote_licenses").insert({
        code,
        email: session.customer_details?.email ?? session.customer_email ?? "unknown",
        stripe_session_id: session.id,
        stripe_customer_id: typeof session.customer === "string" ? session.customer : null,
        amount_cents: session.amount_total,
        currency: session.currency,
        product: "remove_ads",
      });

      await ledger(event, "remove_ads", { session: session.id });
      return new Response("ok", { status: 200 });
    }

    // ── (B) VS COMPETITION ENTRY FEE — UNCHANGED from v53 ─────────────────────
    // Grants an ENTITLEMENT only — the creator still submits and an admin still approves.
    if (kind === "vs_entry") {
      const session = event.data.object as Stripe.Checkout.Session;
      const supabase = admin();
      const paymentIntentId =
        typeof session.payment_intent === "string" ? session.payment_intent : null;

      // the buyer is the entry's creator; resolve from the entry rather than trusting metadata
      const { data: entry } = await supabase.from("vs_entries")
        .select("id,creator_user_id,competition_id")
        .eq("id", Number(session.metadata!.vs_entry_id)).maybeSingle();
      if (!entry) {
        console.error("vs entry not found for session", session.id);
        await ledger(event, "needs_review", { reason: "vs_entry_not_found", session: session.id });
        return new Response("ok", { status: 200 });
      }

      const { data, error } = await supabase.rpc("vs_fulfill_entry_payment", {
        p_session_id: session.id,
        p_payment_intent: paymentIntentId,
        p_competition: entry.competition_id,
        p_entry: entry.id,
        p_user: entry.creator_user_id,
        p_amount_cents: session.amount_total ?? 0,
      });
      if (error) {
        // 500 makes Stripe retry — safe because fulfilment is idempotent
        console.error("vs_fulfill_entry_payment failed", error.message, session.id);
        return new Response("vs fulfilment failed", { status: 500 });
      }
      console.log("vs entry fulfilment", JSON.stringify(data));
      await ledger(event, "vs_entry", { session: session.id });
      return new Response("ok", { status: 200 });
    }

    // ── (C) tickets, (D) refunds, (E) disputes — webhook.mjs ──────────────────
    const supabase = admin();
    const res = await handle(event, {
      rpc: (name: string, args: Record<string, unknown>) => supabase.rpc(name, args),
      paymentIntent: (id: string) => stripe.paymentIntents.retrieve(id),
      listRefunds: async (chargeId: string) => {
        try {
          const list = await stripe.refunds.list({ charge: chargeId, limit: 100 });
          return list.data;
        } catch (e) {
          console.error("could not list refunds", String(e));
          return null;
        }
      },
      tiers: async (ids: number[]) => {
        const { data, error } = await supabase.from("ticket_tiers").select("id,qty_total,qty_sold").in("id", ids);
        return error ? null : data;
      },
      ledger,
      log: (msg: string) => console.error(msg),
      // R12 buyer ticket email: OFF unless the secret TICKET_EMAIL_ENABLED is exactly "true" (and RESEND_API_KEY is set). See ticket-email.mjs.
      ticketEmail: makeTicketEmailSender(
        { TICKET_EMAIL_ENABLED: Deno.env.get("TICKET_EMAIL_ENABLED") || "", RESEND_API_KEY: Deno.env.get("RESEND_API_KEY") || "" },
        fetch,
        async (eventId: number, tokens: string[]) => {
          const { data: ev } = await supabase.from("events").select("title,slug,starts_at,tz,venue,city").eq("id", eventId).maybeSingle();
          const { data: rows } = await supabase.from("event_orders").select("qr_token,qty,tier_id").eq("event_id", eventId).in("qr_token", tokens);
          const tierIds = [...new Set((rows || []).map((r: { tier_id: number | null }) => r.tier_id).filter((x: number | null) => x != null))];
          const { data: tiers } = tierIds.length ? await supabase.from("ticket_tiers").select("id,name").in("id", tierIds) : { data: [] };
          const name = new Map((tiers || []).map((t: { id: number; name: string }) => [t.id, t.name]));
          return { event: ev, tickets: (rows || []).map((r: { qr_token: string; qty: number; tier_id: number | null }) => ({ qr_token: r.qr_token, qty: r.qty, tier_name: r.tier_id != null ? name.get(r.tier_id) || null : null })) };
        },
      ),
    });
    return new Response(res.body, { status: res.status });
  } catch (e) {
    console.error("webhook handler error", String(e));
    return new Response("handler error", { status: 500 });
  }
});
