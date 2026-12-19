// Thin Deno glue. DRAFT: merging does not deploy; see DEPLOY.md. Run on a schedule (every minute) with the service role; the caller must send OUTBOX_DRAIN_SECRET.
import { drain } from './drain.mjs';
Deno.serve(async (req: Request) => {
  const env = Deno.env.toObject();
  if (!env.OUTBOX_DRAIN_SECRET || req.headers.get('x-drain-secret') !== env.OUTBOX_DRAIN_SECRET) return new Response('forbidden', { status: 403 });
  const h = { apikey: env.SUPABASE_SERVICE_ROLE_KEY, authorization: 'Bearer ' + env.SUPABASE_SERVICE_ROLE_KEY, 'content-type': 'application/json' };
  const rows = await fetch(env.SUPABASE_URL + '/rest/v1/listing_outbox?status=eq.queued&channel=eq.email&order=id.asc&limit=25', { headers: h }).then((r) => r.json());
  const send = async (m: Record<string, unknown>) => {
    const r = await fetch('https://api.resend.com/emails', { method: 'POST', headers: { authorization: 'Bearer ' + env.RESEND_API_KEY, 'content-type': 'application/json' }, body: JSON.stringify({ from: env.LISTING_MAIL_FROM || 'KEEPITIL <noreply@keepitil.com>', to: [m.to], subject: m.subject, text: m.text, html: m.html, reply_to: m.reply_to }) });
    if (!r.ok) throw new Error('mail ' + r.status);
  };
  const mark = (id: number, patch: Record<string, unknown>) => fetch(env.SUPABASE_URL + '/rest/v1/listing_outbox?id=eq.' + id, { method: 'PATCH', headers: h, body: JSON.stringify(patch) });
  return new Response(JSON.stringify(await drain(Array.isArray(rows) ? rows : [], send, mark)), { headers: { 'content-type': 'application/json' } });
});
