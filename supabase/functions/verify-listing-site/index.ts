// Thin Deno glue. DRAFT: merging does not deploy; see DEPLOY.md.
import { handleVerify } from './verify.mjs';
const CORS = { 'access-control-allow-origin': 'https://keepitil.com', 'access-control-allow-headers': 'authorization, content-type', 'access-control-allow-methods': 'POST, OPTIONS' };
Deno.serve(async (req: Request) => {
  if (req.method === 'OPTIONS') return new Response(null, { headers: CORS });
  if (req.method !== 'POST') return new Response('method not allowed', { status: 405, headers: CORS });
  let body = {}; try { body = await req.json(); } catch (_) { /* handled as a 400 */ }
  const token = (req.headers.get('authorization') || '').replace(/^Bearer\s+/i, '');
  const out = await handleVerify({ body, token }, Object.fromEntries(Object.entries(Deno.env.toObject())), fetch);
  return new Response(JSON.stringify(out.body), { status: out.status, headers: { ...CORS, 'content-type': 'application/json' } });
});
