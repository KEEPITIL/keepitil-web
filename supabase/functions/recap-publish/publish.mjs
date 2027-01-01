// recap-publish: the only way a recap photo becomes public. UNDEPLOYED.
// Flow: admin JWT -> kil_recap_claim (as that admin: the database decides who is an admin) -> read the PRIVATE file -> decode every pixel and encode afresh
//       -> kil_recap_publish (service role) -> upload the freshly encoded bytes to the public bucket -> kil_recap_published -> delete the private file.
// Until kil_recap_publish says yes, nothing is written to a public place. If anything fails after it, kil_recap_abort says whether the copy may be deleted.
const CORS = { 'access-control-allow-origin': '*', 'access-control-allow-headers': 'authorization, apikey, content-type, x-client-info', 'access-control-allow-methods': 'POST, OPTIONS' };
const json = (body, status) => new Response(JSON.stringify(body), { status: status || 200, headers: Object.assign({ 'content-type': 'application/json' }, CORS) });

export const MAX_BYTES = 5242880, MAX_SIDE = 1200;   // the page redraws every photo to at most 1200px before uploading

/* a whole JPEG: start and end markers, one frame header with sane dimensions, and image data. Returns a CLEAN copy, the only thing that may be published:
   frame, tables, scans and a bare JFIF header. Every other APPn (EXIF with its GPS position, XMP, maker data, embedded thumbnails) and every comment is left out. */
export function checkJpeg(b) {
  const n = b ? b.length : 0;
  if (!n || n > MAX_BYTES) return { ok: false, why: 'size' };
  const bad = { ok: false, why: 'not_jpeg' };
  if (b[0] !== 0xff || b[1] !== 0xd8 || b[2] !== 0xff || b[n - 2] !== 0xff || b[n - 1] !== 0xd9) return bad;
  const keep = [b.subarray(0, 2)];
  let i = 2, frame = null, scans = 0, jfif = false;
  while (i + 2 <= n) {
    if (b[i] !== 0xff) return bad;
    const m = b[i + 1];
    if (m === 0xff) { i++; continue; }
    if (m === 0xd9) {
      if (i + 2 !== n || !scans) return bad;   // nothing may follow the end of the picture
      keep.push(b.subarray(i, n));
      const clean = new Uint8Array(keep.reduce((t, x) => t + x.length, 0));
      keep.reduce((at, x) => { clean.set(x, at); return at + x.length; }, 0);
      return { ok: true, width: frame.width, height: frame.height, clean };
    }
    if (i + 4 > n) return bad;
    const len = (b[i + 2] << 8) | b[i + 3]; let end = i + 2 + len;
    if (len < 2 || end > n) return bad;
    if (m === 0xe0) {
      if (!jfif && len >= 16 && String.fromCharCode(b[i + 4], b[i + 5], b[i + 6], b[i + 7]) === 'JFIF' && b[i + 8] === 0) {
        jfif = true;
        keep.push(new Uint8Array([0xff, 0xe0, 0, 16, 74, 70, 73, 70, 0, ...b.subarray(i + 9, i + 16), 0, 0]));   // version and density only, no thumbnail
      }
    } else if ((m >= 0xe1 && m <= 0xef) || m === 0xfe) {
      /* dropped */
    } else if (m === 0xdb || m === 0xc4 || m === 0xdd) {
      keep.push(b.subarray(i, end));
    } else if (m >= 0xc0 && m <= 0xc2) {
      if (frame || len < 11 || b[i + 4] !== 8 || (b[i + 9] !== 1 && b[i + 9] !== 3)) return bad;
      frame = { height: (b[i + 5] << 8) | b[i + 6], width: (b[i + 7] << 8) | b[i + 8] };
      if (!frame.width || !frame.height || frame.width > MAX_SIDE || frame.height > MAX_SIDE) return { ok: false, why: 'dimensions' };
      keep.push(b.subarray(i, end));
    } else if (m === 0xda) {
      if (!frame) return bad;
      let j = end;   // image data runs to the next marker; FF00 and restart markers belong to it
      while (j + 1 < n && !(b[j] === 0xff && b[j + 1] !== 0 && !(b[j + 1] >= 0xd0 && b[j + 1] <= 0xd7))) j++;
      if (j === end) return bad;
      keep.push(b.subarray(i, j)); scans++; end = j;
    } else return bad;
    i = end;
  }
  return bad;
}

/* bounds for the real decode: nothing bigger than MAX_SIDE square, and a hard memory ceiling */
export const DECODE = { useTArray: true, tolerantDecoding: false, formatAsRGBA: true, maxResolutionInMP: MAX_SIDE * MAX_SIDE / 1000000, maxMemoryUsageInMB: 160 };

/* The only bytes that may be published: every pixel is decoded, then encoded afresh, so a file that only looks like a JPEG (or carries something in its data) never goes out. */
export function cleanJpeg(bytes, codec) {
  const shape = checkJpeg(bytes);
  if (!shape.ok) return shape;
  try {
    const pic = codec.decode(shape.clean, DECODE);
    if (pic.width !== shape.width || pic.height !== shape.height || pic.data.length !== pic.width * pic.height * 4) return { ok: false, why: 'not_jpeg' };
    const out = checkJpeg(new Uint8Array(codec.encode({ data: pic.data, width: pic.width, height: pic.height }, 90).data));
    return out.ok ? out : { ok: false, why: out.why };
  } catch (e) { return { ok: false, why: 'not_jpeg' }; }
}

export async function handlePublish(req, env, fetchImpl, codec) {
  const f = fetchImpl || fetch;
  if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: CORS });
  if (req.method !== 'POST') return json({ error: 'method' }, 405);
  if (!codec || !env.SUPABASE_URL || !env.SUPABASE_ANON_KEY || !env.SUPABASE_SERVICE_ROLE_KEY) return json({ error: 'not_configured' }, 503);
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

  /* every later step carries this attempt's token; giving the claim up lets a retry start at once */
  const attempt = { p_id: id, p_token: claim.token };
  const giveUp = async (body, status) => { await rpc('kil_recap_abort', attempt); return json(body, status); };
  let bytes;
  try {
    const d = await f(object('event-media', claim.path), { headers: asService() });
    if (!d.ok) return await giveUp({ error: 'failed' });
    if (Number(d.headers.get('content-length') || 0) > MAX_BYTES) return await giveUp({ error: 'bad_image', why: 'size' });
    bytes = new Uint8Array(await d.arrayBuffer());
  } catch (e) { return giveUp({ error: 'failed' }, 502); }
  const image = cleanJpeg(bytes, codec);
  if (!image.ok) return giveUp({ error: 'bad_image', why: image.why });
  bytes = image.clean;   // the original never goes public

  /* asks again, at this moment, that the caller is still an admin, the event still qualifies and the private file is the same one */
  const go = await rpc('kil_recap_publish', Object.assign({ p_admin: admin }, attempt));
  if (!go || !go.ok) return giveUp({ error: (go && go.error) || 'failed' });
  let done = null;
  try {
    const up = await f(object('chat-images', go.copy), { method: 'POST', headers: asService({ 'content-type': 'image/jpeg' }), body: bytes });
    if (up.ok) done = await rpc('kil_recap_published', Object.assign({ p_admin: admin }, attempt));
  } catch (e) { /* handled below */ }
  if (!done || !done.ok) {
    /* the answer may have been lost after the database committed, so ask before deleting */
    const a = await rpc('kil_recap_abort', attempt);
    if (a && a.ok && a.published) { await remove('event-media', claim.path); return json({ ok: true }); }
    if (a && a.ok) await remove('chat-images', go.copy);
    return json({ error: (done && done.error) || 'failed' });
  }
  await remove('event-media', claim.path);
  return json({ ok: true });
}
