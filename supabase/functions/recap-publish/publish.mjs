// recap-publish: the only way a recap photo becomes public. UNDEPLOYED.
// Flow: admin JWT -> kil_recap_claim (as that admin: the database decides who is an admin) -> read the PRIVATE file -> check the real bytes
//       -> kil_recap_publish (service role) -> upload exactly the checked bytes to the public bucket -> kil_recap_published -> delete the private file.
// Until kil_recap_publish says yes, nothing is written to a public place. If anything fails after it, kil_recap_abort says whether the copy may be deleted.
const CORS = { 'access-control-allow-origin': '*', 'access-control-allow-headers': 'authorization, apikey, content-type, x-client-info', 'access-control-allow-methods': 'POST, OPTIONS' };
const json = (body, status) => new Response(JSON.stringify(body), { status: status || 200, headers: Object.assign({ 'content-type': 'application/json' }, CORS) });

export const MAX_BYTES = 5242880, MAX_SIDE = 1600;   // the page redraws every photo to at most 1600px before uploading

/* a whole JPEG: start and end markers, one frame header with sane dimensions, and image data after it */
export function checkJpeg(b) {
  const n = b ? b.length : 0;
  if (!n || n > MAX_BYTES) return { ok: false, why: 'size' };
  if (b[0] !== 0xff || b[1] !== 0xd8 || b[2] !== 0xff || b[n - 2] !== 0xff || b[n - 1] !== 0xd9) return { ok: false, why: 'not_jpeg' };
  let i = 2, frame = null;
  while (i + 4 <= n) {
    if (b[i] !== 0xff) return { ok: false, why: 'not_jpeg' };
    const m = b[i + 1];
    if (m === 0xff) { i++; continue; }
    const len = (b[i + 2] << 8) | b[i + 3];
    if (m < 0xc0 || (m >= 0xd0 && m <= 0xd9) || len < 2 || i + 2 + len > n) return { ok: false, why: 'not_jpeg' };
    if (m === 0xda) return frame && i + 2 + len < n - 2 ? { ok: true, width: frame.width, height: frame.height } : { ok: false, why: 'not_jpeg' };
    if (m >= 0xc0 && m <= 0xcf && m !== 0xc4 && m !== 0xc8 && m !== 0xcc) {
      if (frame || m > 0xc2 || len < 11 || b[i + 4] !== 8 || (b[i + 9] !== 1 && b[i + 9] !== 3)) return { ok: false, why: 'not_jpeg' };
      frame = { height: (b[i + 5] << 8) | b[i + 6], width: (b[i + 7] << 8) | b[i + 8] };
      if (!frame.width || !frame.height || frame.width > MAX_SIDE || frame.height > MAX_SIDE) return { ok: false, why: 'dimensions' };
    }
    i += 2 + len;
  }
  return { ok: false, why: 'not_jpeg' };
}

export async function handlePublish(req, env, fetchImpl) {
  const f = fetchImpl || fetch;
  if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: CORS });
  if (req.method !== 'POST') return json({ error: 'method' }, 405);
  if (!env.SUPABASE_URL || !env.SUPABASE_ANON_KEY || !env.SUPABASE_SERVICE_ROLE_KEY) return json({ error: 'not_configured' }, 503);
  const jwt = /^Bearer\s+(.+)$/i.exec(req.headers.get('authorization') || '');
  if (!jwt) return json({ error: 'not_authenticated' }, 401);
  let body; try { body = await req.json(); } catch (e) { return json({ error: 'bad_json' }, 400); }
  const id = body && Number.isSafeInteger(body.id) && body.id > 0 ? body.id : null;
  if (!id) return json({ error: 'bad_id' }, 400);

  const service = env.SUPABASE_SERVICE_ROLE_KEY;
  const asService = (extra) => Object.assign({ apikey: service, Authorization: 'Bearer ' + service }, extra);
  /* null = no clear answer (network or server trouble) */
  async function rpc(name, args, headers) {
    try {
      const r = await f(env.SUPABASE_URL + '/rest/v1/rpc/' + name, { method: 'POST', headers: Object.assign({ 'content-type': 'application/json' }, headers || asService()), body: JSON.stringify(args) });
      return r.ok ? await r.json() : null;
    } catch (e) { return null; }
  }
  const object = (bucket, path) => env.SUPABASE_URL + '/storage/v1/object/' + bucket + '/' + path.split('/').map(encodeURIComponent).join('/');
  async function remove(bucket, path) { try { await f(object(bucket, path), { method: 'DELETE', headers: asService() }); } catch (e) { /* the review list retries public leftovers */ } }

  const ur = await f(env.SUPABASE_URL + '/auth/v1/user', { headers: { apikey: env.SUPABASE_ANON_KEY, Authorization: 'Bearer ' + jwt[1] } });
  const user = ur.ok ? await ur.json() : null; const admin = user && user.id;
  if (!admin || !/^[0-9a-f-]{36}$/i.test(admin)) return json({ error: 'not_authenticated' }, 401);

  const claim = await rpc('kil_recap_claim', { p_id: id }, { apikey: env.SUPABASE_ANON_KEY, Authorization: 'Bearer ' + jwt[1] });
  if (!claim) return json({ error: 'failed' }, 502);
  if (!claim.ok) return json({ error: claim.error }, claim.error === 'forbidden' ? 403 : 200);

  let bytes;
  try {
    const d = await f(object('event-media', claim.path), { headers: asService() });
    if (!d.ok || Number(d.headers.get('content-length') || 0) > MAX_BYTES) return json({ error: d.ok ? 'bad_image' : 'failed', why: d.ok ? 'size' : undefined });
    bytes = new Uint8Array(await d.arrayBuffer());
  } catch (e) { return json({ error: 'failed' }, 502); }
  const image = checkJpeg(bytes);
  if (!image.ok) return json({ error: 'bad_image', why: image.why });

  const go = await rpc('kil_recap_publish', { p_id: id, p_admin: admin });
  if (!go || !go.ok) return json({ error: (go && go.error) || 'failed' });
  let done = null;
  try {
    const up = await f(object('chat-images', go.copy), { method: 'POST', headers: asService({ 'content-type': 'image/jpeg' }), body: bytes });
    if (up.ok) done = await rpc('kil_recap_published', { p_id: id, p_admin: admin, p_copy: go.copy });
  } catch (e) { /* handled below */ }
  if (!done || !done.ok) {
    /* the answer may have been lost after the database committed, so ask before deleting */
    const a = await rpc('kil_recap_abort', { p_id: id, p_copy: go.copy });
    if (a && a.ok && a.published) { await remove('event-media', claim.path); return json({ ok: true }); }
    if (a && a.ok) await remove('chat-images', go.copy);
    return json({ error: (done && done.error) || 'failed' });
  }
  await remove('event-media', claim.path);
  return json({ ok: true });
}
