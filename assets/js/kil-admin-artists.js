/* KEEPITIL admin: verify artists. Reads and writes through the admin-only RPCs kil_admin_artist_list / kil_admin_artist_set (DRAFT SQL 20261231160000).
   Shown only with window.KIL_FLAGS.artistDrops===true. Server text is set with textContent only. */
(function (root) {
  'use strict';
  function el(doc, tag, cls, text) { var e = doc.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; }
  function call(sb, name, args) {
    return Promise.resolve().then(function () { return sb.rpc(name, args || {}); }).then(function (r) { return r && !r.error ? r.data : null; }, function () { return null; });
  }
  function mount(box, sb, doc) {
    function say(text) { box.textContent = ''; box.appendChild(el(doc, 'p', 'av-empty', text)); }
    if (!(root.KIL_FLAGS && root.KIL_FLAGS.artistDrops === true)) { say('Artist verification is not switched on yet.'); return Promise.resolve('off'); }
    return call(sb, 'kil_admin_artist_list').then(function (d) {
      if (!d || !d.ok) { say(d && d.error === 'forbidden' ? 'KEEPITIL team only. Log in with a team account.' : "Couldn't load the list. Please refresh."); return 'error'; }
      var rows = Array.isArray(d.rows) ? d.rows : [];
      if (!rows.length) { say('No published artist profiles with an owner yet.'); return 0; }
      box.textContent = '';
      var msg = el(doc, 'p', 'av-msg', ''); msg.setAttribute('role', 'status'); box.appendChild(msg);
      rows.forEach(function (x) {
        var r = el(doc, 'div', 'av-row'), who = el(doc, 'a', 'av-name', x.name || x.slug);
        who.href = '/profile?u=' + encodeURIComponent(x.slug); who.target = '_blank'; who.rel = 'noopener noreferrer'; r.appendChild(who);
        r.appendChild(el(doc, 'span', 'av-state', x.verified ? 'Verified' : 'Not verified'));
        var b = el(doc, 'button', 'av-btn', x.verified ? 'Remove verification' : 'Verify'); b.type = 'button';
        b.addEventListener('click', function () {
          b.disabled = true;
          call(sb, 'kil_admin_artist_set', { p_slug: x.slug, p_verified: !x.verified }).then(function (res) {
            if (res && res.ok) return mount(box, sb, doc);
            b.disabled = false; msg.textContent = "Couldn't save that. Please try again.";
          });
        });
        r.appendChild(b); box.appendChild(r);
      });
      return rows.length;
    });
  }
  var api = { mount: mount };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.KilAdminArtists = api;
})(typeof window !== 'undefined' ? window : globalThis);
