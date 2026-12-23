import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "jsr:@supabase/supabase-js@2";
import { checkPlayable } from "../_shared/yt-playability.mjs";

/**
 * check-playable: retire videos that YouTube will not play INSIDE our page (Joe 2026-12-22: "Should only allow videos that can play on the app").
 * check-embeds only asks oEmbed (gone / private / embedding off). It cannot see an AGE-RESTRICTED video, which opens YouTube's own "Sorry, this content is age-restricted" screen.
 * This reads the public watch page instead (no key): not embeddable, age-restricted, private/unlisted, blocked in the US, or any non-OK status -> embed_status='unavailable' (the feed only lists 'active').
 *
 *  - HIDE, never delete: only embed_status changes. The row's whole previous state is kept in metadata.playable_prestate, so a restore is one update.
 *  - A video is only retired on a DEFINITE answer. A bot check, sign-in wall, timeout or 5xx decides nothing ({ok:null}); the row is retried next run.
 *  - Three outcomes: ok / blocked (confirmed) / unknown. The cap counts only UNKNOWN reads (warning, nothing written for them); a confirmed block is always applied.
 *  - Caller: service-role key only (401 otherwise).
 *  - Cursor: metadata.playable_checked_at (this function only). New rows have none, so they are checked first, ie. on the next run after ingest-youtube adds them.
 *  - Also run it on the new row right after ingest: call with { "limit": 60, "max_age_hours": 0 } hourly (same cron cadence as check-embeds).
 */
Deno.serve(async (req: Request) => {
  /* CALLER CHECK: only the project's own service-role key (the function's built-in SUPABASE_SERVICE_ROLE_KEY env; no new secret) may run this. Anyone else: 401. */
  const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "", bearer = (req.headers.get("Authorization") ?? "").replace(/^Bearer\s+/i, "");
  if (!serviceKey || bearer !== serviceKey) return new Response(JSON.stringify({ ok: false, error: "unauthorized" }), { status: 401, headers: { "Content-Type": "application/json" } });
  const sb = createClient(Deno.env.get("SUPABASE_URL")!, serviceKey);
  let limit = 60, maxAgeHours = 72, dry = false;
  try { const b = await req.json(); if (b && Number.isFinite(b.limit)) limit = Math.min(200, Math.max(1, b.limit)); if (b && Number.isFinite(b.max_age_hours)) maxAgeHours = Math.min(720, Math.max(0, b.max_age_hours)); dry = !!(b && b.dry); } catch { /* no body */ }
  const cutoff = new Date(Date.now() - maxAgeHours * 3600 * 1000).toISOString();
  const { data: rows, error } = await sb.from("videos").select("id, external_id, title, metadata")
    .eq("provider", "youtube").eq("embed_status", "active")
    .or(`metadata->>playable_checked_at.is.null,metadata->>playable_checked_at.lt.${cutoff}`)
    .order("created_at", { ascending: false }).limit(limit);
  if (error) return new Response(JSON.stringify({ ok: false, error: error.message }), { status: 500, headers: { "Content-Type": "application/json" } });

  const verdicts: Array<{ row: any; v: { ok: boolean | null; why: string } }> = [];
  for (const r of rows ?? []) { verdicts.push({ row: r, v: await checkPlayable(r.external_id) }); await new Promise((res) => setTimeout(res, 250)); }
  const bad = verdicts.filter((x) => x.v.ok === false), unknown = verdicts.filter((x) => x.v.ok === null), now = new Date().toISOString();
  /* THE CAP COUNTS ONLY UNKNOWN READS: if half or more are unknown (YouTube is bot-checking us), nothing is written for the unknowns (they never are) and a warning is logged.
     A CONFIRMED block is always applied. */
  const capped = verdicts.length >= 4 && unknown.length * 2 >= verdicts.length;
  if (capped) console.warn(`check-playable: ${unknown.length} of ${verdicts.length} reads were unknown (bot check?): nothing written for them`);
  let hidden = 0, kept = 0;
  for (const { row, v } of verdicts) {
    if (v.ok === null) continue;
    const meta = { ...(row.metadata ?? {}), playable_checked_at: now };
    if (v.ok === true) { kept++; if (!dry) await sb.from("videos").update({ metadata: meta }).eq("id", row.id); continue; }
    hidden++;
    if (!dry) await sb.from("videos").update({ embed_status: "unavailable", health_checked_at: now, metadata: { ...meta, playable_hidden: v.why, playable_prestate: { embed_status: "active", health_checked_at: row.health_checked_at ?? null } } }).eq("id", row.id);
  }
  return new Response(JSON.stringify({ ok: true, dry, examined: verdicts.length, playable: kept, hidden, unknown: unknown.length, unknown_capped: capped, hidden_sample: bad.slice(0, 20).map((x) => ({ id: x.row.external_id, why: x.v.why })) }), { headers: { "Content-Type": "application/json" } });
});
