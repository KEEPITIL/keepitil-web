// FIXTURE: plan-order.mjs exactly as on main at 4fd10998 (the webhook BEFORE #730). Used only by tests/plan-money-combined.pglite.test.mjs to rehearse the logical rollback. Do not edit.
// KEEPITIL plan / service payments (kil-plan-checkout). Pure so it is testable without Stripe or Supabase.
// A completed, PAID checkout session whose metadata carries plan_order_id marks that plan_orders row paid, but only when the amount matches the row.
// General (general_*) also sets profile_meta.plan_tier = 'general' and plan_paid_until (period end). invoice.paid records each renewal as its own paid row.
export function planOrderId(event) {
  const t = event && event.type, o = (event && event.data && event.data.object) || {}, m = o.metadata || {};
  if (t !== 'checkout.session.completed' && t !== 'checkout.session.async_payment_succeeded') return null;
  const raw = m.plan_order_id;
  return typeof raw === 'string' && /^\d{1,15}$/.test(raw) ? Number(raw) : null;
}
export function sessionPaid(s) { return !!s && (s.payment_status === 'paid' || s.payment_status === 'no_payment_required'); }
const DAY = 86400;
const fallbackEnd = (item) => Math.floor(Date.now() / 1000) + (item === 'general_yearly' ? 366 : 32) * DAY;
// db: { markPaid(id, amountCents, sessionId) -> rows changed (idempotent: pending or paid), periodEnd(session) -> unix seconds|null, setTier(slug, untilIso) }
export async function handlePlanOrder(event, db) {
  const id = planOrderId(event); if (id == null) return null;
  const s = event.data.object;
  if (!sessionPaid(s)) return { status: 200, outcome: 'plan_order_awaiting_payment' };
  const changed = await db.markPaid(id, s.amount_total, s.id);
  if (changed === 0) return { status: 200, outcome: 'needs_review' };   // cancelled row, or amount/session mismatch
  const item = s.metadata && s.metadata.item, slug = s.metadata && s.metadata.profile_slug;
  if (db.setTier && typeof item === 'string' && item.indexOf('general_') === 0 && typeof slug === 'string') {
    const end = (db.periodEnd && await db.periodEnd(s)) || fallbackEnd(item);
    await db.setTier(slug, new Date(end * 1000).toISOString());
  }
  return { status: 200, outcome: 'plan_order_paid' };
}
// The subscription's plan metadata can sit on the invoice's subscription_details or on its line items.
export function invoicePlanMeta(inv) {
  const sd = (inv && inv.subscription_details && inv.subscription_details.metadata) || null;
  if (sd && sd.plan_order_id) return sd;
  const lines = (inv && inv.lines && inv.lines.data) || [];
  for (const l of lines) if (l && l.metadata && l.metadata.plan_order_id) return l.metadata;
  return null;
}
export function invoiceOrderId(event) {
  if (!event || event.type !== 'invoice.paid') return null;
  const m = invoicePlanMeta(event.data && event.data.object);
  return m && typeof m.plan_order_id === 'string' && /^\d{1,15}$/.test(m.plan_order_id) ? Number(m.plan_order_id) : null;
}
// db: { findOrder(id) -> {owner_id, profile_slug, item}|null, insertInvoiceOrder(row) -> 1 inserted | 0 already seen, setTier(slug, untilIso) }
export async function handleInvoicePaid(event, db) {
  const id = invoiceOrderId(event); if (id == null) return null;
  const inv = event.data.object, m = invoicePlanMeta(inv);
  if (!(inv.amount_paid > 0) || typeof inv.id !== 'string') return { status: 200, outcome: 'needs_review' };
  const order = await db.findOrder(id);
  if (!order || typeof m.item !== 'string' || m.item.indexOf('general_') !== 0 || order.profile_slug !== m.profile_slug) return { status: 200, outcome: 'needs_review' };
  // the first invoice of a subscription is the checkout order itself (already recorded by checkout.session.completed): only renewals add a row
  if (inv.billing_reason !== 'subscription_create') {
    await db.insertInvoiceOrder({ profile_slug: order.profile_slug, owner_id: order.owner_id, item: m.item, cents: inv.amount_paid, mode: 'subscription', status: 'paid', stripe_session_id: null, stripe_invoice_id: inv.id });
  }
  const lines = (inv.lines && inv.lines.data) || [], end = lines[0] && lines[0].period && lines[0].period.end;
  await db.setTier(order.profile_slug, new Date((typeof end === 'number' ? end : fallbackEnd(m.item)) * 1000).toISOString());
  return { status: 200, outcome: 'plan_invoice_paid' };
}
