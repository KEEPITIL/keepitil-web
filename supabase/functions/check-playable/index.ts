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
 *  - Any caller (anon key from cron): body ignored, limit 60 / 72 h fixed, one run per 50 min via public.playable_run_lock (429 otherwise, no reads, no writes).
 *  - Cursor: metadata.playable_checked_at (this function only). New rows have none, so they are checked first, ie. on the next run after ingest-youtube adds them.
 *  - Schedule hourly like check-embeds (body is ignored).
 */
Deno.serve(async (req: Request) => {
  /* ANY CALLER MAY TRIGGER IT (the cron sends the anon key, like check-embeds), so the function is safe by construction: the server fixes limit and max age and IGNORES the request body,
     and a one-row run lock (public.playable_run_lock) allows at most one run per 50 minutes. A locked call returns 429 BEFORE any YouTube read or videos write. */
  const sb = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
  const limit = 60, maxAgeHours = 72, dry = false;
  const claim = await sb.from("playable_run_lock").update({ last_run_at: new Date().toISOString() }).eq("id", 1).lt("last_run_at", new Date(Date.now() - 50 * 60 * 1000).toISOString()).select("id");   // atomic: only one caller wins
  if (claim.error || !claim.data || !claim.data.length) return new Response(JSON.stringify({ ok: false, error: claim.error ? "lock unavailable" : "ran less than 50 minutes ago" }), { status: claim.error ? 503 : 429, headers: { "Content-Type": "application/json" } });
  const cutoff = new Date(Date.now() - maxAgeHours * 3600 * 1000).toISOString();
  const { data: rows, error } = await sb.from("videos").select("id, external_id, title, metadata, health_checked_at, updated_at")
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
  let hidden = 0, kept = 0, raced = 0, stampRaced = 0, dupPrestate = 0; const hiddenSample: Array<{ id: string; why: string }> = [];
  for (const { row, v } of verdicts) {
    if (v.ok === null) continue;
    const meta = { ...(row.metadata ?? {}), playable_checked_at: now };
    if (v.ok === true) {
      if (dry) { kept++; continue; }
      /* compare-and-set like the hide: only a row that is still active and untouched since we read it gets the stamp (a stale write must not overwrite an admin edit or a hide) */
      let kq = sb.from("videos").update({ metadata: meta }).eq("id", row.id).eq("embed_status", "active");
      kq = row.updated_at == null ? kq.is("updated_at", null) : kq.eq("updated_at", row.updated_at);
      const k = await kq.select("id");
      if (k.error) console.warn(`check-playable: stamp failed for ${row.external_id}: ${k.error.message}`);
      else if (!k.data || !k.data.length) { stampRaced++; console.warn(`check-playable: stamp skipped for ${row.external_id} (row changed since it was read)`); }
      else kept++;
      continue;
    }
    if (dry) { hidden++; hiddenSample.push({ id: row.external_id, why: v.why }); continue; }
    /* hide with its saved pre-state in public.videos_playable_prestate (hidden_at = updated_at = the same instant, the SQL rollback's guard); if the save fails the video is NOT hidden */
    const saved = await sb.from("videos_playable_prestate").insert({ id: row.id, external_id: row.external_id, embed_status: "active", health_checked_at: row.health_checked_at ?? null, metadata: row.metadata ?? {}, updated_at: row.updated_at ?? now, reason: v.why, hidden_at: now });
    /* 23505 = a pre-state row for this video already exists (an earlier hide or a restore not cleaned up). Hiding now would be recorded against the OLD hidden_at, so the guarded rollback could restore the wrong state: skip the hide this run and report it. */
    if (saved.error && String(saved.error.code) === "23505") { dupPrestate++; console.warn(`check-playable: ${row.external_id} not hidden: a pre-state row already exists`); continue; }
    if (saved.error) { console.warn(`check-playable: pre-state not saved for ${row.external_id}: ${saved.error.message}`); continue; }
    /* CONDITIONAL hide: only if the row is still active AND untouched since we read it (same updated_at). Counted only when a row really changed. */
    let q = sb.from("videos").update({ embed_status: "unavailable", health_checked_at: now, updated_at: now, metadata: { ...meta, playable_hidden: v.why } }).eq("id", row.id).eq("embed_status", "active");
    q = row.updated_at == null ? q.is("updated_at", null) : q.eq("updated_at", row.updated_at);
    const h = await q.select("id");
    if (!h.error && h.data && h.data.length) { hidden++; if (hiddenSample.length < 20) hiddenSample.push({ id: row.external_id, why: v.why }); continue; }
    /* nothing changed (raced with an edit, or the update failed): remove the pre-state row we just inserted so the rollback never "restores" a row we did not hide */
    raced++; console.warn(`check-playable: ${row.external_id} not hidden (${h.error ? h.error.message : "row changed since it was read"})`);
    const d = await sb.from("videos_playable_prestate").delete().eq("id", row.id).eq("hidden_at", now);
    if (d.error) console.warn(`check-playable: could not remove the unused pre-state for ${row.external_id}: ${d.error.message}`);
  }
  return new Response(JSON.stringify({ ok: true, dry, examined: verdicts.length, playable: kept, hidden, not_hidden_row_changed: raced, stamp_skipped_row_changed: stampRaced, not_hidden_prestate_exists: dupPrestate, unknown: unknown.length, unknown_capped: capped, hidden_sample: hiddenSample }), { headers: { "Content-Type": "application/json" } });
});
