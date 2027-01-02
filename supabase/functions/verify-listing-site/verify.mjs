// DRAFT (not deployed). Proof by website: the claimant puts the token we issued on the listed site; this fetches that site and, if the token is
// there, calls mark_listing_site_proof (service role). Only the site stored on the listing is fetched, never a URL from the request.
const json = (status, body) => ({ status, body });
const LOOKS_SAFE = (u) => { try { const x = new URL(u); return x.protocol === 'https:' && !/^(localhost|\d+\.\d+\.\d+\.\d+|\[)/i.test(x.hostname) && x.hostname.includes('.'); } catch (_) { return false; } };
const sha256hex = async (t) => [...new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(t)))].map((b) => b.toString(16).padStart(2, '0')).join('');
/** true if the page text carries a token whose sha256 equals the claim's stored hash (the token itself is never stored) */
export async function tokenMatches(text, codeHash) {
  if (typeof text !== 'string' || !/^[0-9a-f]{64}$/.test(codeHash || '')) return false;
  for (const t of new Set(text.match(/kil-[0-9a-f]{32}/gi) || [])) if ((await sha256hex(t.toLowerCase())) === codeHash) return true;
  return false;
}

export async function handleVerify(req, env, f = fetch) {
  const { body = {}, token = '' } = req;
  if (typeof body.claim_id !== 'string') return json(400, { error: 'bad request' });
  if (!token) return json(401, { error: 'Sign in first.' });
  const me = await f(env.SUPABASE_URL + '/auth/v1/user', { headers: { authorization: 'Bearer ' + token, apikey: env.SUPABASE_ANON_KEY } });
  if (!me.ok) return json(401, { error: 'Sign in first.' });
  const user = await me.json();
  if (!user || !user.id) return json(401, { error: 'Sign in first.' });
  const h = { apikey: env.SUPABASE_SERVICE_ROLE_KEY, authorization: 'Bearer ' + env.SUPABASE_SERVICE_ROLE_KEY };
  const rows = await f(env.SUPABASE_URL + '/rest/v1/listing_claims?select=id,target,code_hash,expires_at&id=eq.' + encodeURIComponent(body.claim_id) + '&user_id=eq.' + encodeURIComponent(user.id) + '&method=eq.site_code&status=eq.pending', { headers: h }).then((r) => r.json());
  const c = Array.isArray(rows) && rows[0];
  if (!c || new Date(c.expires_at) < new Date()) return json(404, { error: 'No open site claim.' });
  /* the site checked is the one stored on the claim when it was issued (the listing's own website), never a URL from this request */
  if (!LOOKS_SAFE(c.target)) return json(409, { error: 'No website on file to check.' });
  const origin = new URL(c.target).origin;
  let ok = false;
  for (const p of ['/keepitil-verify.txt', '/']) {
    try { const r = await f(origin + p, { redirect: 'manual', headers: { 'user-agent': 'KEEPITIL-listing-verify' } }); if (r.ok && (await tokenMatches((await r.text()).slice(0, 200000), c.code_hash))) { ok = true; break; } } catch (_) { /* try the next path */ }
  }
  if (!ok) return json(200, { ok: false });
  const m = await f(env.SUPABASE_URL + '/rest/v1/rpc/mark_listing_site_proof', { method: 'POST', headers: { ...h, 'content-type': 'application/json' }, body: JSON.stringify({ p_claim_id: c.id }) });
  return json(m.ok ? 200 : 502, { ok: m.ok });
}
