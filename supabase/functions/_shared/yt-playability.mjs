// PLAYABLE ONLY (Joe 2026-12-22: "Should only allow videos that can play on the app").
// One shared verdict for the edge functions ingest-youtube and check-embeds: reads YouTube's public watch page (no API key) and says whether the video plays INSIDE our page.
//   { ok: true }              plays embedded
//   { ok: false, why }        will not: embedding off, age-restricted, private/unlisted, blocked in the US, or any non-OK playability status
//   { ok: null,  why }        cannot tell (unreadable page, bot check / plain sign-in wall): NEVER a drop on its own, so a bot check cannot wipe the list
const AGE_WORDS = /\bage\b|age-restricted|inappropriate|\b18\+?\b/i, BOT_WORDS = /not a bot|sign in|log ?in|verify|unusual/i;
// THREE outcomes (same rule as find-my-weed tools/learn-videos.js playabilityOf, passed by Echo and Duet):
//   ok: true   status OK AND an explicit playableInEmbed:true AND a PRESENT, non-empty availableCountries list that includes US
//   ok: false  a CONFIRMED per-video restriction (non-OK status, age-restricted, embedding off, private/unlisted, country list without US)
//   ok: null   unknown: unreadable page, bot check / sign-in wall, or a missing/empty field. Never a drop on its own, never a pass.
export function playabilityOf(html) {
  const t = String(html == null ? '' : html), st = /"playabilityStatus"\s*:\s*\{\s*"status"\s*:\s*"([A-Z_]+)"(?:\s*,\s*"reason"\s*:\s*"([^"]*)")?/.exec(t);
  if (!st) return { ok: null, why: 'unreadable' };
  const reason = st[2] || '';
  if (st[1] !== 'OK') {
    if (AGE_WORDS.test(reason)) return { ok: false, why: 'age-restricted' };
    if (st[1] === 'LOGIN_REQUIRED' || BOT_WORDS.test(reason)) return { ok: null, why: 'sign-in wall (bot check?)' };   // says nothing about the VIDEO
    return { ok: false, why: 'playability ' + st[1] + (reason ? ' (' + reason.slice(0, 60) + ')' : '') };
  }
  if (/"playableInEmbed"\s*:\s*false/.test(t)) return { ok: false, why: 'embedding is off' };
  if (/ytAgeRestricted/.test(t)) return { ok: false, why: 'age-restricted' };
  if (/"isPrivate"\s*:\s*true/.test(t)) return { ok: false, why: 'private' };
  if (/"isUnlisted"\s*:\s*true/.test(t)) return { ok: false, why: 'unlisted' };
  const c = /"availableCountries"\s*:\s*\[([^\]]*)\]/.exec(t), list = c ? c[1].trim() : '';
  if (list && !/"US"/.test(list)) return { ok: false, why: 'not available in the US' };
  if (!/"playableInEmbed"\s*:\s*true/.test(t)) return { ok: null, why: 'no explicit playableInEmbed' };
  if (!list) return { ok: null, why: 'no country list' };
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
