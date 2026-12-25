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
// Mark an order paid ONLY for the session it is linked to. A row with NO linked session (the link save failed after Stripe made the session) is recovered when the
// metadata matches it exactly: order id, profile, item, amount (and owner when the session carries one). A row linked to a DIFFERENT session is never overwritten: 0 rows -> needs_review.
// db: { updateLinked(id, amount, sessionId) -> n, updateOrphan(id, amount, sessionId, slug, item, ownerId|null) -> n }, each one conditional UPDATE.
export async function guardedMarkPaid(db, id, amount, sessionId, meta) {
  const n = await db.updateLinked(id, amount, sessionId);
  if (n > 0) return n;
  const m = meta || {};
  if (typeof m.profile_slug !== 'string' || typeof m.item !== 'string' || typeof sessionId !== 'string') return 0;
  return db.updateOrphan(id, amount, sessionId, m.profile_slug, m.item, typeof m.owner_id === 'string' ? m.owner_id : null);
}
// A tier period only ever moves forward: a delayed older renewal must not shorten a newer paid period (greatest(existing, new)). The tier is set General ONLY together with a real extension;
// a late, replayed or stale event never promotes a profile whose entitlement was cancelled, refunded or superseded (the handlers check the order first, and nothing here sets the tier alone).
// db: { extendUntil(slug, untilIso) -> n (only when plan_paid_until is null or earlier) }
export async function applyTier(db, slug, untilIso) { return db.extendUntil(slug, untilIso); }
// db: { markPaid(id, amountCents, sessionId, metadata) -> rows changed (idempotent: pending or paid; see guardedMarkPaid), periodEnd(session) -> unix seconds|null, setTier(slug, untilIso) }
export async function handlePlanOrder(event, db) {
  const id = planOrderId(event); if (id == null) return null;
  const s = event.data.object;
  if (!sessionPaid(s)) return { status: 200, outcome: 'plan_order_awaiting_payment' };
  const changed = await db.markPaid(id, s.amount_total, s.id, s.metadata);
  if (changed === 0) return { status: 200, outcome: 'needs_review' };   // cancelled row, or amount/session mismatch
  const item = s.metadata && s.metadata.item, slug = s.metadata && s.metadata.profile_slug;
  if (typeof item === 'string' && item.indexOf('general_') === 0 && typeof slug === 'string') {
    // Remember which Stripe subscription this order is, so renewals can be matched to it (never overwritten once set).
    if (db.linkSubscription && typeof s.subscription === 'string') await db.linkSubscription(id, s.subscription);
    if (db.setTier) {
      // The period end comes from Stripe (the subscription's current_period_end). Never from the clock: without it nothing changes and a human looks.
      const end = db.periodEnd && await db.periodEnd(s);
      if (typeof end !== 'number' || !(end > 0)) return { status: 200, outcome: 'needs_review' };
      await db.setTier(slug, new Date(end * 1000).toISOString());
    }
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
// The renewal grants General only for a PAID, subscription-mode General order of this owner and profile whose Stripe subscription is the invoice's, and only with a period end Stripe supplied.
// db: { findOrder(id) -> {owner_id, profile_slug, item, mode, status, stripe_subscription_id, superseded}|null, insertInvoiceOrder(row) -> 1 inserted | 0 already seen, setTier(slug, untilIso) }
export async function handleInvoicePaid(event, db) {
  const id = invoiceOrderId(event); if (id == null) return null;
  const inv = event.data.object, m = invoicePlanMeta(inv);
  const review = { status: 200, outcome: 'needs_review' };
  if (!(inv.amount_paid > 0) || typeof inv.id !== 'string') return review;
  const order = await db.findOrder(id);
  if (!order || typeof m.item !== 'string' || m.item.indexOf('general_') !== 0 || order.profile_slug !== m.profile_slug) return review;
  if (order.mode !== 'subscription' || order.status !== 'paid' || order.item !== m.item || order.superseded === true) return review;   // one-time item, cancelled/refunded/pending, other plan, or replaced by a newer subscription
  if (typeof m.owner_id === 'string' && m.owner_id !== order.owner_id) return review;
  const sub = typeof inv.subscription === 'string' ? inv.subscription : '';
  if (!sub || order.stripe_subscription_id !== sub) return review;
  const ends = ((inv.lines && inv.lines.data) || []).map((l) => l && l.period && l.period.end).filter((e) => typeof e === 'number' && e > 0);
  if (!ends.length) return review;                       // no period in the payload: never guess from the clock (a replay could extend access)
  const end = Math.max(...ends);
  // the first invoice of a subscription is the checkout order itself (already recorded by checkout.session.completed): only renewals add a row
  let duplicate = false;
  if (inv.billing_reason !== 'subscription_create') {
    duplicate = (await db.insertInvoiceOrder({ profile_slug: order.profile_slug, owner_id: order.owner_id, item: m.item, cents: inv.amount_paid, mode: 'subscription', status: 'paid', stripe_session_id: null, stripe_invoice_id: inv.id })) === 0;
  }
  await db.setTier(order.profile_slug, new Date(end * 1000).toISOString());
  // A repeated invoice event records nothing new and cannot move the period backwards (setTier only extends); it still re-applies the extension so a crash between the two writes heals on Stripe's retry.
  return { status: 200, outcome: duplicate ? 'plan_invoice_duplicate' : 'plan_invoice_paid' };
}
