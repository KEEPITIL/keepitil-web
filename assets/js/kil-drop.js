/* Artist drop page (KEEPITIL 2.0 T5): /drop?d=<slug> shows one drop with a "notify me" box; /drop lets a signed-in artist make drops and read their list.
   Nothing is sent from here: the list belongs to the artist. OFF until window.KIL_FLAGS.artistDrops===true (switch on after the SQL is applied).
   Strings from the database are written with textContent only. */
(function (root) {
  'use strict';
  function el(doc, tag, cls, text) { var n = doc.createElement(tag); if (cls) n.className = cls; if (text != null) n.textContent = text; return n; }
  function on() { return !!(root.KIL_FLAGS && root.KIL_FLAGS.artistDrops === true); }
  function slugOf(search) { var m = /[?&]d=([^&#]*)/.exec(String(search || '')); var s = m ? m[1].toLowerCase() : ''; return /^[a-z0-9][a-z0-9-]{1,60}$/.test(s) ? s : ''; }
  function validEmail(s) { return /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(s) && s.length <= 254; }
  function cell(v) { var s = String(v == null ? '' : v); if (/^[=+\-@\t\r]/.test(s)) s = "'" + s; return /[",\n\r]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s; }
  function toCsv(rows) { return ['email,name,signed_up_at'].concat((rows || []).map(function (r) { return [r.email, r.name, r.at].map(cell).join(','); })).join('\n'); }
  function whenLabel(iso) { var d = new Date(iso || ''); return isNaN(d.getTime()) ? '' : d.toLocaleString('en-US', { dateStyle: 'medium', timeStyle: 'short' }); }
  function call(sb, name, args) {
    return Promise.resolve(sb.rpc(name, args || {})).then(function (r) { return r && !r.error ? r.data : null; }, function () { return null; });
  }
  var ERR = { artist_needed: 'Drop pages are for published artist profiles you own.', taken: 'That link name is taken. Try another.', too_many: 'You have 20 drops. Delete one first.', bad_input: 'Check the title (2 to 120 letters), link name, and that the link starts with https://.', not_authenticated: 'Sign in again.' };

  function field(doc, form, label, type, max) {
    var w = el(doc, 'label', 'dr-field'); w.appendChild(el(doc, 'span', '', label));
    var i = el(doc, type === 'area' ? 'textarea' : 'input'); if (type !== 'area') i.type = type || 'text'; if (max) i.maxLength = max;
    w.appendChild(i); form.appendChild(w); return i;
  }

  function fan(host, sb, slug, opts) {
    var doc = host.ownerDocument;
    return call(sb, 'kil_drop_get', { p_slug: slug }).then(function (d) {
      host.textContent = '';
      if (!d || !d.ok) { host.appendChild(el(doc, 'p', '', 'This drop page is not available.')); return; }
      host.appendChild(el(doc, 'h1', '', d.title));
      if (d.artist) { var by = el(doc, 'p', 'dr-by', 'by '); var pl = el(doc, 'a', '', d.artist); pl.href = '/profile?slug=' + encodeURIComponent(d.profile || ''); by.appendChild(pl); host.appendChild(by); }
      var when = whenLabel(d.drops_at); if (when) host.appendChild(el(doc, 'p', 'dr-when', 'Drops ' + when));
      if (d.blurb) host.appendChild(el(doc, 'p', 'dr-blurb', d.blurb));
      if (/^https:\/\//.test(d.link_url || '')) { var a = el(doc, 'a', 'dr-link', 'Open the link'); a.href = d.link_url; a.target = '_blank'; a.rel = 'noopener noreferrer'; host.appendChild(a); }
      var store = opts && opts.store; if (!store) { try { store = root.localStorage; } catch (e) {} }
      var KEY = 'kil_drop_v1:' + slug, mine = ''; try { mine = store.getItem(KEY) || ''; } catch (e) {}
      /* leaving: one tap on the device that joined; anywhere else, type the address */
      var out = el(doc, 'div', 'dr-out');
      function leave(address, btn, msg) {
        btn.disabled = true;
        call(sb, 'kil_drop_leave', { p_slug: slug, p_email: address }).then(function (r) {
          if (!r || !r.ok) { btn.disabled = false; msg.textContent = "Couldn't remove you just now. Try again."; return; }
          try { store.removeItem(KEY); } catch (e) {}
          out.textContent = ''; var done = el(doc, 'p', 'dr-done', "You're off the list."); done.setAttribute('role', 'status'); out.appendChild(done);
        });
      }
      function paintLeave() {
        out.textContent = '';
        var msg = el(doc, 'p', 'dr-msg', ''); msg.setAttribute('role', 'status');
        var b = el(doc, 'button', 'dr-btn', 'Stop notifying me'); b.type = 'button';
        b.addEventListener('click', function () {
          if (mine) return leave(mine, b, msg);
          if (out.querySelector('input')) return;
          var f = el(doc, 'form', 'dr-form'); f.noValidate = true; var i = field(doc, f, 'The email to remove', 'email', 254);
          var rm = el(doc, 'button', 'dr-btn', 'Remove me'); rm.type = 'submit'; f.appendChild(rm);
          f.addEventListener('submit', function (e) { e.preventDefault(); var v = i.value.trim(); if (!validEmail(v)) { msg.textContent = 'That email does not look right.'; return; } leave(v, rm, msg); });
          out.insertBefore(f, msg);
        });
        out.appendChild(b); out.appendChild(msg);
      }
      paintLeave();
      if (mine) { host.appendChild(el(doc, 'p', 'dr-done', "You're on the list.")); host.appendChild(out); return; }
      if (d.closed) { host.appendChild(el(doc, 'p', '', 'The notify list is closed.')); host.appendChild(out); return; }
      var f = el(doc, 'form', 'dr-form'); f.noValidate = true;
      var email = field(doc, f, 'Your email', 'email', 254), name = field(doc, f, 'First name (optional)', 'text', 120);
      var hp = el(doc, 'input', 'dr-hp'); hp.type = 'text'; hp.name = 'website'; hp.tabIndex = -1; hp.autocomplete = 'off'; hp.setAttribute('aria-hidden', 'true'); f.appendChild(hp);
      var go = el(doc, 'button', 'dr-btn', 'Notify me'); go.type = 'submit'; f.appendChild(go);
      f.appendChild(el(doc, 'p', 'dr-note', 'The artist sees what you enter and may use it to tell you about this drop. KEEPITIL sends nothing from this list.'));
      var msg = el(doc, 'p', 'dr-msg', ''); msg.setAttribute('role', 'status'); f.appendChild(msg);
      f.addEventListener('submit', function (e) {
        e.preventDefault(); var v = email.value.trim();
        if (!validEmail(v)) { msg.textContent = 'That email does not look right.'; return; }
        go.disabled = true; msg.textContent = '';
        call(sb, 'kil_drop_notify', { p_slug: slug, p_email: v, p_name: name.value.trim() || null, p_hp: hp.value || null }).then(function (r) {
          if (r && r.ok) { mine = v; try { store.setItem(KEY, v); } catch (e2) {} f.textContent = ''; var ok = el(doc, 'p', 'dr-done', "You're on the list."); ok.setAttribute('role', 'status'); f.appendChild(ok); paintLeave(); return; }
          go.disabled = false; msg.textContent = "Couldn't add you just now. Try again.";
        });
      });
      host.appendChild(f); host.appendChild(out);
      var pv = el(doc, 'a', 'dr-link', 'Privacy'); pv.href = '/privacy'; host.appendChild(pv);
    });
  }

  function studio(host, sb, opts) {
    var doc = host.ownerDocument, save = (opts && opts.download) || function (name, text) {
      var a = el(doc, 'a'); a.href = URL.createObjectURL(new Blob([text], { type: 'text/csv;charset=utf-8' })); a.download = name; doc.body.appendChild(a); a.click(); a.remove();
    };
    host.textContent = '';
    host.appendChild(el(doc, 'h1', '', 'Your drops'));
    host.appendChild(el(doc, 'p', 'dr-note', 'Make a page for what is coming. Fans leave their email; you see the list here. KEEPITIL sends nothing for you.'));
    var f = el(doc, 'form', 'dr-form'); f.noValidate = true;
    var title = field(doc, f, 'Title', 'text', 120), slug = field(doc, f, 'Link name (keepitil.com/drop?d=…)', 'text', 61), blurb = field(doc, f, 'About it', 'area', 1000);
    var link = field(doc, f, 'Link (https://, optional)', 'url', 400), when = field(doc, f, 'Drops on (optional)', 'datetime-local');
    var go = el(doc, 'button', 'dr-btn', 'Save drop'); go.type = 'submit'; f.appendChild(go);
    var msg = el(doc, 'p', 'dr-msg', ''); msg.setAttribute('role', 'status'); f.appendChild(msg);
    var list = el(doc, 'div', 'dr-list'); host.appendChild(f); host.appendChild(list);
    function refresh() {
      return call(sb, 'kil_drop_mine').then(function (rows) {
        list.textContent = '';
        (Array.isArray(rows) ? rows : []).forEach(function (d) {
          var card = el(doc, 'article', 'dr-card'); card.appendChild(el(doc, 'h2', '', d.title));
          var a = el(doc, 'a', '', 'keepitil.com/drop?d=' + d.slug); a.href = '/drop?d=' + encodeURIComponent(d.slug); card.appendChild(a);
          card.appendChild(el(doc, 'p', '', d.count + (d.count === 1 ? ' person' : ' people') + ' on the list' + (d.closed ? ' (closed)' : '')));
          function btn(label, run) { var b = el(doc, 'button', 'dr-btn', label); b.type = 'button'; b.addEventListener('click', function () { run(b); }); card.appendChild(b); }
          btn('Download list', function () { call(sb, 'kil_drop_list', { p_slug: d.slug }).then(function (r) { if (r && r.ok) save(d.slug + '-list.csv', toCsv(r.rows)); else msg.textContent = "Couldn't get the list."; }); });
          btn(d.closed ? 'Reopen list' : 'Close list', function () { call(sb, 'kil_drop_save', { p_slug: d.slug, p_title: d.title, p_blurb: d.blurb, p_link: d.link_url, p_drops_at: d.drops_at, p_closed: !d.closed }).then(refresh); });
          btn('Delete', function (b) { if (b.textContent !== 'Tap again to delete') { b.textContent = 'Tap again to delete'; return; } call(sb, 'kil_drop_delete', { p_slug: d.slug }).then(refresh); });
          list.appendChild(card);
        });
      });
    }
    f.addEventListener('submit', function (e) {
      e.preventDefault();
      var s = slug.value.trim().toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, ''); slug.value = s;
      var at = when.value ? new Date(when.value) : null;
      msg.textContent = 'Saving…';
      call(sb, 'kil_drop_save', { p_slug: s, p_title: title.value.trim(), p_blurb: blurb.value.trim() || null, p_link: link.value.trim() || null, p_drops_at: at && !isNaN(at.getTime()) ? at.toISOString() : null, p_closed: false }).then(function (r) {
        if (r && r.ok) { msg.textContent = 'Saved.'; return refresh(); }
        msg.textContent = (r && ERR[r.error]) || "Couldn't save just now.";
      });
    });
    return refresh();
  }

  function mount(host, sb, search, opts) {
    var doc = host.ownerDocument;
    function note(text) { host.textContent = ''; host.appendChild(el(doc, 'p', '', text)); }
    if (!on()) { note("Drop pages aren't open yet."); return Promise.resolve(); }
    if (!sb) { note('Could not load. Please refresh.'); return Promise.resolve(); }
    var slug = slugOf(search);
    if (slug) return fan(host, sb, slug, opts);
    return Promise.resolve(sb.auth.getSession()).then(function (s) {
      if (s && s.data && s.data.session) return studio(host, sb, opts);
      note('Sign in to make a drop page.'); var a = el(doc, 'a', 'dr-link', 'Sign in'); a.href = '/apply?next=%2Fdrop'; host.appendChild(a);
    }, function () { note('Could not load. Please refresh.'); });
  }

  var api = { mount: mount, slugOf: slugOf, toCsv: toCsv };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.KilDrop = api;
})(typeof window !== 'undefined' ? window : globalThis);
