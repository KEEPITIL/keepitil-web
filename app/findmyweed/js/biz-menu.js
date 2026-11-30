// Menu builder for the business dashboard (retail menu of a license that has a consumer menu): product cards with a picture (the product's own photo, or the stock picture of its
// category when it has none), Edit, DUPLICATE (copies everything except the id and the photos, opens the copy to edit), QUICK ADD from templates, stock toggle, remove, CSV import.
// Same RPCs as before: inventory_list / inventory_save / inventory_delete and the fmw-upload-media path for photos (category inventory, up to 3 per product). Text goes in with textContent.
// Nothing is sold or reserved on Find My Weed; prices are shown, never charged.
// mount(doc, host, ctx): ctx = { win, rpc(name, body), why(r, fallback), upload(file, cat, itemId), remove(id), upMsg(code), importCsv(text, kind) -> Promise, say(text) }
(function (root) {
  var CATS = ['Flower', 'Pre-rolls', 'Vapes', 'Edibles', 'Concentrates', 'Tinctures', 'Topicals', 'Accessories', 'Seeds/Clones'];   // the server's retail list (fmw.inventory_save)
  var STRAINS = [['', 'Not set'], ['indica', 'Indica'], ['sativa', 'Sativa'], ['hybrid', 'Hybrid'], ['unknown', 'Unknown']];
  // quick-add templates: a name and a size the owner can fix afterwards (no price: it is the owner's to set)
  var TEMPLATES = [
    ['Flower', 'Flower 3.5g (eighth)', '3.5g'], ['Flower', 'Flower 7g (quarter)', '7g'], ['Flower', 'Flower 14g (half ounce)', '14g'], ['Flower', 'Flower 28g (ounce)', '28g'],
    ['Pre-rolls', 'Pre-roll 1g', '1g'], ['Pre-rolls', 'Pre-roll 5-pack', '5 x 0.5g'], ['Pre-rolls', 'Infused pre-roll 1g', '1g'],
    ['Vapes', 'Vape cartridge 0.5g', '0.5g'], ['Vapes', 'Vape cartridge 1g', '1g'], ['Vapes', 'Disposable vape 1g', '1g'],
    ['Edibles', 'Gummies 10-pack', '100mg'], ['Edibles', 'Chocolate bar', '100mg'], ['Edibles', 'Mints', '100mg'],
    ['Concentrates', 'Live resin 1g', '1g'], ['Concentrates', 'Shatter 1g', '1g'], ['Concentrates', 'Badder 1g', '1g'], ['Concentrates', 'Rosin 1g', '1g'],
    ['Tinctures', 'Tincture 30ml', '30ml'], ['Topicals', 'Balm 1oz', '1oz'], ['Topicals', 'Lotion 4oz', '4oz'],
    ['Accessories', 'Rolling papers', ''], ['Accessories', 'Grinder', ''], ['Accessories', 'Lighter', ''], ['Seeds/Clones', 'Seeds 6-pack', '6 seeds']
  ].map(function (t, i) { return { id: 't' + i, category: t[0], title: t[1], size: t[2] }; });
  var COPY_FIELDS = ['kind', 'category', 'title', 'description', 'brand', 'strain_type', 'thc', 'cbd', 'size', 'price', 'in_stock', 'featured', 'coa_url', 'moq', 'lead_time'];
  // the draft a Duplicate opens: every field of the product EXCEPT its id and its photos; the name says it is a copy (kept within the server's 120 characters)
  function duplicate(row) {
    var d = {}; COPY_FIELDS.forEach(function (k) { if (row && row[k] !== undefined) d[k] = row[k]; });
    d.kind = 'retail'; var t = String(d.title == null ? '' : d.title).trim(); d.title = (t.slice(0, 120 - 7) + ' (copy)').trim(); d.in_stock = d.in_stock !== false; delete d.id; return d;
  }
  function fromTemplate(t) { return { kind: 'retail', category: t.category, title: t.title, size: t.size || '', in_stock: true }; }
  function el(doc, tag, cls, text) { var e = doc.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; }
  function field(doc, label, act, type) { var l = el(doc, 'label', null, label), i = el(doc, type === 'area' ? 'textarea' : 'input'); if (type !== 'area') i.type = type || 'text'; i.setAttribute('data-act', act); l.appendChild(i); return { label: l, input: i }; }
  function mount(doc, host, ctx) {
    var win = ctx.win, rpc = ctx.rpc, why = ctx.why || function (r, f) { return f; }, M = root.FMW_MENU, state = { rows: [], photos: {}, editing: null, picked: {} };
    var base = win.FMW_CONFIG && win.FMW_CONFIG.authProject && win.FMW_CONFIG.authProject.url;
    function photoUrl(m) { return root.FMW_LISTING && root.FMW_LISTING.mediaUrl ? root.FMW_LISTING.mediaUrl(base, m.path) : ''; }
    function stockSrc(cat) { return M ? M.stockUrl(cat) : ''; }
    var bar = el(doc, 'div', 'mn-bar'), counts = el(doc, 'p', 'mn-counts'); counts.setAttribute('data-act', 'menu-counts'); host.appendChild(counts);
    var msg = el(doc, 'p', 'muted', ''); msg.setAttribute('role', 'status'); msg.setAttribute('data-act', 'menu-msg'); host.appendChild(msg);
    function say(t) { msg.textContent = t || ''; if (ctx.say) ctx.say(t || ''); }
    host.appendChild(bar);
    var add = el(doc, 'button', 'btn', 'Add item'); add.type = 'button'; add.setAttribute('data-act', 'menu-add');
    var tbtn = el(doc, 'button', 'btn ghost', 'Quick add from templates'); tbtn.type = 'button'; tbtn.setAttribute('data-act', 'menu-templates'); tbtn.setAttribute('aria-expanded', 'false');
    bar.appendChild(add); bar.appendChild(tbtn);
    if (ctx.importCsv) {
      var csvL = el(doc, 'label', 'btn ghost'), csvI = el(doc, 'input'); csvI.type = 'file'; csvI.accept = '.csv,text/csv'; csvI.setAttribute('data-act', 'item-csv'); csvL.appendChild(el(doc, 'span', null, 'Import a CSV')); csvL.appendChild(csvI); bar.appendChild(csvL);
      csvI.addEventListener('change', function () {
        var file = csvI.files && csvI.files[0]; if (!file || !win.FileReader) return; var rd = new win.FileReader();
        rd.onload = function () { say('Importing…'); ctx.importCsv(String(rd.result || ''), 'retail').then(function (res) { say(res.ok ? 'Imported ' + res.done + ' item' + (res.done === 1 ? '' : 's') + '.' : 'Stopped at row ' + res.row + ': ' + why(res.r, 'the row was refused') + ' ' + res.done + ' earlier row' + (res.done === 1 ? ' was' : 's were') + ' added.'); load(); }); };
        rd.readAsText(file);
      });
      host.appendChild(el(doc, 'p', 'muted mn-hint', 'CSV columns: title, category, price. A bad row stops the import; the rows before it are kept.'));
    }
    var tpl = el(doc, 'div', 'mn-panel'); tpl.setAttribute('data-act', 'tpl-panel'); tpl.hidden = true; host.appendChild(tpl);
    var editor = el(doc, 'div'); editor.setAttribute('data-act', 'menu-editor'); host.appendChild(editor);
    var list = el(doc, 'div', 'mn-list'); list.setAttribute('data-act', 'menu-list'); host.appendChild(list);

    function drawTemplates() {
      tpl.textContent = ''; tpl.appendChild(el(doc, 'p', 'muted', 'Pick the products you carry. They are added with no price, so you only fill in what is yours (price, brand, strength).'));
      CATS.forEach(function (c) {
        var ts = TEMPLATES.filter(function (t) { return t.category === c; }); if (!ts.length) return;
        var g = el(doc, 'div', 'mn-tg'); g.appendChild(el(doc, 'h4', null, c)); var chips = el(doc, 'div', 'mn-chips');
        ts.forEach(function (t) {
          var b = el(doc, 'button', 'mn-chip', t.title); b.type = 'button'; b.setAttribute('data-act', 'tpl-' + t.id); b.setAttribute('aria-pressed', state.picked[t.id] ? 'true' : 'false');
          b.addEventListener('click', function () { if (state.picked[t.id]) delete state.picked[t.id]; else state.picked[t.id] = true; drawTemplates(); }); chips.appendChild(b);
        }); g.appendChild(chips); tpl.appendChild(g);
      });
      var n = Object.keys(state.picked).length, go = el(doc, 'button', 'btn', n ? 'Add ' + n + ' selected' : 'Add selected'); go.type = 'button'; go.setAttribute('data-act', 'tpl-go'); go.disabled = !n; tpl.appendChild(go);
      go.addEventListener('click', function () {
        var picks = TEMPLATES.filter(function (t) { return state.picked[t.id]; }); if (!picks.length) return; go.disabled = true; say('Adding ' + picks.length + '…');
        var done = 0, chain = Promise.resolve(), failed = null;
        picks.forEach(function (t) { chain = chain.then(function () { if (failed) return; return rpc('inventory_save', { p: fromTemplate(t) }).then(function (r) { if (r.ok) done++; else failed = r; }); }); });
        chain.then(function () { state.picked = {}; tpl.hidden = true; tbtn.setAttribute('aria-expanded', 'false'); say(failed ? 'Added ' + done + '. ' + why(failed, 'The next one could not be added.') : 'Added ' + done + ' item' + (done === 1 ? '' : 's') + '. Open one to set its price.'); load(); });
      });
    }
    tbtn.addEventListener('click', function () { tpl.hidden = !tpl.hidden; tbtn.setAttribute('aria-expanded', tpl.hidden ? 'false' : 'true'); if (!tpl.hidden) drawTemplates(); });
    add.addEventListener('click', function () { openEditor({ kind: 'retail', category: CATS[0], title: '', in_stock: true }, null); });

    // the editor: a new item (draft, no id), a copy (draft with a name that says so), or an existing item (id)
    function openEditor(draft, row) {
      state.editing = row ? row.id : null; editor.textContent = '';
      var card = el(doc, 'div', 'mn-card'); card.setAttribute('role', 'group'); card.setAttribute('aria-label', row ? 'Edit ' + row.title : 'New menu item');
      card.appendChild(el(doc, 'h3', null, row ? 'Edit item' : (draft._copyOf ? 'Copy of ' + draft._copyOf : 'New item')));
      var name = field(doc, 'Name', 'mi-title'), catL = el(doc, 'label', null, 'Category'), cat = el(doc, 'select'); cat.setAttribute('data-act', 'mi-cat'); CATS.forEach(function (c) { var o = el(doc, 'option', null, c); o.value = c; cat.appendChild(o); }); catL.appendChild(cat);
      var brand = field(doc, 'Brand', 'mi-brand'), size = field(doc, 'Size', 'mi-size'), price = field(doc, 'Price (display only)', 'mi-price'), thc = field(doc, 'THC', 'mi-thc'), cbd = field(doc, 'CBD', 'mi-cbd'), desc = field(doc, 'Description', 'mi-desc', 'area');
      var stL = el(doc, 'label', null, 'Type'), st = el(doc, 'select'); st.setAttribute('data-act', 'mi-strain'); STRAINS.forEach(function (s) { var o = el(doc, 'option', null, s[1]); o.value = s[0]; st.appendChild(o); }); stL.appendChild(st);
      var inL = el(doc, 'label', 'check'), inC = el(doc, 'input'); inC.type = 'checkbox'; inC.setAttribute('data-act', 'mi-instock'); inL.appendChild(inC); inL.appendChild(el(doc, 'span', null, ' In stock'));
      var ftL = el(doc, 'label', 'check'), ftC = el(doc, 'input'); ftC.type = 'checkbox'; ftC.setAttribute('data-act', 'mi-featured'); ftL.appendChild(ftC); ftL.appendChild(el(doc, 'span', null, ' Featured'));
      name.input.value = draft.title || ''; cat.value = CATS.indexOf(draft.category) >= 0 ? draft.category : CATS[0]; brand.input.value = draft.brand || ''; size.input.value = draft.size || ''; price.input.value = draft.price || '';
      thc.input.value = draft.thc || ''; cbd.input.value = draft.cbd || ''; desc.input.value = draft.description || ''; st.value = draft.strain_type || ''; inC.checked = draft.in_stock !== false; ftC.checked = draft.featured === true;
      [name.label, catL, brand.label, size.label, price.label, stL, thc.label, cbd.label, desc.label, inL, ftL].forEach(function (n) { card.appendChild(n); });
      var photos = el(doc, 'div', 'mn-photos'); photos.setAttribute('data-act', 'mi-photos'); card.appendChild(photos);
      var row2 = el(doc, 'div', 'dash-row'), save = el(doc, 'button', 'btn', row ? 'Save item' : 'Add item'), cancel = el(doc, 'button', 'btn ghost', 'Close'); save.type = 'button'; cancel.type = 'button'; save.setAttribute('data-act', 'mi-save'); cancel.setAttribute('data-act', 'mi-close');
      row2.appendChild(save); row2.appendChild(cancel); card.appendChild(row2); editor.appendChild(card);
      function drawPhotos(r) {
        photos.textContent = ''; photos.appendChild(el(doc, 'h4', null, 'Photos'));
        if (!r) { photos.appendChild(el(doc, 'p', 'muted', 'Save the item first, then add up to 3 photos. Until then it shows the ' + (cat.value || 'category') + ' stock picture.')); return; }
        var mine = state.photos[r.id] || [], strip = el(doc, 'div', 'mn-strip');
        if (!mine.length) { var si = el(doc, 'img'); si.src = stockSrc(r.category); si.alt = 'Stock picture shown until you add a photo'; strip.appendChild(si); }
        mine.forEach(function (m, i) {
          var cell = el(doc, 'div', 'mn-photo'), s = photoUrl(m); if (s) { var im = el(doc, 'img'); im.src = s; im.alt = 'Photo ' + (i + 1) + ' of ' + r.title; cell.appendChild(im); }
          var rm = el(doc, 'button', 'ph-act', 'Remove'); rm.type = 'button'; rm.setAttribute('data-act', 'mi-photo-rm'); rm.setAttribute('aria-label', 'Remove photo ' + (i + 1) + ' of ' + r.title);
          rm.addEventListener('click', function () { ctx.remove(m.id).then(function (x) { say(x.ok ? 'Photo removed.' : 'Could not remove it. Try again.'); loadPhotos().then(function () { drawPhotos(r); drawList(); }); }); }); cell.appendChild(rm); strip.appendChild(cell);
        });
        photos.appendChild(strip);
        if (mine.length < 3) {
          var l = el(doc, 'label', 'btn ghost'), inp = el(doc, 'input'); inp.type = 'file'; inp.accept = 'image/jpeg,image/png,image/webp'; inp.setAttribute('data-act', 'mi-photo-up'); l.appendChild(el(doc, 'span', null, mine.length ? 'Add another photo' : 'Add a photo')); l.appendChild(inp); photos.appendChild(l);
          inp.addEventListener('change', function () {
            var f = inp.files && inp.files[0]; if (!f) return; say('Uploading…');
            ctx.upload(f, 'inventory', r.id).then(function (x) { say(x.ok ? 'Photo added.' : ctx.upMsg(x.error)); inp.value = ''; return loadPhotos(); }).then(function () { drawPhotos(r); drawList(); });
          });
        } else photos.appendChild(el(doc, 'p', 'muted', 'You have added 3 photos, the most one item can have.'));
      }
      drawPhotos(row);
      cat.addEventListener('change', function () { if (!row) drawPhotos(null); });
      cancel.addEventListener('click', function () { editor.textContent = ''; state.editing = null; });
      save.addEventListener('click', function () {
        if (!name.input.value.trim()) { say('Enter a name.'); return; }
        var p = { kind: 'retail', category: cat.value, title: name.input.value, description: desc.input.value, brand: brand.input.value, strain_type: st.value, thc: thc.input.value, cbd: cbd.input.value, size: size.input.value, price: price.input.value,
          in_stock: inC.checked, featured: ftC.checked, coa_url: row ? row.coa_url : null, moq: row ? row.moq : null, lead_time: row ? row.lead_time : null };
        if (row) p.id = row.id;
        save.disabled = true;
        rpc('inventory_save', { p: p }).then(function (r) {
          save.disabled = false;
          if (!r.ok) { say(why(r, 'Could not save the item. Try again.')); return; }
          say(row ? 'Saved.' : 'Added. You can add photos now.');
          return load().then(function () { var saved = r.data && r.data.id ? state.rows.filter(function (x) { return x.id === r.data.id; })[0] : null; if (saved) openEditor(saved, saved); else editor.textContent = ''; });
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
      var fr = el(doc, 'div', 'mn-pic'), im = el(doc, 'img'); im.src = pic.src; im.alt = pic.stock ? 'Stock picture for ' + r.category : 'Photo of ' + r.title; im.loading = 'lazy'; im.setAttribute('data-stock', pic.stock ? 'true' : 'false'); fr.appendChild(im);
      if (pic.stock) fr.appendChild(el(doc, 'span', 'mn-tag', 'Stock picture')); if (!r.in_stock) fr.appendChild(el(doc, 'span', 'mn-tag mn-out', 'Out of stock')); if (r.featured) fr.appendChild(el(doc, 'span', 'mn-tag mn-feat', 'Featured'));
      c.appendChild(fr); c.appendChild(el(doc, 'h4', null, r.title));
      c.appendChild(el(doc, 'p', 'muted', [r.brand, r.size, r.price].filter(Boolean).join(' · ') || 'No price yet'));
      var acts = el(doc, 'div', 'mn-acts');
      function b(label, act, aria, fn) { var x = el(doc, 'button', 'btn ghost', label); x.type = 'button'; x.setAttribute('data-act', act); x.setAttribute('aria-label', aria); x.addEventListener('click', fn); acts.appendChild(x); }
      b('Edit', 'mn-edit', 'Edit ' + r.title, function () { openEditor(r, r); scrollTo(editor); });
      b('Duplicate', 'mn-dup', 'Duplicate ' + r.title, function () { var d = duplicate(r); d._copyOf = r.title; openEditor(d, null); say('A copy of ' + r.title + ' is open. Change what differs, then press Add item.'); scrollTo(editor); });
      b(r.in_stock ? 'Mark out of stock' : 'Mark in stock', 'mn-stock', (r.in_stock ? 'Mark out of stock: ' : 'Mark in stock: ') + r.title, function () {
        var p = {}; COPY_FIELDS.forEach(function (k) { p[k] = r[k]; }); p.id = r.id; p.in_stock = !r.in_stock; rpc('inventory_save', { p: p }).then(function (x) { say(x.ok ? 'Saved.' : why(x, 'Could not save. Try again.')); load(); });
      });
      b('Remove', 'mn-del', 'Remove ' + r.title, function () { rpc('inventory_delete', { p_id: r.id }).then(function (x) { say(x.ok ? 'Removed.' : why(x, 'Could not remove it. Try again.')); if (x.ok && state.editing === r.id) { editor.textContent = ''; state.editing = null; } load(); }); });
      c.appendChild(acts); return c;
    }
    function scrollTo(n) { try { if (n && n.scrollIntoView) n.scrollIntoView({ block: 'nearest' }); } catch (e) { /* not scrollable */ } }
    function drawList() {
      list.textContent = ''; var rows = state.rows;
      var inN = rows.filter(function (r) { return r.in_stock; }).length; counts.textContent = rows.length ? rows.length + ' item' + (rows.length === 1 ? '' : 's') + ' · ' + inN + ' in stock' : '';
      if (!rows.length) { list.appendChild(el(doc, 'p', 'muted', 'No menu items yet. Add one, or use Quick add from templates to build the menu fast.')); return; }
      CATS.forEach(function (c) {
        var rs = rows.filter(function (r) { return r.category === c; }); if (!rs.length) return;
        var g = el(doc, 'section', 'mn-group'); g.appendChild(el(doc, 'h3', null, c + ' (' + rs.length + ')')); var grid = el(doc, 'div', 'mn-grid'); rs.forEach(function (r) { grid.appendChild(card(r)); }); g.appendChild(grid); list.appendChild(g);
      });
      var other = rows.filter(function (r) { return CATS.indexOf(r.category) < 0; });
      if (other.length) { var g2 = el(doc, 'section', 'mn-group'); g2.appendChild(el(doc, 'h3', null, 'Other (' + other.length + ')')); var gr2 = el(doc, 'div', 'mn-grid'); other.forEach(function (r) { gr2.appendChild(card(r)); }); g2.appendChild(gr2); list.appendChild(g2); }
    }
    function load() {
      return Promise.all([rpc('inventory_list', {}), loadPhotos()]).then(function (res) {
        var r = res[0]; if (!r.ok) { list.textContent = ''; list.appendChild(el(doc, 'p', 'muted', 'Could not load this list. Try again.')); return; }
        state.rows = (Array.isArray(r.data) ? r.data : []).filter(function (x) { return x && x.kind !== 'wholesale'; }); drawList();
      });
    }
    load();
    return { reload: load, openEditor: openEditor };
  }
  var api = { CATS: CATS, TEMPLATES: TEMPLATES, COPY_FIELDS: COPY_FIELDS, duplicate: duplicate, fromTemplate: fromTemplate, mount: mount };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.FMW_BIZ_MENU = api;
})(typeof window !== 'undefined' ? window : globalThis);
