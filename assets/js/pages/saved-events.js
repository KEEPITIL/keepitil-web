/* Profile > SAVED: the events a member saved with the heart on an event page (public.saved_events, RLS: own rows only). The tab only ever listed saved posts, so a saved event never appeared (Grok's signed-in run, 2026-11-28).
   Separate file: profile-main.js / profile-ig.js stay byte-identical to the inline blocks the CSP migration moved (tests/profile-inline-scripts.test.cjs). Text goes in with textContent; slugs are checked before they become links. */
(function () {
  'use strict';
  var OK_SLUG = /^[a-z0-9][a-z0-9-]{0,200}$/;
  function build(doc, rows, onRemove) {
    var box = doc.createElement('section'); box.id = 'saved-events'; box.setAttribute('aria-label', 'Saved events'); box.style.cssText = 'margin:0 0 18px';
    var h = doc.createElement('h3'); h.textContent = 'Saved events'; h.style.cssText = 'margin:0 0 10px;font-size:1rem'; box.appendChild(h);
    var ul = doc.createElement('ul'); ul.style.cssText = 'list-style:none;margin:0;padding:0;display:flex;flex-direction:column;gap:8px';
    rows.forEach(function (r) {
      if (!r || !OK_SLUG.test(String(r.event_slug || ''))) return;
      var li = doc.createElement('li'); li.style.cssText = 'display:flex;align-items:center;justify-content:space-between;gap:10px;padding:10px 12px;border:1px solid rgba(255,255,255,.14);border-radius:10px';
      var a = doc.createElement('a'); a.href = '/event?e=' + encodeURIComponent(r.event_slug); a.textContent = String(r.event_title || r.event_slug); a.style.cssText = 'font-weight:700;color:inherit;text-decoration:underline;text-underline-offset:2px;min-width:0;overflow-wrap:anywhere';
      var b = doc.createElement('button'); b.type = 'button'; b.textContent = 'Remove'; b.setAttribute('aria-label', 'Remove ' + a.textContent + ' from saved events'); b.style.cssText = 'min-height:44px;padding:6px 14px;border-radius:8px;border:1px solid rgba(255,255,255,.25);background:transparent;color:inherit;font:inherit;cursor:pointer';
      b.addEventListener('click', function () { b.disabled = true; onRemove(r, li, b); });
      li.appendChild(a); li.appendChild(b); ul.appendChild(li);
    });
    box.appendChild(ul); return { box: box, count: ul.childNodes.length };
  }
  var latest = 0;   /* only the newest mount may draw: a reply for an earlier session (or an earlier load) is dropped */
  var authGen = 0;  /* moves at every auth boundary: a Remove still on its way from before it touches nothing */
  function clear(doc) { var old = doc.getElementById('saved-events'); if (old) old.remove(); hideEmpty(doc, false); }
  /* Synchronous, inside the auth callback: nothing asked before this moment may draw after it. */
  function reset(doc) { authGen++; latest++; clear(doc); }
  function mount(doc, SB) {
    var mine = ++latest;
    function none() { if (mine === latest) clear(doc); return false; }
    var tab = doc.getElementById('tab-saved'); if (!tab || !SB || !SB.auth) return Promise.resolve(false);
    return Promise.resolve(SB.auth.getSession()).then(function (r) {
      var s = r && r.data && r.data.session; if (mine !== latest) return false;
      if (!s) return none();
      var gen = authGen;
      return Promise.resolve(SB.from('saved_events').select('event_slug,event_title,created_at').eq('user_id', s.user.id).order('created_at', { ascending: false })).then(function (q) {
        if (mine !== latest) return false;
        var old = doc.getElementById('saved-events'); if (old) old.remove();
        var rows = (q && !q.error && q.data) || [];
        var built = build(doc, rows, function (row, li, btn) {
          if (gen !== authGen) return;
          Promise.resolve(SB.from('saved_events').delete().eq('user_id', s.user.id).eq('event_slug', row.event_slug)).then(function (d) {
            if (gen !== authGen) return;
            if (d && d.error) { btn.disabled = false; return; }
            li.remove(); if (!doc.querySelector('#saved-events li')) { var bx = doc.getElementById('saved-events'); if (bx) bx.remove(); hideEmpty(doc, false); }
          }, function () { if (gen === authGen) btn.disabled = false; });
        });
        if (!built.count) { hideEmpty(doc, false); return false; }
        tab.insertBefore(built.box, tab.firstChild); hideEmpty(doc, true); return true;
      });
    }).catch(none);
  }
  /* "Nothing saved yet." belongs to the post list; while saved events exist it must not show above them. */
  function hideEmpty(doc, hide) {
    var e = doc.getElementById('saved-empty'); if (!e) return;
    e.setAttribute('data-has-events', hide ? '1' : '0'); if (hide) e.style.display = 'none';
  }
  /* another account (or nobody) is signed in now: the previous member's list leaves the page at once, and only then is the new one asked for */
  function watch(doc, SB) {
    if (!SB.auth.onAuthStateChange) return;
    var who;
    SB.auth.onAuthStateChange(function (ev, session) {
      var id = session && session.user ? session.user.id : null;
      if (ev !== 'SIGNED_OUT' && id === who) return;
      who = id; reset(doc);
      if (id) setTimeout(function () { mount(doc, SB); }, 0);
    });
  }
  function start() {
    var doc = document; var SB = window.SB; if (!SB) { setTimeout(start, 400); return; }
    mount(doc, SB);
    watch(doc, SB);
    var empty = doc.getElementById('saved-empty');
    if (empty && window.MutationObserver) new MutationObserver(function () { if (empty.getAttribute('data-has-events') === '1' && empty.style.display !== 'none') empty.style.display = 'none'; }).observe(empty, { attributes: true, attributeFilter: ['style'] });
    doc.querySelectorAll('[data-cat="saved"]').forEach(function (b) { b.addEventListener('click', function () { mount(doc, SB); }); });
  }
  if (typeof module !== 'undefined' && module.exports) module.exports = { build: build, mount: mount, hideEmpty: hideEmpty, watch: watch };
  else if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start); else start();
})();
