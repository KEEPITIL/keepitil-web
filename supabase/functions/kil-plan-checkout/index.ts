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
const cors = { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "authorization, content-type, apikey, x-client-info", "Access-Control-Allow-Methods": "POST, OPTIONS" };
const json = (o: unknown, status = 200) => new Response(JSON.stringify(o), { status, headers: { ...cors, "Content-Type": "application/json" } });

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return json({ error: "POST only" }, 405);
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

    const { data: order, error: oerr } = await admin.from("plan_orders").insert({
      profile_slug: it.slug, owner_id: u.user.id, item: it.key, cents: it.cents, mode: it.mode, status: "pending",
    }).select("id").single();
    if (oerr || !order?.id) return json({ error: "could not start the order" }, 500);

    const meta = { plan_order_id: String(order.id), item: it.key, profile_slug: it.slug };
    const price_data: Record<string, unknown> = { currency: "usd", unit_amount: it.cents, product_data: { name: `${it.name} — ${it.slug}` } };
    if (it.mode === "subscription") price_data.recurring = { interval: it.interval };
    const session = await stripe.checkout.sessions.create({
      mode: it.mode,
      line_items: [{ quantity: 1, price_data }],
      metadata: meta,
      ...(it.mode === "subscription" ? { subscription_data: { metadata: meta } } : { payment_intent_data: { metadata: meta } }),
      success_url: `${SITE}/profile?slug=${encodeURIComponent(it.slug)}&plan=paid`,
      cancel_url: `${SITE}/profile?slug=${encodeURIComponent(it.slug)}&plan=cancel`,
    });
    await admin.from("plan_orders").update({ stripe_session_id: session.id }).eq("id", order.id);
    return json({ url: session.url });
  } catch (e) {
    return json({ error: String(e) }, 500);
  }
});
