// attendee-email: pure helpers (no I/O, no Deno APIs), tested in tests/attendee-email-message.test.mjs.
// Builds one email per attendee (nobody sees another attendee's address), plain text + HTML, with a signed one-click unsubscribe link
// (RFC 8058 List-Unsubscribe + List-Unsubscribe-Post) that opts the address out of THIS organizer's emails only.

export const MAX_BATCH = 100;   // Resend /emails/batch takes at most 100 emails per call

const esc = (t) => String(t).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const oneLine = (t) => String(t == null ? '' : t).replace(/[\r\n\u2028\u2029]+/g, ' ').trim();

/** base64url without padding (works in Deno and Node) */
export function b64url(s) {
  const bytes = new TextEncoder().encode(String(s));
  let bin = ''; for (const b of bytes) bin += String.fromCharCode(b);
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}
export function unb64url(s) {
  const t = String(s || '').replace(/-/g, '+').replace(/_/g, '/');
  const bin = atob(t + '==='.slice((t.length + 3) % 4));
  return new TextDecoder().decode(Uint8Array.from(bin, (c) => c.charCodeAt(0)));
}

async function hmacHex(secret, msg) {
  const k = await crypto.subtle.importKey('raw', new TextEncoder().encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const sig = new Uint8Array(await crypto.subtle.sign('HMAC', k, new TextEncoder().encode(msg)));
  return Array.from(sig, (x) => x.toString(16).padStart(2, '0')).join('');
}
/** the token binds the address AND the organizer, so a link cannot be edited to unsubscribe someone else or from someone else */
export async function unsubToken(secret, email, owner) {
  if (!secret) throw new Error('no secret');
  return (await hmacHex(secret, 'unsub|' + String(email).toLowerCase() + '|' + String(owner))).slice(0, 32);
}
export async function unsubUrl(base, secret, email, owner) {
  const t = await unsubToken(secret, email, owner);
  return base + '?u=1&e=' + b64url(String(email).toLowerCase()) + '&o=' + encodeURIComponent(owner) + '&t=' + t;
}
/** -> { email, owner } when the link is genuine, else null. Constant-time compare. */
export async function verifyUnsub(secret, params) {
  try {
    const email = unb64url(params.get('e') || '').toLowerCase(), owner = params.get('o') || '', t = params.get('t') || '';
    if (!email || !owner || !/^[0-9a-f]{32}$/.test(t)) return null;
    const want = await unsubToken(secret, email, owner);
    let diff = 0; for (let i = 0; i < 32; i++) diff |= want.charCodeAt(i) ^ t.charCodeAt(i);
    return diff === 0 ? { email, owner } : null;
  } catch (_e) { return null; }
}

/** body from the browser -> { slug, subject, body } or { error } (the SQL checks again; this only saves a round trip) */
export function readInput(b) {
  if (!b || typeof b !== 'object') return { error: 'bad_request' };
  const slug = typeof b.slug === 'string' ? b.slug.trim() : '';
  const subject = oneLine(b.subject), body = typeof b.body === 'string' ? b.body.replace(/\r\n/g, '\n').trim() : '';
  if (!/^[a-z0-9][a-z0-9-]{0,200}$/.test(slug)) return { error: 'bad_slug' };
  if (subject.length < 3 || subject.length > 120) return { error: 'bad_subject' };
  if (body.length < 10 || body.length > 5000) return { error: 'bad_body' };
  return { slug, subject, body };
}

/** one Resend email object for one attendee */
export function buildEmail({ from, replyTo, to, subject, body, event, unsubscribe, site = 'https://keepitil.com' }) {
  const title = oneLine(event && event.title) || 'your event';
  const host = oneLine(event && event.owner_handle) || 'the organizer';
  const link = site + '/event?e=' + encodeURIComponent(event && event.slug || '');
  const why = 'You are getting this because you have a ticket or RSVP for ' + title + ' on KEEPITIL. It was sent by ' + host + '.';
  const text = body + '\n\n—\n' + title + '\n' + link + '\n\n' + why + '\nStop emails from ' + host + ': ' + unsubscribe + '\n';
  const html = '<div style="font-family:system-ui,-apple-system,Segoe UI,Roboto,sans-serif;font-size:15px;line-height:1.5;color:#111">'
    + '<p style="white-space:pre-wrap;margin:0 0 18px">' + esc(body) + '</p>'
    + '<p style="margin:0 0 18px"><a href="' + esc(link) + '" style="color:#0074d4;font-weight:700">' + esc(title) + '</a></p>'
    + '<hr style="border:0;border-top:1px solid #ddd;margin:18px 0">'
    + '<p style="font-size:12px;color:#555;margin:0">' + esc(why) + ' <a href="' + esc(unsubscribe) + '" style="color:#555">Stop emails from ' + esc(host) + '</a>.</p></div>';
  const mail = {
    from, to: [to], subject: oneLine(subject).slice(0, 120), text, html,
    headers: { 'List-Unsubscribe': '<' + unsubscribe + '>', 'List-Unsubscribe-Post': 'List-Unsubscribe=One-Click' },
  };
  if (replyTo) mail.reply_to = replyTo;
  return mail;
}

export function chunks(list, n = MAX_BATCH) { const out = []; for (let i = 0; i < list.length; i += n) out.push(list.slice(i, i + n)); return out; }
