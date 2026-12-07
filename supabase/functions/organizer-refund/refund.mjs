// organizer-refund: an event host refunds ONE paid order of their OWN event. UNDEPLOYED. It moves real money when it runs against live keys,
// so it ships OFF (ORGANIZER_REFUNDS_ENABLED must be exactly "true") and Joe decides when it is switched on and deployed.
// Flow: user JWT -> who they are -> the order and its event (service role, read only) -> owner check -> Stripe refund of the TICKET amount only (reverse_transfer; the buyer's service fee is non-refundable, as the published fee copy says)
//       -> the existing stripe-webhook charge.refunded handler calls refund_ticket_order, which flips the order to 'refunded' and releases the seats. This function never writes the database.
// Test mode: run it with an sk_test_ key and a test-mode order; the function refuses any other key shape unless ORGANIZER_REFUNDS_LIVE_OK is "true".
const CORS = { 'access-control-allow-origin': '*', 'access-control-allow-headers': 'authorization, content-type', 'access-control-allow-methods': 'POST, OPTIONS' };
function json(body, status) { return new Response(JSON.stringify(body), { status: status, headers: Object.assign({ 'content-type': 'application/json' }, CORS) }); }
const sb = (env, path, token) => fetch0(env.SUPABASE_URL + '/rest/v1/' + path, { headers: { apikey: env.SUPABASE_SERVICE_ROLE_KEY, Authorization: 'Bearer ' + (token || env.SUPABASE_SERVICE_ROLE_KEY) } });
let fetch0 = (u, i) => fetch(u, i);

export async function handleRefund(req, env, fetchImpl) {
  fetch0 = fetchImpl || fetch;
  if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: CORS });
  if (req.method !== 'POST') return json({ error: 'method' }, 405);
  if (env.ORGANIZER_REFUNDS_ENABLED !== 'true') return json({ error: 'refunds_disabled', message: 'Refunds from the dashboard are not switched on yet. Email info@keepitil.com.' }, 503);
  if (!env.STRIPE_SECRET_KEY || !env.SUPABASE_URL || !env.SUPABASE_SERVICE_ROLE_KEY) return json({ error: 'not_configured' }, 503);
  const key = String(env.STRIPE_SECRET_KEY);
  if (!/^sk_test_/.test(key) && env.ORGANIZER_REFUNDS_LIVE_OK !== 'true') return json({ error: 'live_key_not_allowed', message: 'This function only runs with a Stripe test key until live refunds are approved.' }, 503);
  const auth = req.headers.get('authorization') || '';
  const jwt = /^Bearer\s+(.+)$/i.exec(auth);
  if (!jwt) return json({ error: 'not_authenticated' }, 401);
  let body; try { body = await req.json(); } catch (e) { return json({ error: 'bad_json' }, 400); }
  const orderId = body && Number.isInteger(body.order_id) ? body.order_id : null;
  if (!orderId || orderId < 1) return json({ error: 'bad_order' }, 400);
  if (body.confirm !== true) return json({ error: 'confirm_required', message: 'Confirm the refund to continue.' }, 400);

  // who is calling (Supabase validates the JWT)
  const ur = await fetch0(env.SUPABASE_URL + '/auth/v1/user', { headers: { apikey: env.SUPABASE_SERVICE_ROLE_KEY, Authorization: 'Bearer ' + jwt[1] } });
  if (!ur.ok) return json({ error: 'not_authenticated' }, 401);
  const user = await ur.json(); const uid = user && user.id;
  if (!uid || !/^[0-9a-f-]{36}$/i.test(uid)) return json({ error: 'not_authenticated' }, 401);

  const or = await sb(env, 'event_orders?select=id,event_id,status,amount_cents,stripe_payment_intent,checked_in_at&id=eq.' + orderId);
  const orders = or.ok ? await or.json() : null; const order = orders && orders[0];
  if (!order) return json({ error: 'forbidden' }, 403);   // same answer for "no such order" and "not yours": no probing
  const er = await sb(env, 'events?select=id,submitted_by,owner_handle&id=eq.' + order.event_id);
  const evs = er.ok ? await er.json() : null; const ev = evs && evs[0];
  let owns = !!(ev && ev.submitted_by === uid);
  if (ev && !owns && ev.owner_handle) {
    const hr = await sb(env, 'app_users?select=id&handle=eq.' + encodeURIComponent(ev.owner_handle) + '&id=eq.' + uid);
    const hs = hr.ok ? await hr.json() : null; owns = !!(hs && hs[0]);
  }
  if (!owns) return json({ error: 'forbidden' }, 403);
  if (order.status === 'refunded') return json({ error: 'already_refunded' }, 409);
  if (order.status !== 'paid') return json({ error: 'not_paid' }, 409);
  if (order.checked_in_at) return json({ error: 'checked_in', message: 'This guest is already checked in. Undo the check-in first if you really want to refund it.' }, 409);
  if (!order.stripe_payment_intent) return json({ error: 'no_payment', message: 'This order has no card payment to refund (a free order).' }, 409);

  // One card payment can carry several order rows (one per tier). stripe-webhook v55 maps a refund that carries metadata.order_id to THAT row only
  // (refund_ticket_order_row), so refunding one row of a multi-tier payment is safe: the other rows stay paid.
  const amount = Number(order.amount_cents);
  if (!Number.isInteger(amount) || amount < 1) return json({ error: 'no_payment', message: 'This order has no card payment to refund (a free order).' }, 409);
  const form = new URLSearchParams({ payment_intent: order.stripe_payment_intent, amount: String(amount), reverse_transfer: 'true', 'metadata[order_id]': String(order.id), 'metadata[by]': uid });
  const rr = await fetch0('https://api.stripe.com/v1/refunds', { method: 'POST', headers: { Authorization: 'Bearer ' + key, 'Content-Type': 'application/x-www-form-urlencoded', 'Idempotency-Key': 'organizer-refund-' + order.id }, body: form.toString() });
  const rj = await rr.json().catch(function () { return {}; });
  if (!rr.ok) return json({ error: 'stripe_refused', message: (rj && rj.error && rj.error.message) ? String(rj.error.message).slice(0, 200) : 'The refund was not accepted.' }, 502);
  return json({ ok: true, refund_id: rj.id || null, status: rj.status || null, note: 'The order flips to refunded when Stripe confirms.' }, 200);
}
