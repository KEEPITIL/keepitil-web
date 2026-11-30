// Deals & promos builder for the business dashboard: the same deal form as before, and for every deal four PICTURE SLOTS, one per placement the owner can pick:
// card 3:2 (the deal card on the listing), square 1:1, banner 16:9 (the shape of the home carousel slides), portrait 4:5. The owner chooses a slot, sees the crop frame at exactly that ratio
// (js/biz-crop.js), and the cut picture is uploaded into that slot through fmw-upload-media (category deal, item_id = the deal; DRAFT W15 on the server). Deal copy rules are NOT here:
// the server and js/ad-rules.js decide what a deal may say. Text goes in with textContent. No payments, no coupons.
// mount(doc, host, ctx): ctx = { win, rpc(name, body), why(r, fallback), upload(file, cat, itemId) -> {ok, error}, remove(id) -> {ok}, upMsg(code), kinds: { daily: 'Daily deal', ... } }
(function (root) {
  // slot = the number media_set_slot stores in sort_order
  var PLACEMENTS = [
    { slot: 1, key: 'card', ratio: '3:2', title: 'Card', where: 'The deal card on your listing' },
    { slot: 2, key: 'square', ratio: '1:1', title: 'Square', where: 'Grids and shared posts' },
    { slot: 3, key: 'banner', ratio: '16:9', title: 'Banner', where: 'Wide banner, the shape of the home carousel' },
    { slot: 4, key: 'portrait', ratio: '4:5', title: 'Portrait', where: 'Tall poster and stories' }
  ];
  var SUGGEST = { daily: 'card', first: 'portrait', bogo: 'square', percent: 'banner' };   // the slot to fill first for each deal type
  var MIN_EDGE = 300;   // the server's smallest short side for a deal picture
  // DATES (Pacific): a date-only value means that calendar day in Pacific time. An end date is stored as the END of that day (23:59:59), a start date as its start, so the day the owner picked is the day
  // everyone sees (a bare date would be midnight UTC = the evening before in Pacific: "Dec 20" in the dashboard, "Until Dec 19" on the page).
  var PT = 'America/Los_Angeles';
  function ptParts(ms) { var f = new Intl.DateTimeFormat('en-US', { timeZone: PT, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23' }), o = {}; f.formatToParts(new Date(ms)).forEach(function (x) { o[x.type] = x.value; }); return o; }
  function pacificDay(v) {   // 'YYYY-MM-DD' (as is) or an ISO instant -> its Pacific calendar day; '' when not a date
    if (typeof v !== 'string') return ''; if (/^\d{4}-\d{2}-\d{2}$/.test(v)) return v;
    var ms = Date.parse(v); if (!isFinite(ms)) return ''; var o = ptParts(ms); return o.year + '-' + o.month + '-' + o.day;
  }
  function pacificStamp(day, end) {   // 'YYYY-MM-DD' -> ISO instant of 00:00:00 or 23:59:59 Pacific that day ('' for anything else)
    var m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(day || ''); if (!m) return '';
    var hh = end ? 23 : 0, mi = end ? 59 : 0, ss = end ? 59 : 0, base = Date.UTC(+m[1], +m[2] - 1, +m[3], hh, mi, ss);
    for (var off = 7; off <= 8; off++) { var t = base + off * 3600000, o = ptParts(t); if (o.year + '-' + o.month + '-' + o.day === day && +o.hour === hh && +o.minute === mi) return new Date(t).toISOString(); }
    return new Date(base + 8 * 3600000).toISOString();
  }
  var MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  function dayLabel(day) { var m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(day || ''); return m ? MONTHS[+m[2] - 1] + ' ' + (+m[3]) : ''; }
  // a deal whose words include "free" is never shown publicly (the retail page filters it); the dashboard says so instead of reading "Showing"
  var FREE_RE = /(^|[^\w-])free\b/i, FREE_MSG = "'free' offers can't be shown publicly. Remove the word to publish.";
  // the one shared rule (js/free-offer.js), resolved when it is USED, not when this file loads; if it is missing the old plain word check still applies (fail CLOSED: a free-word deal is dropped, never shown)
  function freeDeal(d) { var F = root.FMW_FREE; if (!F && typeof require === 'function') { try { F = require('./free-offer.js'); } catch (e) { F = null; } }
    return F && typeof F.dealIsFree === 'function' ? F.dealIsFree(d) : /(^|[^\w-])free\b/i.test(String((d && d.title) || '') + ' ' + String((d && d.detail) || '')); }
  function hasFree(d) { return freeDeal(d); }
  function placementFor(slot) { return PLACEMENTS.filter(function (p) { return p.slot === slot; })[0] || null; }
  // the pictures of one deal by slot: { 1: row, ..., unplaced: [rows with no valid slot, or a second one for a slot] }
  function bySlot(rows, dealId) {
    var out = { unplaced: [] };
    (Array.isArray(rows) ? rows : []).forEach(function (m) {
      if (!m || m.category !== 'deal' || m.item_id !== dealId || typeof m.id !== 'string') return;
      var s = Number(m.sort);
      if (placementFor(s) && !out[s]) out[s] = m; else out.unplaced.push(m);
    });
    return out;
  }
  function el(doc, tag, cls, text) { var e = doc.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; }
  function field(doc, label, act, type) { var l = el(doc, 'label', null, label), i = el(doc, 'input'); i.type = type || 'text'; i.setAttribute('data-act', act); l.appendChild(i); return { label: l, input: i }; }
  function mount(doc, host, ctx) {
    var win = ctx.win, rpc = ctx.rpc, why = ctx.why || function (r, f) { return f; }, KINDS = ctx.kinds || {}, state = { deals: [], media: [] };
    var base = win.FMW_CONFIG && win.FMW_CONFIG.authProject && win.FMW_CONFIG.authProject.url;
    function url(m) { return root.FMW_LISTING && root.FMW_LISTING.mediaUrl ? root.FMW_LISTING.mediaUrl(base, m.path) : ''; }
    var msg = el(doc, 'p', 'muted', ''); msg.setAttribute('role', 'status'); msg.setAttribute('data-act', 'deal-msg');
    function say(t) { msg.textContent = t || ''; }
    function ms(v) { var t = v ? Date.parse(v) : NaN; return isNaN(t) ? '' : t; }   // the server's stamp and the form's stamp are the same instant in different spellings
    function sameDeal(a, b) { return a.id !== b.id && String(a.title || '').trim().toLowerCase() === String(b.title || '').trim().toLowerCase() && a.kind === b.kind && ms(a.starts_at) === ms(b.starts_at) && ms(a.ends_at) === ms(b.ends_at); }
    function isDup(d) { return state.deals.some(function (x) { return sameDeal(d, x); }); }
    var title = field(doc, 'Deal', 'deal-title'), detail = field(doc, 'Details', 'deal-detail'), from = field(doc, 'Starts (optional)', 'deal-from', 'date'), to = field(doc, 'Ends (optional)', 'deal-to', 'date');
    var kindLab = el(doc, 'label', null, 'Type'), kind = el(doc, 'select'); kind.setAttribute('data-act', 'deal-kind'); Object.keys(KINDS).forEach(function (k) { var o = el(doc, 'option', null, KINDS[k]); o.value = k; kind.appendChild(o); }); kindLab.appendChild(kind);
    var save = el(doc, 'button', 'btn', 'Publish deal'); save.type = 'button'; save.setAttribute('data-act', 'deal-save');
    var cancel = el(doc, 'button', 'btn ghost', 'Cancel'); cancel.type = 'button'; cancel.hidden = true; cancel.setAttribute('data-act', 'deal-cancel'); var editing = null;   // editing = the deal being changed: Save updates it, never adds a second one
    function endEdit() { editing = null; save.textContent = 'Publish deal'; cancel.hidden = true; title.input.value = ''; detail.input.value = ''; from.input.value = ''; to.input.value = ''; }
    cancel.addEventListener('click', function () { endEdit(); say(''); });
    var form = el(doc, 'div', 'dl-form'); [title.label, detail.label, kindLab, from.label, to.label, save, cancel].forEach(function (n) { form.appendChild(n); });
    var list = el(doc, 'div', 'dl-list'); list.setAttribute('data-act', 'deal-list');
    host.appendChild(form); host.appendChild(msg); host.appendChild(list);
    save.addEventListener('click', function () {
      if (!title.input.value.trim()) { say('Enter the deal.'); return; }
      save.disabled = true;
      var free = hasFree({ title: title.input.value, detail: detail.input.value }), body = { title: title.input.value, detail: detail.input.value, kind: kind.value, starts_at: pacificStamp(from.input.value, false), ends_at: pacificStamp(to.input.value, true), published: !free };
      if (editing) { body.id = editing.id; body.inventory_id = editing.inventory_id; body.published = free ? false : editing.published !== false; }
      var was = editing, probe = { id: was ? was.id : '', title: body.title, kind: body.kind, starts_at: body.starts_at, ends_at: body.ends_at };
      if (!was && state.deals.some(function (x) { return sameDeal(probe, x); })) { save.disabled = false; say('You already have this deal. Use Edit on it, or change its dates.'); return; }
      rpc('deal_save', { p: body }).then(function (r) {
        save.disabled = false;
        if (r.ok) { endEdit(); say(free ? FREE_MSG : was ? 'Saved.' : 'Published. Add pictures to it below.'); load(); } else say(why(r, 'Could not publish the deal. Try again.'));
      });
    });
    function loadMedia() { return rpc('media_list', {}).then(function (r) { state.media = r.ok && Array.isArray(r.data) ? r.data : []; }); }
    function slotTile(d, p, rows) {
      var m = rows[p.slot], t = el(doc, 'figure', 'dl-slot'); t.setAttribute('data-slot', p.key); t.setAttribute('data-ratio', p.ratio);
      var fr = el(doc, 'div', 'dl-frame dl-r-' + p.key), s = m ? url(m) : '';
      if (s) { var im = el(doc, 'img'); im.src = s; im.alt = p.title + ' picture for ' + d.title; im.loading = 'lazy'; fr.appendChild(im); } else fr.appendChild(el(doc, 'span', 'muted', m ? 'Picture' : p.ratio));
      t.appendChild(fr);
      var cap = el(doc, 'figcaption'); cap.appendChild(el(doc, 'strong', null, p.title + ' ' + p.ratio)); if (SUGGEST[d.kind] === p.key && !m) cap.appendChild(el(doc, 'span', 'dl-hint', ' Suggested')); cap.appendChild(el(doc, 'span', 'muted', p.where)); t.appendChild(cap);
      var row = el(doc, 'div', 'dash-row');
      var lab = el(doc, 'label', 'btn ghost'), inp = el(doc, 'input'); inp.type = 'file'; inp.accept = 'image/jpeg,image/png,image/webp'; inp.setAttribute('data-act', 'dl-up-' + p.key); inp.setAttribute('aria-label', (m ? 'Replace the ' : 'Add a ') + p.title + ' picture for ' + d.title);
      lab.appendChild(el(doc, 'span', null, m ? 'Replace' : 'Add picture')); lab.appendChild(inp); row.appendChild(lab);
      inp.addEventListener('change', function () { var f = inp.files && inp.files[0]; inp.value = ''; if (f) place(d, p, f, m, t); });
      if (m) { var rm = el(doc, 'button', 'btn ghost', 'Remove'); rm.type = 'button'; rm.setAttribute('data-act', 'dl-rm-' + p.key); rm.setAttribute('aria-label', 'Remove the ' + p.title + ' picture of ' + d.title);
        rm.addEventListener('click', function () { ctx.remove(m.id).then(function (x) { say(x.ok ? 'Removed.' : 'Could not remove it. Try again.'); load(); }); }); row.appendChild(rm); }
      t.appendChild(row); return t;
    }
    // crop at the slot's ratio -> upload into the deal -> find the new picture -> pin it to the slot -> delete the one that held the slot
    function place(d, p, file, old, tile) {
      var C = root.FMW_BIZ_CROP, cropHost = el(doc, 'div'); cropHost.setAttribute('data-act', 'crop-host'); ((tile.parentNode && tile.parentNode.parentNode) || tile).appendChild(cropHost);   // under the deal card, full width, not inside the narrow slot
      var open = C ? C.open(doc, win, cropHost, file, { ratio: p.ratio, title: p.title + ' ' + p.ratio + ': choose the part that shows', useLabel: 'Use this picture' }) : Promise.resolve({ file: file });
      open.then(function (r) {
        if (cropHost.parentNode) cropHost.parentNode.removeChild(cropHost);
        if (!r) { say(''); return; } if (r.error) { say(ctx.upMsg(r.error)); return; }
        var had = state.media.filter(function (m) { return m.category === 'deal' && m.item_id === d.id; }).map(function (m) { return m.id; });
        say('Uploading…');
        return ctx.upload(r.file, 'deal', d.id).then(function (u) {
          if (!u.ok) { say(u.error === 'small' ? 'That picture is too small for the ' + p.title + ' frame. Use one at least ' + MIN_EDGE + ' px on the short side.' : u.error === 'item' ? 'That deal was not found. Reload and try again.' : ctx.upMsg(u.error)); return; }
          return rpc('media_list', {}).then(function (ml) {
            var rows = ml.ok && Array.isArray(ml.data) ? ml.data : [], fresh = rows.filter(function (m) { return m.category === 'deal' && m.item_id === d.id && had.indexOf(m.id) < 0; })[0];
            if (!fresh) { say('Uploaded, but it could not be placed. Open the deal again.'); return; }
            return rpc('media_set_slot', { p_id: fresh.id, p_slot: p.slot }).then(function (s) {
              if (!s.ok) { say(why(s, 'Uploaded, but it could not be placed. Try again.')); return ctx.remove(fresh.id); }
              var prev = s.data && typeof s.data.previous === 'string' ? s.data.previous : null;
              return (prev ? ctx.remove(prev) : Promise.resolve({ ok: true })).then(function (x) { say(x.ok ? (old ? 'Replaced.' : 'Picture added.') : 'The new picture is in place, but the old one could not be removed.'); });
            });
          });
        });
      }).then(function () { return load(); });
    }
    function card(d) {
      var rows = bySlot(state.media, d.id), c = el(doc, 'article', 'dash-item dl-card'); c.setAttribute('data-id', d.id);
      var when = (d.starts_at || d.ends_at) ? ' · ' + dayLabel(pacificDay(d.starts_at)) + ' to ' + dayLabel(pacificDay(d.ends_at)) : '', free = hasFree(d), shown = !!d.published && !free, dup = isDup(d);   // the label is the STORED flag; a published deal holding the word "free" says why it reads Hidden
      var head = el(doc, 'p', 'dash-row', d.title + ' · ' + (KINDS[d.kind] || d.kind) + when + ' · ' + (shown ? 'Showing' : d.published && free ? 'Hidden (contains "free")' : 'Hidden') + (dup ? ' · Duplicate: remove one' : '') + (d.featured ? ' · Featured' : ''));
      var tog = el(doc, 'button', 'btn ghost', d.published ? 'Hide' : 'Show'); tog.type = 'button'; tog.setAttribute('aria-label', (d.published ? 'Hide deal: ' : 'Show deal: ') + d.title);
      tog.addEventListener('click', function () {
        if (!d.published && free) { say(FREE_MSG); return; }
        var want = !d.published; tog.disabled = true;   // one click at a time; the answer is checked against what the server now stores
        rpc('deal_save', { p: { id: d.id, title: d.title, detail: d.detail, kind: d.kind, starts_at: d.starts_at, ends_at: d.ends_at, inventory_id: d.inventory_id, published: want } }).then(function (rr) {
          if (!rr.ok) { tog.disabled = false; say(why(rr, 'Could not save. Try again.')); return; }
          return load().then(function () {
            var now = state.deals.filter(function (x) { return x.id === d.id; })[0];
            say(!now ? 'Could not confirm the change. Reload and check.' : !!now.published === want ? (want ? 'Showing.' : 'Hidden.') : 'Could not ' + (want ? 'show' : 'hide') + ' this deal: it is still ' + (now.published ? 'showing' : 'hidden') + '.');
          });
        });
      });
      var del = el(doc, 'button', 'btn ghost', 'Remove'); del.type = 'button'; del.setAttribute('aria-label', 'Remove ' + d.title); del.setAttribute('data-act', 'deal-delete');
      del.addEventListener('click', function () {   // its pictures go first, so none is left behind in the quota
        var mine = state.media.filter(function (m) { return m.category === 'deal' && m.item_id === d.id; }), chain = Promise.resolve();
        mine.forEach(function (m) { chain = chain.then(function () { return ctx.remove(m.id); }); });
        chain.then(function () { return rpc('deal_delete', { p_id: d.id }); }).then(function (rr) { if (rr.ok) { say('Removed.'); load(); } else say(why(rr, 'Could not remove it. Try again.')); });
      });
      var ed = el(doc, 'button', 'btn ghost', 'Edit'); ed.type = 'button'; ed.setAttribute('data-act', 'deal-edit'); ed.setAttribute('aria-label', 'Edit ' + d.title);
      ed.addEventListener('click', function () { editing = d; title.input.value = d.title || ''; detail.input.value = d.detail || ''; kind.value = d.kind; from.input.value = pacificDay(d.starts_at); to.input.value = pacificDay(d.ends_at); save.textContent = 'Save changes'; cancel.hidden = false; say('Editing this deal. Save changes updates it.'); title.input.focus && title.input.focus(); });
      head.appendChild(tog); head.appendChild(ed);
      if (free) c.setAttribute('data-hidden', 'free');
      // "Feature this deal" (W24): drawn only once the server sends the featured key on its deal rows (an older server never does): one featured deal per business, listed first on the public listing, unpinned when it ends
      if (Object.prototype.hasOwnProperty.call(d, 'featured')) {
        var ft = el(doc, 'button', 'btn ghost', d.featured ? 'Featured: remove' : 'Feature this deal'); ft.type = 'button'; ft.setAttribute('data-act', 'deal-feature'); ft.setAttribute('aria-pressed', d.featured ? 'true' : 'false');
        ft.setAttribute('aria-label', (d.featured ? 'Stop featuring deal: ' : 'Feature deal: ') + d.title);
        var ended = !!d.ends_at && Date.parse(d.ends_at) < Date.now();
        if (!d.published && !d.featured) { ft.disabled = true; ft.title = 'Show the deal first'; } else if (ended && !d.featured) { ft.disabled = true; ft.title = 'This deal has ended'; }
        ft.addEventListener('click', function () { rpc('deal_feature', { p_id: d.id, p_on: !d.featured }).then(function (rr) { if (rr.ok) { say(d.featured ? 'No longer featured.' : 'Featured: it is listed first.'); load(); } else say(why(rr, 'Could not update it. Try again.')); }); });
        head.appendChild(ft);
      }
      head.appendChild(del); c.appendChild(head);
      if (d.detail) c.appendChild(el(doc, 'p', 'muted', d.detail));
      c.appendChild(el(doc, 'h4', null, 'Pictures'));
      c.appendChild(el(doc, 'p', 'muted', 'Pick where a picture shows. You see the exact frame before it is uploaded.'));
      var slots = el(doc, 'div', 'dl-slots'); PLACEMENTS.forEach(function (p) { slots.appendChild(slotTile(d, p, rows)); }); c.appendChild(slots);
      if (rows.unplaced.length) {
        var un = el(doc, 'div', 'dl-unplaced'); un.appendChild(el(doc, 'p', 'muted', rows.unplaced.length + ' picture' + (rows.unplaced.length === 1 ? '' : 's') + ' not in a slot (an interrupted upload). Remove ' + (rows.unplaced.length === 1 ? 'it' : 'them') + ' to free the space.'));
        rows.unplaced.forEach(function (m) { var b = el(doc, 'button', 'btn ghost', 'Remove unplaced picture'); b.type = 'button'; b.setAttribute('data-act', 'dl-rm-unplaced'); b.addEventListener('click', function () { ctx.remove(m.id).then(function () { load(); }); }); un.appendChild(b); });
        c.appendChild(un);
      }
      return c;
    }
    function load() {
      return Promise.all([rpc('deal_list', {}), loadMedia()]).then(function (res) {
        var r = res[0]; list.textContent = '';
        if (!r.ok) { list.appendChild(el(doc, 'p', 'muted', 'Could not load your deals. Try again.')); return; }
        state.deals = Array.isArray(r.data) ? r.data : [];
        if (!state.deals.length) { list.appendChild(el(doc, 'p', 'muted', 'No deals yet. Add one above and it shows on your public listing while it runs.')); return; }
        state.deals.forEach(function (d) { list.appendChild(card(d)); });
      });
    }
    load();
    return { reload: load };
  }
  var api = { pacificDay: pacificDay, pacificStamp: pacificStamp, dayLabel: dayLabel, hasFree: hasFree, FREE_MSG: FREE_MSG, PLACEMENTS: PLACEMENTS, SUGGEST: SUGGEST, MIN_EDGE: MIN_EDGE, placementFor: placementFor, bySlot: bySlot, mount: mount };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.FMW_BIZ_DEALS = api;
})(typeof window !== 'undefined' ? window : globalThis);
