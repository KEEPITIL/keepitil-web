// ingest-seatgeek: the logic (pure, testable in node). index.ts is the Deno wrapper. Source of truth moved here from the deployed v20 (2026-08-18, Atlas).
// CHANGE vs v20 (Grok 2026-11-24): an event WITHOUT artwork is no longer thrown away. SeatGeek stopped returning performer images, so v20 rejected 100% of events
// ("no_image_skipped") and nothing was written after 2026-09-08. Now such an event is written with cover_url = null and features.cover_source = 'none'; the site already
// shows a gradient card (home) / hides the flyer (event page) when there is no image, and a later pass can upgrade the cover. EVERY OTHER GATE IS UNCHANGED:
// concert taxonomy and the exclusion list, title + venue + date + source url present, dedupe by source_url and by title + day. events_integrity_guard (DB) still
// demotes a past/duplicate/venue-less row to review. Switch back to the old behaviour WITHOUT a redeploy: ?require_image=1 on the URL or SEATGEEK_REQUIRE_IMAGE=true.

export const EXCLUDED = ['sports', 'baseball', 'mlb', 'nfl', 'nba', 'nhl', 'mls', 'ncaa', 'ncaa_soccer', 'womens_college_soccer', 'national_womens_soccer', 'soccer', 'golf', 'tennis', 'fighting', 'motorsports', 'wnba', 'theater', 'comedy', 'classical', 'opera'];
export const DEFAULT_CITIES = ['Los Angeles', 'San Diego', 'Anaheim', 'Santa Ana', 'Long Beach'];

export function taxNames(e) { return (e?.taxonomies ?? []).map((t) => String(t?.name ?? '').toLowerCase()); }
export function wouldIngest(e) {
  const n = taxNames(e);
  if (!n.length) return false;
  if (n.some((x) => EXCLUDED.includes(x))) return false;
  return n.includes('concert');
}

/* flyer -> performer -> venue. null when nothing real exists (v20 skipped the event; now it is written without a cover unless require_image is on). */
export function pickImage(e) {
  for (const p of e?.performers ?? []) {
    const u = p?.images?.huge || p?.images?.large || p?.images?.banner || p?.image;
    if (u && typeof u === 'string' && u.startsWith('http')) return { url: u, source: 'performer' };
  }
  const v = e?.venue?.image_url;
  if (v && typeof v === 'string' && v.startsWith('http')) return { url: v, source: 'venue' };
  return null;
}

export function genresOf(e) {
  const out = new Set();
  for (const p of e?.performers ?? []) for (const g of p?.genres ?? []) { const n = String(g?.name ?? '').trim().toLowerCase(); if (n) out.add(n); }
  return out.size ? [...out].slice(0, 6).join(' ') : null;
}

/* v22 (Grok 2026-11-25 02:24): trg_events_require_media refuses a PUBLISHED row with no cover and no video (Founder 2026-08-15), so v21 wrote 0 of 206 on its
   first run. Now an artwork-less event gets the approved branded placeholder cover (keepitil.com/assets/images/event-placeholder.svg, the #357 null-cover
   decision), cover_source 'placeholder', and is published. If no placeholder URL is configured (placeholderUrl falsy), it is written as status 'review',
   review_reason 'no_cover' instead. The DB rule is unchanged. */
export const DEFAULT_PLACEHOLDER_COVER = 'https://keepitil.com/assets/images/event-placeholder.svg';

export function buildRow(e, city, img, nowIso, placeholderUrl = DEFAULT_PLACEHOLDER_COVER) {
  const ph = !img && placeholderUrl ? String(placeholderUrl) : null;
  const cover = img ? img.url : ph;
  return {
    title: String(e?.title ?? '').trim(), venue: String(e?.venue?.name ?? '').trim(), city,
    starts_at: new Date(e.datetime_utc + 'Z').toISOString(), tz: 'America/Los_Angeles',
    cover_url: cover, genres: genresOf(e), source: 'seatgeek', source_url: String(e?.url ?? '').trim(),
    status: cover ? 'published' : 'review',   /* events_integrity_guard still demotes a published row that fails another gate */
    review_reason: cover ? null : 'no_cover',
    features: Object.assign({ cover_source: img ? img.source : (ph ? 'placeholder' : 'none'), ingested_at: nowIso }, e?.time_tbd ? { time_tbd: true } : {}),   /* SeatGeek files a time-TBD event at 3:30 AM local; the site shows the date only for it */
  };
}

const COUNTERS = ['seen', 'filtered_out', 'no_image_skipped', 'no_image_written', 'duplicate', 'candidates', 'would_publish', 'would_review', 'written', 'write_errors'];

export async function runIngest({ sb, pull, commit = false, perPage = '50', cities = DEFAULT_CITIES, requireImage = false, placeholderUrl = DEFAULT_PLACEHOLDER_COVER, nowIso = new Date().toISOString(), log = console.error }) {
  const report = { commit, require_image: requireImage, cities, per_city: {}, totals: { seen: 0, filtered_out: 0, no_image_skipped: 0, no_image_written: 0, duplicate: 0, candidates: 0, would_publish: 0, would_review: 0, written: 0, write_errors: 0 } };
  const samples = [];
  for (const city of cities) {
    const c = { seen: 0, filtered_out: 0, no_image_skipped: 0, no_image_written: 0, duplicate: 0, candidates: 0, would_publish: 0, would_review: 0, written: 0, write_errors: 0 };
    let j;
    try { j = await pull({ 'venue.city': city, per_page: perPage, sort: 'datetime_utc.asc', 'taxonomies.name': 'concert' }); }
    catch (err) { report.per_city[city] = { error: String(err) }; continue; }   /* BROKEN != EMPTY */

    for (const e of j.events ?? []) {
      c.seen++;
      if (!wouldIngest(e)) { c.filtered_out++; continue; }
      const img = pickImage(e);
      if (!img && requireImage) { c.no_image_skipped++; continue; }   /* the v20 rule, kept behind the switch */

      const title = String(e?.title ?? '').trim(), venue = String(e?.venue?.name ?? '').trim();
      const startsAt = e?.datetime_utc ? new Date(e.datetime_utc + 'Z').toISOString() : null, srcUrl = String(e?.url ?? '').trim();
      if (!title || !venue || !startsAt || !srcUrl) { c.filtered_out++; continue; }

      const { data: bySrc } = await sb.from('events').select('id').eq('source_url', srcUrl).limit(1);   /* dedupe 1: same SeatGeek event already here */
      if (bySrc && bySrc.length) { c.duplicate++; continue; }
      const dayStart = startsAt.slice(0, 10);
      const { data: byTitle } = await sb.from('events').select('id,title,starts_at').ilike('title', title).gte('starts_at', dayStart + 'T00:00:00Z').lte('starts_at', dayStart + 'T23:59:59Z').limit(1);   /* dedupe 2: same show from another source */
      if (byTitle && byTitle.length) { c.duplicate++; continue; }

      const row = buildRow(e, city, img, nowIso, placeholderUrl);
      c.candidates++; if (!img) c.no_image_written++;
      if (row.status === 'published') c.would_publish++; else c.would_review++;
      if (samples.length < 12) samples.push({ city, title, venue, date: dayStart, status: row.status, cover_source: row.features.cover_source, genres: genresOf(e) });
      if (!commit) continue;

      /* one bad row is logged and skipped; it never stops the rest of the city */
      let error = null;
      try { ({ error } = await sb.from('events').insert(row)); } catch (err) { error = { message: String(err?.message ?? err) }; }
      if (error) {
        c.write_errors++; c.write_error = String(error.message).slice(0, 160);
        try { log(`ingest-seatgeek: write failed city=${city} source_url=${srcUrl}: ${String(error.message).slice(0, 200)}`); } catch { /* logging must not stop the run */ }
      } else { c.written++; }
    }
    report.per_city[city] = c;
    for (const k of COUNTERS) report.totals[k] += c[k] ?? 0;
  }
  report.sample_of_what_would_be_written = samples;
  if (!commit) report.note = 'DRY RUN: nothing written. Re-call with ?commit=true to write.';
  return report;
}

/* WRITE AUTH (follow-up to v21): the public anon key can call a verify_jwt function, so on its own it must not be able to WRITE. ?commit=true needs a header x-cron-secret equal to the Edge secret INGEST_CRON_SECRET (the cron sends it from Vault). Fails CLOSED: no secret configured = no commits. Constant-time compare. */
export function cronSecretOk(provided, expected) {
  if (typeof expected !== 'string' || expected.length < 16) return false;
  if (typeof provided !== 'string' || provided.length !== expected.length) return false;
  let d = 0; for (let i = 0; i < expected.length; i++) d |= provided.charCodeAt(i) ^ expected.charCodeAt(i);
  return d === 0;
}
