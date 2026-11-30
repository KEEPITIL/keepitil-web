// Find My Weed core: search, distance and open-now logic. Pure functions, no DOM, so node tests run them as is.
(function (root) {
  var DAYS = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'];
  var DAY_NAMES = { mon: 'Mon', tue: 'Tue', wed: 'Wed', thu: 'Thu', fri: 'Fri', sat: 'Sat', sun: 'Sun' };
  var WEEK = ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'];

  // The SAME rule as the proposed public read in docs/proposed/fmw_real_listings.PROPOSED.sql, for every row (fixture or
  // real): shown only when published === true, it has a license number, its state status is Active or About to Expire,
  // and it has a valid expiry date that has not passed. Anything missing counts as NOT shown.
  // "About to Expire" counts as ACTIVE (owner decision 2026-11-17 03:38 PT; DCC: it "remains Active").
  var SHOWN_STATUS = ['Active', 'About to Expire'];
  // Every listing is in California: dates and times are LA's, whatever the viewer's own time zone (#15).
  var DEFAULT_TZ = 'America/Los_Angeles';
  // Today's date IN LA (YYYY-MM-DD): a license that expires today is judged on LA's day, not the viewer's.
  // PERF (root cause of the phone TBT and the heavy-test memory, found 2026-11-24): this used to build a NEW Intl.DateTimeFormat on every call, and
  // licensed() calls it once per listing and runs ~17 times per page view (~21,000 formatter constructions per render: ICU objects that pile up
  // until a collection). One formatter is built once and reused; the output is identical.
  var TODAY_FMT = null;
  function today(now) { if (!TODAY_FMT) TODAY_FMT = new Intl.DateTimeFormat('en-CA', { timeZone: DEFAULT_TZ, year: 'numeric', month: '2-digit', day: '2-digit' }); return TODAY_FMT.format(now || new Date()); }
  // Held licenses are NOT known to this file (Sentinel C-1, 2026-11-25): the list used to live here and so shipped, with the held row itself, to every visitor. The hold is
  // applied where data files are WRITTEN (tools/held.js: held and unpublished rows are dropped before any file is written); here an unpublished row is simply never shown.
  // The state-license half of the rule (number, status, expiry), without published / held: the converter uses it to decide
  // which rows to keep; the pages always use licensed().
  function licenseLive(l, now, todayStr) {
    if (!l || typeof l.license !== 'string' || l.license.trim() === '') return false;
    return SHOWN_STATUS.indexOf(l.licenseStatus) >= 0 && /^\d{4}-\d{2}-\d{2}$/.test(l.licenseExpires || '') && l.licenseExpires >= (todayStr || today(now));
  }
  function licensed(list, now) {
    var day = null;   // LA's date, computed once per call (and only if a row needs it), not once per listing
    return (list || []).filter(function (l) {
      if (!l || l.published !== true) return false;
      if (day === null) day = today(now);
      return licenseLive(l, now, day);
    });
  }

  function norm(s) { return String(s == null ? '' : s).trim().toLowerCase().replace(/\s+/g, ' '); }

  // Place names, compared the way people type them (search ranking on the real data): accents and full stops ignored,
  // and a leading W / N / S / E / St / Mt / Ft is the full word, on BOTH sides, so "W Hollywood" (as the state spells
  // some rows) and "West Hollywood" are one place. Control characters are NOT touched here (search cleans them first).
  var ABBR = { w: 'west', n: 'north', s: 'south', e: 'east', st: 'saint', mt: 'mount', ft: 'fort' };
  var ALIAS = { la: 'los angeles', sf: 'san francisco' };   // whole-query nicknames only
  var PREFIX_MIN = 3;
  function placeKey(s) {
    var t = norm(s).normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/\./g, '').replace(/ +/g, ' ').trim();
    return t.split(' ').map(function (w, i) { return i === 0 && ABBR[w] ? ABBR[w] : w; }).join(' ');
  }
  // what the visitor typed, as a place key: "Oakland, CA", "Oakland CA 94612" and "oakland california" are all "oakland"
  function queryKey(q) {
    var t = placeKey(String(q == null ? '' : q).replace(/,.*$/, '')).replace(/ \d{5}(-\d{4})?$/, '').replace(/ (ca|california)$/, '').trim();
    return ALIAS[t] || t;
  }
  // A 5-digit ZIP matches a place's ZIP list. Anything else matches a place name (above): exact first, then a prefix of
  // PREFIX_MIN+ letters. When several places fit, the one with the most listed businesses wins (weight), then A-Z, so
  // "san" is San Francisco, not whichever "San …" the data lists first. A city that isn't found but ends in a ZIP
  // ("Nowhere CA 94612") falls back to that ZIP. weight(place) is optional (search passes the listing counts).
  function findPlace(q, places, weight) {
    var raw = norm(q).replace(/,.*$/, '');
    if (!raw) return null;
    places = places || [];
    var byZip = function (z) { return places.find(function (p) { return (p.zips || []).indexOf(z) >= 0; }) || null; };
    if (/^\d{5}$/.test(raw)) return byZip(raw);
    var w = typeof weight === 'function' ? weight : function () { return 0; };
    // most businesses first; then the spelled-out name ("North Hollywood" over "N Hollywood", same place); then A-Z
    var full = function (p) { return placeKey(p.name) === norm(p.name).replace(/\./g, '') ? 0 : 1; };
    var best = function (list) { return list.slice().sort(function (a, b) { return (w(b) - w(a)) || (full(a) - full(b)) || String(a.name).localeCompare(String(b.name)); })[0] || null; };
    var t = queryKey(q), tail = /(\d{5})(-\d{4})?$/.exec(norm(q));
    if (t) {
      var exact = places.filter(function (p) { return placeKey(p.name) === t; });
      if (exact.length) return best(exact);
      if (t.length >= PREFIX_MIN) { var pre = places.filter(function (p) { return placeKey(p.name).indexOf(t) === 0; }); if (pre.length) return best(pre); }
    }
    return tail ? byZip(tail[1]) : null;
  }

  function hasPoint(o) { return !!o && typeof o.lat === 'number' && typeof o.lng === 'number' && isFinite(o.lat) && isFinite(o.lng); }
  function miles(a, b) {
    var R = 3958.8, r = Math.PI / 180;
    var dLat = (b.lat - a.lat) * r, dLng = (b.lng - a.lng) * r;
    var h = Math.sin(dLat / 2) * Math.sin(dLat / 2) + Math.cos(a.lat * r) * Math.cos(b.lat * r) * Math.sin(dLng / 2) * Math.sin(dLng / 2);
    return 2 * R * Math.asin(Math.min(1, Math.sqrt(h)));
  }

  // The listing's local weekday and minute of day at `now`, in the listing's own time zone.
  var LOCAL_FMT = {};
  function localTime(now, tz) {
    var zone = tz || DEFAULT_TZ, fmt = LOCAL_FMT[zone];   // one formatter per time zone, reused (see today())
    if (!fmt) { fmt = new Intl.DateTimeFormat('en-US', { timeZone: zone, weekday: 'short', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }); LOCAL_FMT[zone] = fmt; }
    var parts = fmt.formatToParts(now);
    var get = function (k) { var p = parts.find(function (x) { return x.type === k; }); return p ? p.value : ''; };
    var day = get('weekday').slice(0, 3).toLowerCase();
    return { day: day, min: (Number(get('hour')) % 24) * 60 + Number(get('minute')) };
  }

  function toMin(hhmm) { var m = /^(\d{1,2}):(\d{2})$/.exec(hhmm || ''); return m ? Number(m[1]) * 60 + Number(m[2]) : NaN; }

  // Are this listing's hours usable? An object of weekday -> list of ["HH:MM", "HH:MM"] ranges, only known weekdays,
  // every time valid, and at least one range somewhere. Missing, malformed or all-empty hours are NOT usable: the
  // listing then reads "Hours not listed" and is never "open" (#15). A day with [] (or absent) is a closed day.
  function hoursKnown(listing) {
    var h = listing && listing.hours;
    if (!h || typeof h !== 'object' || Array.isArray(h)) return false;
    var any = false;
    for (var k in h) {
      if (DAYS.indexOf(k) < 0 || !Array.isArray(h[k])) return false;
      for (var i = 0; i < h[k].length; i++) {
        var r = h[k][i];
        if (!Array.isArray(r) || r.length !== 2) return false;
        var o = toMin(r[0]), c = toMin(r[1]);
        if (!isFinite(o) || !isFinite(c) || o > 1439 || c > 1440 || o === c) return false;
        any = true;
      }
    }
    return any;
  }

  // Is the "Open now" filter offered at all? Only when at least one SHOWN (licensed(), so held, expired and unpublished
  // rows never count) listing has usable hours (hoursKnown). Today no row in data/listings.json has hours, so every
  // shop reads "Hours not listed", is never open, and the filter could only ever empty the results: the pages hide it
  // and search() ignores ?open=1 until real hours exist. Nothing here invents hours.
  function openNowOffered(data, now) {
    return licensed((data && data.listings) || [], now).some(hoursKnown);
  }

  // Is the "Delivery" filter offered at all? Same rule as openNowOffered (and #68): only when at least one SHOWN listing
  // has delivery === true. Today every row is delivery:false, so the pages hide the chip and search() IGNORES ?delivery=1
  // (the same results as without it, never an empty state). Nothing here invents a delivery flag.
  // The menu's data flags, in ONE place (pages.js and the tests read this): Storefronts / Deliveries, and the Delivery (Non-Storefront) category entry, which lists the same real delivery rows
  // ('delivery-nonstore' = deliveryOffered). The business categories (licensed-*) are not here: they have no page yet, so they stay "coming soon".
  function menuOffered(data, now) { var d = deliveryOffered(data, now); return { storefront: storefrontOffered(data, now), delivery: d, 'delivery-nonstore': d }; }
  function deliveryOffered(data, now) {
    return licensed((data && data.listings) || [], now).some(function (l) { return l.delivery === true; });
  }

  // Storefronts in the menu: a link once any SHOWN listing is a storefront (1,270 of 1,270 today).
  function storefrontOffered(data, now) {
    return licensed((data && data.listings) || [], now).some(function (l) { return !!l.storefront; });
  }

  // A listing name that is ONLY a bracketed placeholder (e.g. "[Equity Retailer]": no trade name in the state data). It is
  // shown as is (never replaced by an invented name) but sorted after every named listing. "Name [Equity Retailer]" has a
  // real trade name and is NOT a placeholder.
  function placeholderName(name) {
    var s = String(name == null ? '' : name).trim();
    return !s || /^\[[^\]]*\]$/.test(s);
  }

  // Open now? Ranges that close at or before they open run past midnight (e.g. 16:00-02:00).
  // Returns { open, until }, plus known: false ONLY when the hours are not usable (open is then always false; the
  // shape for usable hours is unchanged). `now` is injectable (tests); the listing's tz, else LA.
  function openState(listing, now) {
    if (!hoursKnown(listing)) return { open: false, until: null, known: false };
    var t = localTime(now || new Date(), listing.tz), hours = listing.hours;
    var today = hours[t.day] || [], prev = hours[DAYS[(DAYS.indexOf(t.day) + 6) % 7]] || [];
    for (var i = 0; i < today.length; i++) {
      var o = toMin(today[i][0]), c = toMin(today[i][1]);
      if (!isFinite(o) || !isFinite(c)) continue;
      if (c > o ? (t.min >= o && t.min < c) : t.min >= o) return { open: true, until: today[i][1] };
    }
    for (var j = 0; j < prev.length; j++) {
      var po = toMin(prev[j][0]), pc = toMin(prev[j][1]);
      if (isFinite(po) && isFinite(pc) && pc <= po && t.min < pc) return { open: true, until: prev[j][1] };
    }
    return { open: false, until: null };
  }

  // 24 h "HH:MM" to "9 AM" / "9:30 PM"; "00:00" closing reads as "midnight".
  function fmtTime(hhmm) {
    var m = toMin(hhmm); if (!isFinite(m)) return '';
    var h = Math.floor(m / 60) % 24, mm = m % 60;
    if (h === 0 && mm === 0) return 'midnight';
    var ap = h < 12 ? 'AM' : 'PM', h12 = h % 12 || 12;
    return h12 + (mm ? ':' + String(mm).padStart(2, '0') : '') + ' ' + ap;
  }

  // One line per weekday, Monday first: [{ day: 'Mon', text: '9 AM - 9 PM' | 'Closed' }]
  function weekHours(listing) {
    var hours = listing.hours || {};
    return WEEK.map(function (d) {
      var r = hours[d] || [];
      return { key: d, day: DAY_NAMES[d], text: r.length ? r.map(function (x) { return fmtTime(x[0]) + ' - ' + fmtTime(x[1]); }).join(', ') : 'Closed' };
    });
  }

  // What the visitor typed: 'empty', 'zip' (5 digits, or ZIP+4 like 12345-6789), 'badzip' (only digits/dashes/spaces
  // but not a ZIP, e.g. "123" or "123456"), or 'city' (anything else).
  // Search input hygiene: control characters dropped, whitespace collapsed and trimmed, at most MAX_QUERY characters.
  // Matching is case-insensitive (findPlace normalises). The query is only ever shown with textContent.
  var MAX_QUERY = 80;
  function cleanQuery(q) {
    return String(q == null ? '' : q).replace(/[\u0000-\u001f\u007f-\u009f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, MAX_QUERY).trim();
  }

  function classify(q) {
    var t = cleanQuery(q);
    if (!t) return { kind: 'empty', value: '' };
    if (/^\d{5}(-\d{4})?$/.test(t)) return { kind: 'zip', value: t.slice(0, 5) };
    if (/^[\d\s-]+$/.test(t)) return { kind: 'badzip', value: t };
    return { kind: 'city', value: t };
  }

  // A searched place lists only businesses whose own address is in it: the city name matches, or the ZIP is one of the
  // place's ZIPs. A business in another city or ZIP is left out, however close it is.
  function inPlace(l, place) {
    var a = (l && l.address) || {};
    return (!!a.city && placeKey(a.city) === placeKey(place.name)) || (place.zips || []).indexOf(String(a.zip || '').slice(0, 5)) >= 0;
  }

  // The cities a visitor can choose from: those of the listings actually shown (licensed + published), sorted.
  // county (optional, discovery home): only the cities of that county's shown listings.
  function cities(data, now, county) {
    var seen = {}, out = [], ck = countyKey(county);
    licensed((data && data.listings) || [], now).forEach(function (l) {
      if (ck && countyKey(l.address && l.address.county) !== ck) return;
      var c = String((l.address && l.address.city) || '').trim();
      if (c && !seen[norm(c)]) { seen[norm(c)] = 1; out.push(c); }
    });
    return out.sort(function (a, b) { return a.localeCompare(b); });
  }

  // Counties (same rule as #69 feat/fmw-county-filter, re-done here off main): the counties of the listings actually shown
  // (licensed() + published), from listings[].address.county. countyKey() ignores case, spacing and a trailing " County".
  function countyKey(s) { return norm(s).replace(/ county$/, ''); }
  function counties(data, now) {
    var seen = {}, out = [];
    licensed((data && data.listings) || [], now).forEach(function (l) {
      var c = String((l.address && l.address.county) || '').trim();
      if (c && !seen[countyKey(c)]) { seen[countyKey(c)] = 1; out.push(c); }
    });
    return out.sort(function (a, b) { return a.localeCompare(b); });
  }
  // Redesign PR-4: the "Browse by area" tiles. One tile per county that has SHOWN storefronts, with the real count; the biggest first, capped. Nothing is invented: no data, no tiles.
  function areaTiles(data, now, limit) {
    var n = {}, name = {};
    licensed((data && data.listings) || [], now).forEach(function (l) {
      if (!l.storefront) return;
      var c = String((l.address && l.address.county) || '').trim(); if (!c) return;
      var k = countyKey(c); n[k] = (n[k] || 0) + 1; name[k] = name[k] || c;
    });
    return Object.keys(n).map(function (k) { return { key: k, name: name[k], count: n[k] }; })
      .sort(function (a, b) { return b.count - a.count || a.name.localeCompare(b.name); }).slice(0, limit === 0 ? undefined : (limit || 12));   // limit 0 = every county (the "All counties" list)
  }
  // The top city links of the regions block: the cities with the most SHOWN storefronts (a city is only a storefront's own city; delivery rows are county only). Real counts, nothing invented.
  function cityTiles(data, now, limit) {
    var n = {}, name = {};
    licensed((data && data.listings) || [], now).forEach(function (l) {
      if (!l.storefront) return;
      var c = String((l.address && l.address.city) || '').trim(); if (!c) return;
      var k = norm(c); n[k] = (n[k] || 0) + 1; name[k] = name[k] || c;
    });
    return Object.keys(n).map(function (k) { return { name: name[k], count: n[k] }; })
      .sort(function (a, b) { return b.count - a.count || a.name.localeCompare(b.name); }).slice(0, limit || 12);
  }
  // Discovery home default area: the county with the most SHOWN (licensed) listings, computed from the data (Los Angeles
  // today, 361 rows), never hard-coded. Ties go alphabetically. No county data at all = '' (the home then shows every row).
  function topCounty(data, now) {
    var n = {}, name = {};
    licensed((data && data.listings) || [], now).forEach(function (l) {
      var c = String((l.address && l.address.county) || '').trim(), k = countyKey(c);
      if (k) { n[k] = (n[k] || 0) + 1; if (!name[k]) name[k] = c; }
    });
    return Object.keys(n).sort(function (a, b) { return (n[b] - n[a]) || a.localeCompare(b); }).map(function (k) { return name[k]; })[0] || '';
  }
  // Which filters have real data behind them (#68 rule, plus Open now): a filter that could only ever return nothing is
  // hidden. Today every row is delivery:false and no row has hours, so both are false. Nothing here invents a flag.
  function filtersOffered(data, now) {
    return { delivery: deliveryOffered(data, now), openNow: openNowOffered(data, now) };
  }
  // Card order on the home and results (Muse/Joe 2026-11-24): the FIRST FIVE slots are paid placements, the rest go by rating, and with no rating the
  // search's own order (nearest first) stands. Both are data-driven and EMPTY today: a paid placement is a listing with placement { paid: true, rank: n }
  // (set only by a real, labelled placement), a rating is a real number 0-5. Nothing is invented: with neither in the data this returns the same order.
  function isPaid(r) { var p = r && r.listing && r.listing.placement; return !!p && p.paid === true && typeof p.rank === 'number' && isFinite(p.rank); }
  function ratingOf(r) { var v = r && r.listing && r.listing.rating; return typeof v === 'number' && isFinite(v) && v >= 0 && v <= 5 ? v : null; }
  function orderCards(rows) {
    var all = (rows || []).map(function (r, i) { return { r: r, i: i }; });
    var paid = all.filter(function (x) { return isPaid(x.r); }).sort(function (a, b) { return (a.r.listing.placement.rank - b.r.listing.placement.rank) || (a.i - b.i); }).slice(0, 5);
    var rest = all.filter(function (x) { return paid.indexOf(x) < 0; });
    if (rest.some(function (x) { return ratingOf(x.r) !== null; })) rest.sort(function (a, b) {
      var ra = ratingOf(a.r), rb = ratingOf(b.r);
      return ((rb !== null) - (ra !== null)) || ((rb || 0) - (ra || 0)) || (a.i - b.i);
    });
    return paid.concat(rest).map(function (x) { return x.r; });
  }
  // The discovery rails for a set of search results ({ listing, open, known, ... } from search()). A rail exists ONLY when
  // its own real field has data in these rows; there is no rail for deals, ratings, reviews, categories or "new" (no data).
  //   nearby    every result (licensed storefronts in the area, nearest first, else by name)
  //   delivery  rows with delivery === true            (0 rows today: not returned)
  //   open      rows with known hours that are open now (0 rows today: not returned)
  var RAILS = ['nearby', 'delivery', 'open'];
  function rails(results) {
    var rows = results || [], out = [];
    var pick = {
      nearby: function () { return true; },
      delivery: function (r) { return !!r.listing && r.listing.delivery === true; },
      open: function (r) { return r.known !== false && !!r.listing && hoursKnown(r.listing) && r.open === true; }
    };
    RAILS.forEach(function (k) { var got = rows.filter(pick[k]); if (got.length) out.push({ key: k, rows: got }); });
    return out;
  }

  // opts: { q, city, county, delivery, storefront, openNow }. Delivery + Storefront both ticked (or neither) means either kind.
  // city: one of cities() (from the ?city= URL param, so a search is shareable); a city that is not listed is notFound.
  // Returns { place, notFound, reason, results: [{ listing, miles, open, until }] } sorted by distance, then name.
  // When nothing matches the place: notFound = true and reason = 'badzip' | 'zip' (valid ZIP we don't cover) | 'city'.
  // When the place is found but the filters leave nothing: results = [] and filtered = true (clearing filters helps).
  // NAME SEARCH (Joe 2026-11-25): a typed text that is a business name finds the business, from the shipped listings only (no new query, data or ranking).
  // Accents, punctuation and case are ignored; every word the visitor typed must appear in the name. Placeholder-only names ("[Equity Retailer]") never match.
  function nameKey(s) { return String(s == null ? '' : s).normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim(); }
  function nameMatch(l, q) {
    var words = nameKey(q).split(' ').filter(Boolean);
    if (!words.length || !l || placeholderName(l.name)) return false;
    var n = nameKey(l.name);
    return words.every(function (w) { return n.indexOf(w) >= 0; });
  }
  // NAMES-ONLY INDEX (data/listings-names.json: [id, name] per shown listing): the ids whose NAME matches a typed text, by the same rule search() applies to a full row, and the county
  // files those listings sit in (from the state index). The results page loads those few county files instead of the whole listings.json, so a typed search stays light.
  function nameIds(names, q) {
    var c = classify(q), rows = names && Array.isArray(names.names) ? names.names : [];
    if (c.kind !== 'city' || c.value.length < 3) return [];
    return rows.filter(function (r) { return Array.isArray(r) && typeof r[0] === 'string' && nameMatch({ name: r[1] }, c.value); }).map(function (r) { return r[0]; });
  }
  // search ALL: a typed business name (3+ letters, not a place or ZIP) against the non-retail names index (data/business-names.json): the matching entries [id, name, category, county key], at most `limit`
  function bizNameMatches(names, q, limit) {
    var c = classify(q), rows = names && Array.isArray(names.names) ? names.names : [], out = [];
    if (c.kind !== 'city' || c.value.length < 3) return out;
    for (var i = 0; i < rows.length && out.length < (limit || 30); i++) { var r = rows[i]; if (Array.isArray(r) && typeof r[1] === 'string' && typeof r[0] === 'string' && nameMatch({ name: r[1] }, c.value)) out.push(r); }
    return out;
  }
  function nameCountyKeys(index, ids) {
    var want = {}, keys = {};
    (ids || []).forEach(function (i) { want[i] = true; });
    ((index && index.listings) || []).forEach(function (r) { if (r && typeof r.license === 'string' && want[r.license.toLowerCase()]) keys[countyFileKey(r.county)] = true; });
    return Object.keys(keys).sort();
  }
  function search(data, opts, now) {
    opts = opts || {}; now = now || new Date();
    var c = classify(opts.q), q = c.value;
    if (c.kind === 'badzip') return { place: null, notFound: true, reason: 'badzip', results: [] };
    // ambiguous names go to the place with the most listed businesses (counted on the licensed rows, by place key)
    var count = {}; licensed(data.listings, now).forEach(function (l) { var k = placeKey(l.address && l.address.city); if (k) count[k] = (count[k] || 0) + 1; });
    var place = q ? findPlace(q, data.places, function (p) { return count[placeKey(p.name)] || 0; }) : null;
    var byName = c.kind === 'city' && q.length >= 3 ? function (l) { return nameMatch(l, q); } : function () { return false; };
    if (q && !place && !licensed(data.listings, now).some(byName)) return { place: null, notFound: true, reason: c.kind, results: [] };   // not a place, not a business name: the honest empty state
    var city = cleanQuery(opts.city);
    if (city && !cities(data, now).some(function (x) { return norm(x) === norm(city); })) {
      return { place: null, notFound: true, reason: 'city', results: [] };
    }
    // county: one of counties() (?county=); a county no shown listing has is notFound with reason 'county' (#69)
    var county = cleanQuery(opts.county);
    if (county && !counties(data, now).some(function (x) { return countyKey(x) === countyKey(county); })) {
      return { place: null, notFound: true, reason: 'county', results: [] };
    }
    // delivery counts only while deliveryOffered() (same rule as open now): an old ?delivery=1 link is then IGNORED, never empty
    var wantDelivery = !!opts.delivery && deliveryOffered(data, now);
    var kindFilter = wantDelivery !== !!opts.storefront;
    // open now counts only while openNowOffered(): an old ?open=1 link then shows the same results as without it.
    var wantOpen = !!opts.openNow && openNowOffered(data, now);
    // distance origin (approved home 2026-11-21: "sorted by nearest to the chosen location"): the searched place; else a
    // chosen city's own place centre (data.places); else a chosen county's centre, the MEDIAN of its own shown listings'
    // real coordinates (owner walk 19:22 PT: line 2 shows the distance on the default view too). The whole state: none.
    // USE MY LOCATION: opts.near = { lat, lng } the visitor's browser gave on a click. It only becomes the distance origin here, in memory; it is never read from or written to a URL, storage or a request.
    var near = opts.near && hasPoint(opts.near) && Math.abs(opts.near.lat) <= 90 && Math.abs(opts.near.lng) <= 180 ? { lat: opts.near.lat, lng: opts.near.lng } : null;
    var origin = near ? near : place && hasPoint(place) ? place : city ? cityPlace(data, city) : county ? countyCentre(data, county, now) : null;
    var rows = licensed(data.listings, now).filter(function (l) {
      if (q && !(place && inPlace(l, place)) && !byName(l)) return false;   // a typed text: the place's businesses, plus any business whose name matches
      if (county && countyKey(l.address && l.address.county) !== countyKey(county)) return false;
      if (city && norm(l.address && l.address.city) !== norm(city)) return false;
      if (kindFilter && wantDelivery && !l.delivery) return false;
      if (kindFilter && opts.storefront && !l.storefront) return false;
      return true;
    }).map(function (l) {
      var s = openState(l, now);
      // a delivery-only service has NO coordinates in the public data (its premises are private): no distance, never NaN
      return { listing: l, miles: origin && hasPoint(l) ? miles(origin, l) : null, open: s.open, until: s.until, known: s.known };
    }).filter(function (r) { return !wantOpen || r.open; });
    // placeholder-only names (e.g. "[Equity Retailer]") after every named listing; then nearest first; rows with no
    // distance (delivery-only services) after them; then by name
    var inP = function (r) { return place && inPlace(r.listing, place) ? 0 : 1; };   // a place's own rows first, then the name matches
    rows.sort(function (a, b) { return (inP(a) - inP(b)) || (placeholderName(a.listing.name) - placeholderName(b.listing.name)) || ((a.miles == null) - (b.miles == null)) || ((a.miles || 0) - (b.miles || 0)) || a.listing.name.localeCompare(b.listing.name); });
    var filtered = !!(wantOpen || kindFilter || city);   // a county is the area, not a filter
    return { place: place, notFound: false, reason: null, filtered: filtered, results: rows };
  }

  // What the shop page may show as the address (the Privacy page's promise):
  //   storefront     street, then "City, ST ZIP"; no street on file → the city line + 'street'
  //   delivery-only  "City, ST" ONLY: never the street or the ZIP, even when the data has them
  //   no city at all → no lines, note 'none' ("Address not listed"); never a crash on a missing address
  // Returns { lines: [text…], note: 'delivery' | 'street' | 'none' | null }. Plain strings (shown with textContent).
  function addressLines(l) {
    var a = (l && l.address && typeof l.address === 'object') ? l.address : {};
    var s = function (v) { return typeof v === 'string' ? v.trim() : ''; };
    var city = s(a.city), st = s(a.state), zip = s(a.zip), line1 = s(a.line1);
    if (!city) {   // Grok 2026-11-25: a delivery row has no city (the state withholds it): its COUNTY is the only place line
      var co = s(a.county).replace(/\s+county$/i, '');
      return !(l && l.storefront) && l && l.delivery === true && co ? { lines: [co + ' County'], note: 'deliveryCounty' } : { lines: [], note: 'none' };
    }
    var cityState = city + (st ? ', ' + st : '');
    if (!(l && l.storefront)) return { lines: [cityState], note: l && l.delivery === true ? 'delivery' : 'city' };
    var cityLine = cityState + (zip ? ' ' + zip : '');
    return line1 ? { lines: [line1, cityLine], note: null } : { lines: [cityLine], note: 'street' };
  }
  // DELIVERY IN A CITY SEARCH (Grok 2026-11-25 20:48): a delivery row has no city (the state withholds it) and the state does not list service areas. With the Delivery chip on in a CITY search, the
  // delivery services LICENSED in that city's COUNTY are listed, each marked "Licensed in <County> County. The state doesn't list service areas, so check with the service." Never "delivers to you",
  // never a city-level claim. The city's county = the county most of its licensed storefronts are in (a city searched by ZIP resolves the same way). A city with no storefront has no county: nothing.
  function countyOfPlace(data, place, now) {
    var tally = {}, name = {}, best = '';
    licensed((data && data.listings) || [], now || new Date()).forEach(function (l) {
      if (!l.storefront || !inPlace(l, place)) return;
      var k = countyKey(l.address && l.address.county); if (!k) return;
      tally[k] = (tally[k] || 0) + 1; if (!name[k]) name[k] = String(l.address.county).trim().replace(/\s+county$/i, '');
    });
    Object.keys(tally).forEach(function (k) { if (!best || tally[k] > tally[best] || (tally[k] === tally[best] && k < best)) best = k; });
    return best ? { key: best, name: name[best] } : null;
  }
  // the extra result rows: delivery-only services licensed in the place's county that are not already in `have` (rows already listed). Each carries countyNote (set by the caller's copy).
  function deliveryInCityCounty(data, place, now, have) {
    var c = place ? countyOfPlace(data, place, now) : null, seen = {}, out = [];
    (have || []).forEach(function (r) { if (r && r.listing) seen[r.listing.id] = true; });
    if (!c) return { county: null, key: null, rows: [] };
    licensed((data && data.listings) || [], now || new Date()).forEach(function (l) {
      if (l.storefront || l.delivery !== true || seen[l.id] || countyKey(l.address && l.address.county) !== c.key) return;
      out.push({ listing: l, miles: null, countyNote: true });
    });
    return { county: c.name, key: c.key, rows: out };
  }
  // the rows to show for the Delivery chip in a city search: the ones already found (a service whose NAME matched the search keeps its place), each delivery service of the city's county marked,
  // then the county's other services. Rows outside the county are left as they are (unmarked: they matched by name, not by county).
  function deliveryCityRows(data, place, now, rows) {
    var x = deliveryInCityCounty(data, place, now, rows);
    if (!x.key) return rows;
    return rows.map(function (r) { var l = r.listing; return !l.storefront && l.delivery === true && countyKey(l.address && l.address.county) === x.key ? Object.assign({}, r, { countyNote: true }) : r; }).concat(x.rows);
  }
  function cityOf(l) { return (l && l.address && typeof l.address.city === 'string') ? l.address.city.trim() : ''; }

  function byId(data, id, now) { return licensed(data.listings, now).find(function (l) { return l.id === id; }) || null; }

  // Only http(s) links leave the site; anything else (javascript:, data:) is dropped.
  function safeUrl(u) { return /^https?:\/\//i.test(String(u || '')) ? String(u) : ''; }

  // ---- License check line + link to the official state record (docs/DATA_PLAN.md §1) ----
  // The link is BUILT here from the license number on ONE allow-listed base. No URL, host or other field from the
  // listing ever goes into it. The base is the DCC license search's own results URL (pattern seen on
  // search.cannabis.ca.gov, 2026-11-17; not called by this site). Only real state-format numbers get a link:
  // C9- (delivery), C10- (storefront), C12- (microbusiness), 7 digits, -LIC. The SAMPLE fixture numbers get none.
  var DCC_SEARCH = 'https://search.cannabis.ca.gov/results?searchQuery=';
  // DIRECTIONS (Joe 2026-11-25): a storefront's real street address, as a maps link: Apple Maps on iPhone / iPad, Google Maps elsewhere. A record with no street (delivery-only,
  // city-only, a storefront with no line1) gets NO link and no made-up address. The text is the address the listing page already shows (line1, city, state, ZIP), URL-encoded.
  var APPLE_MAPS = 'https://maps.apple.com/?daddr=', GOOGLE_MAPS = 'https://www.google.com/maps/dir/?api=1&destination=';
  // The card's monogram tile: the first letters of the first two words of the business name (letters and digits only), upper case; 'F' when there is none.
  // Pure and deterministic; the tile is decoration (aria-hidden), the name is always in the link's text.
  function monogram(name) {
    var w = String(name == null ? '' : name).split(/\s+/).map(function (x) { return x.replace(/[^A-Za-z0-9]/g, ''); }).filter(Boolean);
    return w.length ? (w.length > 1 ? w[0].charAt(0) + w[1].charAt(0) : w[0].slice(0, 2)).toUpperCase() : 'F';
  }
  function directionsUrl(l, apple) {
    if (!l || l.storefront !== true) return '';
    var a = (l.address && typeof l.address === 'object') ? l.address : {}, s = function (v) { return typeof v === 'string' ? v.trim() : ''; };
    var line1 = s(a.line1), city = s(a.city), st = s(a.state), zip = s(a.zip);
    if (!line1 || !city) return '';
    var dest = line1 + ', ' + city + (st ? ', ' + st : '') + (zip ? ' ' + zip : '');
    return (apple ? APPLE_MAPS : GOOGLE_MAPS) + encodeURIComponent(dest);
  }
  var DCC_LICENSE = /^C(9|10|12)-\d{7}-LIC$/;
  var STALE_DAYS = 7;   // DATA_PLAN §3: staff are alerted when the last good sync is older than 7 days
  function dccRecordUrl(license) {
    var n = String(license == null ? '' : license).trim();
    return DCC_LICENSE.test(n) ? DCC_SEARCH + encodeURIComponent(n) : '';
  }

  // { show:false } when there is no valid check date (or it is in the future). Otherwise the date as text, how
  // many whole days ago it was, and stale = more than STALE_DAYS days ago. Dates are calendar days (YYYY-MM-DD).
  var MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  function licenseCheck(listing, now) {
    var d = listing && listing.licenseCheckedOn, m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(d || ''));
    if (!m) return { show: false };
    var y = +m[1], mo = +m[2], da = +m[3], checked = Date.UTC(y, mo - 1, da);
    var cd = new Date(checked);
    if (cd.getUTCFullYear() !== y || cd.getUTCMonth() !== mo - 1 || cd.getUTCDate() !== da) return { show: false };   // e.g. 2026-02-30
    var t = now || new Date(), today = Date.UTC(t.getFullYear(), t.getMonth(), t.getDate());
    var days = Math.round((today - checked) / 864e5);
    if (days < 0) return { show: false };
    return { show: true, text: MONTHS[mo - 1] + ' ' + da + ', ' + y, days: days, stale: days > STALE_DAYS };
  }

  // "Report a problem with this listing": the JS twin of fmw.submit_report's input rules (W3r DRAFT SQL). The same cases
  // run through both in tests/listing-reports.pglite.test.mjs. Nothing is sent anywhere from here.
  var REPORT_REASONS = ['closed', 'wrong_hours', 'wrong_address', 'wrong_license', 'not_licensed', 'other'], REPORT_MAX = 500;
  var REPORT_EMAIL = /[^\s@]+@[^\s@]+\.[^\s@]+/, REPORT_LICENSE = /[A-Za-z][0-9]{1,2}-[0-9]{7}-[A-Za-z]{3}/g, REPORT_PHONE = /([0-9][\s().+-]*){7,}/;
  function reportCheck(reason, details) {
    var d = String(details == null ? '' : details).trim();
    if (REPORT_REASONS.indexOf(reason) < 0) return { ok: false, error: 'reason' };
    if (reason === 'other' && !d) return { ok: false, error: 'details-required' };
    if (d.length > REPORT_MAX) return { ok: false, error: 'too-long' };
    if (REPORT_EMAIL.test(d) || REPORT_PHONE.test(d.replace(REPORT_LICENSE, ''))) return { ok: false, error: 'contact' };
    return { ok: true, reason: reason, details: d || null };
  }

  // Loads the listings file. Rejects with an Error whose .kind is 'offline' (no connection), 'http' (bad status) or
  // 'data' (not valid listings JSON), so the page can say the right thing and offer a retry.
  // ---- Weight 1.0, Phase 2: the HOME loads a small state index plus only the chosen county's file, not all of listings.json. ----
  // data/listings-index.json: one slim row per listing (license, status, expiry, published, storefront, delivery, county, city) + places;
  // data/counties/<countyFileKey>.json: the full listings of one county. assembleHome() rebuilds a data object of the full shape: the loaded
  // counties' rows are the FULL rows, every other row is a light row (enough for counties(), cities(), topCounty(), the menu flags and licensed()).
  // tests/home-split.test.js proves F.search / counties / cities / mapDots on it equal the full file's, for every county and every city.
  function countyFileKey(county) { return countyKey(county).replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, ''); }
  function lightListing(r) {
    var lic = String((r && r.license) || '');
    return { id: lic.toLowerCase(), name: '', license: lic, licenseStatus: r.licenseStatus, licenseExpires: r.licenseExpires, published: r.published,
      storefront: r.storefront, delivery: r.delivery, address: { county: r.county, city: r.city } };
  }
  function assembleHome(index, files) {
    var full = {}, loaded = {};
    Object.keys(files || {}).forEach(function (k) { loaded[k] = true; ((files[k] && files[k].listings) || []).forEach(function (l) { full[l.license] = l; }); });
    var data = { places: index.places, listings: index.listings.map(function (r) { return (loaded[countyFileKey(r.county)] && full[r.license]) || lightListing(r); }) };
    Object.defineProperty(data, 'light', { value: true, enumerable: false });   // not part of the data shape; pages ask it before using rows beyond the area
    return data;
  }
  // which county files an area needs, from the index's own rows: a city may sit in more than one county. [] for the whole state
  function areaCountyKeys(data, p, zipMap, now) {
    var have = {}, keys = {};
    data.listings.forEach(function (l) { have[countyFileKey(l.address && l.address.county)] = true; });
    if (p.q) {
      // a typed place (results.html): the rows search() shows are the place's own (inPlace = same city OR a listing ZIP in place.zips), so its
      // files are the counties of the rows with that city plus the counties of its ZIPs (zipMap = data/zip-county.json). No place -> none.
      var c = classify(p.q), count = {};
      if (c.kind === 'badzip' || !c.value) return [];
      licensed(data.listings, now || new Date()).forEach(function (l) { var k = placeKey(l.address && l.address.city); if (k) count[k] = (count[k] || 0) + 1; });
      var place = findPlace(c.value, data.places, function (x) { return count[placeKey(x.name)] || 0; });
      if (!place) return [];
      data.listings.forEach(function (l) { if (placeKey(l.address && l.address.city) === placeKey(place.name)) keys[countyFileKey(l.address && l.address.county)] = true; });
      (place.zips || []).forEach(function (z) { ((zipMap && zipMap.zips && zipMap.zips[z]) || []).forEach(function (k) { keys[k] = true; }); });
    } else if (p.city) data.listings.forEach(function (l) { if (norm(l.address && l.address.city) === norm(p.city)) keys[countyFileKey(l.address && l.address.county)] = true; });
    else if (p.county) { var k2 = countyFileKey(p.county); if (have[k2]) keys[k2] = true; }
    return Object.keys(keys).sort();
  }
  function fetchOf(w) { return w.fetch.bind(w); }   // the page's own fetch, bound; the pages never name it twice
  function loadPart(fetchFn, url, ok) { return fetchJson(fetchFn, url).then(function (d) { if (!ok(d)) throw new Error('bad data'); return d; }); }
  function fetchJson(fetchFn, url) {
    var fail = function (kind, msg) { var e = new Error(msg); e.kind = kind; return e; };
    return Promise.resolve().then(function () { return fetchFn(url, { cache: 'no-store' }); })
      .catch(function (e) { throw fail('offline', String(e && e.message || e)); })
      .then(function (r) {
        if (!r || !r.ok) throw fail('http', 'status ' + (r && r.status));
        return r.json().catch(function () { throw fail('data', 'not JSON'); });
      });
  }
  function loadData(fetchFn, url) {
    return fetchJson(fetchFn, url).then(function (d) {
      if (!d || !Array.isArray(d.listings) || !Array.isArray(d.places)) { var e = new Error('missing listings or places'); e.kind = 'data'; throw e; }
      return d;
    });
  }

  // ---- Map (Phase 1): a self-hosted SVG, no tiles, no other host. Plain equirectangular projection into a fixed
  // California box. A point outside the box (or without numbers) is DROPPED, never clamped onto the edge: a clamped dot
  // would sit somewhere the shop is not. Width is scaled by cos(mid-latitude) so the state is not stretched sideways.
  var CA_BOX = { south: 32.5, north: 42.05, west: -124.45, east: -114.1 };
  var MAP_H = 1000, MAP_W = Math.round(MAP_H * (CA_BOX.east - CA_BOX.west) * Math.cos((CA_BOX.south + CA_BOX.north) / 2 * Math.PI / 180) / (CA_BOX.north - CA_BOX.south));
  function project(lat, lng) {
    if (typeof lat !== 'number' || typeof lng !== 'number' || !isFinite(lat) || !isFinite(lng)) return null;
    if (lat < CA_BOX.south || lat > CA_BOX.north || lng < CA_BOX.west || lng > CA_BOX.east) return null;
    return { x: +((lng - CA_BOX.west) / (CA_BOX.east - CA_BOX.west) * MAP_W).toFixed(1), y: +((CA_BOX.north - lat) / (CA_BOX.north - CA_BOX.south) * MAP_H).toFixed(1) };
  }
  var NEAR = 0.005;   // ~500 m: a delivery dot this close to its own premises is not drawn at all
  // Where a delivery-only service's dot goes: NEVER its premises (the Privacy page: city only). The centre of the
  // STOREFRONTS listed in the same city; with none, the city's place centre rounded to 0.1° (~10 km). If that still lands
  // within NEAR of the service's own premises, no dot: null. (Public data has NO point for delivery-only rows since
  // #19's privacy fix; this guard is the second line of defence if a row ever carries one.)
  function deliveryPoint(l, shown, places) {
    var c = placeKey(cityOf(l)); if (!c) return null;   // the search's own place key: "W Hollywood" = "West Hollywood"
    var fronts = shown.filter(function (o) { return o.storefront && placeKey(cityOf(o)) === c && hasPoint(o); });
    var pt = null;
    if (fronts.length) {
      pt = { lat: fronts.reduce(function (s, o) { return s + o.lat; }, 0) / fronts.length, lng: fronts.reduce(function (s, o) { return s + o.lng; }, 0) / fronts.length };
    } else {
      var p = (places || []).find(function (x) { return placeKey(x.name) === c && typeof x.lat === 'number' && typeof x.lng === 'number'; });
      if (p) pt = { lat: Math.round(p.lat * 10) / 10, lng: Math.round(p.lng * 10) / 10 };
    }
    if (!pt) return null;
    if (hasPoint(l) && Math.abs(pt.lat - l.lat) < NEAR && Math.abs(pt.lng - l.lng) < NEAR) return null;
    return pt;
  }
  // A listing's name as the map shows it: bracketed tags removed; '' when nothing that is a name is left ("[Equity
  // Retailer]", "TBD [Equity Retailer]", "N/A").
  var NO_NAME = /^(n\/?a|none|tbd|unknown|-+|\.+|_+)$/i;
  // DISPLAY NAME (Grok 2026-11-29: Weedmaps and Leafly show "Blue Mountain Collective", the registry says "BLUE MOUNTAIN COLLECTIVE, INC."): a name that is ALL CAPITALS is shown in title case; a name that
  // already has a lower-case letter is shown as it is (it was written by a person). Business endings (LLC, INC, LP ...) and short acronyms stay capitals, small words (of, and, the) stay lower case inside
  // the name. A display helper only: search, sorting and the data keep the registry's own text.
  var NAME_KEEP = { LLC: 1, LP: 1, LLP: 1, PC: 1, USA: 1, US: 1, CA: 1, LA: 1, SF: 1, SD: 1, OC: 1, SJ: 1, NY: 1, DC: 1, DBA: 1, CBD: 1, THC: 1, MJ: 1, II: 1, III: 1, IV: 1, VI: 1, VII: 1, VIII: 1, IX: 1, XL: 1, KC: 1, RX: 1 };
  var NAME_SMALL = { OF: 1, AND: 1, THE: 1, A: 1, AN: 1, IN: 1, ON: 1, AT: 1, FOR: 1, TO: 1, BY: 1, OR: 1 };
  // PHONE-ONLY place abbreviations (<= 480px, shown by css/fmw.css from a data-short attribute; the full text stays in the DOM for screen readers and desktop):
  // state -> its 2-letter code, "County" -> "Co.", and a short curated map for the long city names. Everything else stays in full. Pure; never changes data.
  var SHORT_PLACE = { 'los angeles': 'LA', 'san francisco': 'SF', 'san diego': 'SD', 'san jose': 'SJ', 'sacramento': 'Sac' };
  function abbreviate(text) {
    var t = String(text == null ? '' : text);
    t = t.replace(/\bCalifornia\b/g, 'CA').replace(/\bCounty\b/g, 'Co.');
    return t.replace(/\b(?:Los Angeles|San Francisco|San Diego|San Jose|Sacramento)\b/g, function (m) { return SHORT_PLACE[m.toLowerCase()]; });
  }
  function prettyName(name) {
    var s = String(name == null ? '' : name);
    if (!/[A-Z]/.test(s) || /[a-z]/.test(s)) return s;
    var first = true;
    return s.replace(/[A-Z0-9][A-Z0-9'\u2019]*/g, function (w, at) {
      var core = w.replace(/['\u2019]/g, ''), isFirst = first || /[,:;\u2013\u2014(]\s*$/.test(s.slice(0, at)); first = false;
      if (/^[0-9]+$/.test(core)) return w;
      if (/^[0-9]+[A-Z]+$/.test(core)) return w.replace(/[A-Z]+/, function (x) { return /^(ST|ND|RD|TH)$/.test(x) ? x.toLowerCase() : x; });   // 10TH -> 10th; 420S, 7UP and 3D stay as they are
      if (core === 'INC' || core === 'LTD' || core === 'CO') return w.charAt(0) + w.slice(1).toLowerCase();   // Inc. Ltd. Co.
      if (NAME_KEEP[core]) return w;
      if (core.length >= 2 && !/[AEIOUY]/.test(core) && /^[A-Z]+$/.test(core)) return w;   // BPG, NUG, BFCCF: no vowel, an acronym
      if (/^(X{1,3})(IX|IV|V?I{0,3})$|^(IX|IV|VI{0,3})$/.test(core)) return w;   // roman numerals: XII, IV, IX
      if (core === 'EST' && /^\s+[0-9]{4}\b/.test(s.slice(at + w.length))) return w;   // "EST 2007"
      if (!isFirst && NAME_SMALL[core]) return w.toLowerCase();
      var m = /^([A-Z])['\u2019]([A-Z]{2,})$/.exec(w); if (m) return m[1] + "'" + m[2].charAt(0) + m[2].slice(1).toLowerCase();   // O'BRIEN, D'ANGELO
      var mc = /^MC([A-Z]{3,})(['\u2019][A-Z]+)?$/.exec(w); if (mc) return 'Mc' + mc[1].charAt(0) + mc[1].slice(1).toLowerCase() + (mc[2] ? mc[2].toLowerCase() : '');
      return w.charAt(0) + w.slice(1).toLowerCase();
    });
  }
  function mapName(name) {
    var s = String(name == null ? '' : name).replace(/\[[^\]]*\]/g, ' ').replace(/\s+/g, ' ').trim();
    return !s || NO_NAME.test(s) || !/[A-Za-z0-9\u00C0-\uFFFF]/.test(s) ? '' : prettyName(s);
  }
  // The map ruling (owner 2026-11-21 19:11 PT, routed by Muse 19:13 PT). Each dot is a PIN whose SHAPE says its
  // customer-facing category: one shape for RETAIL (storefront + delivery), one for EVENTS, one for SERVICES. The
  // CUSTOMER map is consumer-facing only: a row whose state license type is a business-to-business one (cultivation,
  // manufacturing, distribution, testing labs, microbusiness) gets NO pin there; those appear only on a business map
  // (opts.mode === 'business'), which exists only behind business accounts (none yet).
  // pinCategory: 'events' (a real data.events entry points at it, or a real 'events' tag), 'services' (a real
  // 'services' tag), 'retail' (a retail license type, or a storefront / delivery row with no other type), else '' (B2B).
  var B2B_TYPE = /cultivat|nursery|processor|manufactur|distribut|testing|microbusiness/i;
  function pinCategory(l, eventIds) {
    var cats = Array.isArray(l.categories) ? l.categories : [];
    if ((eventIds && eventIds[l.id]) || cats.indexOf('events') >= 0) return 'events';
    if (cats.indexOf('services') >= 0) return 'services';
    var t = typeof l.licenseType === 'string' ? l.licenseType : '';
    if (LICENSE_CAT.retail.test(t)) return 'retail';
    if (t && B2B_TYPE.test(t)) return '';
    return 'retail';
  }
  // A BRANDED pin carries the business's own icon inside it, ONLY when a real icon file is on record for that row
  // (l.brandIcon, a same-site image under img/brands/; the CSP's img-src 'self'). No icon on file: the generic pin.
  // Never a drawn or guessed logo for a real business.
  var BRAND_RE = /^img\/brands\/[a-z0-9][a-z0-9_-]*\.(png|jpe?g|webp|svg)$/i;
  function brandIcon(l) { return l && typeof l.brandIcon === 'string' && BRAND_RE.test(l.brandIcon) ? l.brandIcon : ''; }
  // The dots for a set of listings (normally a search's results). Only listings the site shows (licensed) get a dot.
  // Returns { w, h, dots: [{ id, name, city, kind, cat, brand, x, y }], dropped: [{ id, why: 'outside' | 'no-location' }] }.
  function mapDots(data, listings, now, opts) {
    var shown = licensed((data && data.listings) || [], now), ids = {}, business = !!(opts && opts.mode === 'business'), eventIds = {};
    shown.forEach(function (l) { ids[l.id] = 1; });
    ((data && Array.isArray(data.events)) ? data.events : []).forEach(function (e) { if (e && typeof e.listingId === 'string') eventIds[e.listingId] = 1; });
    var dots = [], dropped = [], skipped = 0;   // skipped: shown rows that get no dot by rule (no consumer pin, or no real name left); dropped: no usable location. The page counts both in "in the list only" so the map's number and the list's number add up (honest counts)
    (listings || []).forEach(function (l) {
      if (!l || !ids[l.id]) return;
      var cat = pinCategory(l, eventIds);
      if (!cat && !business) { skipped++; return; }   // customer map: consumer-facing pins only
      // joe-0045: the map never shows a bracketed program tag ("[Equity Retailer]") and never a nameless dot: the name is
      // drawn without its tags, and a row with no real name left gets no dot at all.
      var name = mapName(l.name); if (!name) { skipped++; return; }
      var kind = l.storefront ? 'storefront' : 'delivery';
      var pt = l.storefront ? (hasPoint(l) ? { lat: l.lat, lng: l.lng } : null) : deliveryPoint(l, shown, data && data.places);
      if (!pt) { dropped.push({ id: l.id, why: 'no-location' }); return; }
      var xy = project(pt.lat, pt.lng);
      if (!xy) { dropped.push({ id: l.id, why: 'outside' }); return; }
      dots.push({ id: l.id, name: name, city: cityOf(l), kind: kind, cat: cat || 'business', brand: brandIcon(l), x: xy.x, y: xy.y });
    });
    return { w: MAP_W, h: MAP_H, dots: dots, dropped: dropped, skipped: skipped };
  }

  // The part of the fixed map to show: the dots' extent plus a margin, at least MIN_SPAN wide, 4:3, inside the map. Only
  // the viewBox changes, never a dot's position, so the state outline (when it exists) always lines up.
  var MIN_SPAN = 24;   // ~27 km across at the tightest: a city's shops are told apart
  function mapView(m) {
    if (!m || !m.dots.length) return { x: 0, y: 0, w: m ? m.w : MAP_W, h: m ? m.h : MAP_H };
    var xs = m.dots.map(function (d) { return d.x; }), ys = m.dots.map(function (d) { return d.y; });
    var x0 = Math.min.apply(null, xs), x1 = Math.max.apply(null, xs), y0 = Math.min.apply(null, ys), y1 = Math.max.apply(null, ys);
    var w = Math.max(MIN_SPAN, (x1 - x0) * 1.3, (y1 - y0) * 1.3 * 4 / 3), h = w * 3 / 4;
    w = Math.min(w, m.w); h = Math.min(h, m.h);
    var cx = (x0 + x1) / 2, cy = (y0 + y1) / 2;
    var x = Math.max(0, Math.min(m.w - w, cx - w / 2)), y = Math.max(0, Math.min(m.h - h, cy - h / 2));
    return { x: +x.toFixed(1), y: +y.toFixed(1), w: +w.toFixed(1), h: +h.toFixed(1) };
  }

  // The menu page (approved home, owner 2026-11-21 17:53 PT): which items of the ONE config list (js/copy.js NAV_MENU) are
  // drawn and how. EVERY item with a label is drawn, in list order (the spec lists them all); an item is a LINK only when it
  // has real data behind it and a real destination, otherwise it is drawn DISABLED with "coming soon" (soon: true), never a
  // dead link and never a page that does not exist:
  //   - needsData: a link only while opts.offered[needsData] === true;
  //   - account items (Sign in / Sign up / Favorites): disabled unless opts.accounts is true AND they have a page;
  //   - destinations: page (a relative page of this site: name.html + an optional simple query; under basePath when
  //     opts.absolute, for 404.html at any depth) | biz (<basePath>/for-business/) | host (a root-relative page of the host
  //     site, a link only while basePath is set: a build on its own domain has no host site). Anything else (javascript:,
  //     //host, an absolute URL) is never a destination.
  var PAGE_RE = /^(?:[a-z0-9][a-z0-9_-]*\.html(\?[a-z0-9_=&%.-]*)?(#[a-z][a-z0-9_-]*)?|[a-z0-9][a-z0-9-]*(?:\/[a-z0-9][a-z0-9-]*)*\/(\?[a-z0-9_=&%.-]*)?(#[a-z][a-z0-9_-]*)?)$/i, HOST_RE = /^\/[a-z0-9][a-z0-9\/-]*$/;
  // The same rule as tools/page-href.js (a test keeps them equal). learn.html stays, because a learn/ directory exists.
  function cleanPageHref(p) {
    var s = String(p == null ? '' : p);
    if (/^(?:mailto:|https?:|tel:|#)/i.test(s)) return s;
    s = s.replace(/(^|\/)index\.html(?=$|[?#])/g, function (m, pre) { return pre ? pre : './'; });
    s = s.replace(/(^|\/)(?!learn\.html\b)([a-z0-9_-]+)\.html(?=$|[?#])/gi, function (m, pre, name) { return pre + name; });
    return s;
  }
  function menuItems(list, opts) {
    opts = opts || {};
    var base = opts.basePath || '', offered = opts.offered || {}, out = [];
    (list || []).forEach(function (it) {
      if (!it || !it.key || typeof it.label !== 'string' || !it.label) return;
      if (it.signedInOnly === true && opts.signedIn !== true) return;   // My business: only once signed in ...
      if (it.businessOnly === true && opts.business !== true) return;   // ... and only when the session hint says business (a menu link only: the account page asks the SERVER before it shows anything)
      if (it.visitorOnly === true && opts.signedIn === true) return;   // Sign in / Sign up for a visitor; Account / Sign out once signed in
      var href = it.report ? (typeof opts.reportHref === 'string' && /^mailto:[^\s]+$/.test(opts.reportHref) ? opts.reportHref : null)
        : it.biz ? base + '/for-business/'
        : (typeof it.page === 'string' && PAGE_RE.test(it.page)) ? cleanPageHref(opts.absolute ? base + '/' + it.page : it.page)
        : (base && typeof it.host === 'string' && HOST_RE.test(it.host)) ? it.host : null;
      var r = { key: it.key, label: it.label, group: it.group || 0, icon: it.icon || '', pill: it.pill || '', account: !!it.account };
      var live = it.account ? (opts.accounts === true && !!href) : (!!href && (!it.needsData || offered[it.needsData] === true));
      if (live) r.href = href; else { r.disabled = true; r.soon = true; }
      out.push(r);
    });
    return out;
  }

  // ---- The approved home (owner 2026-11-21 17:53 PT) ----
  // The location dropdown inside the search bar: State / County / City in ONE select. Values are "" (the whole state),
  // "county:<name>" or "city:<name>", built only from the shown listings (counties() / cities()). parseArea never trusts
  // the value: an unknown kind is the whole state.
  function areaValue(kind, name) { return kind === 'county' || kind === 'city' ? kind + ':' + String(name == null ? '' : name) : ''; }
  function parseArea(v) {
    var m = /^(county|city):(.+)$/.exec(cleanQuery(v));
    return m ? { kind: m[1], name: m[2].trim() } : { kind: 'state', name: '' };
  }
  // Is a saved / linked area one the data still has? (a remembered county that lost its last licensed listing is dropped)
  function areaKnown(data, v, now) {
    var a = parseArea(v);
    if (a.kind === 'state') return v === '' || v === 'state:CA';
    var list = a.kind === 'county' ? counties(data, now) : cities(data, now), key = a.kind === 'county' ? countyKey : norm;
    return list.some(function (x) { return key(x) === key(a.name); });
  }
  // A chosen city's centre point, from the place list (the same place key as search), or null.
  function cityPlace(data, city) {
    var k = placeKey(city);
    return ((data && data.places) || []).find(function (p) { return placeKey(p.name) === k && hasPoint(p); }) || null;
  }

  // A county's centre: the median latitude and the median longitude of that county's SHOWN listings that have real
  // coordinates (licensed(), so a held or expired row never moves it). No such row: null (no distance is invented).
  function countyCentre(data, county, now) {
    var ck = countyKey(county); if (!ck) return null;
    var pts = licensed((data && data.listings) || [], now).filter(function (l) { return countyKey(l.address && l.address.county) === ck && hasPoint(l); });
    if (!pts.length) return null;
    var med = function (xs) { xs.sort(function (a, b) { return a - b; }); var m = xs.length >> 1; return xs.length % 2 ? xs[m] : (xs[m - 1] + xs[m]) / 2; };
    return { lat: med(pts.map(function (l) { return l.lat; })), lng: med(pts.map(function (l) { return l.lng; })) };
  }

  // The filter carousel (owner 19:10 PT + Muse walk 19:22 PT: "ship the full selection set"). ONE fixed list, always drawn,
  // "Home" (no filter) first and selected by default. The set is the approved filter bar (homepage spec 15:27 PT, 12:01 PT):
  // delivery / storefront, open now, deals, and the nine categories (Retail, Delivery, Brands, Cultivation, Manufacturing,
  // Distribution, Testing Labs, Microbusiness, Services; Delivery is one chip). County / city is the location dropdown in
  // the search bar. Each chip filters the area's rows IN PLACE (filterRows) by a REAL field only; a chip with nothing behind
  // it yet (no hours, no deals, no brands) honestly shows none, it never shows invented rows.
  // Owner 2026-11-22 (joe-0045): Cultivation, Manufacturing, Distribution, Testing Labs and Microbusiness are for BUSINESS
  // accounts only. There is no business-account mode yet, so they are OFF the customer filter bar (FILTERS) but their code
  // path stays (businessOnly: true; filterRows still honours them, filtersFor('business') lists them).
  var FILTER_DEFS = [
    // Homepage layout v2 (owner, 2026-11-25), section 1: the pills are the license categories: Storefront, Delivery, Cultivation, Manufacturing, Distribution, Testing, Microbusiness,
    // Event Organizer. 'home' is "no pill pressed" (every row). Retail, Open now, Deals, Brands, Services and Events are off the customer bar (businessOnly: the code path and old
    // links stay, an old ?f= for one of them is Home); a pill is DRAWN only when a shown listing has that license type (chipsOffered).
    { key: 'home' }, { key: 'storefront' }, { key: 'delivery' }, { key: 'cultivation' }, { key: 'manufacturing' }, { key: 'distribution' },
    { key: 'testing' }, { key: 'microbusiness' }, { key: 'eventorg' },
    { key: 'retail', businessOnly: true }, { key: 'open', businessOnly: true }, { key: 'deals', businessOnly: true }, { key: 'brands', businessOnly: true },
    { key: 'services', businessOnly: true },
    // Owner 2026-11-22 (A3): "Events shows events". A row counts only when a REAL event entry (data.events[].listingId)
    // points at it, or the row carries a real 'events' category tag. No event data exists yet, so the chip says so.
    { key: 'events', businessOnly: true }
  ];
  // PILLS OFFERED: a pill is drawn only when at least one SHOWN listing really has it (the same filterRows the pill applies). Today: Storefront. Delivery appears by itself when
  // the delivery import lands; Cultivation ... Event Organizer appear when their license exports land. Nothing is drawn "to be filled later"; nothing invents data.
  function chipsOffered(data, now) {
    var rows = licensed((data && data.listings) || [], now).map(function (l) { return { listing: l, known: false }; });
    return FILTERS.filter(function (k) { return k !== 'home' && filterRows(data, rows, k).length > 0; });
  }
  // ---- the 2-row search bar's chips (Joe 2026-11-26): MULTI-select, Weedmaps style. A chip is LIT only when real data backs it (chipsLit); the rest stay visible but inactive. ----
  // Semantics: the TYPE chips (storefront, delivery, and the five license categories) are OR'd (a visitor who ticks Storefronts and Delivery wants both kinds); the ATTRIBUTE chips
  // (open now, pickup, deals, medical, recreational) are AND'd on top, each narrowing the list. Business categories live in their own files (county-only rows, data/business/<county>.json):
  // the caller loads them for the active county and passes them as bizRows.
  var CHIP_KEYS = ['open', 'storefront', 'delivery', 'deals', 'medical', 'recreational', 'pickup', 'cultivation', 'manufacturing', 'distribution', 'testing', 'microbusiness'];
  // dropdown chips (Products, Brand): drawn after Curbside pickup, each opens a list of REAL options. The listing data has none today (no product or brand fields), so the options are empty and the chips stay dimmed + aria-disabled; nothing is invented.
  var DROPDOWN_CHIPS = ['products', 'brands'];
  function dropdownOptions(data, key) { var v = data && (key === 'products' ? data.products : key === 'brands' ? data.brandOptions : null); return Array.isArray(v) ? v.filter(function (x) { return typeof x === 'string' && x.trim(); }) : []; }
  var CHIP_RETAIL = ['storefront', 'delivery'], CHIP_BIZ = ['cultivation', 'manufacturing', 'distribution', 'testing', 'microbusiness'];
  function chipKeys(v) {   // 'open,delivery' -> ['open','delivery'] (known keys only, each once, in the bar's order); anything else is dropped
    var want = {}; String(v == null ? '' : v).split(',').forEach(function (k) { k = String(k).trim().toLowerCase(); if (CHIP_KEYS.indexOf(k) >= 0) want[k] = 1; });
    return CHIP_KEYS.filter(function (k) { return want[k]; });
  }
  function designationHas(l, word) { return !!l && typeof l.designation === 'string' && l.designation.indexOf(word) >= 0; }
  function chipAttr(key, r, ctx) {   // an ATTRIBUTE chip against one result row ({ listing, open, known })
    var l = r && r.listing; if (!l) return false;
    switch (key) {
      case 'open': return r.known !== false && hoursKnown(l) && r.open === true;
      case 'pickup': return l.pickup === true;
      case 'deals': return !!(ctx && ctx.dealIds && ctx.dealIds[l.id]);
      case 'medical': return designationHas(l, 'Medicinal');
      case 'recreational': return designationHas(l, 'Adult-Use');
      default: return false;
    }
  }
  function chipCtx(data) { var o = {}; ((data && Array.isArray(data.deals)) ? data.deals : []).forEach(function (d) { if (d && typeof d.listingId === 'string') o[d.listingId] = 1; }); return { dealIds: o }; }
  function filterRowsMulti(data, results, keys, bizRows) {
    var ks = chipKeys((keys || []).join(',')), rows = results || [];
    if (!ks.length) return rows.slice();
    var ctx = chipCtx(data), retail = ks.filter(function (k) { return CHIP_RETAIL.indexOf(k) >= 0; }), biz = ks.filter(function (k) { return CHIP_BIZ.indexOf(k) >= 0; }),
      attrs = ks.filter(function (k) { return CHIP_RETAIL.indexOf(k) < 0 && CHIP_BIZ.indexOf(k) < 0; });
    var attrsOk = function (r) { return attrs.every(function (k) { return chipAttr(k, r, ctx); }); };
    var out = [];
    if (retail.length || !biz.length) rows.forEach(function (r) {
      var l = r.listing;
      if (retail.length && !retail.some(function (k) { return k === 'storefront' ? !!l.storefront : l.delivery === true; })) return;
      if (attrsOk(r)) out.push(r);
    });
    if (biz.length) (bizRows || []).forEach(function (r) { if (biz.indexOf(r.listing.category) >= 0 && attrsOk(r)) out.push(r); });
    return out;
  }
  // which chips real data backs: storefront / delivery / open / deals / medical / recreational / pickup from the shown rows; a license category from the business summary (data/business-summary.json)
  function chipsLit(data, now, summary) {
    var rows = licensed((data && data.listings) || [], now).map(function (l) { return { listing: l, known: false }; }), ctx = chipCtx(data), lit = {};
    lit.storefront = rows.some(function (r) { return !!r.listing.storefront; });
    lit.delivery = deliveryOffered(data, now);
    lit.open = openNowOffered(data, now);
    lit.pickup = rows.some(function (r) { return r.listing.pickup === true; });
    lit.deals = rows.some(function (r) { return !!ctx.dealIds[r.listing.id]; });
    lit.medical = rows.some(function (r) { return designationHas(r.listing, 'Medicinal'); });
    lit.recreational = rows.some(function (r) { return designationHas(r.listing, 'Adult-Use'); });
    var cats = summary && typeof summary === 'object' && summary.categories && typeof summary.categories === 'object' ? summary.categories : {};   // a missing or broken summary lights none
    CHIP_BIZ.forEach(function (k) { var c = cats[k]; lit[k] = !!c && typeof c.count === 'number' && isFinite(c.count) && c.count > 0; });
    return CHIP_KEYS.filter(function (k) { return lit[k]; });
  }
  // the location cascade (State -> County -> City) from the shown rows: one state, its counties, each county's cities (a delivery service has a county and no city)
  function locationTree(data, now) {
    var rows = licensed((data && data.listings) || [], now), by = {}, name = {};
    rows.forEach(function (l) {
      var a = l.address || {}, ck = countyKey(a.county); if (!ck) return;
      if (!by[ck]) { by[ck] = {}; name[ck] = String(a.county).trim().replace(/\s+county$/i, ''); }
      var c = String(a.city || '').trim(); if (c) by[ck][placeKey(c)] = by[ck][placeKey(c)] || c;
    });
    var counties = Object.keys(by).sort().map(function (k) { return { key: k, name: name[k], cities: Object.keys(by[k]).map(function (x) { return by[k][x]; }).sort(function (a, b) { return a.localeCompare(b); }) }; });
    return { state: 'California', counties: counties };
  }
  function filtersFor(mode) { return FILTER_DEFS.filter(function (d) { return mode === 'business' || !d.businessOnly; }).map(function (d) { return d.key; }); }
  var FILTERS = filtersFor('customer');        // the customer filter bar
  var ALL_FILTERS = filtersFor('business');    // every key filterRows understands (the business set included)
  var BUSINESS_FILTERS = FILTER_DEFS.filter(function (d) { return d.businessOnly; }).map(function (d) { return d.key; });
  // license-type words (the state's own licenseType text) for the license categories
  var LICENSE_CAT = { retail: /retail/i, cultivation: /cultivat|nursery|processor/i, manufacturing: /manufactur/i, distribution: /distribut/i, testing: /testing/i, microbusiness: /microbusiness/i, eventorg: /event organizer/i };
  // FILTER HONESTY (Muse via Grok 2026-11-25): the category tags of a listing for the LICENSE categories (retail, cultivation,
  // manufacturing, distribution, testing, microbusiness) come from its state license type and from nothing else: a data tag can
  // never add one the license type does not have, so a chip returns only true matches. The other keys (brands, services, events,
  // ...) have no license type behind them: only a real tag or a real entry counts, and with none the chip honestly shows none.
  function licenseCategories(type) {
    var out = [];
    if (typeof type !== 'string') return out;
    Object.keys(LICENSE_CAT).forEach(function (k) { if (LICENSE_CAT[k].test(type)) out.push(k); });
    return out;
  }
  // every category tag a listing really has: the license ones derived from its license type + the other real tags on the row
  function categoriesOf(l) {
    var out = licenseCategories(l && l.licenseType);
    ((l && Array.isArray(l.categories)) ? l.categories : []).forEach(function (c) { if (typeof c === 'string' && !LICENSE_CAT[c] && out.indexOf(c) < 0) out.push(c); });
    return out;
  }
  function filterMatch(key, r, dealIds, eventIds) {
    var l = r && r.listing; if (!l) return false;
    if (LICENSE_CAT[key]) return licenseCategories(l.licenseType).indexOf(key) >= 0;   // the license type is the only source (see above)
    var cats = Array.isArray(l.categories) ? l.categories : [];
    if (cats.indexOf(key) >= 0) return true;   // a real non-license category tag on the row (none today)
    switch (key) {
      case 'storefront': return !!l.storefront;
      case 'delivery': return l.delivery === true;
      case 'open': return r.known !== false && hoursKnown(l) && r.open === true;
      case 'deals': return !!dealIds[l.id];
      case 'events': return !!eventIds[l.id];
      default: return false;
    }
  }
  // The rows a chip keeps (results = search() rows). "home" or an unknown key = every row. Deals / Events: only listings a
  // REAL deal / event entry (data.deals[].listingId, data.events[].listingId) points at.
  function filterRows(data, results, key) {
    var rows = results || [];
    if (key === 'home' || ALL_FILTERS.indexOf(key) < 0) return rows.slice();
    var ids = function (k) {
      var o = {};
      ((data && Array.isArray(data[k])) ? data[k] : []).forEach(function (d) { if (d && typeof d.listingId === 'string') o[d.listingId] = 1; });
      return o;
    };
    var dealIds = ids('deals'), eventIds = ids('events');
    return rows.filter(function (r) { return filterMatch(key, r, dealIds, eventIds); });
  }
  // the chip a ?f= value selects on the CUSTOMER bar; a business-only key (or anything unknown) is Home
  function filterKey(k) { return FILTERS.indexOf(k) >= 0 ? k : 'home'; }

  // The home rows that need content FMW does not have yet: ads (16:9), deals, categories (1:1 tiles) and featured
  // (brands / businesses / events). Each row is drawn ONLY from real entries in the data file (data.ads, data.deals,
  // data.categories, data.featured); today none exist, so every one of these rows stays hidden. An entry counts only with a
  // label and a same-site image (img/..., the CSP's img-src 'self'); a link must be a page of this site or https.
  // Nothing here invents a deal, a brand, a price or a photo. No ranking-by-rating row and no paid-placement slot exist.
  var PROMO_ROWS = ['ads', 'deals', 'categories', 'featured'];
  // SB 378 (B&P 22943): a placement (an Ads or Featured entry) must carry the seller's state license number. Without a
  // well-formed number the entry is dropped, so a row can never turn on with an unlicensed or number-less placement.
  var PLACEMENT_ROWS = ['ads', 'featured'];
  var PLACEMENT_LIC_RE = /^C\d{1,2}-\d{7}-LIC$/;
  var IMG_RE = /^img\/[a-z0-9][a-z0-9_\/-]*\.(png|jpe?g|webp|svg)$/i;
  function promoRows(data) {
    var out = {};
    PROMO_ROWS.forEach(function (k) {
      var raw = data && Array.isArray(data[k]) ? data[k] : [], placement = PLACEMENT_ROWS.indexOf(k) >= 0;
      out[k] = raw.filter(function (e) {
        return !!e && (!placement || (typeof e.license === 'string' && PLACEMENT_LIC_RE.test(e.license.trim()))) && typeof e.label === 'string' && e.label.trim() !== '' && typeof e.image === 'string' && IMG_RE.test(e.image) &&
          (e.href == null || (typeof e.href === 'string' && (PAGE_RE.test(e.href) || /^https:\/\/[a-z0-9.-]+(\/[^\s]*)?$/i.test(e.href))));
      }).map(function (e) { var o = { label: e.label.trim(), image: e.image, href: e.href || null }; if (placement) o.license = e.license.trim(); return o; });
    });
    return out;
  }

  // The Categories row (owner 17:25 PT: a 1:1 single-row carousel; 17:44 PT row 6) drawn from REAL listing data: one
  // tile per CUSTOMER category that has at least one shown row in the current area (filterRows, the same rule as the
  // chip it opens). No row behind a category = no tile; no tile at all = the row stays hidden. No counts, no images
  // that do not exist: each tile is the category's own colour + pattern + icon, drawn in the page.
  var CATEGORY_TILES = [
    { key: 'storefront', icon: 'store' }, { key: 'delivery', icon: 'truck' }   // v2: Brands / Services / Events are no longer customer filters, so they are no tiles either
  ];
  function categoryTiles(data, results) {
    return CATEGORY_TILES.filter(function (t) { return filterRows(data, results, t.key).length > 0; }).map(function (t) { return { key: t.key, icon: t.icon }; });
  }

  // The six lines of a listing card, in order, unnumbered and unlabelled (approved spec item 8). Plain strings (shown with
  // textContent). r = one search() row; C = js/copy.js.
  //   1 name | 2 rating + distance (rating only when the row has a real 0-5 number; distance only when a location is
  //   known; '' when neither) | 3 hours | 4 address (delivery-only: the city only, the Privacy page's rule) |
  //   5 "Storefront" / "Delivery" + county | 6 the license number (the page draws a green check mark before it).
  // No trust-badge word is ever produced here: line 6 is the plain license number.
  // LICENSE STRIP (Muse 03:04 card + 04:04 strip, via Grok 2026-11-25): the license number, its state status and its expiry date, from the fields a
  // listing already has (license, licenseStatus, licenseExpires): no new query, no new data. Only the two statuses a page ever shows are named
  // ("Active license"; "About to Expire" is still an active license); anything else, or a missing / impossible date, is said plainly as "not on file",
  // never guessed. Discovery wording only, and no ordering language.
  function licenseStrip(l) {
    var st = l && l.licenseStatus, status = st === 'Active' || st === 'About to Expire' ? st : '';
    var m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String((l && l.licenseExpires) || '')), expires = '', shortDate = '';
    if (m) {
      var y = +m[1], mo = +m[2], da = +m[3], d = new Date(Date.UTC(y, mo - 1, da));
      if (d.getUTCFullYear() === y && d.getUTCMonth() === mo - 1 && d.getUTCDate() === da) {   // e.g. 2026-02-30 is no date
        expires = MONTHS[mo - 1] + ' ' + da + ', ' + y; shortDate = mo + '/' + da + '/' + String(y).slice(2);
      }
    }
    return { number: (l && typeof l.license === 'string') ? l.license.trim() : '', status: status, expires: expires, short: shortDate };
  }
  // the one line: "<status> \u00b7 <expiry>", each part replaced by its own plain "not on file" words when missing
  function licenseStripText(s, C) {
    return (s.status === 'Active' ? C.stripActive : s.status === 'About to Expire' ? C.stripSoon : C.stripNoStatus) + ' \u00b7 ' + (s.expires ? C.stripUntil(s.expires) : C.stripNoExpiry);
  }
  // The CARD version of the strip (NEXUS2 2026-11-25: a card line is nowrap + ellipsis and only ~144 px wide on a 320 px phone, so the long wording clipped its own date).
  // Short words, a numeric date, at most ~22 characters; the full wording stays on the listing page.
  function licenseStripCardText(s, C) {
    if (s.status !== 'Active' && s.status !== 'About to Expire') return C.stripCardNoStatus;
    var soon = s.status === 'About to Expire';
    return s.short ? (soon ? C.stripCardSoon(s.short) : C.stripCardActive(s.short)) : (soon ? C.stripCardSoonNoDate : C.stripCardActiveNoDate);
  }
  // JOE'S LEAFLY-STYLE CARD (2026-11-26): the only rows a card shows, read from the SAME listing fields the owner editor writes. Real data only: nothing here is ever a placeholder.
  //   1 placement number + name | 2 licence type, City ST, whole miles (miles only when a location is known) | 3 rating + count and deals (only when real) |
  //   4 today's hours: Open / Closed (only when the record has real hours) | 5 Pickup / Delivery as offered | 6 REC / MED badge from the state designation (top right)
  // ONE card per business: rows with the same name, county and kind (storefront / delivery) are one business holding several licenses (a REC license and a MED license, e.g. 710 Labs in Los Angeles County). The merged row keeps the FIRST row's listing
  // (its page and license), lists every designation, and notes how many licenses it covers; different counties or kinds stay separate. Order is kept (the merged card sits where its first row was).
  function mergeByBusiness(rows) {
    var out = [], at = Object.create(null);
    (rows || []).forEach(function (r) {
      var l = r && r.listing; if (!l) { out.push(r); return; }
      var a = (l.address && typeof l.address === 'object') ? l.address : {}, key = [prettyName(l.name).toLowerCase(), String(a.county || '').toLowerCase(), l.storefront ? 's' : 'd', l.storefront ? String(a.street || a.city || '').toLowerCase() : ''].join('|');
      if (at[key] === undefined) { at[key] = out.length; var c = {}; Object.keys(r).forEach(function (k) { c[k] = r[k]; }); c.designations = [l.designation]; c.licenseCount = 1; out.push(c); return; }
      var m = out[at[key]]; m.designations.push(l.designation); m.licenseCount += 1;
    });
    return out;
  }
  function cardModel(r, C, index) {
    var l = r.listing, a = (l.address && typeof l.address === 'object') ? l.address : {}, s = function (v) { return typeof v === 'string' ? v.trim() : ''; };
    var type = (l.category && C.industryCat && C.industryCat[l.category]) || kindText(l, C);   // the SHORT type: Storefront, Delivery, Cultivation, Manufacturing ... (owner 2026-11-26)
    var st = s(a.state) || 'CA', place = l.storefront && s(a.city) ? s(a.city) + ', ' + st : (s(a.county) ? C.countyName(s(a.county).replace(/\s+county$/i, '')) + ', ' + st : '');
    var dist = typeof r.miles === 'number' && isFinite(r.miles) ? C.cardMiles(Math.round(r.miles)) : '';
    var rating = (typeof l.rating === 'number' && isFinite(l.rating) && l.rating >= 1 && l.rating <= 5 && l.ratingCount >= 1 && Math.floor(l.ratingCount) === l.ratingCount) ? C.cardRating(l.rating, l.ratingCount) : '';
    var nDeals = Array.isArray(l.deals) ? l.deals.length : (typeof l.dealCount === 'number' && l.dealCount >= 1 && Math.floor(l.dealCount) === l.dealCount ? l.dealCount : 0);
    var hours = r.known === false || !hoursKnown(l) ? '' : r.open ? 'open' : 'closed';
    var offers = []; if (l.pickup === true) offers.push(C.cardPickup); if (l.delivery === true) offers.push(C.cardDelivery);
    var badge = [];   // REC / MED from the state's designation; a merged business (mergeByBusiness) carries every designation of its licenses
    (Array.isArray(r.designations) && r.designations.length ? r.designations : [l.designation]).forEach(function (d) { var b = d === 'Adult-Use' ? ['REC'] : d === 'Medicinal' ? ['MED'] : d === 'Adult-Use and Medicinal' ? ['REC', 'MED'] : []; b.forEach(function (x) { if (badge.indexOf(x) < 0) badge.push(x); }); });
    badge.sort(function (a, b) { return a === b ? 0 : a === 'REC' ? -1 : 1; });
    return { rank: typeof index === 'number' && index >= 1 ? C.cardRank(index) : '', name: prettyName(l.name), line2: [type, place].filter(Boolean).join(' \u00b7 '), dist: dist,
      rating: rating, deals: nDeals ? C.cardDeals(nDeals) : '', hours: hours, offers: offers, badge: badge };
  }
  // The three card facts that the listing page (the profile) shows too. ONE implementation each, read by cardLines AND profileFacts, so the card and the profile can
  // never word or compute the same fact differently (Grok 2026-11-25: the profile is a pure read of the same record as the card; Muse checks card vs profile field by field).
  function ratingText(l, C) { return (typeof l.rating === 'number' && isFinite(l.rating) && l.rating >= 0 && l.rating <= 5) ? C.rating(l.rating) : ''; }
  function kindText(l, C) { return l.storefront && l.delivery === true ? C.kindBoth : l.storefront ? C.kindStorefront : l.delivery === true ? C.kindDelivery : C.kindNone; }
  function countyText(l, C) {
    var a = (l.address && typeof l.address === 'object') ? l.address : {};
    return typeof a.county === 'string' && a.county.trim() ? C.countyName(a.county.trim().replace(/\s+county$/i, '')) : '';
  }
  // The state's designation tag of a delivery row (Adult-Use, Medicinal or both); '' for anything else. Never invented.
  function designationText(l, C) { return l && (l.designation === 'Adult-Use' || l.designation === 'Medicinal' || l.designation === 'Adult-Use and Medicinal') ? C.designationText(l.designation) : ''; }
  function cardLines(r, C) {
    var l = r.listing, a = (l.address && typeof l.address === 'object') ? l.address : {};
    var two = [];
    var rt = ratingText(l, C); if (rt) two.push(rt);
    if (typeof r.miles === 'number' && isFinite(r.miles)) two.push(C.miles(r.miles));
    var hours = r.known === false || !hoursKnown(l) ? '' : r.open ? C.openUntil(fmtTime(r.until)) : C.closed;   // no hours data: nothing is shown (an empty "Hours not listed" on every card was noise)
    var al = addressLines(l), addr = r.countyNote === true ? C.deliveryCountyNote(countyText(l, C)) : al.note === 'deliveryCounty' ? (designationText(l, C) || C.addressNone) : al.lines.length ? (l.storefront && al.lines.length === 2 ? al.lines[0] + ', ' + cityOf(l) : al.lines[0]) : C.addressNone;
    var county = countyText(l, C);
    return [prettyName(l.name), two.join(' \u00b7 '), hours, addr, kindText(l, C) + (county ? ' \u00b7 ' + county : ''), String(l.license || '')];
  }
  // The profile (listing page) facts: a pure read of the SAME listing record the card is drawn from, through the same helpers. Every field the card shows
  // that is not distance or open-now (those depend on where and when you look) is here with the same words.
  function profileFacts(l, C) {
    var strip = licenseStrip(l);
    return { name: prettyName(l.name), rating: ratingText(l, C), kind: kindText(l, C), county: countyText(l, C), license: String(l.license || ''),
      address: addressLines(l), designation: designationText(l, C), strip: licenseStripText(strip, C), cardStrip: licenseStripCardText(strip, C) };
  }

  // ---- SEO (1.0 cut, KODE/Grok 2026-11-24): what the search engines read. Pure functions; pages.js writes the result into the head. ----
  // Listing: title, description, canonical URL and JSON-LD LocalBusiness (name, address as the page shows it: delivery-only = city only,
  // the license number as an identifier, the official state record as sameAs, geo for storefronts only, hours only when usable). Nothing
  // that the page does not already show publicly. base = the page's origin + basePath.
  var SCHEMA_CONTEXT = 'https:' + '//schema.org';   // a JSON-LD vocabulary identifier, never fetched (the host-scan guard allows only this one)
  // clean = the canonical is the extensionless form (/listing?id=... on the apex), which is what the own-domain host serves without a redirect
  function seoListing(l, base, clean, slug) {   // slug (optional): the opaque slug (js/listing-slug.js); the canonical and the JSON-LD url then name listing?s=<slug>, else listing?id=<id> as before
    var self = base + (clean ? '/listing?' : '/listing.html?') + (typeof slug === 'string' && /^l[a-z2-7]{10}$/.test(slug) ? 's=' + slug : 'id=' + encodeURIComponent(l.id));
    var al = addressLines(l), a = (l && l.address) || {}, rec = dccRecordUrl(l && l.license);
    var city = cityOf(l), name = prettyName(String((l && l.name) || '').trim());
    // a record with only a county (every cultivation / manufacturing / distribution / testing / microbusiness licence) says the county in its title and description; the JSON-LD address stays city-only (real data only)
    var county = typeof a.county === 'string' && a.county.trim() ? a.county.trim().replace(/\s+county$/i, '') + ' County' : '', where = city || county;
    var kindWord = l.storefront && l.delivery ? 'storefront and delivery' : l.delivery === true ? 'delivery' : l.storefront ? 'storefront' : 'business';
    var d = {
      '@context': SCHEMA_CONTEXT, '@type': 'LocalBusiness', name: name, url: self,
      identifier: { '@type': 'PropertyValue', name: 'California cannabis license number', value: String(l.license || '') }
    };
    if (al.lines.length && city) {
      d.address = { '@type': 'PostalAddress', addressLocality: city, addressRegion: String(a.state || 'CA') };
      if (l.storefront && al.note === null) { d.address.streetAddress = al.lines[0]; if (a.zip) d.address.postalCode = String(a.zip); }
    }
    if (l.storefront && typeof l.lat === 'number' && typeof l.lng === 'number' && isFinite(l.lat) && isFinite(l.lng)) d.geo = { '@type': 'GeoCoordinates', latitude: l.lat, longitude: l.lng };
    if (rec) d.sameAs = [rec];
    if (hoursKnown(l)) {
      var spec = [];
      WEEK.forEach(function (k) { (l.hours[k] || []).forEach(function (r) { spec.push({ '@type': 'OpeningHoursSpecification', dayOfWeek: DAY_FULL[k], opens: r[0], closes: r[1] }); }); });
      if (spec.length) d.openingHoursSpecification = spec;
    }
    return {
      title: name + (where ? ' · ' + where : '') + ' · Find My Weed',
      description: name + ' is a state-licensed cannabis ' + kindWord + (where ? ' in ' + where + ', California' : ' in California') + '. License ' + (l.license || '') + ', with a link to the official state record. Cannabis is for adults 21+.',
      canonical: self, jsonLd: d
    };
  }
  var DAY_FULL = { mon: 'Monday', tue: 'Tuesday', wed: 'Wednesday', thu: 'Thursday', fri: 'Friday', sat: 'Saturday', sun: 'Sunday' };
  // City landing view (index.html?area=city:<name>): unique title, heading and intro from the data; count = shown listings in that city.
  function seoCity(name, count, base, clean) {
    var n = String(name || '').trim();
    return {
      title: 'Licensed cannabis businesses in ' + n + ', CA · Find My Weed',
      description: count + ' state-licensed cannabis ' + (count === 1 ? 'business' : 'businesses') + ' in ' + n + ', California, each with its license number and a link to the official state record. Cannabis is for adults 21+.',
      heading: 'Licensed cannabis businesses in ' + n,
      intro: count + ' state-licensed ' + (count === 1 ? 'business is' : 'businesses are') + ' listed in ' + n + ', California. Every listing shows its license number and links to the official state record.',
      canonical: base + (clean ? '/?area=' : '/index.html?area=') + encodeURIComponent('city:' + n)
    };
  }
  // The URLs for sitemap.xml beyond the static pages: every shown listing (tools/build-site.js writes them; the county / category pages come from tools/county-pages.js).
  function sitemapPaths(data, now) {
    var out = [];
    licensed((data && data.listings) || [], now).forEach(function (l) { out.push('listing.html?id=' + encodeURIComponent(l.id)); });
    // no city views here any more: since the home became listless (2026-11-26) a city view is kept out of the index and its canonical is the home; a sitemap lists only indexable canonical pages
    return out;
  }

  var api = { prettyName: prettyName, bizNameMatches: bizNameMatches, cityTiles: cityTiles, DROPDOWN_CHIPS: DROPDOWN_CHIPS, dropdownOptions: dropdownOptions, CHIP_KEYS: CHIP_KEYS, chipKeys: chipKeys, filterRowsMulti: filterRowsMulti, chipsLit: chipsLit, locationTree: locationTree, menuOffered: menuOffered, countyOfPlace: countyOfPlace, deliveryInCityCounty: deliveryInCityCounty, deliveryCityRows: deliveryCityRows, seoListing: seoListing, seoCity: seoCity, sitemapPaths: sitemapPaths, DEFAULT_TZ: DEFAULT_TZ, hasPoint: hasPoint, CA_BOX: CA_BOX, MAP_W: MAP_W, MAP_H: MAP_H, project: project, deliveryPoint: deliveryPoint, mapDots: mapDots, pinCategory: pinCategory, brandIcon: brandIcon, PIN_CATS: ['retail', 'events', 'services'], categoryTiles: categoryTiles, CATEGORY_TILES: CATEGORY_TILES.slice(), mapView: mapView, hoursKnown: hoursKnown, openNowOffered: openNowOffered, deliveryOffered: deliveryOffered, storefrontOffered: storefrontOffered, menuItems: menuItems, cleanPageHref: cleanPageHref, areaValue: areaValue, parseArea: parseArea, areaKnown: areaKnown, cityPlace: cityPlace, countyCentre: countyCentre, FILTERS: FILTERS.slice(), BUSINESS_FILTERS: BUSINESS_FILTERS.slice(), filtersFor: filtersFor, mapName: mapName, licenseStrip: licenseStrip, licenseStripText: licenseStripText, licenseStripCardText: licenseStripCardText, filterRows: filterRows, licenseCategories: licenseCategories, categoriesOf: categoriesOf, filterKey: filterKey, promoRows: promoRows, PROMO_ROWS: PROMO_ROWS.slice(), PLACEMENT_ROWS: PLACEMENT_ROWS.slice(), cardLines: cardLines, nameIds: nameIds, nameCountyKeys: nameCountyKeys, nameMatch: nameMatch, nameKey: nameKey, profileFacts: profileFacts, ratingText: ratingText, kindText: kindText, countyText: countyText, placeholderName: placeholderName, cities: cities, counties: counties, countyKey: countyKey, topCounty: topCounty, filtersOffered: filtersOffered, areaTiles: areaTiles, chipsOffered: chipsOffered, rails: rails, RAILS: RAILS.slice(), today: today, classify: classify, loadData: loadData, orderCards: orderCards, isPaid: isPaid, countyFileKey: countyFileKey, lightListing: lightListing, assembleHome: assembleHome, areaCountyKeys: areaCountyKeys, loadPart: loadPart, fetchOf: fetchOf, licensed: licensed, licenseLive: licenseLive, findPlace: findPlace, miles: miles, localTime: localTime, openState: openState, fmtTime: fmtTime, weekHours: weekHours, search: search, byId: byId, safeUrl: safeUrl, addressLines: addressLines, cityOf: cityOf, placeKey: placeKey, queryKey: queryKey, PREFIX_MIN: PREFIX_MIN, inPlace: inPlace, cleanQuery: cleanQuery, MAX_QUERY: MAX_QUERY, SHOWN_STATUS: SHOWN_STATUS.slice(),
    dccRecordUrl: dccRecordUrl, directionsUrl: directionsUrl, monogram: monogram, cardModel: cardModel, mergeByBusiness: mergeByBusiness, abbreviate: abbreviate, licenseCheck: licenseCheck, DCC_SEARCH: DCC_SEARCH, STALE_DAYS: STALE_DAYS,
    reportCheck: reportCheck, REPORT_REASONS: REPORT_REASONS.slice(), REPORT_MAX: REPORT_MAX };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.FMW = api;
})(typeof window !== 'undefined' ? window : globalThis);
