// KEEPITIL plan / service payments (kil-plan-checkout). Pure so it is testable without Stripe or Supabase.
// A completed, PAID checkout session whose metadata carries plan_order_id marks that plan_orders row paid, but only when the amount matches the row.
// General (general_*) also sets profile_meta.plan_tier = 'general' and plan_paid_until (period end). invoice.paid records each renewal as its own paid row.
export function planOrderId(event) {
  const t = event && event.type, o = (event && event.data && event.data.object) || {}, m = o.metadata || {};
  if (t !== 'checkout.session.completed' && t !== 'checkout.session.async_payment_succeeded') return null;
  const raw = m.plan_order_id;
  return typeof raw === 'string' && /^\d{1,15}$/.test(raw) ? Number(raw) : null;
}
// Payment identities (invoice / payment_intent / charge / checkout session ids, whichever exist). A refund that reaches a payment not yet recorded as paid HOLDS these ids
// (db.holdPayment, durable, before the event is acknowledged); the paid events look them up (db.heldPayment) and then grant nothing.
const refsOf = (...ids) => [...new Set(ids.filter((x) => typeof x === 'string' && x).concat(ids.filter((x) => x && typeof x === 'object' && typeof x.id === 'string').map((x) => x.id)))];
export function heldReview(refs, after) { return { status: 200, outcome: 'needs_review', detail: { reason: 'refunded_before_paid', refs, ...(after ? { after_grant: true } : {}) } }; }
// db.heldPayment(refs) -> [{ref, event}] (the holds on those ids, with the refund event that wrote them). A held payment re-runs its stored refund event (db.reconcileRefund): if the grant
// already happened (the paid handler granted between the refund's two reads) that is the full refund path (idempotent); if nothing was granted it is a no-op needs_review.
// The hold stores only what a replay needs (event id + type, the payment ids, amounts, the plan metadata), never the whole Stripe event.
const idOf = (x) => (typeof x === 'string' ? x : (x && typeof x.id === 'string' ? x.id : undefined));
export function minimalEvent(event) {
  const o = (event && event.data && event.data.object) || {}, m = o.metadata || {};
  const keep = (src, keys) => Object.fromEntries(keys.filter((k) => src[k] !== undefined && src[k] !== null).map((k) => [k, src[k]]));
  const obj = event.type === 'charge.dispute.closed'
    ? { ...keep(o, ['id', 'status', 'amount']), charge: idOf(o.charge) }
    : { ...keep(o, ['id', 'object', 'refunded', 'amount', 'amount_refunded']), invoice: idOf(o.invoice), payment_intent: idOf(o.payment_intent), metadata: keep(m, ['plan_order_id', 'profile_slug', 'owner_id']) };
  return { id: event.id, type: event.type, data: { object: obj } };
}
// After a grant: re-read the payment's OWN order row. If it is no longer paid (a refund cancelled it between our write and our extension) the extension we just applied is wrong: recompute the
// entitlement from the REMAINING paid General orders (end it when none, else cut back to the start of this payment's period; no period -> a human looks). Returns null when the row is still paid.
// Only ever called after THIS handler verified and wrote a grant for that order. The profile is the PERSISTED row's (own.slug from a verified order read, or the row read here), never the event's metadata.
async function settleIfRefunded(db, own, period) {
  if (!db.otherPaidGeneral || !db.endTier || !own || own.id == null) return null;
  const st = own.read ? await own.read() : null;
  if (!st || st.status === 'paid') return null;
  const slug = own.slug !== undefined ? own.slug : st.profile_slug;
  if (typeof slug !== 'string' || !slug) return null;
  const detail = { reason: 'refunded_during_grant', order: st.id, tier: 'unchanged' };
  if ((await db.otherPaidGeneral(slug, st.id)) === 0) { if ((await db.endTier(slug)) > 0) detail.tier = 'ended'; }
  else if (period && db.shortenTo && db.now) { if ((await db.shortenTo(slug, new Date(period.start * 1000).toISOString(), new Date(period.end * 1000).toISOString(), new Date(db.now()).toISOString())) > 0) detail.tier = 'shortened'; }   // the clock is injected (db.now), never read here
  else detail.tier = 'needs_human';
  return { status: 200, outcome: 'needs_review', detail };
}
async function reconcileHeld(db, refs) {
  const rows = await db.heldPayment(refs);
  if (!rows || !rows.length) return false;
  if (db.reconcileRefund) { const seen = new Set(); for (const r of rows) { if (!r.event) continue; const k = JSON.stringify(r.event); if (seen.has(k)) continue; seen.add(k); await db.reconcileRefund(r.event); } }
  return true;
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
  const res = await grantPlanOrder(event, db, id);
  if (!res || res.outcome !== 'plan_order_paid') return res;   // awaiting payment, held, or REJECTED (markPaid 0 / no period): nothing was written, so nothing is re-checked or settled
  // re-check AFTER the verified grant (see handlePlanRefund): (1) our own order row: cancelled meanwhile -> recompute the entitlement of THAT row's profile; (2) a hold written while we were granting is honoured now (replays the refund)
  const s = event.data.object;
  let settled = null;
  if (db.getOrder) settled = await settleIfRefunded(db, { id, read: async () => { const r = await db.getOrder(id); return r && GENERAL(r.item) && r.stripe_session_id === s.id ? r : null; } }, null);
  const refs = refsOf(s.id, s.payment_intent, s.invoice);
  if (db.heldPayment && refs.length && await reconcileHeld(db, refs)) return heldReview(refs, true);
  return settled || res;
}
async function grantPlanOrder(event, db, id) {
  const s = event.data.object;
  if (!sessionPaid(s)) return { status: 200, outcome: 'plan_order_awaiting_payment' };
  if (db.heldPayment) { const refs = refsOf(s.id, s.payment_intent, s.invoice); if (refs.length && await reconcileHeld(db, refs)) return heldReview(refs); }   // refunded before this payment was recorded: grant nothing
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
  const res = await grantInvoicePaid(event, db);
  if (!res || res.outcome === 'needs_review') return res;           // nothing was granted (or a hold already blocked it)
  const inv = event.data.object, m = invoicePlanMeta(inv), id = invoiceOrderId(event), lines = ((inv.lines && inv.lines.data) || []).map((l) => l && l.period).filter((p) => p && typeof p.start === 'number' && typeof p.end === 'number');
  const period = lines.length ? { start: Math.min(...lines.map((p) => p.start)), end: Math.max(...lines.map((p) => p.end)) } : null;
  // re-check AFTER the grant: (1) our own order row (the renewal row, or the base order for a subscription's first invoice): no longer paid -> recompute the entitlement from the remaining paid General orders;
  // (2) a hold written while we were granting (replays the stored refund)
  let settled = null;
  const first = inv.billing_reason === 'subscription_create';
  if (first ? db.findOrder : db.findByInvoice) {
    const row = first ? { id } : await db.findByInvoice(inv.id), base = await db.findOrder(id);   // the profile comes from the persisted base order the grant verified, not from the invoice metadata
    if (row && row.id != null && base && typeof base.profile_slug === 'string') settled = await settleIfRefunded(db, { id: row.id, slug: base.profile_slug, read: () => (first ? db.findOrder(id) : db.findByInvoice(inv.id)) }, period);
  }
  const refs = refsOf(inv.id, inv.payment_intent, inv.charge);
  if (db.heldPayment && refs.length && await reconcileHeld(db, refs)) return heldReview(refs, true);
  return settled || res;
}
async function grantInvoicePaid(event, db) {
  const id = invoiceOrderId(event); if (id == null) return null;
  const inv = event.data.object, m = invoicePlanMeta(inv);
  const review = { status: 200, outcome: 'needs_review' };
  if (!(inv.amount_paid > 0) || typeof inv.id !== 'string') return review;
  if (db.heldPayment) { const refs = refsOf(inv.id, inv.payment_intent, inv.charge); if (await reconcileHeld(db, refs)) return heldReview(refs); }   // refunded before this invoice was recorded: no row, no extension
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

// ── Refunds and lost disputes of a plan payment ────────────────────────────────────────────────────────────────────────────────────────────────────────
// A FULL refund (charge.refunded with refunded:true) or a LOST dispute (charge.dispute.closed, status lost) of a payment that belongs to a plan_orders row sets that row 'cancelled'
// and, for General, ends the entitlement ONLY when no other paid, non-cancelled General order of the profile remains; otherwise a refunded LATEST period is cut back to its start.
// A PARTIAL refund changes nothing (needs_review). A repeated or out-of-order event is a no-op (the row is already cancelled; a refund that beats the payment event cancels the pending row,
// so the late payment event then finds nothing to mark paid). A payment that is not a plan payment returns null so the ticket / VS handlers keep their current behaviour.
// d: { getCharge(id), getInvoice(id) (Stripe, null on failure), findByInvoice(invoiceId), getOrder(id), cancelOrder(id) -> n (pending|paid -> cancelled),
//      otherPaidGeneral(slug, excludeId) -> n, endTier(slug) -> n, shortenTo(slug, startIso, endIso, nowIso) -> n, now() -> ms,
//      getSubscription(id) -> {status}|null, cancelSubscription(id, idempotencyKey) (no proration, no refund: the refund already happened) }
// A full refund / lost dispute of a General SUBSCRIPTION payment also cancels that order's own Stripe subscription, once, so the customer is not billed again for a plan we just ended
// (partial refunds never cancel). A failed cancel is needs_review (the order stays cancelled; the event is still answered 200 so Stripe does not retry-storm).
const GENERAL = (item) => typeof item === 'string' && item.indexOf('general_') === 0;
const review = (reason, extra) => ({ status: 200, outcome: 'needs_review', detail: { reason, ...(extra || {}) } });
function invoicePeriod(inv) {
  const lines = (inv && inv.lines && inv.lines.data) || []; let start = null, end = null;
  for (const l of lines) { const p = l && l.period; if (!p) continue; if (typeof p.end === 'number' && (end === null || p.end > end)) end = p.end; if (typeof p.start === 'number' && (start === null || p.start < start)) start = p.start; }
  return start !== null && end !== null ? { start, end } : null;
}
export function planRefundCandidate(event) {
  const t = event && event.type, o = (event && event.data && event.data.object) || {};
  return t === 'charge.refunded' || (t === 'charge.dispute.closed' && o.status === 'lost');
}
// Two passes (a Dekker-style fence, no lock needed): a refund that finds the payment NOT yet paid writes the hold (committed) and then evaluates the whole payment AGAIN from scratch.
// - If the paid handler's grant committed before that second read, the second pass sees it and takes the full refund path (cancel only that order, end General only when no other paid General remains).
// - Otherwise the grant commits after the hold, and the paid handler's own re-check after granting (reconcileHeld) sees the hold and replays the stored refund event through this same function.
// Either way a payment that is refunded and granted ends refunded, whichever of the two steps lands first.
const RETRY = Symbol('retry-after-hold');
export async function handlePlanRefund(event, d) {
  const first = await refundPass(event, d, false);
  return first === RETRY ? refundPass(event, d, true) : first;
}
async function refundPass(event, d, second) {
  if (!planRefundCandidate(event)) return null;
  const o = event.data.object, dispute = event.type === 'charge.dispute.closed';
  let charge = o;
  if (dispute) { const cid = typeof o.charge === 'string' ? o.charge : (o.charge && o.charge.id); if (!cid) return null; charge = await d.getCharge(cid); if (!charge) throw new Error('charge ' + cid + ' unavailable'); }   // never guess "not a plan payment": a 500 makes Stripe retry
  const m = charge.metadata || {};
  // which plan_orders row does this payment belong to? one-time payments carry plan_order_id on the charge (copied from the PaymentIntent metadata); a subscription payment is found through its invoice
  let order = null, period = null, isPlan = false, baseId = null, invSub = null;
  // Not yet paid on our side: remember THIS payment's identity (durable; a failure throws -> 500, Stripe retries) before answering needs_review, so its later paid event grants nothing.
  const held = async (reason, extra) => {
    const refs = refsOf(charge.invoice, charge.payment_intent, charge.id, order && order.stripe_session_id);
    if (d.holdPayment && refs.length) await d.holdPayment(refs, order ? order.id : null, reason, minimalEvent(event));
    if (!second && d.holdPayment && refs.length) return RETRY;          // the hold is committed: look at the payment again before answering
    return review(reason, { ...(extra || {}), held: refs });
  };
  if (typeof m.plan_order_id === 'string' && /^\d{1,15}$/.test(m.plan_order_id)) { isPlan = true; order = await d.getOrder(Number(m.plan_order_id)); }
  else if (typeof charge.invoice === 'string' && charge.invoice) {
    const inv = await d.getInvoice(charge.invoice); period = invoicePeriod(inv);
    const imeta = inv && invoicePlanMeta(inv); if (imeta && /^\d{1,15}$/.test(String(imeta.plan_order_id))) baseId = Number(imeta.plan_order_id);
    invSub = inv && (typeof inv.subscription === 'string' ? inv.subscription : (inv.subscription && inv.subscription.id)) || null;
    const row = await d.findByInvoice(charge.invoice);                       // a renewal: its own paid row
    if (!inv && !row) throw new Error('invoice ' + charge.invoice + ' unavailable');   // cannot tell a plan payment from anything else: 500, Stripe retries, never a silent fall-through to the ticket path
    if (row) { isPlan = true; order = await d.getOrder(row.id); }
    else {
      const im = inv && invoicePlanMeta(inv);
      if (im && typeof im.plan_order_id === 'string' && /^\d{1,15}$/.test(im.plan_order_id)) {
        isPlan = true;
        // No renewal row for this invoice. It maps to the BASE order only when it is that order's FIRST invoice (billing_reason subscription_create) of the order's OWN subscription (handleInvoicePaid's boundary).
        // A renewal refunded before its invoice.paid was recorded is anything else: needs_review, nothing cancelled, no tier change (the later invoice.paid would otherwise grant it).
        const cand = await d.getOrder(Number(im.plan_order_id));
        if (inv.billing_reason === 'subscription_create' && cand && cand.mode === 'subscription' && typeof cand.stripe_subscription_id === 'string' && cand.stripe_subscription_id === invSub
          && (typeof im.profile_slug !== 'string' || im.profile_slug === cand.profile_slug) && (typeof im.owner_id !== 'string' || im.owner_id === cand.owner_id)) order = cand;
        else if (inv.billing_reason === 'subscription_create' && cand && cand.mode === 'subscription' && cand.status === 'pending') order = cand;   // the first payment was never confirmed: handled below as billing_not_confirmed
        else return await held('renewal_refund_not_matched_to_a_paid_invoice', { charge: charge.id, invoice: charge.invoice, billing_reason: inv.billing_reason || null });
      }
    }
  }
  if (!isPlan) return null;                                                  // not a plan payment: tickets / VS / unknown keep their current handling
  if (!order) return review('plan_order_not_found', { charge: charge.id });
  if ((typeof m.profile_slug === 'string' && m.profile_slug !== order.profile_slug) || (typeof m.owner_id === 'string' && m.owner_id !== order.owner_id) || (typeof charge.amount === 'number' && charge.amount !== order.cents)) return review('charge_does_not_match_order', { charge: charge.id, order: order.id });
  if (!dispute && charge.refunded !== true) return review('partial_refund', { charge: charge.id, order: order.id, amount_refunded: charge.amount_refunded });
  // A verified FULL refund / lost dispute of this payment: write the durable hold for its ids BEFORE anything else changes (paid or not), so a paid handler that is mid-grant or retried later sees it and
  // can never leave the payment granted (see settleIfRefunded / reconcileHeld). Idempotent; a failed write throws -> 500, nothing acknowledged.
  { const refs = refsOf(charge.invoice, charge.payment_intent, charge.id, order.stripe_session_id); if (d.holdPayment && refs.length) await d.holdPayment(refs, order.id, dispute ? 'dispute_lost' : 'refund', minimalEvent(event)); }
  // The row is cancelled FIRST and the follow-ups (end the tier, cancel the subscription) run after it, each one idempotent. So a replay of the same refund or dispute (a 500 after the row was
  // cancelled, or a manual replay after a failed subscription cancel) cancels nothing new but RE-RUNS the follow-ups. "Was paid" = paid now, or cancelled with a payment trace (a renewal row, or a base
  // order that recorded its subscription id), so a never-paid or manually cancelled pending row never touches the tier.
  const wasPaid = order.status === 'paid' || (order.status === 'cancelled' && !!(order.stripe_invoice_id || order.stripe_subscription_id));
  // A subscription order whose payment was never confirmed (still pending): do not report the refund as completed and do not touch the row or the subscription blindly; a person decides.
  if (order.status !== 'cancelled' && !wasPaid && (order.mode === 'subscription' || GENERAL(order.item))) return await held('billing_not_confirmed', { charge: charge.id, order: order.id, status: order.status });
  let fresh = false;
  if (order.status !== 'cancelled') { fresh = (await d.cancelOrder(order.id)) > 0; }
  if (!fresh && order.status !== 'cancelled' && (await d.getOrder(order.id)).status !== 'cancelled') return review('could_not_cancel', { order: order.id });
  const detail = { order: order.id, via: dispute ? 'dispute_lost' : 'refund', tier: 'unchanged' };
  // a pending row never granted anything; only a PAID General order can hold an entitlement
  if (wasPaid && GENERAL(order.item)) {
    if ((await d.otherPaidGeneral(order.profile_slug, order.id)) === 0) { if ((await d.endTier(order.profile_slug)) > 0) detail.tier = 'ended'; }
    else if (period && (await d.shortenTo(order.profile_slug, new Date(period.start * 1000).toISOString(), new Date(period.end * 1000).toISOString(), new Date(d.now()).toISOString())) > 0) detail.tier = 'shortened';
  }
  // stop the billing too: the subscription this payment belongs to (a renewal row belongs to its base order's subscription), only if it is the order's own and not already cancelled
  if (wasPaid && GENERAL(order.item) && (order.mode === 'subscription' || baseId !== null)) {
    const base = baseId !== null && baseId !== order.id ? await d.getOrder(baseId) : order;
    const sub = base && base.mode === 'subscription' ? base.stripe_subscription_id : null;
    if (!sub || !invSub || sub !== invSub || base.profile_slug !== order.profile_slug) return { status: 200, outcome: 'needs_review', detail: { ...detail, reason: 'subscription_not_cancelled_unverified', subscription_on_order: sub || null } };
    try {
      const cur = await d.getSubscription(sub);
      if (!cur) throw new Error('subscription not readable');
      if (cur.status === 'canceled') detail.subscription = 'already_canceled';
      else { await d.cancelSubscription(sub, 'kilrefundcancel:' + base.id); detail.subscription = 'canceled'; }
    } catch (_e) { return { status: 200, outcome: 'needs_review', detail: { ...detail, reason: 'subscription_cancel_failed', subscription: sub } }; }
  }
  // a replay that had nothing left to do is a duplicate; one that finished the job is a refund
  if (!fresh && detail.tier === 'unchanged' && detail.subscription !== 'canceled') return { status: 200, outcome: 'plan_refund_duplicate', detail: { order: order.id } };
  return { status: 200, outcome: 'plan_refunded', detail };
}
