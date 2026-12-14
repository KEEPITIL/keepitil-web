// DRAFT (not deployed). Stripe Checkout for ONE Prime slot (a ranked placement in a county or city). Joe's grid lives in the DB (listing_prime_prices), not in Stripe:
// the unit amount comes from listing_prime_amount() and goes to Stripe as price_data (product = the Venue or Brand product), so there are no per-rank Stripe prices.
// Order of rules: signed-in user -> caller is an ACTIVE OWNER of the listing -> the rank exists in the grid (statewide / rank 6 do not) -> the rank is free -> Stripe session.
// The slot lives in subscription metadata; the webhook reads it from there and re-checks owner + amount in the database (activate_listing_prime_slot).
const KINDS = ['venue', 'brand'], PLANS = ['monthly', 'yearly'], AREAS = ['county', 'city'];
const json = (status, body) => ({ status, body });
const KEY = /^[a-z]{2}:[a-z0-9 .'-]+$/;

export async function handlePrimeCheckout(req, env, f = fetch) {
  const { body = {}, token = '' } = req;
  const { kind, slug, area_type, area_key, plan } = body; const rank = Number(body.rank);
  if (!KINDS.includes(kind) || !PLANS.includes(plan) || !AREAS.includes(area_type) || typeof slug !== 'string' || !slug
      || typeof area_key !== 'string' || !KEY.test(area_key.trim().toLowerCase()) || !Number.isInteger(rank) || rank < 1 || rank > 5) return json(400, { error: 'bad request' });
  if (!token) return json(401, { error: 'Sign in first.' });
  const product = env['STRIPE_PRODUCT_' + kind.toUpperCase()];
  if (!product || !env.STRIPE_SECRET_KEY) return json(503, { error: 'Checkout is not available yet.' });

  const me = await f(env.SUPABASE_URL + '/auth/v1/user', { headers: { authorization: 'Bearer ' + token, apikey: env.SUPABASE_ANON_KEY } });
  if (!me.ok) return json(401, { error: 'Sign in first.' });
  const user = await me.json();
  if (!user || !user.id) return json(401, { error: 'Sign in first.' });

  const svc = { apikey: env.SUPABASE_SERVICE_ROLE_KEY, authorization: 'Bearer ' + env.SUPABASE_SERVICE_ROLE_KEY };
  const rest = (p) => f(env.SUPABASE_URL + '/rest/v1/' + p, { headers: svc }).then((r) => r.json());
  const q = (v) => encodeURIComponent(v);
  const key = area_key.trim().toLowerCase();
  const owners = await rest('listing_owners?select=user_id&kind=eq.' + kind + '&slug=eq.' + q(slug) + '&user_id=eq.' + q(user.id) + '&revoked_at=is.null');
  if (!Array.isArray(owners) || !owners[0]) return json(403, { error: 'Only the verified owner of this listing can buy a Prime placement.' });
  const area = await f(env.SUPABASE_URL + '/rest/v1/rpc/listing_prime_area_ok', { method: 'POST', headers: { ...svc, 'content-type': 'application/json' }, body: JSON.stringify({ p_area_type: area_type, p_area_key: key }) }).then((r) => r.json());
  if (area !== true) return json(400, { error: 'That area is not open for Prime placements.' });
  const amt = await f(env.SUPABASE_URL + '/rest/v1/rpc/listing_prime_amount', { method: 'POST', headers: { ...svc, 'content-type': 'application/json' }, body: JSON.stringify({ p_area_type: area_type, p_rank: rank, p_plan: plan }) }).then((r) => r.json());
  if (!Number.isInteger(amt) || amt <= 0) return json(503, { error: 'That placement is not for sale.' });
  const taken = await rest('listing_prime_slots?select=id&area_type=eq.' + area_type + '&area_key=eq.' + q(key) + '&rank=eq.' + rank + '&released_at=is.null');
  if (Array.isArray(taken) && taken[0]) return json(409, { error: 'That rank is already taken. Pick another.' });

  const base = (env.SITE_URL || 'https://keepitil.com').replace(/\/$/, '');
  const meta = { prime_slot: '1', kind, slug, user_id: user.id, area_type, area_key: key, rank: String(rank), plan };
  const form = new URLSearchParams({
    mode: 'subscription', 'line_items[0][quantity]': '1', 'line_items[0][price_data][currency]': 'usd', 'line_items[0][price_data][product]': product,
    'line_items[0][price_data][unit_amount]': String(amt), 'line_items[0][price_data][recurring][interval]': plan === 'yearly' ? 'year' : 'month',
    success_url: base + '/' + (kind === 'venue' ? 'venue?v=' + q(slug) + '&prime=1' : 'connect/?prime=1'), cancel_url: base + '/' + (kind === 'venue' ? 'venue?v=' + q(slug) : 'connect/'),
  });
  for (const k of Object.keys(meta)) { form.set('metadata[' + k + ']', meta[k]); form.set('subscription_data[metadata][' + k + ']', meta[k]); }
  if (user.email) form.set('customer_email', user.email);
  const r = await f('https://api.stripe.com/v1/checkout/sessions', { method: 'POST', headers: { authorization: 'Bearer ' + env.STRIPE_SECRET_KEY, 'content-type': 'application/x-www-form-urlencoded', 'idempotency-key': 'prime-' + kind + '-' + slug + '-' + area_type + '-' + key + '-' + rank + '-' + plan + '-' + user.id }, body: form.toString() });
  const s = await r.json();
  if (!r.ok || !s.url) return json(502, { error: 'Could not start checkout.' });
  return json(200, { url: s.url });
}
