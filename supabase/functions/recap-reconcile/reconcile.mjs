// recap-reconcile: deletes public recap copies that nothing shows (failed publish, takedown). Safe to run any number of times.
// The database chooses the files (never a referenced one) and only forgets a copy after it sees the file is gone.
const json = (body, status) => new Response(JSON.stringify(body), { status: status || 200, headers: { 'content-type': 'application/json' } });
const same = (a, b) => { if (a.length !== b.length) return false; let d = 0; for (let i = 0; i < a.length; i++) d |= a.charCodeAt(i) ^ b.charCodeAt(i); return d === 0; };

export async function handleReconcile(req, env, fetchImpl) {
  const f = fetchImpl || fetch;
  if (req.method !== 'POST') return json({ error: 'method' }, 405);
  if (!env.SUPABASE_URL || !env.SUPABASE_SERVICE_ROLE_KEY || !env.RECAP_RECONCILE_SECRET || env.RECAP_RECONCILE_SECRET.length < 32) return json({ error: 'not_configured' }, 503);
  if (!same(String(req.headers.get('x-reconcile-secret') || ''), env.RECAP_RECONCILE_SECRET)) return json({ error: 'forbidden' }, 403);
  const headers = { apikey: env.SUPABASE_SERVICE_ROLE_KEY, Authorization: 'Bearer ' + env.SUPABASE_SERVICE_ROLE_KEY };
  const rpc = async (name) => {
    const r = await f(env.SUPABASE_URL + '/rest/v1/rpc/' + name, { method: 'POST', headers: Object.assign({ 'content-type': 'application/json' }, headers), body: '{}' });
    return r.ok ? r.json() : null;
  };
  try {
    const list = await rpc('kil_recap_reconcile_list');
    if (!list || !list.ok) return json({ error: 'failed' }, 502);
    let failed = 0;
    for (const path of list.paths) {
      try {
        const d = await f(env.SUPABASE_URL + '/storage/v1/object/chat-images/' + path.split('/').map(encodeURIComponent).join('/'), { method: 'DELETE', headers });
        if (!d.ok) failed++;
      } catch (e) { failed++; }   // still listed next run
    }
    const done = await rpc('kil_recap_reconcile_done');
    if (!done || !done.ok) return json({ error: 'failed' }, 502);
    return json({ ok: true, tried: list.paths.length, failed, forgotten: done.forgotten, left: done.left }, done.left ? 500 : 200);
  } catch (e) { return json({ error: 'failed' }, 502); }
}
