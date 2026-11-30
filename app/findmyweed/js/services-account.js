// The owner's card on the account page (site.json "services", default false): the Services listing's status, the same form to edit it, and Remove. Mounted by js/account.js for an account whose
// sign-up said kind 'services'. After the first approval an edit is live at once; before it, an edit stays in review. Text with textContent only; nothing stored here.
(function (root) {
  var K = root.FMW_SERVICES_COPY || (typeof require === 'function' ? require('./services-copy.js') : null);
  var SVC = function () { return root.FMW_SERVICES || (typeof require === 'function' ? require('./services.js') : null); };
  var FORM = function () { return root.FMW_SERVICES_FORM || (typeof require === 'function' ? require('./services-form.js') : null); };
  function el(doc, tag, cls, text) { var e = doc.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; }
  // o: { win, token, claims }. Returns a promise that resolves once the card is drawn (or null when it does not apply).
  function mount(doc, box, o) {
    var win = o && o.win, token = o && o.token, md = (o && o.claims && o.claims.user_metadata) || {};
    if (!win || !SVC().on(win) || !token || md.kind !== 'services') return null;
    var A = K.account, sec = el(doc, 'section', 'card svc-account'); sec.setAttribute('data-card', 'services');
    sec.appendChild(el(doc, 'h2', null, A.title)); sec.appendChild(el(doc, 'p', 'muted', A.intro));
    var live = el(doc, 'p', 'muted svc-status', A.creating); live.setAttribute('role', 'status'); sec.appendChild(live); box.appendChild(sec);
    var say = function (t, state) { live.textContent = t; live.setAttribute('data-reason', state || ''); };
    return SVC().mine(win, token).then(function (r) {
      if (!r.ok) return say(A.loadFailed, 'load-failed');
      if (r.data) return draw(r.data);
      if (!md.svc) return say(A.none, 'none');
      // the application did not finish sending at sign-up (or was never sent): one button sends it
      say(A.retryNote, 'unsent');
      var b = el(doc, 'button', 'btn', A.retry); b.type = 'button'; b.setAttribute('data-act', 'send-application');
      b.addEventListener('click', function () {
        b.disabled = true; say(A.creating, 'sending');
        SVC().apply(win, token, md.svc).then(function (res) {
          if (res.ok) { if (b.parentNode) b.parentNode.removeChild(b); return SVC().mine(win, token).then(function (r2) { if (r2.ok && r2.data) draw(r2.data); else say(A.created, 'pending'); }); }
          b.disabled = false; say(SVC().errText(res.code), res.code || 'failed');
        });
      });
      sec.appendChild(b);
    });
    function draw(m) {
      say(A.status[m.status] || '', m.status);
      if (m.review_note && (m.status === 'rejected' || m.status === 'suspended')) { var n = el(doc, 'p', 'svc-note'); n.appendChild(el(doc, 'strong', null, A.noteLabel + ': ')); n.appendChild(doc.createTextNode(String(m.review_note))); sec.appendChild(n); }
      if (m.status === 'approved') { var v = el(doc, 'a', 'btn ghost', A.viewLive); v.href = SVC().href(win, m.slug); v.setAttribute('data-act', 'view-live'); sec.appendChild(v); }
      if (m.status === 'suspended') return;   // not editable while suspended (the server refuses it too)
      SVC().types(win).then(function (types) {
        var f = el(doc, 'form', 'signup-form'); f.setAttribute('method', 'post'); f.setAttribute('novalidate', '');
        var fields = FORM().build(doc, { types: types, idp: 'svca' }); fields.fill(m); f.appendChild(fields.node);
        var err = el(doc, 'p', 'form-error'); err.setAttribute('role', 'alert'); f.appendChild(err);
        var save = el(doc, 'button', 'btn', A.save); save.type = 'submit'; save.setAttribute('data-act', 'save'); f.appendChild(save);
        var rm = el(doc, 'button', 'btn ghost', A.remove); rm.type = 'button'; rm.setAttribute('data-act', 'remove'); f.appendChild(rm);
        var armed = false;
        rm.addEventListener('click', function () {
          if (!armed) { armed = true; err.textContent = A.removeConfirm; rm.textContent = A.removeSure; return; }
          rm.disabled = true;
          SVC().remove(win, token).then(function (res) { if (res.ok) { if (f.parentNode) f.parentNode.removeChild(f); say(A.removed, 'removed'); } else { rm.disabled = false; err.textContent = K.errors.generic; } });
        });
        f.addEventListener('submit', function (ev) {
          if (ev && ev.preventDefault) ev.preventDefault();
          fields.clearMarks(); err.textContent = '';
          var c = SVC().check(fields.read());
          if (!c.ok) { err.textContent = SVC().errText(c.code); err.setAttribute('data-reason', c.code); fields.mark(c.field); return; }
          save.disabled = true; say(A.saving, 'saving');
          SVC().save(win, token, c.data).then(function (res) {
            save.disabled = false;
            if (res.ok) { var st = res.data && res.data.status; say(st === 'pending' ? A.savedPending : A.saved, st || 'saved'); return; }
            say(A.status[m.status] || '', m.status); err.textContent = SVC().errText(res.code); err.setAttribute('data-reason', res.code || 'failed');
          });
        });
        sec.appendChild(f);
      });
    }
  }
  var api = { mount: mount };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.FMW_SERVICES_ACCOUNT = api;
})(typeof window !== 'undefined' ? window : globalThis);
