// Photos & media manager for the business dashboard (moved out of dashboard.js): logo, a 3:2 banner with a live crop frame, and a gallery you can drop files on, reorder by
// dragging (or with Move buttons), mark a cover, replace and remove. Same server path and quotas as before: fmw-upload-media (JPEG / PNG / WebP, 5 MB, 1920 px) and
// media_list / media_reorder; at most 20 listing images (logo + banner + gallery). Text goes in with textContent. No payments, no innerHTML.
// mount(doc, panel, ctx): ctx = { win, rpc(name, body), upload(file, category, itemId) -> {ok, error}, remove(id) -> {ok}, upMsg(code) }
(function (root) {
  var LIMIT = 20;
  function el(doc, tag, cls, text) { var e = doc.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; }
  // pure helpers (tested): the order after moving one id to a position, the gallery ids, the counts
  function moveId(ids, id, to) {
    var a = (ids || []).slice(), i = a.indexOf(id); if (i < 0) return a;
    to = Math.max(0, Math.min(a.length - 1, to)); a.splice(i, 1); a.splice(to, 0, id); return a;
  }
  function split(rows) {
    var out = { logo: null, hero: null, gallery: [] };
    (Array.isArray(rows) ? rows : []).forEach(function (m) {
      if (!m || typeof m.id !== 'string') return;
      if (m.category === 'logo') out.logo = m; else if (m.category === 'hero') out.hero = m; else if (m.category === 'gallery') out.gallery.push(m);
    });
    return out;
  }
  function used(s) { return (s.logo ? 1 : 0) + (s.hero ? 1 : 0) + s.gallery.length; }
  function mount(doc, panel, ctx) {
    var win = ctx.win, rpc = ctx.rpc, state = { rows: [], busy: false };
    var base = win.FMW_CONFIG && win.FMW_CONFIG.authProject && win.FMW_CONFIG.authProject.url;
    function srcOf(m) { return root.FMW_LISTING && root.FMW_LISTING.mediaUrl ? root.FMW_LISTING.mediaUrl(base, m.path) : ''; }
    function say(t) { msg.textContent = t || ''; }
    panel.appendChild(el(doc, 'h2', null, 'Photos & media'));
    panel.appendChild(el(doc, 'p', 'muted', 'Your logo, banner and gallery show on your listing. The server removes camera and location data before storing a photo, and photos are shrunk to fit before they are sent.'));
    var counter = el(doc, 'p', 'ph-count'); counter.setAttribute('data-act', 'ph-count'); panel.appendChild(counter);
    var msg = el(doc, 'p', 'muted', ''); msg.setAttribute('role', 'status'); msg.setAttribute('data-act', 'ph-msg'); panel.appendChild(msg);
    var top = el(doc, 'div', 'ph-top'); panel.appendChild(top);
    var cropHost = el(doc, 'div'); cropHost.setAttribute('data-act', 'crop-host'); panel.appendChild(cropHost);
    var gh = el(doc, 'h3', null, 'Gallery'); panel.appendChild(gh);
    var zone = el(doc, 'div', 'ph-zone'); zone.setAttribute('data-act', 'drop-zone'); panel.appendChild(zone);
    var progress = el(doc, 'ul', 'ph-progress'); progress.setAttribute('data-act', 'ph-progress'); panel.appendChild(progress);
    var grid = el(doc, 'div', 'ph-grid'); grid.setAttribute('data-act', 'media-grid'); panel.appendChild(grid);

    function pick(label, cls, act, multiple, onFiles) {   // a button-looking <label> around a file input (it works with a keyboard and on a phone)
      var l = el(doc, 'label', cls), i = el(doc, 'input'); i.type = 'file'; i.accept = 'image/jpeg,image/png,image/webp'; i.setAttribute('data-act', act); if (multiple) i.multiple = true;
      l.appendChild(el(doc, 'span', null, label)); l.appendChild(i);
      i.addEventListener('change', function () { var fl = i.files ? Array.prototype.slice.call(i.files) : []; if (fl.length) onFiles(fl); i.value = ''; });
      return l;
    }
    function frame(m, cls, alt) {
      var f = el(doc, 'div', 'ph-frame ' + cls), s = m ? srcOf(m) : '';
      if (s) { var img = el(doc, 'img'); img.src = s; img.alt = alt; img.loading = 'lazy'; f.appendChild(img); } else f.appendChild(el(doc, 'span', 'muted', m ? 'Photo' : 'Not added yet'));
      return f;
    }
    function removeBtn(m, name, cls) {
      var b = el(doc, 'button', cls || 'btn ghost', 'Remove'); b.type = 'button'; b.setAttribute('aria-label', 'Remove ' + name + ' image'); b.setAttribute('data-act', 'rm-' + (m.category === 'gallery' ? 'g' : m.category));
      b.addEventListener('click', function () { say('Removing…'); ctx.remove(m.id).then(function (r) { say(r.ok ? 'Removed.' : 'Could not remove it. Try again.'); load(); }); });
      return b;
    }
    function drawTop(s) {
      top.textContent = '';
      var logo = el(doc, 'div', 'ph-card'), lh = el(doc, 'h3', null, 'Logo'); logo.appendChild(lh);
      logo.appendChild(frame(s.logo, 'ph-logo', 'Your logo image')); logo.appendChild(el(doc, 'p', 'muted', 'Square works best. A PNG keeps its see-through background.'));
      var lr = el(doc, 'div', 'dash-row'); lr.appendChild(pick(s.logo ? 'Replace logo' : 'Upload logo', 'btn', 'up-logo', false, function (fl) { send(fl[0], 'logo'); })); if (s.logo) lr.appendChild(removeBtn(s.logo, 'logo')); logo.appendChild(lr);
      var ban = el(doc, 'div', 'ph-card'), bh = el(doc, 'h3', null, 'Banner'); ban.appendChild(bh);
      ban.appendChild(frame(s.hero, 'ph-hero', 'Your banner image')); ban.appendChild(el(doc, 'p', 'muted', 'Shown wide at the top of your listing (3:2). You choose the part that shows before it is uploaded.'));
      var br = el(doc, 'div', 'dash-row'); br.appendChild(pick(s.hero ? 'Replace banner' : 'Upload banner', 'btn', 'up-hero', false, function (fl) { crop(fl[0]); })); if (s.hero) br.appendChild(removeBtn(s.hero, 'banner')); ban.appendChild(br);
      top.appendChild(logo); top.appendChild(ban);
    }
    function crop(file) {
      var C = root.FMW_BIZ_CROP; cropHost.textContent = '';
      if (!C) { send(file, 'hero'); return; }
      C.open(doc, win, cropHost, file, { ratio: '3:2', title: 'Banner: choose the part that shows', useLabel: 'Use this banner' }).then(function (r) {
        if (!r) { say(''); return; } if (r.error) { say(ctx.upMsg(r.error)); return; }
        send(r.file, 'hero');
      });
    }
    // one file to the server: a status line, then the list is read again
    function send(file, cat, itemId) { say('Uploading…'); return ctx.upload(file, cat, itemId || null).then(function (r) { say(r.ok ? 'Uploaded.' : ctx.upMsg(r.error)); load(); return r; }); }
    function drawZone(s) {
      zone.textContent = '';
      var full = used(s) >= LIMIT, free = Math.max(0, LIMIT - used(s));
      zone.setAttribute('data-full', full ? 'true' : 'false');
      zone.appendChild(el(doc, 'strong', null, full ? 'You have reached the ' + LIMIT + ' image limit.' : 'Drop photos here, or choose files'));
      zone.appendChild(el(doc, 'span', 'muted', full ? 'Remove one to add another.' : 'JPEG, PNG or WebP. You can add up to ' + free + ' more at once.'));
      if (!full) zone.appendChild(pick('Choose photos', 'btn', 'up-gallery', true, function (fl) { many(fl); }));
    }
    var dragOver = function (e) { if (e && e.preventDefault) e.preventDefault(); zone.setAttribute('data-over', 'true'); };
    var dragEnd = function () { zone.removeAttribute('data-over'); };
    zone.addEventListener('dragover', dragOver); zone.addEventListener('dragleave', dragEnd);
    zone.addEventListener('drop', function (e) {
      if (e && e.preventDefault) e.preventDefault(); dragEnd();
      var fl = e && e.dataTransfer && e.dataTransfer.files ? Array.prototype.slice.call(e.dataTransfer.files) : [];
      fl = fl.filter(function (f) { return /^image\//i.test(String(f.type || '')); }); if (fl.length) many(fl); else say('Drop image files (JPEG, PNG or WebP).');
    });
    // several files, one after the other (the server counts the quota per file); each gets its own line with its own result; the new ones go to the END of the gallery
    function many(files) {
      if (state.busy) { say('Wait for the current upload to finish.'); return; }
      var s = split(state.rows), room = Math.max(0, LIMIT - used(s)), list = files.slice(0, room), skipped = files.length - list.length;
      if (!list.length) { say('You have reached the ' + LIMIT + ' image limit. Remove one first.'); return; }
      state.busy = true; progress.textContent = '';
      var lines = list.map(function (f) { var li = el(doc, 'li', null, (f.name || 'photo') + ' — waiting'); li.setAttribute('data-state', 'waiting'); progress.appendChild(li); return li; });
      var okN = 0, chain = Promise.resolve();
      list.forEach(function (f, i) {
        chain = chain.then(function () {
          lines[i].textContent = (f.name || 'photo') + ' — uploading (' + (i + 1) + ' of ' + list.length + ')'; lines[i].setAttribute('data-state', 'uploading');
          return ctx.upload(f, 'gallery', null).then(function (r) { if (r.ok) okN++; lines[i].textContent = (f.name || 'photo') + ' — ' + (r.ok ? 'done' : ctx.upMsg(r.error)); lines[i].setAttribute('data-state', r.ok ? 'done' : 'failed'); });
        });
      });
      chain.then(function () {
        state.busy = false;
        say('Added ' + okN + ' of ' + list.length + (skipped ? '. ' + skipped + ' more did not fit under the ' + LIMIT + ' image limit.' : '.'));
        return fresh().then(function (rows) { var ids = split(rows).gallery.map(function (m) { return m.id; }), old = split(state.rows).gallery.map(function (m) { return m.id; }); return arrange(old.concat(ids.filter(function (x) { return old.indexOf(x) < 0; })), rows); });
      }).then(function () { load(); });
    }
    // the server lists a new photo first (its order is still 0): put the wanted order in place
    function arrange(ids, rows) {
      var have = split(rows).gallery.map(function (m) { return m.id; }), want = ids.filter(function (x) { return have.indexOf(x) >= 0; });
      have.forEach(function (x) { if (want.indexOf(x) < 0) want.push(x); });
      if (want.length < 2 || want.join() === have.join()) return Promise.resolve();
      return rpc('media_reorder', { p_ids: want });
    }
    function reorder(ids) { say('Saving the order…'); return rpc('media_reorder', { p_ids: ids }).then(function (r) { say(r.ok ? 'Order saved.' : 'Could not save the order. Try again.'); load(); }); }
    function drawGrid(s) {
      grid.textContent = ''; var g = s.gallery;
      if (!g.length && !s.logo && !s.hero) { grid.appendChild(el(doc, 'p', 'muted', 'No photos yet. Add a logo and a cover picture so your listing stands out; pictures of your shop or products come after.')); return; }
      if (!g.length) { grid.appendChild(el(doc, 'p', 'muted', 'No gallery photos yet.')); return; }
      var ids = g.map(function (m) { return m.id; }), dragId = null;
      g.forEach(function (m, i) {
        var t = el(doc, 'div', 'ph-tile'), nm = 'gallery photo ' + (i + 1); t.setAttribute('data-id', m.id); t.setAttribute('draggable', 'true');
        t.appendChild(frame(m, 'ph-thumb', 'Your gallery photo ' + (i + 1)));
        if (i === 0) { var b = el(doc, 'span', 'ph-badge', 'Cover'); b.setAttribute('data-act', 'cover-badge'); t.appendChild(b); }
        var bar = el(doc, 'div', 'ph-actions');
        function btn(label, act, aria, fn, dis) { var x = el(doc, 'button', 'ph-act', label); x.type = 'button'; x.setAttribute('data-act', act); x.setAttribute('aria-label', aria); if (dis) x.disabled = true; x.addEventListener('click', fn); bar.appendChild(x); return x; }
        btn('←', 'mv-left', 'Move ' + nm + ' earlier', function () { reorder(moveId(ids, m.id, i - 1)); }, i === 0);
        btn('→', 'mv-right', 'Move ' + nm + ' later', function () { reorder(moveId(ids, m.id, i + 1)); }, i === g.length - 1);
        if (i > 0) btn('Make cover', 'mk-cover', 'Make ' + nm + ' the cover', function () { reorder(moveId(ids, m.id, 0)); });
        var rep = pick('Replace', 'ph-act', 'rp-g', false, function (fl) { replace(m, i, fl[0]); }); rep.setAttribute('aria-label', 'Replace ' + nm); bar.appendChild(rep);
        bar.appendChild(removeBtn(m, nm, 'ph-act'));
        t.appendChild(bar);
        t.addEventListener('dragstart', function (e) { dragId = m.id; if (e && e.dataTransfer) { e.dataTransfer.effectAllowed = 'move'; try { e.dataTransfer.setData('text/plain', m.id); } catch (x) { /* some browsers refuse */ } } t.setAttribute('data-dragging', 'true'); });
        t.addEventListener('dragend', function () { dragId = null; t.removeAttribute('data-dragging'); });
        t.addEventListener('dragover', function (e) { if (dragId && dragId !== m.id) { if (e && e.preventDefault) e.preventDefault(); t.setAttribute('data-over', 'true'); } });
        t.addEventListener('dragleave', function () { t.removeAttribute('data-over'); });
        t.addEventListener('drop', function (e) { t.removeAttribute('data-over'); if (!dragId || dragId === m.id) return; if (e && e.preventDefault) e.preventDefault(); if (e && e.stopPropagation) e.stopPropagation(); var from = dragId; dragId = null; reorder(moveId(ids, from, i)); });
        grid.appendChild(t);
      });
    }
    // replace = upload the new one, then remove the old one and put the new one where the old one was (a failed upload leaves the old photo alone)
    function replace(m, i, file) {
      var before = split(state.rows).gallery.map(function (x) { return x.id; });
      if (used(split(state.rows)) >= LIMIT) { say('You are at the ' + LIMIT + ' image limit. Remove this photo first, then add the new one.'); return; }
      say('Replacing…');
      ctx.upload(file, 'gallery', null).then(function (r) {
        if (!r.ok) { say(ctx.upMsg(r.error)); return; }
        return fresh().then(function (rows) {
          var now = split(rows).gallery.map(function (x) { return x.id; }), added = now.filter(function (x) { return before.indexOf(x) < 0; })[0];
          return ctx.remove(m.id).then(function (rm) {
            var order = before.map(function (x) { return x === m.id ? added : x; }).filter(Boolean);
            return arrange(order, rows.filter(function (x) { return x.id !== m.id; })).then(function () { say(rm.ok ? 'Replaced.' : 'The new photo was added, but the old one could not be removed.'); });
          });
        });
      }).then(function () { load(); });
    }
    function fresh() { return rpc('media_list', {}).then(function (r) { return r.ok && Array.isArray(r.data) ? r.data : []; }); }
    function load() {
      rpc('media_list', {}).then(function (r) {
        if (!r.ok) { grid.textContent = ''; grid.appendChild(el(doc, 'p', 'muted', 'Could not load your photos. Try again.')); return; }
        state.rows = Array.isArray(r.data) ? r.data : []; var s = split(state.rows);
        counter.textContent = used(s) + ' of ' + LIMIT + ' listing images used (logo, banner and gallery count)';
        drawTop(s); drawZone(s); drawGrid(s);
      });
    }
    load();
    return { reload: load };
  }
  var api = { LIMIT: LIMIT, moveId: moveId, split: split, used: used, mount: mount };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.FMW_BIZ_PHOTOS = api;
})(typeof window !== 'undefined' ? window : globalThis);
