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
    setTier: (slug, untilIso) => applyTier({
      // only when the stored period is empty or earlier: a delayed older renewal never shortens a newer paid period
      extendUntil: async (s, until) => n(await sb.from('profile_meta').update({ plan_tier: 'general', plan_paid_until: until }).eq('slug', s)
        .or(`plan_paid_until.is.null,plan_paid_until.lt.${until}`).select('slug')),
      setGeneral: async (s) => { const { error } = await sb.from('profile_meta').update({ plan_tier: 'general' }).eq('slug', s); if (error) throw new Error(error.message); },
    }, slug, untilIso),
  };
}
