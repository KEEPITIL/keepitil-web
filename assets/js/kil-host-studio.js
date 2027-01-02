/* KEEPITIL host studio (PR A): "Hosting as" switch, visibility choice, preview, and the public link after publish, on /create-event.
   OFF in production. On for QA: on localhost, or after opening a page with ?hostStudio=1 on that device (?hostStudio=0 turns it off). window.KIL_FLAGS.hostStudio true/false overrides.
   The event OWNER (events.owner_handle) is never changed here: checkout, payouts, dashboard and door keep working as today. The chosen profile is stored beside it
   (events.host_slug, draft SQL 20270102100000_event_host_profile) and the server checks the caller owns it. Before that SQL, the switch simply does not appear.
   Text from the form or the server is set with textContent only. */
(function (root) {
  'use strict';
  var KEY = 'kil-qa-host-studio';
  function store() { try { return root.localStorage; } catch (e) { return null; } }
  function enabled() {
    var f = root.KIL_FLAGS && root.KIL_FLAGS.hostStudio, s = store(), q = null;
    if (f === true || f === false) return f;
    try { q = new URLSearchParams(root.location.search).get('hostStudio'); } catch (e) {}
    try { if (q === '1') s.setItem(KEY, '1'); else if (q === '0') s.removeItem(KEY); } catch (e) {}
    if (q === '0') return false;
    if (/^(localhost|127\.0\.0\.1)$/.test(root.location.hostname)) return true;
    try { return s.getItem(KEY) === '1'; } catch (e) { return false; }
  }
  function $(id) { return root.document.getElementById(id); }
  function el(tag, cls, text) { var n = root.document.createElement(tag); if (cls) n.className = cls; if (text != null) n.textContent = text; return n; }
  function val(id) { var n = $(id); return n ? String(n.value || '').trim() : ''; }
  function eventUrl(slug) { return root.location.origin + '/event?e=' + encodeURIComponent(slug); }

  var hosts = null, uid = '';
  function chosen() { var s = $('hostSel'); return s ? s.value : ''; }
  function hostLabel() { var s = $('hostSel') || $('orgSel'); return s && s.selectedIndex >= 0 ? s.options[s.selectedIndex].textContent : ''; }

  /* ── Hosting as ── */
  /* gen: only the newest load may draw, and an account change or sign-out empties the switch at once, so one account's profiles are never offered to (or sent for) another */
  var gen = 0, watching = false;
  function drop() { var s = $('hostSel'), o = $('orgSel'); if (s) { s.remove(); if (o) o.style.display = ''; } hosts = null; uid = ''; }
  function idOf(s) { return s && s.user ? s.user.id : ''; }
  function session(sb) { return sb.auth.getSession().then(function (r) { return r && r.data && r.data.session; }); }
  function loadHosts(sb, editSlug) {
    var mine = ++gen;
    return session(sb).then(function (s) {
      if (mine !== gen) return false;
      var id = idOf(s); if (!id) { drop(); return false; }
      if (uid && uid !== id) drop();
      return sb.rpc('kil_my_hosts', { p_event_slug: editSlug || null }).then(function (res) {
        if (mine !== gen) return false;
        var d = res && !res.error && res.data; if (!d || !Array.isArray(d.hosts)) return false;
        var list = d.hosts.filter(function (h) { return h && typeof h.slug === 'string' && h.slug.trim(); });
        var org = $('orgSel'); if (!list.length || !org) return false;
        drop(); hosts = list; uid = id;
        var sel = el('select'); sel.id = 'hostSel'; sel.setAttribute('aria-labelledby', 'orgLab');
        var me = el('option', '', org.options.length ? org.options[org.selectedIndex].textContent : 'Your account'); me.value = ''; sel.appendChild(me);
        hosts.forEach(function (h) { var o = el('option', '', h.name || ('@' + h.slug)); o.value = h.slug; sel.appendChild(o); });
        var last = ''; try { last = store().getItem('kil-host:' + id) || ''; } catch (e) {}
        var want = editSlug ? (d.current || '') : last;   /* editing keeps what the event has; a new event starts with the last choice made by THIS account */
        sel.value = hosts.some(function (h) { return h.slug === want; }) ? want : '';
        sel.addEventListener('change', function () { try { store().setItem('kil-host:' + id, sel.value); } catch (e) {} });
        org.style.display = 'none'; org.parentNode.appendChild(sel);
        return true;
      });
    }).catch(function () { return false; });
  }
  function watch(sb, editSlug) {
    if (watching || !sb.auth.onAuthStateChange) return; watching = true;
    var who;
    sb.auth.onAuthStateChange(function (ev, s) {
      var id = idOf(s), first = who === undefined; if (id === who) return; who = id;
      if (first && (ev === 'INITIAL_SESSION' || (id && id === uid))) return;
      gen++; drop();
      if (id) root.setTimeout(function () { loadHosts(sb, editSlug); }, 0);
    });
  }
  /* only the server's echo of exactly this event and host counts, and an ok, when there is one, must be true */
  function saved(r, slug, host) {
    var d = r && !r.error && r.data; if (!d || d.error || ('ok' in d && d.ok !== true)) return false;
    return d.slug === slug && d.host === host;
  }
  /* who was saving, and as which host, when the form was sent: the switch may be emptied or replaced before the event is stored */
  var atSubmit;   /* undefined: no submit seen; null: sent before the switch existed, so there is no host to save */
  function choice() { var s = $('hostSel'); return s ? { owner: uid, host: s.value || null, label: hostLabel() } : null; }
  /* After the event is stored. Resolves '' or the sentence to show: a failure never loses the event, and is never silent. */
  function afterSave(sb, slugs, same) {
    var was = atSubmit === undefined ? choice() : atSubmit; atSubmit = undefined; if (!was) return Promise.resolve('');
    var moved = 'Host not saved: you switched accounts. Check the host and save again.';
    var fail = 'Your event is saved, but it could not be listed under ' + was.label + '. Open it again and press Save.';
    return (slugs || []).reduce(function (p, slug) {
      return p.then(function (msg) {
        return Promise.resolve(same ? same() : true).then(function (ok) { return ok ? session(sb) : null; }).then(function (s) {
          if (idOf(s) !== was.owner) return moved;
          return Promise.resolve(same ? same() : true).then(function (ok) {   /* the page's own account check is last, right before the write */
            if (!ok) return moved;
            return sb.rpc('kil_set_event_host', { p_slug: slug, p_host: was.host }).then(function (r) { return saved(r, slug, was.host) ? msg : fail; });
          });
        }).catch(function () { return fail; });
      });
    }, Promise.resolve(''));
  }

  /* ── Who can see it ── (drives the existing "Show on Explore" box, which is what is saved) */
  function mountVisibility() {
    var box = $('show_on_explore'); if (!box || $('visPick')) return;
    var row = box.closest('label'), wrap = el('fieldset', 'vis'); wrap.id = 'visPick';
    wrap.appendChild(el('legend', '', 'Who can see this event?'));
    [['public', 'Public', 'Listed on KEEPITIL: search, the calendar and your host profile.'],
     ['private', 'Private', 'Only people who have the link. Not listed anywhere. Add a password below to lock the page.']].forEach(function (o) {
      var l = el('label', 'tgl'), i = el('input'); i.type = 'radio'; i.name = 'vis'; i.value = o[0];
      i.addEventListener('change', function () { box.checked = o[0] === 'public'; });
      l.appendChild(i); l.appendChild(el('span', '', o[1])); l.appendChild(el('span', 'sub', o[2])); wrap.appendChild(l);
    });
    row.parentNode.insertBefore(wrap, row); row.style.display = 'none';
    syncVisibility();
  }
  function syncVisibility() { var box = $('show_on_explore'), w = $('visPick'); if (box && w) w.querySelector('input[value="' + (box.checked ? 'public' : 'private') + '"]').checked = true; }

  /* ── Preview ── what the form holds now; nothing is saved or sent */
  function when(v) { if (!v) return 'Date not set'; var d = new Date(v); return isNaN(d) ? v : d.toLocaleString('en-US', { weekday: 'short', month: 'short', day: 'numeric', year: 'numeric', hour: 'numeric', minute: '2-digit' }); }
  function rows(sel) { return [].slice.call(root.document.querySelectorAll(sel)); }
  function previewData() {
    var rsvp = root.document.body.classList.contains('rsvp'), tz = $('tz'), cover = val('cover_url');
    return {
      title: val('title') || 'Untitled event', tagline: val('tagline'), cover: /^https:\/\//i.test(cover) ? cover : '',
      when: when(val('starts_at')) + (val('ends_at') ? ' to ' + when(val('ends_at')) : '') + (tz && tz.value ? ' (' + tz.value + ')' : ''),
      where: [val('venue'), val('city')].filter(Boolean).join(' · ') || 'Location not set',
      host: hostLabel(), about: val('description'),
      visibility: $('show_on_explore') && $('show_on_explore').checked ? 'Public' : 'Private (link only)',
      lineup: rows('#features .feat .f-name').map(function (i) { return i.value.trim(); }).filter(Boolean),
      tickets: rows('#tiers .tier').map(function (t) {
        var n = (t.querySelector('.t-name').value || 'General Admission').trim(), p = rsvp ? 0 : (parseInt(t.querySelector('.t-price').value || '0', 10) || 0), q = t.querySelector('.t-qty').value;
        return n + ' · ' + (p ? '$' + p + ' plus service fee' : 'Free') + (q ? ' · ' + q + ' available' : '');
      })
    };
  }
  function closePreview() { var o = $('hsPreview'); if (!o) return; o.remove(); root.document.removeEventListener('keydown', onKey); var b = $('previewBtn'); if (b) b.focus(); }
  function onKey(e) { if (e.key === 'Escape') closePreview(); }
  function openPreview() {
    if ($('hsPreview')) return;
    var d = previewData(), ov = el('div', 'hs-ov'), card = el('div', 'hs-card'); ov.id = 'hsPreview';
    ov.setAttribute('role', 'dialog'); ov.setAttribute('aria-modal', 'true'); ov.setAttribute('aria-label', 'Event preview');
    var x = el('button', 'hs-x', 'Close preview'); x.type = 'button'; x.addEventListener('click', closePreview); card.appendChild(x);
    if (d.cover) { var img = el('img'); img.src = d.cover; img.alt = ''; card.appendChild(img); }
    card.appendChild(el('h2', '', d.title)); if (d.tagline) card.appendChild(el('p', '', d.tagline));
    [d.when, d.where, d.host ? 'Hosted by ' + d.host : '', 'Visibility: ' + d.visibility].filter(Boolean).forEach(function (t) { card.appendChild(el('p', 'hs-meta', t)); });
    [['Tickets', d.tickets], ['Lineup', d.lineup]].forEach(function (s) {
      if (!s[1].length) return; card.appendChild(el('h3', '', s[0])); var ul = el('ul'); s[1].forEach(function (t) { ul.appendChild(el('li', '', t)); }); card.appendChild(ul);
    });
    if (d.about) { card.appendChild(el('h3', '', 'About')); card.appendChild(el('p', 'hs-about', d.about)); }
    card.appendChild(el('p', 'hs-meta', 'This is a preview. Nothing has been saved or published.'));
    ov.appendChild(card); ov.addEventListener('click', function (e) { if (e.target === ov) closePreview(); });
    root.document.body.appendChild(ov); root.document.addEventListener('keydown', onKey); x.focus();
  }
  var CSS = '.vis{border:0;padding:0;margin:0 0 12px}.vis legend{font-weight:800;margin-bottom:6px}#visPick label{display:flex;flex-wrap:wrap;align-items:center;min-height:44px;text-transform:none;letter-spacing:0}#visPick .sub{flex-basis:100%;margin-left:30px;text-transform:none;letter-spacing:0}.hs-card ul{padding-left:20px}.hs-x,#previewBtn{width:100%;min-height:44px;background:transparent;border:1px solid rgba(255,255,255,.35);border-radius:12px;color:#fff;font:inherit;font-weight:700;cursor:pointer}#hostSel{max-width:100%;min-height:44px}'
    + '.hs-ov{position:fixed;inset:0;z-index:10050;background:rgba(0,0,0,.8);overflow:auto;padding:16px}.hs-card{max-width:560px;margin:0 auto;background:#121726;color:#fff;border-radius:16px;padding:16px;overflow-wrap:anywhere}'
    + '.hs-card img{display:block;width:100%;border-radius:12px}.hs-card li,.hs-card p{line-height:1.5}.hs-meta{opacity:.75;margin:4px 0}.hs-about{white-space:pre-wrap}.hs-link a,.hs-link button{min-height:44px}.hs-x{margin-bottom:10px}#previewBtn{margin-bottom:10px}'
    + '.hs-link{margin:0 0 16px;overflow-wrap:anywhere}.hs-link a{display:inline-flex;align-items:center;color:#7fdcff}.hs-link button{display:block;margin:8px auto 0;padding:0 22px;background:transparent;border:1px solid rgba(255,255,255,.35);border-radius:999px;color:#fff;font:inherit;font-weight:700;cursor:pointer}';

  /* ── the public link, only for an event the public can open ── */
  function done(slug, status, warning) {
    if (!on) return;
    var host = $('done'); if (!host || $('hsDone')) return;
    var box = el('div', 'hs-link'); box.id = 'hsDone';
    if (warning) { var w = el('p', 'msg err', warning); w.setAttribute('role', 'alert'); box.appendChild(w); }
    if (String(status || '').toLowerCase() === 'published' && slug) {
      var url = eventUrl(slug), a = el('a', '', url); a.href = url; box.appendChild(a);
      var b = el('button', 'btn ghost', 'Copy link'); b.type = 'button';
      b.addEventListener('click', function () { var c = root.navigator.clipboard; if (!c) return; c.writeText(url).then(function () { b.textContent = 'Link copied'; }, function () {}); });
      box.appendChild(b);
    }
    var p = $('doneP'); p.parentNode.insertBefore(box, p.nextSibling);
  }

  var on = false;
  function mount(sb, editSlug) {
    on = enabled(); if (!on) return Promise.resolve(false);
    var st = el('style', '', CSS); root.document.head.appendChild(st);
    mountVisibility();
    var form = $('form'); if (form) form.addEventListener('submit', function () { atSubmit = choice(); });
    var sub = $('submitBtn');
    if (sub && !$('previewBtn')) { var p = el('button', '', 'Preview'); p.type = 'button'; p.id = 'previewBtn'; p.addEventListener('click', openPreview); sub.parentNode.insertBefore(p, sub); }
    if (!sb) return Promise.resolve(false);
    watch(sb, editSlug);
    return loadHosts(sb, editSlug);
  }
  var api = { enabled: enabled, mount: mount, afterSave: function (sb, slugs, same) { return on ? afterSave(sb, slugs, same) : Promise.resolve(''); }, done: done, syncVisibility: syncVisibility, previewData: previewData, eventUrl: eventUrl, chosen: chosen };
  if (typeof module === 'object' && module.exports) module.exports = function (win) { root = win; on = false; hosts = null; uid = ''; gen = 0; watching = false; atSubmit = undefined; return api; };
  else root.KilHostStudio = api;
})(typeof window !== 'undefined' ? window : globalThis);
