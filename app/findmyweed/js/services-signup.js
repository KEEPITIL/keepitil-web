// The Services path of the sign-up page (site.json "services", default false; inert without the flag, the auth project, and signup.js handing it its context).
// signup.js owns the page and the steps; this file only adds the third choice (Customer / Business / Services) and the one form of that path:
//   21+ (the date of birth), email + password (confirm by the emailed link), business name, what you offer, a short description, where you work, a website or social link, a contact name.
// NO license field exists: someone who enters something license-shaped is pointed to the Business sign-up. Nothing is stored here; the answers ride in the account's metadata and are sent
// to the server (public.fmw_service_apply) once the emailed link has confirmed the address and signed the person in. The server decides; it reviews the FIRST version.
(function (root) {
  var K = root.FMW_SERVICES_COPY || (typeof require === 'function' ? require('./services-copy.js') : null);
  var SVC = function () { return root.FMW_SERVICES || (typeof require === 'function' ? require('./services.js') : null); };
  var FORM = function () { return root.FMW_SERVICES_FORM || (typeof require === 'function' ? require('./services-form.js') : null); };

  // the first screen's third card; the same markup as the other two (a button with a strong title and a hint)
  function addChoice(c, ctx) {
    if (!SVC().on(ctx.win)) return false;
    var b = ctx.button(null, 'services', 'choice'); b.appendChild(ctx.el('strong', null, K.signup.chooseServices)); b.appendChild(ctx.el('span', null, K.signup.chooseServicesHint));
    b.addEventListener('click', function () { ctx.st.audience = 'services'; ctx.st.organizer = false; ctx.st.mode = 'signup'; ctx.go('svcform'); });
    c.appendChild(b); return true;
  }

  function view(ctx) {
    var W = K.signup, S = ctx.S, box = ctx.box, doc = ctx.doc, win = ctx.win, el = ctx.el;
    ctx.head(W.startTitle, ctx.idx('svcform'));
    box.appendChild(el('p', 'muted', W.startIntro));
    var ptr = el('p', 'muted svc-pointer', W.businessPointer + ' '), pa = el('a', null, W.businessLink); pa.href = 'signup.html?as=business'; pa.setAttribute('data-act', 'to-business'); ptr.appendChild(pa); box.appendChild(ptr);
    var wait = el('p', 'muted', K.page.loading); box.appendChild(wait);
    SVC().types(win).then(function (types) {
      if (ctx.st.step !== 'svcform') return;   // the visitor moved on while the list loaded
      if (wait.parentNode) wait.parentNode.removeChild(wait);
      draw(types);
    });
    function draw(types) {
      var f = ctx.form(submit), err = ctx.errorLine();
      var dob = ctx.input('date', 'dob', 'bday'); dob.setAttribute('max', ctx.fmt(ctx.todayParts())); dob.setAttribute('required', '');
      var em = ctx.input('email', 'email', 'email'), pw = ctx.PWU.field(doc, { name: 'password', label: S.pwNew, autocomplete: 'new-password', strength: true });
      var sec = el('fieldset', 'biz-sec'); sec.appendChild(el('legend', null, W.secContact));
      sec.appendChild(ctx.field(S.emailLabel, S.emailHintUp, em)); sec.appendChild(pw.wrap); sec.appendChild(ctx.field(S.dobLabel, W.eligRule, dob)); f.appendChild(sec);
      var fields = FORM().build(doc, { types: types, idp: 'svc' }); f.appendChild(fields.node);
      f.appendChild(err);
      var bk = ctx.button(S.back, 'back', 'btn ghost'); bk.addEventListener('click', ctx.back);
      f.appendChild(ctx.actions(ctx.button(W.submit, 'continue', 'btn', 'submit'), bk));
      var card = el('div', 'biz-form-card'); card.appendChild(f); box.appendChild(card);
      function show(code, field) {
        err.textContent = SVC().errText(code); err.setAttribute('data-reason', code);
        if (code === 'license_shaped') { var a = el('a', null, ' ' + W.businessLink); a.href = 'signup.html?as=business'; a.setAttribute('data-act', 'to-business'); err.appendChild(a); }
        fields.clearMarks(); if (field) fields.mark(field);
      }
      function submit() {
        var ag = ctx.eligibility(dob.value, false, 'business');
        if (!ag.ok) {
          if (ag.reason === 'business-under-21') return ctx.stop('business-under-21', W.under21Title, W.under21Body);
          err.textContent = ag.reason === 'dob-missing' ? S.dobMissing : S.dobInvalid; err.setAttribute('data-reason', ag.reason); return;
        }
        ctx.st.cls = ag.cls;
        var d = fields.read(); if (!String(d.publicEmail || '').replace(/\s/g, '')) d.publicEmail = em.value;   // the Contact email starts as the sign-up email
        var r = SVC().check(d);
        if (!r.ok) return show(r.code, r.field);
        if (!ctx.emailOk(em.value)) { err.textContent = S.emailBad; err.setAttribute('data-reason', 'email'); return; }
        if (ctx.PWU.problem(pw.input.value)) { err.textContent = S.pwShort; err.setAttribute('data-reason', 'password'); return; }
        // the account is tagged findmyweed and kind 'services' (js/fmw-auth.js); the cleaned application rides along until the emailed link signs the person in
        ctx.send(f, err, em.value.trim(), { kind: 'services', medical_only: false, svc: r.data }, function () { ctx.go('theme'); }, pw.input.value);
      }
    }
  }

  // back from the emailed link (or after a password sign-in) as a Services account: send the application the sign-up carried, then say where it stands. info = signup.js's link return ({ token, svc }).
  function signedIn(ctx, info, si) {
    var win = ctx.win, el = ctx.el, A = K.account;
    if (!SVC().on(win) || !info || !info.token) return false;
    var note = el('p', 'muted svc-status', A.creating); note.setAttribute('data-state', 'services-status'); si.appendChild(note);
    var say = function (t, state) { note.textContent = t; note.setAttribute('data-reason', state || ''); };
    SVC().mine(win, info.token).then(function (r) {
      if (!r.ok) return say(A.loadFailed, 'load-failed');
      if (r.data) return say(A.status[r.data.status] || '', r.data.status);
      if (!info.svc) return say('', 'none');
      return SVC().apply(win, info.token, info.svc).then(function (res) {
        if (res.ok) { if (win.FMW_AUTH && win.FMW_AUTH.clearApplication) { try { win.FMW_AUTH.clearApplication(info.token); } catch (e) { /* the copy in the metadata is harmless */ } } return say(A.created, 'pending'); }
        say(SVC().errText(res.code), res.code || 'failed');
      });
    });
    return true;
  }
  var api = { addChoice: addChoice, view: view, signedIn: signedIn };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.FMW_SERVICES_SIGNUP = api;
})(typeof window !== 'undefined' ? window : globalThis);
