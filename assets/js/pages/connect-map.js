/* KEEPITIL Connect "Maps" (Joe 12-30: "Add a filter section called maps on connect").
   One map of the current results: venues, artists with a home base and upcoming events. Each pin is a round photo bubble (initials when there is no picture);
   pins that sit close together merge into one bubble with a count, and tapping it zooms in. Badges are real data only: Tonight / This week (event start), Tickets (the row has a ticket link).
   POSITIONS come from the listing's saved city or location text (KilConnectMapCore, a bundled city table): no geocoding service is called.
   THE VISITOR'S LOCATION is never saved or shared with KEEPITIL. The optional "Near me" button (phones only) asks the browser for a position once, centres the map on it and draws a dot on this screen; KEEPITIL does not store, send or log it.
   Map images load from OpenStreetMap, whose tile server sees the visitor's IP address and which tiles are requested (so roughly where the map is centred, about 20 km across at the Near me zoom). That is the same as any page that embeds an OpenStreetMap map.
   Leaflet (BSD-2, vendored) is loaded the first time Maps is opened, so the Connect page itself does not get heavier. Tiles are the free OpenStreetMap tiles. */
(function () {
  'use strict';
  var Core = window.KilConnectMapCore;
  var U = 'https://ovmqtzjfpzrbzrlkxwgw.supabase.co';
  var LEAFLET_JS = '/assets/js/vendor/leaflet.js?v=1.9.4', LEAFLET_CSS = '/assets/css/leaflet.css?v=1.9.4';
  var RADIUS = 54, MAX_ZOOM = 16;
  var map = null, layer = null, here = null, loading = null, ready = false;
  var lastKey = null, entries = [], events = null, eventsState = 'idle', pins = [], missing = 0, fitted = false, curCard = null;
  var el = {};

  function fold(s) { return String(s == null ? '' : s).toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]+/g, ' ').trim(); }
  function safeUrl(u) { return (window.KilSafeHtml && window.KilSafeHtml.kilSafeUrl && window.KilSafeHtml.kilSafeUrl(u)) || ''; }
  function mk(tag, cls, text) { var n = document.createElement(tag); if (cls) n.className = cls; if (text != null) n.textContent = text; return n; }

  function loadLeaflet() {
    if (window.L && window.L.map) return Promise.resolve();
    if (loading) return loading;
    loading = new Promise(function (resolve, reject) {
      var l = document.createElement('link'); l.rel = 'stylesheet'; l.href = LEAFLET_CSS; document.head.appendChild(l);
      var s = document.createElement('script'); s.src = LEAFLET_JS; s.onload = function () { resolve(); };
      s.onerror = function () { loading = null; reject(new Error('leaflet')); };
      document.head.appendChild(s);
    });
    return loading;
  }

  /* Upcoming published events, the same filter Discover uses. A failure leaves the map with listings only. */
  function loadEvents() {
    if (eventsState !== 'idle') return Promise.resolve();
    eventsState = 'loading';
    var K = window.__KIL_ANON || '';
    var url = U + '/rest/v1/events?select=id,slug,title,venue,city,state,starts_at,ends_at,tz,cover_url,source_url&or=(show_on_explore.is.null,show_on_explore.eq.true)&status=eq.published&password_protected=eq.false'
      + '&starts_at=gte.' + encodeURIComponent(new Date(Date.now() - 6 * 3600 * 1000).toISOString()) + '&order=starts_at.asc&limit=400';
    return fetch(url, { headers: { apikey: K, Authorization: 'Bearer ' + K } })
      .then(function (r) { if (r.ok === false) throw new Error('http ' + r.status); return r.json(); })
      .then(function (rows) { if (!Array.isArray(rows)) throw new Error('shape'); events = rows; eventsState = 'ok'; })
      .catch(function () { events = []; eventsState = 'failed'; });
  }

  var RANK = { 'Tonight': 0, 'This week': 1, 'Tickets': 2 };
  function bestFirst(b) { return b.slice().sort(function (x, y) { return RANK[x] - RANK[y]; }); }

  function build() {
    var now = new Date(), out = [], byVenue = {};
    (events || []).forEach(function (e) {
      var slug = String(e.slug || '').toLowerCase().replace(/[^a-z0-9-]/g, '');
      var b = Core.eventBadges(e, now);
      if (e.venue) { var vk = fold(e.venue), cur = byVenue[vk] || []; b.filter(function (x) { return x !== 'Tickets'; }).forEach(function (x) { if (cur.indexOf(x) < 0) cur.push(x); }); byVenue[vk] = cur; }
      if (!slug) return;
      var when = ''; try { when = new Date(e.starts_at).toLocaleString([], { weekday: 'short', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit', timeZone: e.tz || undefined }); } catch (x) { when = ''; }
      out.push({ id: 'e:' + slug, name: e.title || 'Event', kind: 'event', city: e.city || '', state: e.state || '', location: e.city || '', img: /event-placeholder/.test(e.cover_url || '') ? '' : (e.cover_url || ''), href: '/event?e=' + slug, badges: bestFirst(b), sub: [e.venue, when].filter(Boolean).join(' \u00b7 ') });
    });
    entries.forEach(function (x) {
      var b = x.kind === 'venue' ? bestFirst(byVenue[fold(x.name)] || []) : [];
      out.push({ id: x.kind[0] + ':' + (x.href || x.name), name: x.name, kind: x.kind, city: x.city || '', state: '', location: x.city || '', img: x.img || '', href: x.href || '', badges: b, sub: x.city || '' });
    });
    var placed = Core.place(out);
    pins = placed.pins; missing = placed.missing;
  }

  function bubble(p) {
    var wrap = mk('div', 'mp ' + p.kind), ring = mk('div', 'mp-ph');
    ring.appendChild(mk('span', 'mp-in', Core.initials(p.name)));
    var u = safeUrl(p.img);
    if (u) { var im = new Image(); im.alt = ''; im.referrerPolicy = 'no-referrer'; im.loading = 'lazy'; im.onerror = function () { if (im.parentNode) im.parentNode.removeChild(im); }; im.src = u; ring.appendChild(im); }
    wrap.appendChild(ring);
    if (p.badges && p.badges.length) wrap.appendChild(mk('span', 'mp-bd b-' + p.badges[0].replace(/\s+/g, '').toLowerCase(), p.badges[0]));
    return wrap;
  }
  function clusterEl(n) { var w = mk('div', 'mp cl'); w.appendChild(mk('div', 'mp-ct', String(n))); return w; }

  function draw() {
    if (!map || !layer) return;
    layer.clearLayers();
    var pts = pins.map(function (p) { var s = map.latLngToContainerPoint(p.pos); return { x: s.x, y: s.y, pin: p }; });
    var groups = Core.cluster(pts, RADIUS);
    groups.forEach(function (g) {
      var members = g.items.map(function (i) { return i.pin; });
      var one = members.length === 1, p = members[0];
      var latlng = one ? p.pos : [members.reduce(function (a, m) { return a + m.pos[0]; }, 0) / members.length, members.reduce(function (a, m) { return a + m.pos[1]; }, 0) / members.length];
      var icon = window.L.divIcon({ className: 'kmp-icon', html: one ? bubble(p) : clusterEl(members.length), iconSize: one ? [52, 62] : [48, 48], iconAnchor: one ? [26, 26] : [24, 24] });
      var m = window.L.marker(latlng, { icon: icon, keyboard: true, title: one ? p.name : members.length + ' listings, tap to zoom in', riseOnHover: true });
      m.on('click', function () { one ? showCard([p]) : zoomInto(members); });
      layer.addLayer(m);
    });
  }

  function zoomInto(members) {
    var b = window.L.latLngBounds(members.map(function (m) { return m.pos; }));
    var tight = b.getNorthEast().distanceTo(b.getSouthWest()) < 60;   /* same spot: zooming cannot separate them, so list them */
    if (tight || map.getZoom() >= MAX_ZOOM - 1) { showCard(members); return; }
    map.fitBounds(b, { padding: [70, 70], maxZoom: MAX_ZOOM - 1, animate: true });
  }

  function hideCard() { if (el.card) { el.card.hidden = true; el.card.textContent = ''; } curCard = null; }
  function showCard(list) {
    var c = el.card; if (!c) return; c.textContent = ''; c.hidden = false; curCard = list;
    var x = mk('button', 'mc-x', '\u00d7'); x.type = 'button'; x.setAttribute('aria-label', 'Close'); x.onclick = hideCard; c.appendChild(x);
    list.slice(0, 8).forEach(function (p) {
      var row = mk('div', 'mc-row'), th = mk('div', 'mc-th ' + p.kind); th.appendChild(mk('span', 'mp-in', Core.initials(p.name)));
      var u = safeUrl(p.img); if (u) { var im = new Image(); im.alt = ''; im.referrerPolicy = 'no-referrer'; im.onerror = function () { if (im.parentNode) im.parentNode.removeChild(im); }; im.src = u; th.appendChild(im); }
      var tx = mk('div', 'mc-tx'); tx.appendChild(mk('div', 'mc-nm', p.name));
      tx.appendChild(mk('div', 'mc-sub', ({ artist: 'Artist', venue: 'Venue', event: 'Event' }[p.kind] || '') + (p.sub ? ' \u00b7 ' + p.sub : '')));
      if (p.badges && p.badges.length) { var bs = mk('div', 'mc-bds'); p.badges.forEach(function (b) { bs.appendChild(mk('span', 'mp-bd b-' + b.replace(/\s+/g, '').toLowerCase(), b)); }); tx.appendChild(bs); }
      row.appendChild(th); row.appendChild(tx);
      var href = p.href && (Core.internalPath(p.href) || (p.href.charAt(0) === '/' ? '' : safeUrl(p.href)));
      if (href) { var a = mk('a', 'mc-go', p.kind === 'event' ? 'View event' : 'View profile'); a.href = href; row.appendChild(a); }
      c.appendChild(row);
    });
    if (list.length > 8) c.appendChild(mk('div', 'mc-more', '+' + (list.length - 8) + ' more here. Zoom in to see them.'));
  }

  function status() {
    if (!el.note) return;
    var t = pins.length + (pins.length === 1 ? ' listing' : ' listings') + ' on the map';
    if (missing) t += ' \u00b7 ' + missing + ' without a location yet';
    if (eventsState === 'failed') t += ' \u00b7 events unavailable right now';
    el.note.textContent = t;
  }

  function fit() {
    if (!map) return;
    if (pins.length) { map.fitBounds(window.L.latLngBounds(pins.map(function (p) { return p.pos; })), { padding: [40, 40], maxZoom: 11, animate: false }); fitted = true; }
    else if (!fitted) map.setView([37.5, -96], 4);
  }

  function refresh(refit) { build(); status(); if (map) { if (refit) fit(); draw(); } }

  function nearMe() {
    if (!navigator.geolocation) return;
    el.near.disabled = true; el.near.textContent = 'Finding you\u2026';
    navigator.geolocation.getCurrentPosition(function (pos) {
      el.near.disabled = false; el.near.textContent = 'Near me';
      var ll = [pos.coords.latitude, pos.coords.longitude];
      if (here) map.removeLayer(here);
      here = window.L.circleMarker(ll, { radius: 8, color: '#fff', weight: 3, fillColor: '#2f7cff', fillOpacity: 1, interactive: false }).addTo(map);
      map.setView(ll, 11);   /* the position stays in this closure: KEEPITIL does not save or share it (the map tiles for the new view load from OpenStreetMap) */
    }, function () { el.near.disabled = false; el.near.textContent = 'Near me'; if (el.note) el.note.textContent = 'Location is off for this page, so the map stays where it was.'; }, { enableHighAccuracy: false, timeout: 8000, maximumAge: 300000 });
  }

  function init() {
    el.sec = document.getElementById('mapSec'); el.canvas = document.getElementById('mapCanvas'); el.card = document.getElementById('mapCard'); el.note = document.getElementById('mapNote'); el.near = document.getElementById('mapNear');
    if (el.near) {
      var phone = (window.matchMedia && matchMedia('(pointer:coarse)').matches) || document.documentElement.classList.contains('kil-native');
      if (phone && navigator.geolocation) { el.near.hidden = false; el.near.onclick = nearMe; el.near.title = 'Your location stays on this phone: it is never saved or shared with KEEPITIL. Map images load from OpenStreetMap.'; }
    }
    map = window.L.map(el.canvas, { zoomControl: true, attributionControl: true, worldCopyJump: false, minZoom: 3, maxZoom: MAX_ZOOM }).setView([37.5, -96], 4);
    window.L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', { maxZoom: 19, attribution: '&copy; <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener noreferrer">OpenStreetMap</a>' }).addTo(map);
    layer = window.L.layerGroup().addTo(map);
    map.on('zoomend moveend', draw);
    map.on('click', hideCard);
    ready = true;
  }

  /* getEntries() -> [{name, kind, city, img, href}] for the current search; called on open and on every roster re-render while Maps is on. */
  window.KilConnectMap = {
    open: function (getEntries, key) {
      lastKey = key; var s = document.getElementById('mapSec'); if (!s) return Promise.resolve();
      s.hidden = false; entries = getEntries();
      return loadLeaflet().then(function () { if (!ready) init(); map.invalidateSize(); return loadEvents(); })
        .then(function () { refresh(true); map.invalidateSize(); })
        .catch(function () { var n = document.getElementById('mapNote'); if (n) n.textContent = 'The map could not load. Check your connection and try again.'; });
    },
    /* key = the search text: the map re-frames only when it changes, never while a visitor is panning and a roster fetch lands. */
    update: function (getEntries, key) { entries = getEntries(); var refit = key !== lastKey; lastKey = key; if (ready) refresh(refit); else status(); },
    close: function () { var s = document.getElementById('mapSec'); if (s) s.hidden = true; hideCard(); },
    _pins: function () { return pins.slice(); },
    _zoom: function () { return map ? map.getZoom() : null; }
  };
})();
