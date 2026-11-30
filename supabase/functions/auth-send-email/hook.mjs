// Supabase Auth "Send Email" hook: per-app branded auth emails with a per-app From. NOT deployed and NOT enabled by merging this file.
// See docs/auth-email/SEND_EMAIL_HOOK.md (secrets by name, enable / disable, DNS). Deploy (later, Joe's go): supabase functions deploy auth-send-email --no-verify-jwt
// Secrets (names only): SEND_EMAIL_HOOK_SECRET, RESEND_API_KEY; optional FMW_MAIL_PROVIDER (cloudflare | resend), CF_ACCOUNT_ID, CF_EMAIL_TOKEN, FMW_RESEND_API_KEY, FMW_FROM_ADDRESS.
// Nothing here logs an address, a token, a link or a secret: failures log one fixed code only.
import { BRANDS, TYPE_KEY, brandFor, renderEmail } from './brand.mjs';

const KEEPITIL_FROM = 'noreply@keepitil.com';
const FMW_FROM_DEFAULT = 'noreply@findmyweedapp.com';
const TOLERANCE_SEC = 300;

function fail(status, code, message) {
  return new Response(JSON.stringify({ error: { http_code: status, message: message || code } }), { status: status, headers: { 'content-type': 'application/json' } });
}
function ok() { return new Response('{}', { status: 200, headers: { 'content-type': 'application/json' } }); }
function logCode(code) { try { console.error('auth-send-email', code); } catch (e) { /* nothing */ } }

function b64ToBytes(b64) {
  const bin = atob(b64), out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}
function bytesToB64(buf) {
  let s = ''; const a = new Uint8Array(buf);
  for (let i = 0; i < a.length; i++) s += String.fromCharCode(a[i]);
  return btoa(s);
}
function safeEqual(a, b) {
  if (a.length !== b.length) return false;
  let r = 0;
  for (let i = 0; i < a.length; i++) r |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return r === 0;
}

// Standard Webhooks (what Supabase Auth hooks use): headers webhook-id, webhook-timestamp, webhook-signature ("v1,<base64>" , space separated list).
// The secret is Supabase's "v1,whsec_<base64>" (also accepted: "whsec_<base64>" or bare base64).
export async function verifyStandardWebhook(raw, headers, secret, nowSec) {
  try {
    if (!secret || !raw) return false;
    const id = headers.get('webhook-id'), ts = headers.get('webhook-timestamp'), sig = headers.get('webhook-signature');
    if (!id || !ts || !sig || !/^\d+$/.test(ts)) return false;
    if (Math.abs((nowSec || Math.floor(Date.now() / 1000)) - Number(ts)) > TOLERANCE_SEC) return false;
    const key = String(secret).replace(/^v1,/, '').replace(/^whsec_/, '');
    const keyBytes = b64ToBytes(key);
    if (!keyBytes.length) return false;
    const k = await crypto.subtle.importKey('raw', keyBytes, { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
    const expected = bytesToB64(await crypto.subtle.sign('HMAC', k, new TextEncoder().encode(id + '.' + ts + '.' + raw)));
    return String(sig).split(' ').some(function (p) { const i = p.indexOf(','); return i > 0 && p.slice(0, i) === 'v1' && safeEqual(p.slice(i + 1), expected); });
  } catch (e) { return false; }
}

// The verify link exactly as Supabase builds it: {auth server}/auth/v1/verify?token={token_hash}&type={type}&redirect_to={redirect_to}.
// base = the AUTH SERVER url (SUPABASE_URL, https://<ref>.supabase.co). email_data.site_url is the app's Site URL (keepitil.com), NOT the auth server: using it would 404.
export function verifyLink(base, tokenHash, type, redirectTo) {
  return String(base).replace(/\/+$/, '') + '/auth/v1/verify?token=' + encodeURIComponent(tokenHash) + '&type=' + encodeURIComponent(type) + '&redirect_to=' + encodeURIComponent(redirectTo);
}
// TUITEA recovery lands on its own token_hash page (same as the Go template), every other case uses the verify link.
export function linkFor(brand, type, base, tokenHash, redirectTo) {
  if (brand === 'tuitea' && type === 'recovery') return 'https://keepitil.com/app/tuitea/password/?token_hash=' + encodeURIComponent(tokenHash) + '&type=recovery';
  return verifyLink(base, tokenHash, type, redirectTo);
}

// email_change: with Secure Email Change on, Supabase wants TWO emails. Its field names are historical: the CURRENT address gets token_hash_new,
// the NEW address gets token_hash (docs: supabase.com/docs/guides/auth/auth-hooks/send-email-hook). With it off, only the new address gets one (token_hash).
export function recipients(user, ed) {
  const type = ed.email_action_type;
  if (type !== 'email_change') return [{ to: user.email, tokenHash: ed.token_hash, code: ed.token }];
  const out = [];
  if (user.new_email) {
    if (user.email && ed.token_hash_new) out.push({ to: user.email, tokenHash: ed.token_hash_new, code: ed.token });
    if (ed.token_hash) out.push({ to: user.new_email, tokenHash: ed.token_hash, code: ed.token_new });
  } else if (user.email && ed.token_hash) out.push({ to: user.email, tokenHash: ed.token_hash, code: ed.token });
  return out;
}

// ---- providers ----
// Each takes { from: {address,name}, to, subject, html, text } and resolves true / false. They never throw and never log.
export function resendProvider(apiKey, fetchImpl) {
  return async function (m) {
    try {
      const r = await fetchImpl('https://api.resend.com/emails', { method: 'POST', headers: { authorization: 'Bearer ' + apiKey, 'content-type': 'application/json' },
        body: JSON.stringify({ from: m.from.name + ' <' + m.from.address + '>', to: [m.to], subject: m.subject, html: m.html, text: m.text }) });
      return !!(r && r.ok);
    } catch (e) { return false; }
  };
}
export function cloudflareProvider(accountId, token, fetchImpl) {
  return async function (m) {
    try {
      const r = await fetchImpl('https://api.cloudflare.com/client/v4/accounts/' + encodeURIComponent(accountId) + '/email/sending/send', { method: 'POST', headers: { authorization: 'Bearer ' + token, 'content-type': 'application/json' },
        body: JSON.stringify({ from: { address: m.from.address, name: m.from.name }, to: m.to, subject: m.subject, html: m.html, text: m.text }) });
      if (!r || !r.ok) return false;
      try { const j = await r.json(); if (j && j.success === false) return false; } catch (e) { /* a 2xx without a body is a send */ }
      return true;
    } catch (e) { return false; }
  };
}

// Which provider + From for a brand. Returns { send, from, fallback } (fallback = the KEEPITIL Resend sender, with the brand's display name) or null when nothing can send.
export function pickSender(brand, env, fetchImpl) {
  const name = BRANDS[brand].name;
  const kil = env.RESEND_API_KEY ? resendProvider(env.RESEND_API_KEY, fetchImpl) : null;
  const kilFrom = { address: KEEPITIL_FROM, name: name };
  if (brand !== 'fmw') return kil ? { send: kil, from: kilFrom, fallback: null } : null;
  const addr = env.FMW_FROM_ADDRESS || FMW_FROM_DEFAULT, fmwFrom = { address: addr, name: name };
  const mode = String(env.FMW_MAIL_PROVIDER || '').toLowerCase();
  let primary = null;
  if (mode === 'cloudflare' && env.CF_ACCOUNT_ID && env.CF_EMAIL_TOKEN) primary = cloudflareProvider(env.CF_ACCOUNT_ID, env.CF_EMAIL_TOKEN, fetchImpl);
  else if (mode === 'resend' && (env.FMW_RESEND_API_KEY || env.RESEND_API_KEY)) primary = resendProvider(env.FMW_RESEND_API_KEY || env.RESEND_API_KEY, fetchImpl);
  if (primary) return { send: primary, from: fmwFrom, fallback: kil ? { send: kil, from: kilFrom } : null };
  return kil ? { send: kil, from: kilFrom, fallback: null } : null;   // FMW provider not configured: FMW name, keepitil.com address, so nothing fails to send
}

export async function handleHook(req, env, fetchImpl, nowSec) {
  if (req.method !== 'POST') return fail(405, 'method');
  if (!env.SEND_EMAIL_HOOK_SECRET) { logCode('hook_not_configured'); return fail(503, 'hook_not_configured'); }
  const raw = await req.text();
  if (!(await verifyStandardWebhook(raw, req.headers, env.SEND_EMAIL_HOOK_SECRET, nowSec))) { logCode('bad_signature'); return fail(401, 'bad_signature'); }
  let p;
  try { p = JSON.parse(raw); } catch (e) { logCode('bad_json'); return fail(400, 'bad_json'); }
  const user = p && p.user, ed = p && p.email_data;
  if (!user || !ed || typeof ed.email_action_type !== 'string') { logCode('bad_payload'); return fail(400, 'bad_payload'); }
  const typeKey = TYPE_KEY[ed.email_action_type];
  if (!typeKey) { logCode('unknown_type'); return fail(400, 'unknown_type'); }
  const base = env.AUTH_BASE_URL || env.SUPABASE_URL;
  if (!base && typeKey !== 'reauthentication') { logCode('no_auth_base'); return fail(500, 'no_auth_base'); }
  const redirect = typeof ed.redirect_to === 'string' ? ed.redirect_to : '';
  const brand = brandFor(redirect);
  const list = recipients(user, ed).filter(function (r) { return r && typeof r.to === 'string' && r.to.indexOf('@') > 0 && (typeKey === 'reauthentication' ? !!r.code : !!r.tokenHash); });
  if (!list.length) { logCode('no_recipient'); return fail(400, 'no_recipient'); }
  const sender = pickSender(brand, env, fetchImpl);
  if (!sender) { logCode('no_provider'); return fail(503, 'no_provider'); }
  const toRedirect = redirect || (typeof ed.site_url === 'string' ? ed.site_url : '');
  for (const r of list) {
    const mail = renderEmail(typeKey, brand, { url: typeKey === 'reauthentication' ? '' : linkFor(brand, ed.email_action_type, base, r.tokenHash, toRedirect), code: r.code });
    const msg = { to: r.to, subject: mail.subject, html: mail.html, text: mail.text };
    let sent = await sender.send(Object.assign({ from: sender.from }, msg));
    if (!sent && sender.fallback) sent = await sender.fallback.send(Object.assign({ from: sender.fallback.from }, msg));
    if (!sent) { logCode('send_failed'); return fail(502, 'send_failed'); }
  }
  return ok();
}
