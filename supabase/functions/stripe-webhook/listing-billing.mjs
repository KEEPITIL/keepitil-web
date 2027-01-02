// DRAFT (not wired into index.ts yet; wiring is KODE's call at deploy). Maps Stripe events for listing subscriptions to the
// activate_listing_subscription RPC arguments. Pure: no network. Other events (tickets, refunds, disputes) return null and fall through to webhook.mjs.
const isListing = (o) => !!(o && o.metadata && o.metadata.claim_id && (o.metadata.kind === 'venue' || o.metadata.kind === 'brand') && o.metadata.slug);
const iso = (s) => (typeof s === 'number' ? new Date(s * 1000).toISOString() : null);
const STATUS = { active: 'active', trialing: 'trialing', past_due: 'past_due', unpaid: 'unpaid', canceled: 'canceled', incomplete: 'incomplete', incomplete_expired: 'canceled', paused: 'past_due' };

// priceMap (optional) = { <stripe price id>: { tier: 'general'|'prime', plan: 'monthly'|'yearly' } }, built from the STRIPE_PRICE_* secrets.
// The subscription's CURRENT price wins over checkout metadata, so a Customer Portal switch (Prime -> General) changes the tier. Unknown price = metadata, else general.
const priceOf = (sub) => { const it = sub && sub.items && sub.items.data && sub.items.data[0]; return it && it.price && it.price.id; };
export function priceMapFromEnv(env) {
  const m = {};
  for (const kind of ['VENUE', 'BRAND']) for (const [tier, mid] of [['general', ''], ['prime', '_PRIME']]) for (const plan of ['monthly', 'yearly']) {
    const id = env['STRIPE_PRICE_' + kind + mid + '_' + plan.toUpperCase()]; if (id) m[id] = { tier, plan };
  }
  return m;
}

/** @returns {null | {fn:'activate_listing_subscription', args:object}} */
export function listingRpc(event, subscription /* a retrieved Stripe Subscription, for checkout.session.completed */, priceMap = {}) {
  const o = event && event.data && event.data.object;
  if (!o) return null;
  const base = (sub, md) => { const hit = priceMap[priceOf(sub)]; return ({
    p_event_id: event.id, p_event_type: event.type, p_claim_id: md.claim_id, p_kind: md.kind, p_slug: md.slug, p_user: md.user_id,
    p_plan: hit ? hit.plan : md.plan === 'yearly' ? 'yearly' : 'monthly', p_tier: hit ? hit.tier : md.tier === 'prime' ? 'prime' : 'general', p_customer: (sub && sub.customer) || o.customer || null, p_subscription: (sub && sub.id) || o.subscription || o.id,
    p_status: STATUS[sub && sub.status] || 'incomplete', p_period_end: iso(sub && sub.current_period_end), p_cancel_at_end: !!(sub && sub.cancel_at_period_end),
  }); };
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

/** Prime slot events (ranked placement per county/city). The slot comes ONLY from the subscription metadata our checkout wrote (prime_slot=1); the amount is what Stripe
 *  actually charges (the subscription item's unit_amount). The database re-checks owner + amount against the grid and never writes the ownership table.
 *  @returns {null | {fn:'activate_listing_prime_slot', args:object}} */
export function primeSlotRpc(event, subscription /* retrieved Subscription, for checkout.session.completed */) {
  const o = event && event.data && event.data.object;
  if (!o) return null;
  const sub = event.type === 'checkout.session.completed' ? subscription : (event.type === 'customer.subscription.deleted' ? { ...o, status: 'canceled' } : o);
  const md = (o.metadata && o.metadata.prime_slot === '1') ? o.metadata : (sub && sub.metadata && sub.metadata.prime_slot === '1' ? sub.metadata : null);
  if (!md || !(md.kind === 'venue' || md.kind === 'brand') || !md.slug || !md.user_id) return null;
  if (event.type === 'checkout.session.completed') { if (o.mode !== 'subscription' || (o.payment_status && o.payment_status !== 'paid' && o.payment_status !== 'no_payment_required')) return null; }
  else if (!(event.type === 'customer.subscription.updated' || event.type === 'customer.subscription.deleted' || event.type === 'customer.subscription.created')) return null;
  const it = sub && sub.items && sub.items.data && sub.items.data[0];
  return { fn: 'activate_listing_prime_slot', args: {
    p_event_id: event.id, p_event_type: event.type, p_kind: md.kind, p_slug: md.slug, p_user: md.user_id, p_area_type: md.area_type, p_area_key: md.area_key, p_rank: Number(md.rank), p_plan: md.plan,
    p_subscription: (sub && sub.id) || o.subscription || o.id, p_amount_cents: it && it.price && Number.isInteger(it.price.unit_amount) ? it.price.unit_amount : null,
    p_status: STATUS[sub && sub.status] || 'incomplete', p_period_end: iso(sub && sub.current_period_end), p_cancel_at_end: !!(sub && sub.cancel_at_period_end),
  } };
}
