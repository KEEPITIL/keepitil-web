// R12 (keepitil-web-remaining.md): the buyer's ticket confirmation email, with each ticket's door code and QR. DRAFT, NOT DEPLOYED.
// Before this file NOTHING emailed a buyer (checked 2026-12-07 on keepitil-prod: stripe-webhook v56 sends no email, no trigger on event_orders, no SQL
// sender), so a buyer without a KEEPITIL account had no way to see the ticket they paid for: /tickets only lists orders for the signed-in email.
//
// OFF until TICKET_EMAIL_ENABLED is exactly "true" (an edge-function secret: Joe/KODE). Sent through Resend from noreply@keepitil.com, the KEEPITIL
// sender the auth emails use. webhook.mjs calls it only when fulfill_ticket_order INSERTED rows, so a Stripe retry of the same session (rows
// skipped as duplicates) never sends a second email. A failed send is recorded in the webhook ledger and NEVER fails the webhook or the order.
//
// The QR is the same door payload /tickets shows (assets/js/kil-ticket-qr.js with prefix: "KIL-" + the 32-hex qr_token; check_in_ticket strips the
// prefix). It is drawn as an HTML table of black and white cells, because mail apps block SVG and data: images and hosted QR images would hand the
// token to a third party. The code is also printed as text, and the email links to /tickets for the live ticket.
import qrcode from './qrcode.mjs';

export const SITE = 'https://keepitil.com';
export const FROM = { address: 'noreply@keepitil.com', name: 'KEEPITIL Tickets' };
const TOKEN = /^[0-9a-f]{32}$/i;
const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

/** The door payload for a stored token, exactly as /tickets builds it (KilTicketQr.payload(token, {prefix:true})); '' for anything else. */
export function ticketPayload(token) { const t = String(token || ''); return TOKEN.test(t) ? 'KIL-' + t : ''; }

/** A QR for `text` as an email-safe HTML table (4-module quiet zone, `cell` px per module). */
export function qrTable(text, cell) {
  const px = cell || 4, q = qrcode(0, 'M'); q.addData(text); q.make();
  const n = q.getModuleCount(), quiet = 4, size = (n + quiet * 2) * px;
  let rows = '';
  for (let r = -quiet; r < n + quiet; r++) {
    let tds = '';
    for (let c = -quiet; c < n + quiet; c++) {
      const dark = r >= 0 && c >= 0 && r < n && c < n && q.isDark(r, c);
      tds += '<td width="' + px + '" height="' + px + '" bgcolor="' + (dark ? '#000000' : '#ffffff') + '" style="width:' + px + 'px;height:' + px + 'px;padding:0;font-size:0;line-height:0"></td>';
    }
    rows += '<tr>' + tds + '</tr>';
  }
  return '<table role="img" aria-label="Ticket QR code" cellpadding="0" cellspacing="0" border="0" width="' + size + '" style="border-collapse:collapse;width:' + size + 'px;margin:0 auto">' + rows + '</table>';
}

function when(startsAt, tz) {
  const d = new Date(startsAt); if (!startsAt || isNaN(d)) return '';
  try { return new Intl.DateTimeFormat('en-US', { weekday: 'short', month: 'short', day: 'numeric', year: 'numeric', hour: 'numeric', minute: '2-digit', timeZone: tz || 'America/Los_Angeles', timeZoneName: 'short' }).format(d); }
  catch (e) { return new Intl.DateTimeFormat('en-US', { dateStyle: 'medium', timeStyle: 'short', timeZone: 'UTC' }).format(d) + ' UTC'; }
}

/** { to, subject, html, text } for one paid checkout, or null when there is no address or no valid ticket.
 *  event: { title, slug, starts_at, tz, venue, city }; tickets: [{ qr_token, qty, tier_name }] (one per order row; a row admits `qty` people). */
export function buildTicketEmail(input) {
  const to = String((input && input.to) || '').trim(), ev = (input && input.event) || {};
  const tickets = ((input && input.tickets) || []).filter((t) => t && ticketPayload(t.qr_token));
  if (!/^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+$/.test(to) || !tickets.length) return null;
  const title = String(ev.title || 'your event'), at = when(ev.starts_at, ev.tz), place = [ev.venue, ev.city].filter(Boolean).join(', ');
  const link = SITE + '/tickets' + (ev.slug ? '?e=' + encodeURIComponent(ev.slug) : '');
  const admits = (t) => { const q = Number.isSafeInteger(t.qty) && t.qty > 0 ? t.qty : 1; return q === 1 ? 'Admits 1' : 'Admits ' + q; };
  const label = (t) => [t.tier_name ? String(t.tier_name) : 'Ticket', admits(t)].join(' · ');
  const subject = 'Your tickets: ' + title.slice(0, 120);
  const blocks = tickets.map((t, i) => '<tr><td style="padding:20px 0;border-top:1px solid #e5e5e5;text-align:center">'
    + '<div style="font:600 15px/1.4 Arial,sans-serif;color:#111;margin:0 0 12px">' + (tickets.length > 1 ? 'Ticket ' + (i + 1) + ' of ' + tickets.length + ': ' : '') + esc(label(t)) + '</div>'
    + qrTable(ticketPayload(t.qr_token))
    + '<div style="font:13px/1.4 Menlo,Consolas,monospace;color:#333;margin:12px 0 0;word-break:break-all">' + esc(ticketPayload(t.qr_token)) + '</div></td></tr>').join('');
  const html = '<!doctype html><html><body style="margin:0;padding:0;background:#f4f4f4">'
    + '<table width="100%" cellpadding="0" cellspacing="0" border="0" style="background:#f4f4f4"><tr><td align="center" style="padding:24px 12px">'
    + '<table width="100%" cellpadding="0" cellspacing="0" border="0" style="max-width:520px;background:#ffffff;border-radius:12px"><tr><td style="padding:28px 24px 8px">'
    + '<div style="font:700 13px/1 Arial,sans-serif;letter-spacing:.12em;color:#555">KEEPITIL</div>'
    + '<h1 style="font:700 22px/1.3 Arial,sans-serif;color:#111;margin:14px 0 6px">' + esc(title) + '</h1>'
    + (at ? '<div style="font:15px/1.5 Arial,sans-serif;color:#333">' + esc(at) + '</div>' : '')
    + (place ? '<div style="font:15px/1.5 Arial,sans-serif;color:#333">' + esc(place) + '</div>' : '')
    + '<p style="font:15px/1.5 Arial,sans-serif;color:#333;margin:16px 0 0">You\'re in. Show the QR code at the door. It works from this email or from your tickets page.</p>'
    + '</td></tr><tr><td style="padding:0 24px"><table width="100%" cellpadding="0" cellspacing="0" border="0">' + blocks + '</table></td></tr>'
    + '<tr><td style="padding:8px 24px 28px;text-align:center"><a href="' + esc(link) + '" style="display:inline-block;background:#111;color:#fff;text-decoration:none;font:600 15px/1 Arial,sans-serif;padding:14px 22px;border-radius:999px">View your tickets</a>'
    + '<p style="font:12px/1.5 Arial,sans-serif;color:#777;margin:18px 0 0">Each code gets in once. Don\'t share it. Questions? Reply to the organizer from the event page, or email info@keepitil.com.</p></td></tr>'
    + '</table></td></tr></table></body></html>';
  const text = ['KEEPITIL', '', title, at, place, '', 'You\'re in. Show the QR code at the door, or give the code below.', '']
    .concat(tickets.map((t, i) => (tickets.length > 1 ? 'Ticket ' + (i + 1) + ' of ' + tickets.length + ': ' : '') + label(t) + '\n' + ticketPayload(t.qr_token)))
    .concat(['', 'View your tickets: ' + link, '', 'Each code gets in once. Don\'t share it. Questions? info@keepitil.com'])
    .filter((l, i, a) => !(l === '' && a[i - 1] === '')).join('\n');
  return { to: to, subject: subject, html: html, text: text };
}

/** The sender webhook.mjs calls as deps.ticketEmail(ctx), ctx = { session, event_id, to, qr_tokens }. Resolves a short outcome for the ledger:
 *  'off' | 'not_configured' | 'nothing_to_send' | 'sent' | 'failed'. Never throws.
 *  env: { TICKET_EMAIL_ENABLED, RESEND_API_KEY }; load(eventId, tokens) -> { event, tickets } (index.ts reads them with the service role). */
export function makeTicketEmailSender(env, fetchImpl, load) {
  return async function ticketEmail(ctx) {
    if (!env || env.TICKET_EMAIL_ENABLED !== 'true') return 'off';
    if (!env.RESEND_API_KEY || typeof load !== 'function') return 'not_configured';
    try {
      const tokens = ((ctx && ctx.qr_tokens) || []).filter((t) => TOKEN.test(String(t || '')));
      if (!tokens.length || !ctx.to) return 'nothing_to_send';
      const got = await load(ctx.event_id, tokens);
      const m = got && buildTicketEmail({ to: ctx.to, event: got.event, tickets: got.tickets });
      if (!m) return 'nothing_to_send';
      const r = await fetchImpl('https://api.resend.com/emails', {
        method: 'POST',
        // Resend keeps an idempotency key for 24 h: a repeat of the same session and the same tickets is not sent twice
        headers: { authorization: 'Bearer ' + env.RESEND_API_KEY, 'content-type': 'application/json', 'idempotency-key': ('kil-tickets-' + String(ctx.session || '') + '-' + tokens.slice().sort().join('').slice(0, 64)).slice(0, 256) },
        body: JSON.stringify({ from: FROM.name + ' <' + FROM.address + '>', to: [m.to], subject: m.subject, html: m.html, text: m.text }),
      });
      return r && r.ok ? 'sent' : 'failed';
    } catch (e) { return 'failed'; }
  };
}
