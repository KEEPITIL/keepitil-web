// DRAFT (not wired into index.ts yet; wiring is KODE's call at deploy). Maps Stripe events for listing subscriptions to the
// activate_listing_subscription RPC arguments. Pure: no network. Other events (tickets, refunds, disputes) return null and fall through to webhook.mjs.
const isListing = (o) => !!(o && o.metadata && o.metadata.claim_id && (o.metadata.kind === 'venue' || o.metadata.kind === 'brand') && o.metadata.slug);
const iso = (s) => (typeof s === 'number' ? new Date(s * 1000).toISOString() : null);
const STATUS = { active: 'active', trialing: 'trialing', past_due: 'past_due', unpaid: 'unpaid', canceled: 'canceled', incomplete: 'incomplete', incomplete_expired: 'canceled', paused: 'past_due' };

/** @returns {null | {fn:'activate_listing_subscription', args:object}} */
export function listingRpc(event, subscription /* a retrieved Stripe Subscription, for checkout.session.completed */) {
  const o = event && event.data && event.data.object;
  if (!o) return null;
  const base = (sub, md) => ({
    p_event_id: event.id, p_event_type: event.type, p_claim_id: md.claim_id, p_kind: md.kind, p_slug: md.slug, p_user: md.user_id,
    p_plan: md.plan === 'yearly' ? 'yearly' : 'monthly', p_customer: (sub && sub.customer) || o.customer || null, p_subscription: (sub && sub.id) || o.subscription || o.id,
    p_status: STATUS[sub && sub.status] || 'incomplete', p_period_end: iso(sub && sub.current_period_end), p_cancel_at_end: !!(sub && sub.cancel_at_period_end),
  });
  if (event.type === 'checkout.session.completed' && o.mode === 'subscription' && isListing(o)) {
    if (o.payment_status && o.payment_status !== 'paid' && o.payment_status !== 'no_payment_required') return null;
    return { fn: 'activate_listing_subscription', args: base(subscription || { id: o.subscription, customer: o.customer, status: 'active' }, o.metadata) };
  }
  if ((event.type === 'customer.subscription.updated' || event.type === 'customer.subscription.deleted' || event.type === 'customer.subscription.created') && isListing(o)) {
    const sub = event.type === 'customer.subscription.deleted' ? { ...o, status: 'canceled' } : o;
    return { fn: 'activate_listing_subscription', args: base(sub, o.metadata) };
  }
  return null; /* invoice.* events carry no metadata here: the subscription.updated that follows them is what changes the status */
}
