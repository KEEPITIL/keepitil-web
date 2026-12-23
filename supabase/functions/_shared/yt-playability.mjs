// PLAYABLE ONLY (Joe 2026-12-22: "Should only allow videos that can play on the app").
// One shared verdict for the edge functions ingest-youtube and check-embeds: reads YouTube's public watch page (no API key) and says whether the video plays INSIDE our page.
//   { ok: true }              plays embedded
//   { ok: false, why }        will not: embedding off, age-restricted, private/unlisted, blocked in the US, or any non-OK playability status
//   { ok: null,  why }        cannot tell (unreadable page, bot check / plain sign-in wall): NEVER a drop on its own, so a bot check cannot wipe the list
export function playabilityOf(html) {
  const t = String(html == null ? '' : html), st = /"playabilityStatus":\{"status":"([A-Z_]+)"(?:,"reason":"([^"]*)")?/.exec(t);
  if (!st) return { ok: null, why: 'unreadable' };
  // a bot check or plain sign-in wall ("Sign in to confirm you're not a bot") says nothing about the VIDEO. Only age wording (word boundaries) makes a sign-in wall a block.
  if (st[1] === 'LOGIN_REQUIRED' && !/\bage\b|age-restricted|inappropriate|\b18\+?\b/i.test(st[2] || '')) return { ok: null, why: 'sign-in wall (bot check?)' };
  if (st[1] !== 'OK') return { ok: false, why: 'playability ' + st[1] + (st[2] ? ' (' + st[2].slice(0, 60) + ')' : '') };
  if (/"playableInEmbed":false/.test(t)) return { ok: false, why: 'embedding is off' };
  if (/ytAgeRestricted/.test(t)) return { ok: false, why: 'age-restricted' };
  if (/"isPrivate":true/.test(t)) return { ok: false, why: 'private' };
  if (/"isUnlisted":true/.test(t)) return { ok: false, why: 'unlisted' };
  const c = /"availableCountries":\[([^\]]*)\]/.exec(t); if (c && c[1].trim() && !/"US"/.test(c[1])) return { ok: false, why: 'not available in the US' };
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
