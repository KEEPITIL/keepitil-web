// PLAYABLE ONLY (Joe 2026-12-22: "Should only allow videos that can play on the app").
// One shared verdict for the edge functions ingest-youtube and check-embeds: reads YouTube's public watch page (no API key) and says whether the video plays INSIDE our page.
//   { ok: true }              plays embedded
//   { ok: false, why }        will not: embedding off, age-restricted, private/unlisted, blocked in the US, or any non-OK playability status
//   { ok: null,  why }        cannot tell (unreadable page, bot check / plain sign-in wall): NEVER a drop on its own, so a bot check cannot wipe the list
const AGE_WORDS = /\bage\b|age-restricted|inappropriate|\b18\+?\b/i, BOT_WORDS = /not a bot|sign in|log ?in|verify|unusual/i;
// TEMPORARY / service wording: a passing outage or player error says nothing about THIS video, so it is unknown even when the word "unavailable" is in it ("Service temporarily unavailable. Please try again later.").
const TEMPORARY = /temporar|try again|later|service|network|connection|server|something went wrong|player error|error occurred|unexpected|retry|reload|refresh/i;   // same regex as find-my-weed tools/learn-videos.js @870c66c4
// CLEAR VIDEO wording for a non-OK status: the video itself is gone, private, removed, blocked by country, or not embeddable. Nothing else is a confirmed block.
const SPECIFIC = /video unavailable|this video is unavailable|removed|no longer available|private|terminated|copyright|violat|not available in your country|in your country|deleted|members?-only|embedd/i;   // same regex as find-my-weed tools/learn-videos.js @870c66c4
// the actual ytInitialPlayerResponse object, cut out with a string-aware brace match and JSON.parse'd. null when absent or not valid JSON.
export function playerResponseOf(html) {
  const t = String(html == null ? '' : html), m = /ytInitialPlayerResponse\s*=\s*\{/.exec(t); if (!m) return null;
  let i = m.index + m[0].length - 1, depth = 0, str = false, esc = false;
  for (let j = i; j < t.length; j++) {
    const c = t[j];
    if (str) { if (esc) esc = false; else if (c === '\\') esc = true; else if (c === '"') str = false; continue; }
    if (c === '"') str = true; else if (c === '{') depth++; else if (c === '}' && --depth === 0) { try { return JSON.parse(t.slice(i, j + 1)); } catch (e) { return null; } }
  }
  return null;
}
// THREE outcomes (same rule as find-my-weed tools/learn-videos.js playabilityOf, passed by Echo and Duet):
//   ok: true   status OK AND playabilityStatus.playableInEmbed === true AND microformat.playerMicroformatRenderer.availableCountries present, non-empty, includes US
//   ok: false  a CONFIRMED per-video restriction (age, embedding off, private/unlisted, removed / "Video unavailable", region without US)
//   ok: null   unknown: no player object, bot check / sign-in wall, a generic ERROR/UNPLAYABLE with no specific reason, or a missing/empty field. Never a drop on its own, never a pass.
// Only fields of the parsed object count: a nested "playableInEmbed":true or "availableCountries" elsewhere on the page (related videos, ads) proves nothing.
export function playabilityOf(html) {
  const pr = playerResponseOf(html), ps = pr && pr.playabilityStatus;
  if (!ps || typeof ps.status !== 'string') return { ok: null, why: 'unreadable' };
  const reason = String(ps.reason || (ps.errorScreen && ps.errorScreen.playerErrorMessageRenderer && ps.errorScreen.playerErrorMessageRenderer.reason && (ps.errorScreen.playerErrorMessageRenderer.reason.simpleText || '')) || '');
  if (ps.status !== 'OK') {
    if (AGE_WORDS.test(reason) || ps.status === 'AGE_CHECK_REQUIRED') return { ok: false, why: 'age-restricted' };
    if (ps.status === 'LOGIN_REQUIRED' || BOT_WORDS.test(reason)) return { ok: null, why: 'sign-in wall (bot check?)' };   // says nothing about the VIDEO
    if ((ps.status === 'ERROR' || ps.status === 'UNPLAYABLE') && (TEMPORARY.test(reason) || !SPECIFIC.test(reason))) return { ok: null, why: 'generic ' + ps.status + (reason ? ' (' + reason.slice(0, 40) + ')' : '') };
    return { ok: false, why: 'playability ' + ps.status + (reason ? ' (' + reason.slice(0, 60) + ')' : '') };
  }
  if (ps.playableInEmbed === false) return { ok: false, why: 'embedding is off' };
  if (/ytAgeRestricted/.test(JSON.stringify(ps))) return { ok: false, why: 'age-restricted' };
  const vd = pr.videoDetails || {}, mf = (pr.microformat && pr.microformat.playerMicroformatRenderer) || {};
  if (vd.isPrivate === true) return { ok: false, why: 'private' };
  if (mf.isUnlisted === true) return { ok: false, why: 'unlisted' };
  const list = Array.isArray(mf.availableCountries) ? mf.availableCountries : [];
  if (list.length && list.indexOf('US') < 0) return { ok: false, why: 'not available in the US' };
  if (ps.playableInEmbed !== true) return { ok: null, why: 'no explicit playableInEmbed' };
  if (!list.length) return { ok: null, why: 'no country list' };
  return { ok: true, why: '' };
}
// fetch the watch page and judge it; a failed fetch decides nothing
export async function checkPlayable(id, fetchFn) {
  try {
    const res = await (fetchFn || fetch)('https://www.youtube.com/watch?v=' + encodeURIComponent(id), { headers: { 'User-Agent': 'Mozilla/5.0 (compatible; KEEPITIL/1.0)', 'Accept-Language': 'en-US,en;q=0.9' } });
    if (!res.ok) return { ok: null, why: 'HTTP ' + res.status };
    return playabilityOf(await res.text());
  } catch (e) { return { ok: null, why: 'read failed' }; }
}
