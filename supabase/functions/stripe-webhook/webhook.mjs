// stripe-webhook v54: the ticket, refund and dispute logic, kept pure so it can be tested without Stripe or Supabase.
// NOT deployed by merging the site. The live function is v53 (snapshot: docs/money-build/stripe-webhook-v53/index.ts.txt).
// index.ts verifies the Stripe signature exactly as v53 did, keeps the wifi-remote (remove_ads) and VS-entry branches unchanged,
// and hands every other event to handle() below with real dependencies.
//
// What v54 fixes against v53 (all found reading the live v53 source on 2026-12-03):
//  1. Tickets were issued on checkout.session.completed even when payment_status was "unpaid" (bank debits and other delayed
//     methods). v54 issues them only when the session is paid, and again on checkout.session.async_payment_succeeded.
//  2. ANY refund event (charge.refunded, or charge.refund.updated with any status, even "failed") marked EVERY order row of the
//     payment refunded. v54: a full refund flips all rows; a partial refund flips only the row named in the refund's
//     metadata.order_id (what the organizer-refund function sets), and only once the refund has succeeded; a refund that later
//     fails puts the row back; a partial refund it cannot map is recorded for review and changes nothing.
//  3. Refund database errors were logged and answered 200, so Stripe never retried them. v54 answers 500 (every RPC is idempotent).
//  4. Disputes were ignored. v54 records them on the order rows; a lost dispute releases the seats like a refund.
//  5. Nothing recorded what Stripe sent. v54 keeps a ledger row per event id (stripe_webhook_events), including overselling alerts.
//  6. Seat holds (create-checkout v61 puts metadata.hold_id on the session): released when the order is fulfilled, the session
//     expires or a delayed payment fails. A release that fails is only logged: the hold lapses on its own after 35 minutes.

const ok = (body) => ({ status: 200, body: body || 'ok' });
const fail = (body) => ({ status: 500, body: body || 'error' });
const str = (v) => (typeof v === 'string' && v ? v : null);
const posInt = (v) => { const n = typeof v === 'number' ? v : (typeof v === 'string' && /^\d{1,15}$/.test(v) ? Number(v) : NaN); return Number.isSafeInteger(n) && n > 0 ? n : null; };

export const REFUND_EVENTS = ['charge.refund.updated', 'refund.created', 'refund.updated', 'refund.failed'];
export const DISPUTE_EVENTS = ['charge.dispute.created', 'charge.dispute.updated', 'charge.dispute.closed', 'charge.dispute.funds_withdrawn', 'charge.dispute.funds_reinstated'];

export function sessionPaid(s) { return !!s && (s.payment_status === 'paid' || s.payment_status === 'no_payment_required'); }

// metadata.items is written by create-checkout as [{t: tier id, q: quantity, u: unit price in cents}]
export function parseItems(raw) {
  let items;
  try { items = JSON.parse(typeof raw === 'string' ? raw : '[]'); } catch (e) { return null; }
  if (!Array.isArray(items) || !items.length || items.length > 20) return null;
  const out = [];
  for (const it of items) {
    if (!it || typeof it !== 'object') return null;
    const t = posInt(it.t), q = posInt(it.q), u = Number.isSafeInteger(it.u) && it.u >= 0 ? it.u : null;
    if (!t || !q || q > 100 || u === null) return null;
    out.push({ t: t, q: q, u: u });
  }
  return out;
}

// Which path an event takes. 'remove_ads' and 'vs_entry' are handled in index.ts exactly as in v53.
export function classify(event) {
  const type = event && event.type;
  const o = (event && event.data && event.data.object) || {};
  const m = o.metadata || {};
  if (type === 'checkout.session.completed' || type === 'checkout.session.async_payment_succeeded') {
    const completed = type === 'checkout.session.completed';
    if (m.product === 'remove_ads') return completed ? 'remove_ads' : 'ignore';
    if (m.vs_entry_id) return completed ? 'vs_entry' : 'ignore';
    if (m.event_id) return sessionPaid(o) ? 'tickets' : 'tickets_awaiting_payment';
    return 'ignore';
  }
  if (type === 'checkout.session.async_payment_failed') return m.event_id ? 'tickets_payment_failed' : 'ignore';
  if (type === 'checkout.session.expired') return m.event_id ? 'tickets_expired' : 'ignore';
  if (type === 'charge.refunded') return 'charge_refunded';
  if (REFUND_EVENTS.indexOf(type) >= 0) return 'refund_object';
  if (DISPUTE_EVENTS.indexOf(type) >= 0) return 'dispute';
  return 'ignore';
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
// never fails the event: a hold that is not released lapses by itself
async function releaseHold(s, deps) {
  const h = s && s.metadata && s.metadata.hold_id;
  if (typeof h !== 'string' || !UUID.test(h)) return null;
  try { const r = await deps.rpc('kil_release_ticket_hold', { p_hold: h }); if (r && r.error) { deps.log('hold release failed'); return 'release_failed'; } return 'released'; } catch (e) { deps.log('hold release failed'); return 'release_failed'; }
}

async function rpc(deps, name, args) {
  const r = await deps.rpc(name, args);
  if (r && r.error) { const e = new Error(name + ' failed'); e.rpcMessage = String(r.error.message || r.error); throw e; }
  return r ? r.data : null;
}

async function fulfilTickets(event, s, deps) {
  const eventId = posInt(s.metadata && s.metadata.event_id);
  const items = parseItems(s.metadata && s.metadata.items);
  if (!eventId || !items) { await deps.ledger(event, 'needs_review', { reason: 'bad_ticket_metadata', session: s.id }); return ok(); }
  const pi = str(s.payment_intent);
  let appFee = null, destination = null;
  if (pi) {
    try { const p = await deps.paymentIntent(pi); if (p) { appFee = Number.isSafeInteger(p.application_fee_amount) ? p.application_fee_amount : null; destination = str(p.transfer_data && p.transfer_data.destination); } } catch (e) { deps.log('could not read payment intent'); }
  }
  const data = await rpc(deps, 'fulfill_ticket_order', {
    p_session_id: s.id, p_payment_intent: pi, p_event_id: eventId, p_items: items,
    p_buyer_email: (s.customer_details && s.customer_details.email) || s.customer_email || null,
    p_app_fee_cents: appFee, p_organizer_acct: destination,
  });
  if (!data || data.ok !== true) { await deps.ledger(event, 'needs_review', { reason: (data && data.error) || 'fulfil_not_ok', session: s.id, event_id: eventId }); return ok(); }
  const detail = { session: s.id, event_id: eventId, inserted: data.inserted, skipped_duplicate: data.skipped_duplicate, event_status: data.event_status };
  const hold = await releaseHold(s, deps); if (hold) detail.hold = hold;
  // R12: the buyer's ticket email (ticket-email.mjs), only for rows THIS delivery inserted, so a Stripe retry never sends it twice.
  // Off unless index.ts passes deps.ticketEmail (TICKET_EMAIL_ENABLED). Its outcome goes in the ledger; it never fails the event.
  if (data.inserted > 0 && Array.isArray(data.qr_tokens) && data.qr_tokens.length && typeof deps.ticketEmail === 'function') {
    try { detail.email = await deps.ticketEmail({ session: s.id, event_id: eventId, to: (s.customer_details && s.customer_details.email) || s.customer_email || null, qr_tokens: data.qr_tokens }); }
    catch (e) { detail.email = 'failed'; deps.log('ticket email failed'); }
  }
  // A paid order is never dropped, but two buyers can pay for the last seats at the same time: say so loudly.
  let outcome = data.event_status && data.event_status !== 'published' ? 'fulfilled_event_not_published' : 'fulfilled';
  if (data.inserted > 0) {
    const rows = await deps.tiers(items.map((i) => i.t)).catch(() => null);
    const over = (rows || []).filter((r) => r && r.qty_total !== null && r.qty_total !== undefined && Number(r.qty_sold) > Number(r.qty_total));
    if (over.length) { outcome = 'oversold'; detail.oversold = over.map((r) => ({ tier: r.id, sold: r.qty_sold, total: r.qty_total })); deps.log('OVERSOLD ' + JSON.stringify(detail.oversold)); }
  }
  await deps.ledger(event, outcome, detail);
  return ok();
}

// one refund that carries metadata.order_id -> that row only
async function refundRow(refund, pi, deps) {
  const orderId = posInt(refund.metadata && refund.metadata.order_id);
  if (!orderId || !pi || !str(refund.id)) return { mapped: false };
  const data = await rpc(deps, 'refund_ticket_order_row', { p_order_id: orderId, p_payment_intent: pi, p_refund_id: refund.id, p_amount_cents: Number.isSafeInteger(refund.amount) ? refund.amount : null });
  return { mapped: !!(data && data.ok === true), order_id: orderId, result: data };
}

async function chargeRefunded(event, charge, deps) {
  const pi = str(charge.payment_intent);
  if (!pi) { await deps.ledger(event, 'ignored', { reason: 'no_payment_intent', charge: charge.id }); return ok(); }
  if (charge.refunded === true) {
    const t = await rpc(deps, 'refund_ticket_order', { p_session_id: null, p_payment_intent: pi });
    const v = await rpc(deps, 'vs_refund_entry_payment', { p_session_id: null, p_payment_intent: pi });
    await deps.ledger(event, 'refunded_full', { payment_intent: pi, ticket_rows: t && t.refunded_rows, vs_rows: v && v.refunded_rows });
    return ok();
  }
  // partial: map each succeeded refund to its order row; never flip rows we cannot name
  const refunds = await deps.listRefunds(charge.id);
  if (!Array.isArray(refunds)) return fail('could not list refunds');
  const mapped = [], unmapped = [];
  for (const r of refunds) {
    if (!r || r.status !== 'succeeded') continue;
    const res = await refundRow(r, pi, deps);
    (res.mapped ? mapped : unmapped).push({ refund: r.id, amount: r.amount, order_id: res.order_id || null });
  }
  // VS entry fees: v53 revoked the entitlement on any charge.refunded; that is kept.
  const v = await rpc(deps, 'vs_refund_entry_payment', { p_session_id: null, p_payment_intent: pi });
  const vsRows = v && v.refunded_rows;
  await deps.ledger(event, unmapped.length && !vsRows ? 'needs_review' : 'refunded_partial', { payment_intent: pi, amount_refunded: charge.amount_refunded, mapped: mapped, unmapped: unmapped, vs_rows: vsRows });
  return ok();
}

async function refundObject(event, refund, deps) {
  const pi = str(refund.payment_intent);
  if (refund.status === 'succeeded') {
    const res = await refundRow(refund, pi, deps);
    await deps.ledger(event, res.mapped ? 'refunded_row' : 'refund_not_mapped', { refund: refund.id, payment_intent: pi, order_id: res.order_id || null, result: res.result || null });
    return ok();
  }
  if (refund.status === 'failed' || refund.status === 'canceled') {
    const data = str(refund.id) ? await rpc(deps, 'revert_ticket_refund_row', { p_refund_id: refund.id }) : null;
    await deps.ledger(event, 'refund_reverted', { refund: refund.id, payment_intent: pi, rows: data && data.reverted_rows, failure_reason: refund.failure_reason || null });
    return ok();
  }
  await deps.ledger(event, 'refund_' + String(refund.status || 'unknown').slice(0, 40), { refund: refund.id, payment_intent: pi });
  return ok();
}

async function dispute(event, d, deps) {
  const pi = str(d.payment_intent);
  if (!pi) { await deps.ledger(event, 'needs_review', { reason: 'dispute_without_payment_intent', dispute: d.id, charge: d.charge }); return ok(); }
  const status = String(d.status || 'unknown').slice(0, 40);
  const m = await rpc(deps, 'mark_ticket_dispute', { p_payment_intent: pi, p_dispute_id: str(d.id), p_status: status });
  const detail = { dispute: d.id, payment_intent: pi, status: status, reason: d.reason || null, amount: d.amount, rows: m && m.rows };
  if (event.type === 'charge.dispute.closed' && status === 'lost') {
    const t = await rpc(deps, 'refund_ticket_order', { p_session_id: null, p_payment_intent: pi });
    const v = await rpc(deps, 'vs_refund_entry_payment', { p_session_id: null, p_payment_intent: pi });
    detail.released_rows = t && t.refunded_rows; detail.vs_rows = v && v.refunded_rows;
  }
  await deps.ledger(event, 'dispute_' + status, detail);
  return ok();
}

// deps: rpc(name, args) -> {data, error}; paymentIntent(id) -> PaymentIntent|null; listRefunds(chargeId) -> Refund[]|null;
//       ticketEmail(ctx) -> Promise<outcome> (optional; R12, ticket-email.mjs)
//       tiers(ids) -> Promise<[{id, qty_total, qty_sold}]>; ledger(event, outcome, detail) -> Promise (never throws); log(msg)
export async function handle(event, deps) {
  const kind = classify(event);
  const o = (event && event.data && event.data.object) || {};
  try {
    switch (kind) {
      case 'tickets': return await fulfilTickets(event, o, deps);
      case 'tickets_awaiting_payment': await deps.ledger(event, 'awaiting_payment', { session: o.id, payment_status: o.payment_status || null }); return ok();
      case 'tickets_payment_failed': await deps.ledger(event, 'payment_failed', { session: o.id, hold: await releaseHold(o, deps) }); return ok();
      case 'tickets_expired': await deps.ledger(event, 'session_expired', { session: o.id, hold: await releaseHold(o, deps) }); return ok();
      case 'charge_refunded': return await chargeRefunded(event, o, deps);
      case 'refund_object': return await refundObject(event, o, deps);
      case 'dispute': return await dispute(event, o, deps);
      default: await deps.ledger(event, 'ignored', {}); return ok();
    }
  } catch (e) {
    // 500 makes Stripe retry; every RPC above is idempotent. The reason stays in our logs, not in the response.
    deps.log('webhook ' + kind + ' failed: ' + (e && (e.rpcMessage || e.message)));
    return fail(kind + ' failed');
  }
}
