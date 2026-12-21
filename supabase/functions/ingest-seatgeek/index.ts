// Supabase Edge Function: ingest-seatgeek (deployed as v20; this is v21 = the image gate relaxed, see ingest.mjs). NOT deployed from this PR (deploy only on Grok/Joe's yes, see README.md).
// verify_jwt = true: THIS FUNCTION WRITES EVENTS. Do not flip it to false. DRY RUN BY DEFAULT: nothing is written unless ?commit=true.
// Secrets (already set on keepitil-prod as Edge secrets; this file creates none): SEATGEEK_CLIENT_ID, SEATGEEK_CLIENT_SECRET. Automatic: SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY.
// WRITE AUTH (Vault only, no Edge secret): ?commit=true also needs header x-cron-secret equal to the Vault secret ingest_cron_secret. The function reads the expected value at run time through the service-role-only RPC public.ingest_cron_secret_expected(); the crons send the same Vault value. Dry runs need only the JWT. Fails closed (RPC error / empty = 401).
// Optional switch: SEATGEEK_REQUIRE_IMAGE=true (or ?require_image=1) restores the v20 rule "no artwork = not written".
import { createClient } from 'jsr:@supabase/supabase-js@2';
import { runIngest, DEFAULT_CITIES, DEFAULT_PLACEHOLDER_COVER, cronSecretOk } from './ingest.mjs';

const SG = 'https://api.seatgeek.com/2/events';

async function pull(params: Record<string, string>) {
  const id = Deno.env.get('SEATGEEK_CLIENT_ID');
  const secret = Deno.env.get('SEATGEEK_CLIENT_SECRET');
  if (!id) throw new Error('SEATGEEK_CLIENT_ID is not set on this project');
  const u = new URL(SG);
  for (const [k, v] of Object.entries(params)) u.searchParams.set(k, v);
  u.searchParams.set('client_id', id);
  if (secret) u.searchParams.set('client_secret', secret);
  const r = await fetch(u.toString(), { headers: { 'User-Agent': 'KeepItIL-Ingest/1.0' } });
  if (!r.ok) throw new Error(`SeatGeek HTTP ${r.status}: ${(await r.text()).slice(0, 200)}`);
  return await r.json();
}

Deno.serve(async (req) => {
  const url = new URL(req.url);
  const cities = (url.searchParams.get('cities') ?? '').trim() ? url.searchParams.get('cities')!.split(',').map((s) => s.trim()).filter(Boolean) : DEFAULT_CITIES;
  const requireImage = url.searchParams.get('require_image') === '1' || Deno.env.get('SEATGEEK_REQUIRE_IMAGE') === 'true';
  const commit = url.searchParams.get('commit') === 'true';
  const sb = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, { auth: { persistSession: false } });
  if (commit) {
    const { data: expected, error } = await sb.rpc('ingest_cron_secret_expected');
    if (error || !cronSecretOk(req.headers.get('x-cron-secret') ?? '', typeof expected === 'string' ? expected : '')) {
      return new Response(JSON.stringify({ error: 'commit requires x-cron-secret' }), { status: 401, headers: { 'Content-Type': 'application/json' } });
    }
  }
  /* SEATGEEK_PLACEHOLDER_COVER: optional override of the branded placeholder URL; set it to 'none' to send artwork-less events to review instead. */
  const phEnv = Deno.env.get('SEATGEEK_PLACEHOLDER_COVER');
  const placeholderUrl = phEnv === 'none' ? null : (phEnv || DEFAULT_PLACEHOLDER_COVER);
  const report = await runIngest({ sb, pull, commit, perPage: url.searchParams.get('per_page') ?? '50', cities, requireImage, placeholderUrl });
  return new Response(JSON.stringify(report, null, 2), { headers: { 'Content-Type': 'application/json' } });
});
