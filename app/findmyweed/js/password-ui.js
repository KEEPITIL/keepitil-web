// PASSWORD helpers shared by the sign-in / sign-up page (js/signup.js) and the account page (js/account.js): the rules, the strength hint, and the field with its Show / Hide toggle.
//   * a password is 8 to 72 characters (the project's own bcrypt limit is 72 bytes; 8 is OUR floor, the server's default is lower); nothing else is demanded (no forced symbols)
//   * strength() is advice only (Weak / Okay / Strong): length first, then a mix of letters, digits and symbols; a few very common passwords are always Weak. It never blocks a password that meets the floor.
//   * the value lives in the input only: it is never put in a URL, never logged, never stored (no storage use here at all); the toggle only flips the input type
//   * mountChange(): the account page's "Set or change password" card (auth.updateUser via FMW_AUTH.updatePassword with the signed-in token)
(function (root) {
  var MIN = 8, MAX = 72;
  var COPY = {
    label: 'Password', newLabel: 'New password', show: 'Show', hide: 'Hide', hint: 'At least 8 characters.', short: 'Use at least 8 characters.', long: 'Use at most 72 characters.',
    weak: 'Weak: add length or a mix of letters and numbers.', ok: 'Okay.', strong: 'Strong.',
    promptTitle: 'Set your password', promptNote: 'Your business account needs its own password. You will use it, with your email, to sign in. The emailed sign-in link keeps working too.',
    cardTitle: 'Set or change password', cardNote: 'Optional. Once you set one you can sign in with your email and password; the emailed sign-in link keeps working.', cardSave: 'Save password',
    cardOk: 'Password saved.', cardFail: 'Could not save the password. Check it and try again, or sign in again first.', cardSame: 'That is already your password. Choose a different one.'
  };
  var COMMON = /^(?:password|passw0rd|12345678|123456789|1234567890|qwertyui|qwerty123|iloveyou|letmein1|admin123|welcome1|abc12345|11111111|00000000)$/i;
  // '' when the password meets the floor, else 'short' | 'long'
  function problem(pw) { var s = String(pw == null ? '' : pw); return s.length < MIN ? 'short' : s.length > MAX ? 'long' : ''; }
  // { level: 0 weak | 1 okay | 2 strong, key }
  function strength(pw) {
    var s = String(pw == null ? '' : pw), classes = [/[a-z]/, /[A-Z]/, /[0-9]/, /[^A-Za-z0-9]/].filter(function (re) { return re.test(s); }).length;
    if (s.length < MIN || COMMON.test(s) || /^(.)\1+$/.test(s)) return { level: 0, key: 'weak' };
    if (s.length >= 14 || (s.length >= 10 && classes >= 3)) return { level: 2, key: 'strong' };
    return classes >= 2 ? { level: 1, key: 'ok' } : { level: 0, key: 'weak' };
  }
  function el(doc, tag, cls, text) { var e = doc.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; }
  // a labelled password input with a Show / Hide button and (with hint: 'strength') a live strength line; returns { wrap, input, toggle, say }
  function field(doc, o) {
    o = o || {};
    var wrap = el(doc, 'label', 'field pw-field'), input = el(doc, 'input'); input.type = 'password'; input.name = o.name || 'password'; input.setAttribute('autocomplete', o.autocomplete || 'current-password'); input.setAttribute('maxlength', String(MAX + 8));
    wrap.appendChild(el(doc, 'span', null, o.label || COPY.label));
    var row = el(doc, 'span', 'pw-row'); row.appendChild(input);
    var toggle = el(doc, 'button', 'btn ghost pw-toggle', COPY.show); toggle.type = 'button'; toggle.setAttribute('aria-pressed', 'false'); toggle.setAttribute('data-act', 'pw-toggle');
    toggle.addEventListener('click', function () { var on = input.type === 'password'; input.type = on ? 'text' : 'password'; toggle.textContent = on ? COPY.hide : COPY.show; toggle.setAttribute('aria-pressed', on ? 'true' : 'false'); });
    row.appendChild(toggle); wrap.appendChild(row);
    var say = null;
    if (o.strength) {
      say = el(doc, 'span', 'hint pw-strength', COPY.hint); say.setAttribute('aria-live', 'polite');
      var upd = function () { var v = String(input.value || ''); say.textContent = v ? (problem(v) === 'short' ? COPY.short : COPY[strength(v).key]) : COPY.hint; say.setAttribute('data-level', v ? String(strength(v).level) : ''); };
      input.addEventListener('input', upd); input.addEventListener('change', upd);
    } else if (o.hint) wrap.appendChild(el(doc, 'span', 'hint', o.hint));
    if (say) wrap.appendChild(say);
    return { wrap: wrap, input: input, toggle: toggle, say: say };
  }
  // the account page card: new password (rules + strength + toggle) -> FMW_AUTH.updatePassword(token, pw); honest result, nothing stored
  function mountChange(doc, host, o) {
    o = o || {}; var win = o.win || root, A = win.FMW_AUTH; if (!host || !o.token || !A || typeof A.updatePassword !== 'function') return null;
    var sec = el(doc, 'section', 'card pw-card' + (o.prompt ? ' pw-prompt' : '')); sec.setAttribute('data-card', o.prompt ? 'password-prompt' : 'password'); sec.appendChild(el(doc, 'h2', null, o.prompt ? COPY.promptTitle : COPY.cardTitle)); sec.appendChild(el(doc, 'p', 'muted', o.prompt ? COPY.promptNote : COPY.cardNote));
    var f = el(doc, 'form'); f.setAttribute('novalidate', 'novalidate'); var pf = field(doc, { name: 'newpassword', label: COPY.newLabel, autocomplete: 'new-password', strength: true });
    var say = el(doc, 'p', 'muted'); say.setAttribute('role', 'status'); say.setAttribute('aria-live', 'polite'); var btn = el(doc, 'button', 'btn', COPY.cardSave); btn.type = 'submit'; btn.setAttribute('data-act', 'pw-save');
    f.appendChild(pf.wrap); f.appendChild(btn); f.appendChild(say); sec.appendChild(f); host.appendChild(sec);
    var busy = false;
    f.addEventListener('submit', function (ev) {
      if (ev && ev.preventDefault) ev.preventDefault(); if (busy) return;
      var pw = String(pf.input.value || ''), bad = problem(pw); if (bad) { say.textContent = COPY[bad]; return; }
      busy = true; btn.setAttribute('disabled', 'disabled'); say.textContent = '';
      Promise.resolve(A.updatePassword(o.token, pw)).then(function (r) {
        busy = false; btn.removeAttribute('disabled');
        if (r && r.ok) { say.textContent = COPY.cardOk; if (o.prompt && sec.setAttribute) sec.setAttribute('data-card', 'password'); pf.input.value = ''; if (pf.say) pf.say.textContent = COPY.hint; } else say.textContent = r && r.code === 'same' ? COPY.cardSame : r && r.code === 'weak' ? COPY.weak : COPY.cardFail;
      }, function () { busy = false; btn.removeAttribute('disabled'); say.textContent = COPY.cardFail; });
    });
    return sec;
  }
  var api = { MIN: MIN, MAX: MAX, COPY: COPY, problem: problem, strength: strength, field: field, mountChange: mountChange };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.FMW_PASSWORD_UI = api;
})(typeof window !== 'undefined' ? window : globalThis);
