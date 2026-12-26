// The database side of plan-order payments, kept apart from index.ts so tests/webhook-plan-sql.pglite.test.mjs can run these exact supabase-js
// chains against Postgres. Every write is ONE conditional UPDATE (atomic): see guardedMarkPaid / applyTier in plan-order.mjs for the rules.
import { guardedMarkPaid, applyTier } from './plan-order.mjs';
export function makePlanDb(sb) {
  const n = ({ data, error }) => { if (error) throw new Error(error.message); return (data || []).length; };
  return {
    markPaid: (id, amount, sessionId, meta) => guardedMarkPaid({
      // the order's own linked session only (idempotent: a retry re-matches the paid row)
      updateLinked: async (oid, amt, sid) => n(await sb.from('plan_orders').update({ status: 'paid' })
        .eq('id', oid).in('status', ['pending', 'paid']).eq('cents', amt ?? -1).eq('stripe_session_id', sid).select('id')),
      // an order with NO linked session whose metadata matches exactly; a row linked to another session is never touched
      updateOrphan: async (oid, amt, sid, slug, item, ownerId) => {
        let q = sb.from('plan_orders').update({ status: 'paid', stripe_session_id: sid })
          .eq('id', oid).eq('status', 'pending').is('stripe_session_id', null).eq('cents', amt ?? -1).eq('profile_slug', slug).eq('item', item);
        if (ownerId) q = q.eq('owner_id', ownerId);
        return n(await q.select('id'));
      },
    }, id, amount, sessionId, meta),
    // Stripe subscription id of a General order, recorded once from checkout.session.completed and never overwritten (needs 2026-12-25-plan-orders-subscription-id.sql).
    linkSubscription: async (id, sub) => n(await sb.from('plan_orders').update({ stripe_subscription_id: sub }).eq('id', id).is('stripe_subscription_id', null).select('id')),
    // The order a renewal refers to, plus whether a NEWER paid subscription order for the same profile has replaced it.
    findOrder: async (id) => {
      const { data, error } = await sb.from('plan_orders').select('id,owner_id,profile_slug,item,mode,status,stripe_subscription_id').eq('id', id).maybeSingle();
      if (error) throw new Error(error.message);
      if (!data) return null;
      const r = await sb.from('plan_orders').select('id').eq('profile_slug', data.profile_slug).eq('mode', 'subscription').eq('status', 'paid').gt('id', data.id).not('stripe_subscription_id', 'is', null).neq('stripe_subscription_id', data.stripe_subscription_id ?? '');
      if (r.error) throw new Error(r.error.message);
      return { ...data, superseded: (r.data || []).length > 0 };
    },
    // only when the stored period is empty or earlier: a delayed older renewal never shortens a newer paid period, and the tier is set General only together with a real extension
    setTier: (slug, untilIso) => applyTier({
      extendUntil: async (s, until) => n(await sb.from('profile_meta').update({ plan_tier: 'general', plan_paid_until: until }).eq('slug', s)
        .or(`plan_paid_until.is.null,plan_paid_until.lt.${until}`).select('slug')),
    }, slug, untilIso),
    // ── refunds (see handlePlanRefund in plan-order.mjs) ──
    getOrder: async (id) => {
      const { data, error } = await sb.from('plan_orders').select('id,owner_id,profile_slug,item,cents,status,mode,stripe_session_id,stripe_subscription_id,stripe_invoice_id').eq('id', id).maybeSingle();
      if (error) throw new Error(error.message); return data || null;
    },
    // Refund-before-paid holds (needs 2026-12-27-plan-payment-holds.sql). holdPayment is idempotent (a repeated ref is fine) and throws on any other error.
    holdPayment: async (refs, orderId, reason, event) => {
      for (const ref of refs) {
        const { error } = await sb.from('plan_payment_holds').insert({ ref, order_id: orderId, reason, event: event || null }).select('ref');
        if (error && error.code !== '23505') throw new Error(error.message);
      }
    },
    heldPayment: async (refs) => {
      if (!refs.length) return [];
      const { data, error } = await sb.from('plan_payment_holds').select('ref,event').in('ref', refs);
      if (error) throw new Error(error.message); return data || [];
    },
    findByInvoice: async (invoiceId) => {
      const { data, error } = await sb.from('plan_orders').select('id,status').eq('stripe_invoice_id', invoiceId).maybeSingle();
      if (error) throw new Error(error.message); return data || null;
    },
    // pending or paid -> cancelled (a cancelled row is left alone, so a repeated event changes nothing); a cancelled row can no longer be marked paid
    cancelOrder: async (id) => n(await sb.from('plan_orders').update({ status: 'cancelled' }).eq('id', id).in('status', ['pending', 'paid']).select('id')),
    // other paid, non-cancelled General orders of the profile (the base order and every renewal row count)
    otherPaidGeneral: async (slug, excludeId) => {
      const r = await sb.from('plan_orders').select('id').eq('profile_slug', slug).eq('status', 'paid').in('item', ['general_monthly', 'general_yearly']).neq('id', excludeId);
      if (r.error) throw new Error(r.error.message); return (r.data || []).length;
    },
    // no paid General order is left: back to free with no period (only a General profile is touched)
    endTier: async (slug) => n(await sb.from('profile_meta').update({ plan_tier: 'free', plan_paid_until: null }).eq('slug', slug).eq('plan_tier', 'general').select('slug')),
    // the refunded period was the latest one (the paid period ends inside it): cut back to its start. Then lapse the tier if the profile sits AT that cut-back point and it is already past.
    // The lapse runs on EVERY call (also when the cut-back changed 0 rows because an earlier attempt already did it) and its error is checked, so a failure between the two statements throws
    // (the webhook answers 500) and the retry finishes the job.
    shortenTo: async (slug, startIso, endIso, nowIso) => {
      const c = n(await sb.from('profile_meta').update({ plan_paid_until: startIso }).eq('slug', slug).eq('plan_tier', 'general').lte('plan_paid_until', endIso).gt('plan_paid_until', startIso).select('slug'));
      const lapsed = startIso <= nowIso ? n(await sb.from('profile_meta').update({ plan_tier: 'free' }).eq('slug', slug).eq('plan_tier', 'general').eq('plan_paid_until', startIso).select('slug')) : 0;
      return c + lapsed;
    },
  };
}
