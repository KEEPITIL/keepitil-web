// DRAFT (not deployed; merging does not deploy). Creates the Stripe Checkout Session for a venue/brand listing subscription.
// Order of rules: signed-in user -> claim is theirs and proof_ok -> listing not already paid by someone else -> Stripe session (subscription mode).
// No price is written here: price ids come from secrets, so Joe's amounts live only in Stripe.
// General: STRIPE_PRICE_<KIND>_<MONTHLY|YEARLY>. Prime is NOT a flat price any more (Joe 12-14): ranked county/city slots, see prime-checkout.mjs.
const KINDS = ['venue', 'brand'], PLANS = ['monthly', 'yearly'], TIERS = ['general'];   // Prime is a ranked slot now: see prime-checkout.mjs
const json = (status, body) => ({ status, body });
export const priceKey = (kind, plan, tier = 'general') => 'STRIPE_PRICE_' + kind.toUpperCase() + (tier === 'prime' ? '_PRIME' : '') + '_' + plan.toUpperCase();

export async function handleCheckout(req, env, f = fetch) {
  const { body = {}, token = '' } = req;
  const { claim_id, kind, slug, plan } = body; const tier = body.tier === undefined ? 'general' : body.tier;
  if (!KINDS.includes(kind) || !PLANS.includes(plan) || !TIERS.includes(tier) || typeof slug !== 'string' || !slug || typeof claim_id !== 'string') return json(400, { error: 'bad request' });
  if (!token) return json(401, { error: 'Sign in first.' });
  const price = env[priceKey(kind, plan, tier)];
  if (!price || !env.STRIPE_SECRET_KEY) return json(503, { error: 'Checkout is not available yet.' });

  const me = await f(env.SUPABASE_URL + '/auth/v1/user', { headers: { authorization: 'Bearer ' + token, apikey: env.SUPABASE_ANON_KEY } });
  if (!me.ok) return json(401, { error: 'Sign in first.' });
  const user = await me.json();
  if (!user || !user.id) return json(401, { error: 'Sign in first.' });

  const rest = (p) => f(env.SUPABASE_URL + '/rest/v1/' + p, { headers: { apikey: env.SUPABASE_SERVICE_ROLE_KEY, authorization: 'Bearer ' + env.SUPABASE_SERVICE_ROLE_KEY } }).then((r) => r.json());
  const q = (v) => encodeURIComponent(v);
  const claims = await rest('listing_claims?select=id,status,user_id&id=eq.' + q(claim_id) + '&kind=eq.' + kind + '&slug=eq.' + q(slug) + '&user_id=eq.' + q(user.id));
  if (!Array.isArray(claims) || !claims[0]) return json(403, { error: 'No claim for you on this listing.' });
  if (claims[0].status !== 'proof_ok') return json(409, { error: 'Verify you run this listing first.' });
  const subs = await rest('listing_subscriptions?select=status,user_id&kind=eq.' + kind + '&slug=eq.' + q(slug) + '&status=in.(active,trialing)');
  if (Array.isArray(subs) && subs[0]) return json(409, { error: 'This listing is already claimed.' });

  const base = (env.SITE_URL || 'https://keepitil.com').replace(/\/$/, '');
  const meta = { claim_id, kind, slug, user_id: user.id, plan, tier };
  const form = new URLSearchParams({
    mode: 'subscription', 'line_items[0][price]': price, 'line_items[0][quantity]': '1',
    success_url: base + '/' + (kind === 'venue' ? 'venue' : 'connect/') + '?' + (kind === 'venue' ? 'v=' + q(slug) + '&' : '') + 'claimed=1',
    cancel_url: base + '/' + (kind === 'venue' ? 'venue?v=' + q(slug) : 'connect/'),
    client_reference_id: claim_id, 'subscription_data[metadata][claim_id]': claim_id,
  });
  for (const k of Object.keys(meta)) { form.set('metadata[' + k + ']', meta[k]); form.set('subscription_data[metadata][' + k + ']', meta[k]); }
  if (user.email) form.set('customer_email', user.email);
  const r = await f('https://api.stripe.com/v1/checkout/sessions', { method: 'POST', headers: { authorization: 'Bearer ' + env.STRIPE_SECRET_KEY, 'content-type': 'application/x-www-form-urlencoded', 'idempotency-key': 'listing-' + claim_id + '-' + tier + '-' + plan }, body: form.toString() });
  const s = await r.json();
  if (!r.ok || !s.url) return json(502, { error: 'Could not start checkout.' });
  return json(200, { url: s.url });
}
