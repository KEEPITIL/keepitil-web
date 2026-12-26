// KEEPITIL — Supabase Edge Function: kil-plan-checkout (copied from create-promo-checkout; price_data, no Stripe Dashboard products or links).
// A signed-in OWNER of profile_slug (profile_owners) posts {profile_slug, item}. Price/name/mode come from items.mjs ONLY.
// Inserts a pending plan_orders row, creates the Checkout session (metadata plan_order_id, item, profile_slug), returns {url}.
// Secrets: STRIPE_SECRET_KEY, SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY. Deploy with verify_jwt true. Prime is never sold here.
import Stripe from "https://esm.sh/stripe@14?target=deno&no-check";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { pick } from "./items.mjs";

const stripe = new Stripe(Deno.env.get("STRIPE_SECRET_KEY")!, { apiVersion: "2024-06-20" });
const admin = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
const SITE = "https://keepitil.com";
const RID_RE = /^[A-Za-z0-9_-]{16,64}$/;
const cors = { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "authorization, content-type, apikey, x-client-info", "Access-Control-Allow-Methods": "POST, OPTIONS" };
const json = (o: unknown, status = 200) => new Response(JSON.stringify(o), { status, headers: { ...cors, "Content-Type": "application/json" } });

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return json({ error: "POST only" }, 405);
  // Live only (Joe: no test mode): refuse to run unless the Stripe key is a LIVE secret or restricted key. Nothing is read or written.
  if (!/^(sk|rk)_live_/.test(Deno.env.get("STRIPE_SECRET_KEY") || "")) return json({ error: "config_not_live" }, 503);
  // Kill switch for the rollback runbook (db/drafts/2026-12-25-plan-orders-request-id.sql): with KIL_CHECKOUT_PAUSED=1 nothing is read or written. 503 = the page keeps its request id and offers Try again.
  if (Deno.env.get("KIL_CHECKOUT_PAUSED") === "1") return json({ error: "checkout is paused; please try again shortly" }, 503);
  try {
    const token = (req.headers.get("authorization") || "").replace(/^Bearer\s+/i, "");
    const { data: u } = await admin.auth.getUser(token);
    if (!u?.user) return json({ error: "not signed in" }, 401);

    let body: unknown = null;
    try { body = await req.json(); } catch (_e) { /* falls through to the 400 */ }
    const it = pick(body);
    if (!it) return json({ error: "unknown item or profile" }, 400);

    const { data: own } = await admin.from("profile_owners").select("owner_id").eq("profile_slug", it.slug).eq("owner_id", u.user.id).maybeSingle();
    if (!own) return json({ error: "not your profile" }, 403);

    // Idempotency: the client sends one request id per (profile, item). It is the unique key on the pending row AND the Stripe Idempotency-Key,
    // so a double-click, a retry or a lost reply gives ONE pending order and ONE Checkout session. Requires db/drafts/2026-12-25-plan-orders-request-id.sql.
    // A page cached from before this change sends no id: accept it with a server-made id (no idempotency for that legacy call) and log it. A present but malformed id is a 400.
    const sent = (body as { client_request_id?: unknown } | null)?.client_request_id;
    if (sent !== undefined && sent !== null && (typeof sent !== "string" || !RID_RE.test(sent))) return json({ error: "bad request id" }, 400);
    const legacy = sent === undefined || sent === null;
    const rid: string = legacy ? "srv_" + crypto.randomUUID().replaceAll("-", "") : (sent as string);
    if (legacy) console.warn("kil-plan-checkout: legacy call without client_request_id", it.key);

    let order: { id: number; profile_slug: string; item: string; cents: number; mode: string; stripe_session_id: string | null } | null = null;
    const ins = await admin.from("plan_orders").insert({
      profile_slug: it.slug, owner_id: u.user.id, item: it.key, cents: it.cents, mode: it.mode, status: "pending", client_request_id: rid,
    }).select("id,profile_slug,item,cents,mode,stripe_session_id").single();
    if (ins.error) {
      if (ins.error.code !== "23505") return json({ error: "could not start the order" }, 500);
      const { data: prior } = await admin.from("plan_orders").select("id,profile_slug,item,cents,mode,status,stripe_session_id").eq("owner_id", u.user.id).eq("client_request_id", rid).maybeSingle();
      if (!prior) return json({ error: "could not start the order" }, 500);
      // The same request id for a different profile or item is a client bug: refuse rather than reuse the wrong order.
      if (prior.profile_slug !== it.slug || prior.item !== it.key || prior.cents !== it.cents) return json({ error: "request id already used" }, 409);
      if (prior.status !== "pending") return json({ error: "order already " + prior.status }, 409);
      order = prior;
    } else order = ins.data;
    if (!order?.id) return json({ error: "could not start the order" }, 500);

    // A retry whose first attempt already linked a session: hand back that same session while it is still open.
    if (order.stripe_session_id) {
      const old = await stripe.checkout.sessions.retrieve(order.stripe_session_id);
      if (old.status === "open" && old.url) return json({ url: old.url });
      // Paid at Stripe but the webhook has not marked the order paid yet: NOT a terminal answer. Keep the id; the client waits and must not start another checkout.
      if (old.status === "complete") return json({ state: "payment_processing" }, 202);
      return json({ error: "checkout session is no longer open" }, 409);
    }

    // owner_id lets the webhook's orphan recovery check the owner as well as order, profile, item and amount.
    const meta = { plan_order_id: String(order.id), item: it.key, profile_slug: it.slug, owner_id: u.user.id };
    const price_data: Record<string, unknown> = { currency: "usd", unit_amount: it.cents, product_data: { name: `${it.name} — ${it.slug}` } };
    if (it.mode === "subscription") price_data.recurring = { interval: it.interval };
    let session;
    try { session = await stripe.checkout.sessions.create({
      mode: it.mode,
      line_items: [{ quantity: 1, price_data }],
      metadata: meta,
      ...(it.mode === "subscription" ? { subscription_data: { metadata: meta } } : { payment_intent_data: { metadata: meta } }),
      success_url: `${SITE}/profile?slug=${encodeURIComponent(it.slug)}&plan=paid`,
      cancel_url: `${SITE}/profile?slug=${encodeURIComponent(it.slug)}&plan=cancel`,
    }, { idempotencyKey: `kilplan:${u.user.id}:${rid}` });
    } catch (se) {
      // Stripe answers a second identical request that arrives while the first is still in flight with idempotency_key_in_use: say "try again" (503), never a terminal 4xx that would make the client start a new order.
      const e = se as { code?: string; type?: string; rawType?: string };
      if (e?.code === "idempotency_key_in_use") return json({ error: "checkout is being created; please try again" }, 503);
      // Same key, different parameters (e.g. the price changed within 24h): this request id can never succeed. Close the orphan order and tell the client to start fresh.
      if (e?.type === "StripeIdempotencyError" || e?.rawType === "idempotency_error" || e?.code === "idempotency_error") {
        await admin.from("plan_orders").update({ status: "cancelled" }).eq("id", order.id).eq("status", "pending");
        return json({ error: "request id no longer valid; please start again" }, 409);
      }
      throw se;
    }
    const { error: lerr } = await admin.from("plan_orders").update({ stripe_session_id: session.id }).eq("id", order.id);
    // Never report success when the link did not save: the order would have no session on file. A retry with the same request id gets the same session (Stripe idempotency) and links it again.
    if (lerr) return json({ error: "could not save the checkout link; please try again" }, 500);
    return json({ url: session.url });
  } catch (e) {
    return json({ error: String(e) }, 500);
  }
});
