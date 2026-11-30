// Per-app branded auth emails: ONE source of truth for the Send Email Hook (auth-send-email).
// Ported from the Go templates applied to keepitil-prod on 2026-11-29 (brand = prefix of redirect_to). tests/auth-send-email.test.mjs
// compares this output with the Go-rendered HTML in tests/fixtures/auth-email-go/ so the two cannot drift silently.
// Pure functions, no I/O, no secrets.

export const FONT = "-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif";

export const BRANDS = {
  tuitea: { name: 'TUITEA', color: '#3F7658', bg: '#F6F3EC', icon: 'https://keepitil.com/app/tuitea/icon-192.png', line: 'Your family, health and meals in one place.',
    foot: '<a href="https://apps.apple.com/app/id6806472413" style="color:#3E7A57;font-weight:700;text-decoration:none;">&#63743; Get TUITEA on the App Store</a>', footText: 'Get TUITEA on the App Store: https://apps.apple.com/app/id6806472413' },
  fmw: { name: 'Find My Weed', color: '#0A7A33', bg: '#EEF6EE', icon: 'https://findmyweedapp.com/icons/icon-192.png', line: 'State-licensed cannabis businesses near you. For adults 21+.',
    foot: 'Find My Weed &middot; <a href="https://findmyweedapp.com/privacy" style="color:#8A8F84;">Privacy</a> &middot; <a href="https://findmyweedapp.com/terms" style="color:#8A8F84;">Terms</a>', footText: 'Find My Weed. Privacy: https://findmyweedapp.com/privacy Terms: https://findmyweedapp.com/terms' },
  kwars: { name: 'KWARS', color: '#1F2A24', bg: '#F1F1F1', icon: 'https://keepitil.com/icon-192.png', line: 'Your KWARS progress, saved to your account.',
    foot: 'KWARS by KEEPITIL &middot; <a href="https://keepitil.com/privacy.html" style="color:#8A8F84;">Privacy</a> &middot; <a href="https://keepitil.com/terms.html" style="color:#8A8F84;">Terms</a>', footText: 'KWARS by KEEPITIL. Privacy: https://keepitil.com/privacy.html Terms: https://keepitil.com/terms.html' },
  keepitil: { name: 'KEEPITIL', color: '#1F2A24', bg: '#F6F3EC', icon: 'https://keepitil.com/icon-192.png', line: '',
    foot: 'KEEPITIL LLC &middot; <a href="https://keepitil.com/privacy.html" style="color:#8A8F84;">Privacy</a> &middot; <a href="https://keepitil.com/terms.html" style="color:#8A8F84;">Terms</a>', footText: 'KEEPITIL LLC. Privacy: https://keepitil.com/privacy.html Terms: https://keepitil.com/terms.html' }
};

// the email_action_type values Supabase sends -> our template key
export const TYPE_KEY = { signup: 'confirmation', magiclink: 'magic_link', invite: 'invite', recovery: 'recovery', email_change: 'email_change', reauthentication: 'reauthentication' };

export const TYPES = {
  confirmation: { subj: 'Confirm your email for {name}', tuitea_subj: 'Welcome to TUITEA \u{1F33A} Confirm your email', h: 'Confirm your email', tuitea_h: 'Welcome to TUITEA \u{1F33A}', body: 'Confirm your email to finish signing up for {name}.', btn: 'Confirm my email' },
  magic_link: { subj: 'Your {name} sign-in link', h: 'Sign in to {name}', body: 'Tap the button to sign in. The link works once and expires shortly.', btn: 'Sign in' },
  invite: { subj: "You're invited to {name}", h: "You're invited to {name}", body: 'Tap the button to accept your invite and set up your account.', btn: 'Accept invite' },
  email_change: { subj: 'Confirm your new email for {name}', h: 'Confirm your new email', body: 'Tap the button to confirm this as the new email for your {name} account.', btn: 'Confirm new email' },
  recovery: { subj: 'Reset your {name} password', tuitea_subj: 'Set your TUITEA password', h: 'Reset your password', tuitea_h: 'Set your TUITEA password', body: 'Tap the button to choose a new {name} password. The link works once and expires shortly.', btn: 'Choose a new password' },
  // not in the Go templates (reauthentication has no Go template today): a code, no link
  reauthentication: { subj: 'Your {name} confirmation code', h: 'Confirm it is you', body: 'Enter this code to confirm it is you. It works once and expires shortly.', btn: '' }
};

// Same prefix rules as the Go preamble (a prefix of redirect_to; anything else is KEEPITIL). Kept byte-for-byte equivalent on purpose:
// "https://findmyweedapp.com" and ".../app/findmyweed" on keepitil.com -> fmw; "https://keepitil.com/join" and ".../app/tuitea" -> tuitea; ".../games/kwars" -> kwars.
export function brandFor(redirectTo) {
  const r = typeof redirectTo === 'string' ? redirectTo : '';
  let b = 'keepitil';
  if (r.startsWith('https://findmyweedapp.com')) b = 'fmw';
  if (r.startsWith('https://keepitil.com/app/findmyweed')) b = 'fmw';   // the drop-in still served at keepitil.com/app/findmyweed/ (live template has the same rule since 11-29 23:2x)
  if (r.startsWith('https://keepitil.com/join')) b = 'tuitea';
  if (r.startsWith('https://keepitil.com/app/tuitea')) b = 'tuitea';
  if (r.startsWith('https://keepitil.com/games/kwars')) b = 'kwars';
  return b;
}

export function esc(s) {
  return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
}

function parts(typeKey, brand) {
  const B = BRANDS[brand], T = TYPES[typeKey];
  const tuiteaH = brand === 'tuitea' && T.tuitea_h;
  return {
    subject: (brand === 'tuitea' && T.tuitea_subj) ? T.tuitea_subj : T.subj.replace('{name}', B.name),
    heading: tuiteaH ? T.tuitea_h : T.h.replace('{name}', B.name),
    body: T.body.replace('{name}', B.name),
    button: T.btn
  };
}

// { subject, html, text } for one email. ctx = { url, code }. url is the already-built link (omitted for reauthentication); code is the 6-digit token (reauthentication only).
export function renderEmail(typeKey, brand, ctx) {
  const B = BRANDS[brand], P = parts(typeKey, brand), url = ctx && ctx.url ? ctx.url : '', code = ctx && ctx.code ? ctx.code : '';
  const line = B.line ? '<p style="font-family:' + FONT + ';font-size:14px;line-height:1.5;color:#6E7566;margin:0 0 12px;">' + B.line + '</p>' : '';
  const codeBox = typeKey === 'reauthentication'
    ? '<p style="font-family:' + FONT + ';font-size:28px;font-weight:700;letter-spacing:6px;color:' + B.color + ';margin:8px 0 12px;">' + esc(code) + '</p>' : '';
  const action = typeKey === 'reauthentication' ? '' :
    '<tr><td align="center" style="padding:8px 28px 8px;"><table role="presentation" cellspacing="0" cellpadding="0" border="0"><tr><td bgcolor="' + B.color + '" style="border-radius:12px;">' +
    '<a href="' + esc(url) + '" target="_blank" style="display:inline-block;padding:14px 28px;font-family:' + FONT + ';font-size:17px;font-weight:700;color:#FFFFFF;text-decoration:none;border-radius:12px;">' + P.button + '</a>' +
    '</td></tr></table></td></tr>' +
    '<tr><td style="padding:16px 28px 24px;font-family:' + FONT + ';font-size:13px;line-height:1.5;color:#6E7566;">If the button does not work, open this link:<br>' +
    '<a href="' + esc(url) + '" target="_blank" style="color:' + B.color + ';word-break:break-all;">' + esc(url) + '</a><br><br>If you did not ask for this, you can ignore this email. Nothing on your account changes.</td></tr>';
  const tail = typeKey === 'reauthentication'
    ? '<tr><td style="padding:8px 28px 24px;font-family:' + FONT + ';font-size:13px;line-height:1.5;color:#6E7566;">If you did not ask for this, you can ignore this email. Nothing on your account changes.</td></tr>' : '';
  const html = '<!doctype html><html><head><meta charset="utf-8"><meta name="color-scheme" content="light dark"><meta name="supported-color-schemes" content="light dark"></head><body style="margin:0;padding:0;">' +
    '<table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" style="background:' + B.bg + ';"><tr><td align="center" style="padding:28px 16px;">' +
    '<table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" style="max-width:480px;background:#FFFFFF;border-radius:16px;">' +
    '<tr><td align="center" style="padding:28px 24px 8px;">' +
    '<img src="' + B.icon + '" width="64" height="64" alt="' + B.name + '" style="display:block;border:0;border-radius:14px;">' +
    '<div style="font-family:' + FONT + ';font-size:22px;font-weight:700;color:' + B.color + ';letter-spacing:0.5px;padding-top:10px;">' + B.name + '</div>' +
    '</td></tr>' +
    '<tr><td style="padding:8px 28px 0;font-family:' + FONT + ';">' +
    '<h1 style="font-family:' + FONT + ';font-size:20px;line-height:1.3;color:#1F2A24;margin:12px 0 8px;">' + P.heading + '</h1>' +
    '<p style="font-family:' + FONT + ';font-size:16px;line-height:1.5;color:#3A3F36;margin:0 0 12px;">' + P.body + '</p>' + codeBox + line +
    '</td></tr>' + action + tail +
    '</table>' +
    '<p style="font-family:' + FONT + ';font-size:12px;line-height:1.5;color:#8A8F84;margin:16px 0 0;">' + B.foot + '</p>' +
    '</td></tr></table></body></html>';
  const text = [B.name, '', P.heading, '', P.body, '']
    .concat(typeKey === 'reauthentication' ? [code, ''] : [P.button + ': ' + url, ''])
    .concat(B.line ? [B.line, ''] : [])
    .concat(['If you did not ask for this, you can ignore this email. Nothing on your account changes.', '', B.footText]).join('\n');
  return { subject: P.subject, html: html, text: text };
}
