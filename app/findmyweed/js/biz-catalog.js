// Wholesale catalog manager for the business dashboard (a license that sells to other licensed businesses: cultivation, manufacturing, distribution): product cards with a photo (the item's own,
// or the stock picture when it has none), a description, a unit, a minimum order, a lead time and a "price on request" option. Nothing is sold, reserved or priced for the public here.
// Same RPCs as the rest of the dashboard: inventory_categories / inventory_list / inventory_save / inventory_delete, and the fmw-upload-media path for photos (category inventory, up to 3 per item).
// The categories come from the server and fit the license (W19); the unit and price_on_request fields are W20 (an older server ignores them, so this ships first). Text goes in with textContent.
// mount(doc, host, ctx): ctx = { win, rpc(name, body), why(r, fallback), upload(file, cat, itemId), remove(id), upMsg(code), say(text), fallbackCategories: [..] }
(function (root) {
  var UNITS = ['lb', 'oz', 'kg', 'g', 'each', 'case', 'tray', 'pallet', 'gallon', 'liter'];   // suggestions only: the field takes any short text
  var COPY_FIELDS = ['kind', 'category', 'title', 'description', 'brand', 'strain_type', 'thc', 'cbd', 'size', 'price', 'in_stock', 'featured', 'coa_url', 'moq', 'lead_time', 'unit', 'price_on_request'];
  // the one line a card shows under the name
  function line(r) {
    var bits = [r.category]; if (r.case_pack) bits.push(r.case_pack + ' per case'); if (r.moq_cases) bits.push('Min ' + r.moq_cases + (r.moq_cases === 1 ? ' case' : ' cases')); if (r.unit) bits.push('per ' + r.unit); if (r.moq) bits.push('Minimum ' + r.moq); if (r.lead_time) bits.push('Lead time ' + r.lead_time); if (r.price_on_request === true) bits.push('Price on request');
    return bits.filter(Boolean).join(' · ');
  }
  // the body of a save: every field the row has (so a toggle never wipes unit, description or photos' owner fields), with the edits on top
  function body(row, edits) {
    var p = {}; COPY_FIELDS.forEach(function (k) { if (row && row[k] !== undefined && row[k] !== null) p[k] = row[k]; }); p.kind = 'wholesale';
    Object.keys(edits || {}).forEach(function (k) { p[k] = edits[k]; }); if (row && row.id) p.id = row.id; return p;
  }
  function el(doc, tag, cls, text) { var e = doc.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; }
  function field(doc, label, act, type) { var l = el(doc, 'label', null, label), i = el(doc, type === 'area' ? 'textarea' : 'input'); if (type !== 'area') i.type = type || 'text'; i.setAttribute('data-act', act); l.appendChild(i); return { label: l, input: i }; }
  // Wholesale purchase orders, phase 1 (lane B): case pack, minimum cases, unit price, up to 6 volume tiers, cases available and samples. Behind site.json "wholesaleOrders" (FMW_CONFIG.wholesaleOrders): off, none of this is drawn or sent.
  // Saved with fmw_inventory_set_wholesale AFTER inventory_save (inventory_save is not changed). The prices are for the ESTIMATED total of a request only: nothing is charged or paid on Find My Weed.
  var W_KEYS = ['case_pack', 'moq_cases', 'unit_price', 'price_tiers', 'available_cases', 'samples_ok'], MAX_TIERS = 6;
  function wsOn(win) { return !!((win && win.FMW_CONFIG ? win.FMW_CONFIG : root.FMW_CONFIG || {}).wholesaleOrders === true); }
  function wsHas(row) { return !!row && W_KEYS.some(function (k) { return Object.prototype.hasOwnProperty.call(row, k); }); }
  function wsInt(raw, lo, hi, label) {   // '' = not set (null); else a whole number lo..hi
    var t = String(raw == null ? '' : raw).trim(); if (t === '') return { v: null };
    if (!/^\d{1,7}$/.test(t) || +t < lo || +t > hi) return { err: label + ' must be a whole number from ' + lo + ' to ' + hi + '.' };
    return { v: +t };
  }
  function wsPrice(raw, label) {   // '' = not set; else a price 0..1000000 with up to 2 decimals
    var t = String(raw == null ? '' : raw).trim().replace(/^\$/, ''); if (t === '') return { v: null };
    if (!/^\d{1,7}(\.\d{1,2})?$/.test(t) || +t > 1000000) return { err: label + ' must be an amount like 4.25.' };
    return { v: Math.round(+t * 100) / 100 };
  }
  // read the inputs into the RPC payload, or { err } with the first plain-words problem; nothing is sent on an error
  function wsRead(f) {
    var o = {}, r = wsInt(f.casePack.value, 1, 10000, 'Case pack'); if (r.err) return r; o.case_pack = r.v;
    r = wsInt(f.moqCases.value, 1, 10000, 'Minimum cases'); if (r.err) return r; o.moq_cases = r.v;
    r = wsPrice(f.unitPrice.value, 'Unit price'); if (r.err) return r; o.unit_price = r.v;
    r = wsInt(f.avail.value, 0, 1000000, 'Cases available'); if (r.err) return r; o.available_cases = r.v;
    var tiers = [], seen = {};
    for (var i = 0; i < f.tiers.length; i++) {
      var a = String(f.tiers[i].min.value || '').trim(), b = String(f.tiers[i].price.value || '').trim(); if (a === '' && b === '') continue;
      if (a === '' || b === '') return { err: 'Volume tier ' + (i + 1) + ' needs both the minimum cases and the unit price.' };
      var m = wsInt(a, 1, 10000, 'Tier ' + (i + 1) + ' minimum cases'); if (m.err) return m;
      var u = wsPrice(b, 'Tier ' + (i + 1) + ' unit price'); if (u.err) return u;
      if (seen[m.v]) return { err: 'Two volume tiers start at ' + m.v + ' cases.' };
      seen[m.v] = 1; tiers.push({ min_cases: m.v, unit_price: u.v });
    }
    tiers.sort(function (x, y) { return x.min_cases - y.min_cases; });
    o.price_tiers = tiers.length ? tiers : null; o.samples_ok = f.samples.checked === true; return { v: o };
  }
  function wsEmpty(o) { return o.case_pack === null && o.moq_cases === null && o.unit_price === null && o.available_cases === null && o.price_tiers === null && o.samples_ok === false; }
  function wsBuild(doc, draft, known) {
    var box = el(doc, 'div', 'mn-wpo'); box.setAttribute('data-act', 'wc-po'); box.appendChild(el(doc, 'h4', null, 'Purchase-order details'));
    box.appendChild(el(doc, 'p', 'muted', 'Used when a licensed retailer sends you a purchase-order request. Prices only make an estimated total for reference. Nothing is charged or paid on Find My Weed.' + (known ? '' : ' Saved values show here once the site update is applied.')));
    function num(label, act, v) { var f = field(doc, label, act, 'text'); f.input.setAttribute('inputmode', 'decimal'); f.input.setAttribute('autocomplete', 'off'); f.input.value = v == null ? '' : String(v); box.appendChild(f.label); return f.input; }
    var F = { casePack: num('Units per case', 'wc-casepack', draft.case_pack), moqCases: num('Minimum purchase, in cases', 'wc-moqcases', draft.moq_cases), unitPrice: num('Price per unit', 'wc-unitprice', draft.unit_price), avail: num('Cases available (leave empty to not show)', 'wc-availcases', draft.available_cases), tiers: [] };
    box.appendChild(el(doc, 'p', 'muted', 'Volume prices (up to ' + MAX_TIERS + '): from this many cases, this price per unit.'));
    var tiers = Array.isArray(draft.price_tiers) ? draft.price_tiers : [];
    for (var i = 0; i < MAX_TIERS; i++) {
      var t = tiers[i] || {};
      var mn = num('Tier ' + (i + 1) + ': from cases', 'wc-tier-min', t.min_cases), pr = num('Tier ' + (i + 1) + ': price per unit', 'wc-tier-price', t.unit_price);
      F.tiers.push({ min: mn, price: pr });
    }
    var sL = el(doc, 'label', 'check'), s = el(doc, 'input'); s.type = 'checkbox'; s.setAttribute('data-act', 'wc-samples'); sL.appendChild(s); sL.appendChild(el(doc, 'span', null, ' Samples can be requested')); s.checked = draft.samples_ok === true; box.appendChild(sL); F.samples = s;
    return { node: box, fields: F };
  }
  function mount(doc, host, ctx) {
    var win = ctx.win, rpc = ctx.rpc, why = ctx.why || function (r, f) { return f; }, M = root.FMW_MENU, state = { rows: [], photos: {}, cats: (ctx.fallbackCategories || []).slice(), editing: null, extra: null };   // extra: does the server store unit / price_on_request yet (W20)? null = not known until a row has come back
    var base = win.FMW_CONFIG && win.FMW_CONFIG.authProject && win.FMW_CONFIG.authProject.url;
    function photoUrl(m) { return root.FMW_LISTING && root.FMW_LISTING.mediaUrl ? root.FMW_LISTING.mediaUrl(base, m.path) : ''; }
    var counts = el(doc, 'p', 'mn-counts'); counts.setAttribute('data-act', 'cat-counts'); host.appendChild(counts);
    var msg = el(doc, 'p', 'muted', ''); msg.setAttribute('role', 'status'); msg.setAttribute('data-act', 'wc-msg'); host.appendChild(msg);
    function say(t) { msg.textContent = t || ''; if (ctx.say) ctx.say(t || ''); }
    var bar = el(doc, 'div', 'mn-bar'), add = el(doc, 'button', 'btn', 'Add catalog item'); add.type = 'button'; add.setAttribute('data-act', 'wc-add'); bar.appendChild(add); host.appendChild(bar);
    var editor = el(doc, 'div'); editor.setAttribute('data-act', 'wc-editor'); host.appendChild(editor);
    var list = el(doc, 'div', 'mn-list'); list.setAttribute('data-act', 'wc-list'); host.appendChild(list);
    function cats(current) { var c = state.cats.slice(); if (current && c.indexOf(current) < 0) c.push(current); return c; }
    add.addEventListener('click', function () { openEditor({ kind: 'wholesale', category: state.cats[0] || '', title: '', in_stock: true }, null); });

    function openEditor(draft, row) {
      state.editing = row ? row.id : null; editor.textContent = '';
      var card = el(doc, 'div', 'mn-card'); card.setAttribute('role', 'group'); card.setAttribute('aria-label', row ? 'Edit ' + row.title : 'New catalog item'); card.appendChild(el(doc, 'h3', null, row ? 'Edit catalog item' : 'New catalog item'));
      var name = field(doc, 'Name', 'wc-title'), catL = el(doc, 'label', null, 'Category'), cat = el(doc, 'select'); cat.setAttribute('data-act', 'wc-cat');
      cats(draft.category).forEach(function (c) { var o = el(doc, 'option', null, c); o.value = c; cat.appendChild(o); }); catL.appendChild(cat);
      var desc = field(doc, 'Description', 'wc-desc', 'area'), unit = field(doc, 'Unit (what one is: lb, case, tray…)', 'wc-unit'), dl = el(doc, 'datalist'); dl.id = 'wc-units'; UNITS.forEach(function (u) { var o = el(doc, 'option'); o.value = u; dl.appendChild(o); });
      unit.input.setAttribute('list', 'wc-units'); unit.label.appendChild(dl);
      var moq = field(doc, 'Minimum order', 'wc-moq'), lead = field(doc, 'Lead time', 'wc-lead');
      var porL = el(doc, 'label', 'check'), por = el(doc, 'input'); por.type = 'checkbox'; por.setAttribute('data-act', 'wc-por'); porL.appendChild(por); porL.appendChild(el(doc, 'span', null, ' Price on request'));
      var avL = el(doc, 'label', 'check'), av = el(doc, 'input'); av.type = 'checkbox'; av.setAttribute('data-act', 'wc-avail'); avL.appendChild(av); avL.appendChild(el(doc, 'span', null, ' Available'));
      name.input.value = draft.title || ''; cat.value = draft.category || state.cats[0] || ''; desc.input.value = draft.description || ''; unit.input.value = draft.unit || ''; moq.input.value = draft.moq || ''; lead.input.value = draft.lead_time || '';
      por.checked = draft.price_on_request === true; av.checked = draft.in_stock !== false;
      var fields = [name.label, catL, desc.label];
      if (state.extra !== false) fields.push(unit.label);
      fields.push(moq.label, lead.label);
      if (state.extra !== false) fields.push(porL);
      fields.push(avL);
      var ws = wsOn(win) ? wsBuild(doc, draft, wsHas(row) || state.po === true) : null; if (ws) fields.push(ws.node);
      fields.forEach(function (n) { card.appendChild(n); });
      card.appendChild(el(doc, 'p', 'muted', state.extra === false ? 'Unit and "Price on request" are coming with the next site update.' : 'Nothing is priced for the public on Find My Weed. Tick "Price on request" to say so on the listing.'));
      var photos = el(doc, 'div', 'mn-photos'); photos.setAttribute('data-act', 'wc-photos'); card.appendChild(photos);
      var r2 = el(doc, 'div', 'dash-row'), save = el(doc, 'button', 'btn', row ? 'Save item' : 'Add item'), close = el(doc, 'button', 'btn ghost', 'Close'); save.type = 'button'; close.type = 'button'; save.setAttribute('data-act', 'wc-save'); close.setAttribute('data-act', 'wc-close');
      r2.appendChild(save); r2.appendChild(close); card.appendChild(r2); editor.appendChild(card);
      function drawPhotos(r) {
        photos.textContent = ''; photos.appendChild(el(doc, 'h4', null, 'Photos'));
        if (!r) { photos.appendChild(el(doc, 'p', 'muted', 'Save the item first, then add up to 3 photos. Until then it shows a stock picture.')); return; }
        var mine = state.photos[r.id] || [], strip = el(doc, 'div', 'mn-strip');
        if (!mine.length && M) { var si = el(doc, 'img'); si.src = M.stockUrl(r.category); si.alt = 'Stock picture shown until you add a photo'; strip.appendChild(si); }
        mine.forEach(function (m, i) {
          var cell = el(doc, 'div', 'mn-photo'), s = photoUrl(m); if (s) { var im = el(doc, 'img'); im.src = s; im.alt = 'Photo ' + (i + 1) + ' of ' + r.title; cell.appendChild(im); }
          var rm = el(doc, 'button', 'ph-act', 'Remove'); rm.type = 'button'; rm.setAttribute('data-act', 'wc-photo-rm'); rm.setAttribute('aria-label', 'Remove photo ' + (i + 1) + ' of ' + r.title);
          rm.addEventListener('click', function () { ctx.remove(m.id).then(function (x) { say(x.ok ? 'Photo removed.' : 'Could not remove it. Try again.'); loadPhotos().then(function () { drawPhotos(r); drawList(); }); }); }); cell.appendChild(rm); strip.appendChild(cell);
        });
        photos.appendChild(strip);
        if (mine.length < 3) {
          var l = el(doc, 'label', 'btn ghost'), inp = el(doc, 'input'); inp.type = 'file'; inp.accept = 'image/jpeg,image/png,image/webp'; inp.setAttribute('data-act', 'wc-photo-up'); l.appendChild(el(doc, 'span', null, mine.length ? 'Add another photo' : 'Add a photo')); l.appendChild(inp); photos.appendChild(l);
          inp.addEventListener('change', function () {
            var f = inp.files && inp.files[0]; if (!f) return; say('Uploading…');
            ctx.upload(f, 'inventory', r.id).then(function (x) { say(x.ok ? 'Photo added.' : ctx.upMsg(x.error)); inp.value = ''; return loadPhotos(); }).then(function () { drawPhotos(r); drawList(); });
          });
        } else photos.appendChild(el(doc, 'p', 'muted', 'You have added 3 photos, the most one item can have.'));
      }
      drawPhotos(row);
      close.addEventListener('click', function () { editor.textContent = ''; state.editing = null; });
      save.addEventListener('click', function () {
        if (!name.input.value.trim()) { say('Enter a name.'); return; }
        var edits = { category: cat.value, title: name.input.value, description: desc.input.value, moq: moq.input.value, lead_time: lead.input.value, in_stock: av.checked };
        var wantExtra = state.extra !== false && (unit.input.value.trim() !== '' || por.checked);
        if (state.extra !== false) { edits.unit = unit.input.value; edits.price_on_request = por.checked; }
        var wp = null;   // the purchase-order fields, checked BEFORE anything is saved so a typo never leaves a half-saved item
        if (ws) { var wr = wsRead(ws.fields); if (wr.err) { say(wr.err); return; } if (!wsEmpty(wr.v) || wsHas(row) || state.po === true) wp = wr.v; }
        var p = body(row, edits);
        save.disabled = true;
        rpc('inventory_save', { p: p }).then(function (r) {
          save.disabled = false; if (!r.ok) { say(why(r, 'Could not save the item. Try again.')); return; }
          say(row ? 'Saved.' : 'Added. You can add photos now.');
          var itemId = row && row.id ? row.id : (r.data && r.data.id ? r.data.id : null), poStep = Promise.resolve(null);
          if (wp) poStep = !itemId ? Promise.resolve({ ok: false }) : rpc('inventory_set_wholesale', { p_id: itemId, p: wp });
          return poStep.then(function (pr) {
            // honest: the item itself is saved; the purchase-order details were or were not kept (the RPC is not live until the SQL is applied)
            if (pr && !pr.ok) say((row ? 'Saved' : 'Added') + ', but the purchase-order details were NOT saved' + (pr.message ? ' (' + pr.message + ')' : '') + '. They need a site update that is not live yet, or you may not have permission. Try again later.');
            return load();
          }).then(function () {
            var saved = r.data && r.data.id ? state.rows.filter(function (x) { return x.id === r.data.id; })[0] : null;
            // the server has not been updated yet: the item is saved, but unit and price on request were not kept; say so instead of showing them as saved
            if (wantExtra && state.extra === false) say((row ? 'Saved' : 'Added') + ', but the unit and "Price on request" could not be kept yet. They will work after the next site update.');
            if (saved) openEditor(saved, saved); else editor.textContent = '';
          });
        });
      });
    }
    function loadPhotos() {
      return rpc('media_list', {}).then(function (r) {
        state.photos = {}; (r.ok && Array.isArray(r.data) ? r.data : []).forEach(function (m) { if (m && m.category === 'inventory' && typeof m.item_id === 'string') (state.photos[m.item_id] = state.photos[m.item_id] || []).push(m); });
      });
    }
    function card(r) {
      var c = el(doc, 'div', 'mn-item'), mine = state.photos[r.id] || [], own = mine.length ? photoUrl(mine[0]) : '', pic = M ? M.imageFor(r, own) : { src: own, stock: !own };
      c.setAttribute('data-id', r.id); c.setAttribute('data-out', r.in_stock ? 'false' : 'true');
      if (pic.src) { var fr = el(doc, 'div', 'mn-pic'), im = el(doc, 'img'); im.src = pic.src; im.alt = pic.stock ? 'Stock picture' : 'Photo of ' + r.title; im.loading = 'lazy'; im.setAttribute('data-stock', pic.stock ? 'true' : 'false'); fr.appendChild(im);
        if (pic.stock) fr.appendChild(el(doc, 'span', 'mn-tag', 'Stock picture')); if (!r.in_stock) fr.appendChild(el(doc, 'span', 'mn-tag mn-out', 'Unavailable')); c.appendChild(fr); }
      c.appendChild(el(doc, 'h4', null, r.title)); c.appendChild(el(doc, 'p', 'muted', line(r)));
      if (r.description) c.appendChild(el(doc, 'p', 'muted', String(r.description).slice(0, 140) + (String(r.description).length > 140 ? '…' : '')));
      var acts = el(doc, 'div', 'mn-acts');
      function b(label, act, aria, fn) { var x = el(doc, 'button', 'btn ghost', label); x.type = 'button'; x.setAttribute('data-act', act); x.setAttribute('aria-label', aria); x.addEventListener('click', fn); acts.appendChild(x); }
      b('Edit', 'wc-edit', 'Edit ' + r.title, function () { openEditor(r, r); });
      b(r.in_stock ? 'Mark unavailable' : 'Mark available', 'wc-avail-toggle', (r.in_stock ? 'Mark unavailable: ' : 'Mark available: ') + r.title, function () { rpc('inventory_save', { p: body(r, { in_stock: !r.in_stock }) }).then(function (x) { say(x.ok ? 'Saved.' : why(x, 'Could not save. Try again.')); load(); }); });
      b('Remove', 'wc-del', 'Remove ' + r.title, function () { rpc('inventory_delete', { p_id: r.id }).then(function (x) { say(x.ok ? 'Removed.' : why(x, 'Could not remove it. Try again.')); if (x.ok && state.editing === r.id) { editor.textContent = ''; state.editing = null; } load(); }); });
      c.appendChild(acts); return c;
    }
    function drawList() {
      list.textContent = ''; var rows = state.rows;
      counts.textContent = rows.length ? rows.length + ' catalog item' + (rows.length === 1 ? '' : 's') + ' · ' + rows.filter(function (r) { return r.in_stock; }).length + ' available' : '';
      if (!rows.length) { list.appendChild(el(doc, 'p', 'muted', 'No catalog items yet. Add what you sell to other licensed businesses.')); return; }
      var seen = [];
      rows.forEach(function (r) { if (seen.indexOf(r.category) < 0) seen.push(r.category); });
      seen.forEach(function (c) {
        var rs = rows.filter(function (r) { return r.category === c; }), g = el(doc, 'section', 'mn-group'), grid = el(doc, 'div', 'mn-grid'); g.appendChild(el(doc, 'h3', null, c + ' (' + rs.length + ')'));
        rs.forEach(function (r) { grid.appendChild(card(r)); }); g.appendChild(grid); list.appendChild(g);
      });
    }
    function load() {
      // the purchase-order fields come from their own owner read (W33: fmw_inventory_wholesale_list, every wholesale item of this business in one call); an error or a missing function leaves them blank and never nulls anything on save
      var wl = wsOn(win) ? rpc('inventory_wholesale_list', {}).catch(function () { return null; }) : Promise.resolve(null);   // rpc() resolves {ok:false} on failure; the catch is a second guard so this read can never reject the Promise.all and blank the list
      return Promise.all([rpc('inventory_list', {}), loadPhotos(), wl]).then(function (res) {
        var r = res[0]; if (!r.ok) { list.textContent = ''; list.appendChild(el(doc, 'p', 'muted', 'Could not load this list. Try again.')); return; }
        var all = Array.isArray(r.data) ? r.data : []; state.rows = all.filter(function (x) { return x && x.kind === 'wholesale'; });
        // inventory_list returns unit / price_on_request (even when empty) once W20 is applied; an older server returns neither key
        if (all.length) state.po = all.every(function (x) { return x && wsHas(x); });
        var wr = res[2];
        if (wr && wr.ok && Array.isArray(wr.data)) {   // merge by id; every wholesale row now has the six keys, so the editor knows the saved values are real
          var byId = {}; wr.data.forEach(function (x) { if (x && typeof x.id === 'string') byId[x.id] = x; });
          var matched = 0;   // a row the read did not return is left untouched: its real values were never read, so a save must not send nulls for it
          state.rows.forEach(function (row) { var x = byId[row.id]; if (!x) return; matched++; W_KEYS.forEach(function (k) { row[k] = x[k] !== undefined ? x[k] : null; }); });
          if (matched === state.rows.length) state.po = true;   // otherwise keep the wsHas logic above
        }
        if (all.length) state.extra = all.every(function (x) { return x && Object.prototype.hasOwnProperty.call(x, 'price_on_request'); });
        drawList();
      });
    }
    // the categories fit the license (the server's answer); the fallback list is used until it answers, or when it refuses
    // behind site.json "wholesaleCategories" (the W19 SQL): off, no request is made and the fallback list is used
    if ((win && win.FMW_CONFIG ? win.FMW_CONFIG : root.FMW_CONFIG || {}).wholesaleCategories === true) rpc('inventory_categories', {}).then(function (r) { if (r && r.ok && r.data && Array.isArray(r.data.wholesale) && r.data.wholesale.length) state.cats = r.data.wholesale.filter(function (x) { return typeof x === 'string'; }); });
    load();
    return { reload: load, openEditor: openEditor };
  }
  var api = { UNITS: UNITS, COPY_FIELDS: COPY_FIELDS, line: line, body: body, mount: mount };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.FMW_BIZ_CATALOG = api;
})(typeof window !== 'undefined' ? window : globalThis);
