// KEEPITIL plan / service payments (kil-plan-checkout). Pure so it is testable without Stripe or Supabase.
// A completed, PAID checkout session whose metadata carries plan_order_id marks that plan_orders row paid, but only when the amount matches the row.
export function planOrderId(event) {
  const t = event && event.type, o = (event && event.data && event.data.object) || {}, m = o.metadata || {};
  if (t !== 'checkout.session.completed' && t !== 'checkout.session.async_payment_succeeded') return null;
  const raw = m.plan_order_id;
  return typeof raw === 'string' && /^\d{1,15}$/.test(raw) ? Number(raw) : null;
}
export function sessionPaid(s) { return !!s && (s.payment_status === 'paid' || s.payment_status === 'no_payment_required'); }
// db: { markPaid(id, amountCents, sessionId) -> number of rows changed, tierGeneral(slug) -> void (optional, only when a tier column exists) }
export async function handlePlanOrder(event, db) {
  const id = planOrderId(event); if (id == null) return null;
  const s = event.data.object;
  if (!sessionPaid(s)) return { status: 200, outcome: 'plan_order_awaiting_payment' };
  const changed = await db.markPaid(id, s.amount_total, s.id);
  if (changed === 0) return { status: 200, outcome: 'needs_review' };   // already paid (idempotent retry) or amount/session mismatch
  const item = s.metadata && s.metadata.item, slug = s.metadata && s.metadata.profile_slug;
  if (db.tierGeneral && typeof item === 'string' && item.indexOf('general_') === 0 && typeof slug === 'string') await db.tierGeneral(slug);
  return { status: 200, outcome: 'plan_order_paid' };
}
