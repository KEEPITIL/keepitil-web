// DRAFT (not deployed). Drains public.listing_outbox: claim codes and venue booking requests. Email only; SMS stays queued until a sender exists.
// Sent from the KEEPITIL address via an injected sender (the same mailer the ticket emails use), never with the requester's address as From.
const esc = (s) => String(s == null ? '' : s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
export function render(row) {
  const p = row.payload || {};
  if (row.topic === 'claim_code') return { subject: 'Your KEEPITIL verification code', text: 'Your code to claim ' + (p.name || 'your listing') + ' on KEEPITIL is ' + p.code + '. It works for 30 minutes. If you did not ask for it, ignore this email.', html: '<p>Your code to claim <b>' + esc(p.name || 'your listing') + '</b> on KEEPITIL is</p><p style="font-size:24px;letter-spacing:4px"><b>' + esc(p.code) + '</b></p><p>It works for 30 minutes. If you did not ask for it, ignore this email.</p>' };
  if (row.topic === 'booking_request') {
    const lines = [['Name', p.name], ['Email', p.email], ['Phone', p.phone], ['Event type', p.event_type], ['Date', p.date], ['Guests', p.guests], ['Room', p.room], ['Add-ons', p.addons], ['Notes', p.notes]].filter((x) => x[1]);
    return { subject: 'Quote request for ' + (p.venue || 'your venue') + ' via KEEPITIL', reply_to: p.email || undefined, text: lines.map((x) => x[0] + ': ' + x[1]).join('\n') + '\n\nReply to this email to answer them directly.', html: '<p>New quote request via KEEPITIL:</p><ul>' + lines.map((x) => '<li><b>' + x[0] + ':</b> ' + esc(x[1]) + '</li>').join('') + '</ul><p>Reply to this email to answer them directly.</p>' };
  }
  if (row.topic === 'brand_request') {
    const lines = [['Name', p.name], ['Email', p.email], ['Phone', p.phone], ['Message', p.notes]].filter((x) => x[1]);
    return { subject: 'New message for ' + (p.brand || 'your brand') + ' via KEEPITIL', reply_to: p.email || undefined, text: lines.map((x) => x[0] + ': ' + x[1]).join('\n') + '\n\nReply to this email to answer them directly.', html: '<p>New message via KEEPITIL:</p><ul>' + lines.map((x) => '<li><b>' + x[0] + ':</b> ' + esc(x[1]) + '</li>').join('') + '</ul><p>Reply to this email to answer them directly.</p>' };
  }
  return null;
}
/** rows: queued outbox rows; send(msg) -> Promise; mark(id, patch) -> Promise. Returns counts. Never throws on one bad row. */
export async function drain(rows, send, mark, now = Date.now) {
  const out = { sent: 0, failed: 0, skipped: 0 };
  for (const row of rows) {
    if (row.channel !== 'email') { out.skipped++; continue; }
    const m = render(row);
    if (!m || !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(row.to_addr || '')) { await mark(row.id, { status: 'failed', last_error: 'unrenderable', attempts: (row.attempts | 0) + 1 }); out.failed++; continue; }
    try { await send({ to: row.to_addr, ...m }); await mark(row.id, { status: 'sent', sent_at: new Date(now()).toISOString(), attempts: (row.attempts | 0) + 1 }); out.sent++; }
    catch (e) { const n = (row.attempts | 0) + 1; await mark(row.id, { status: n >= 5 ? 'failed' : 'queued', last_error: String(e && e.message || e).slice(0, 300), attempts: n }); out.failed++; }
  }
  return out;
}
