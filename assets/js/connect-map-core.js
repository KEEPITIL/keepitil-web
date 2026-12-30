/* KEEPITIL Connect "Maps": the pure part (no DOM, no network, no Leaflet), so it is unit-tested in node.
   Positions come from a bundled table of city centres: a listing's saved city / location text is looked up here, so nothing is geocoded
   over the network and the visitor's own location is never involved. Listings whose text matches no city simply have no pin
   (the map says how many). Many listings share a city centre, so each gets a small deterministic offset (spread) to stay tappable. */
(function (root) {
  'use strict';
  /* [name, state, lat, lng, ...aliases] */
  var CITIES = [
    ['Anaheim', 'CA', 33.8366, -117.9143], ['Atlanta', 'GA', 33.749, -84.388], ['Austin', 'TX', 30.2672, -97.7431],
    ['Baltimore', 'MD', 39.2904, -76.6122], ['Boston', 'MA', 42.3601, -71.0589], ['Brooklyn', 'NY', 40.6782, -73.9442],
    ['Charlotte', 'NC', 35.2271, -80.8431], ['Chicago', 'IL', 41.8781, -87.6298], ['Columbus', 'OH', 39.9612, -82.9988],
    ['Dallas', 'TX', 32.7767, -96.797], ['Denver', 'CO', 39.7392, -104.9903], ['Detroit', 'MI', 42.3314, -83.0458],
    ['Houston', 'TX', 29.7604, -95.3698], ['Kansas City', 'MO', 39.0997, -94.5786], ['Las Vegas', 'NV', 36.1699, -115.1398],
    ['Long Beach', 'CA', 33.7701, -118.1937], ['Los Angeles', 'CA', 34.0522, -118.2437, 'la', 'l.a.'], ['Miami', 'FL', 25.7617, -80.1918],
    ['Minneapolis', 'MN', 44.9778, -93.265], ['Nashville', 'TN', 36.1627, -86.7816], ['New Orleans', 'LA', 29.9511, -90.0715],
    ['New York', 'NY', 40.7128, -74.006, 'nyc', 'new york city', 'manhattan'], ['Oakland', 'CA', 37.8044, -122.2712],
    ['Orlando', 'FL', 28.5383, -81.3792], ['Philadelphia', 'PA', 39.9526, -75.1652, 'philly'], ['Phoenix', 'AZ', 33.4484, -112.074],
    ['Pittsburgh', 'PA', 40.4406, -79.9959], ['Portland', 'OR', 45.5152, -122.6784], ['Raleigh', 'NC', 35.7796, -78.6382],
    ['Sacramento', 'CA', 38.5816, -121.4944], ['San Antonio', 'TX', 29.4241, -98.4936], ['San Diego', 'CA', 32.7157, -117.1611],
    ['San Francisco', 'CA', 37.7749, -122.4194, 'sf'], ['San Jose', 'CA', 37.3382, -121.8863], ['Santa Ana', 'CA', 33.7455, -117.8677],
    ['Seattle', 'WA', 47.6062, -122.3321], ['St. Louis', 'MO', 38.627, -90.1994, 'st louis', 'saint louis'], ['Tampa', 'FL', 27.9506, -82.4572],
    ['Washington', 'DC', 38.9072, -77.0369, 'washington dc', 'washington d.c.', 'dc'],
    /* Orange County and the cities around it (where most current listings are) */
    ['Garden Grove', 'CA', 33.7739, -117.9414], ['Irvine', 'CA', 33.6846, -117.8265], ['Fullerton', 'CA', 33.8704, -117.9243],
    ['Huntington Beach', 'CA', 33.6603, -117.9992], ['Costa Mesa', 'CA', 33.6411, -117.9187], ['Newport Beach', 'CA', 33.6189, -117.9289],
    ['Orange', 'CA', 33.7879, -117.8531], ['Westminster', 'CA', 33.7514, -117.9940], ['Fountain Valley', 'CA', 33.7092, -117.9537],
    ['Buena Park', 'CA', 33.8675, -117.9981], ['Santa Monica', 'CA', 34.0195, -118.4912], ['Hollywood', 'CA', 34.0928, -118.3287],
    ['West Hollywood', 'CA', 34.09, -118.3617], ['Pasadena', 'CA', 34.1478, -118.1445], ['Riverside', 'CA', 33.9806, -117.3755],
    ['Palm Springs', 'CA', 33.8303, -116.5453], ['Santa Barbara', 'CA', 34.4208, -119.6982], ['San Bernardino', 'CA', 34.1083, -117.2898],
    ['Honolulu', 'HI', 21.3069, -157.8583], ['Salt Lake City', 'UT', 40.7608, -111.891], ['Albuquerque', 'NM', 35.0844, -106.6504],
    ['Orange County', 'CA', 33.7175, -117.8311, 'oc', 'oc ca']
  ];
  /* 2-letter code -> full name, for parsing an explicit state suffix ("New Orleans, LA", "Portland, Maine") BEFORE any city is looked up. */
  var STATE_NAMES = { al: 'alabama', ak: 'alaska', az: 'arizona', ar: 'arkansas', ca: 'california', co: 'colorado', ct: 'connecticut', de: 'delaware', dc: 'district of columbia', fl: 'florida', ga: 'georgia', hi: 'hawaii', id: 'idaho', il: 'illinois', 'in': 'indiana', ia: 'iowa', ks: 'kansas', ky: 'kentucky', la: 'louisiana', me: 'maine', md: 'maryland', ma: 'massachusetts', mi: 'michigan', mn: 'minnesota', ms: 'mississippi', mo: 'missouri', mt: 'montana', ne: 'nebraska', nv: 'nevada', nh: 'new hampshire', nj: 'new jersey', nm: 'new mexico', ny: 'new york', nc: 'north carolina', nd: 'north dakota', oh: 'ohio', ok: 'oklahoma', or: 'oregon', pa: 'pennsylvania', ri: 'rhode island', sc: 'south carolina', sd: 'south dakota', tn: 'tennessee', tx: 'texas', ut: 'utah', vt: 'vermont', va: 'virginia', wa: 'washington', wv: 'west virginia', wi: 'wisconsin', wy: 'wyoming' };
  var STATE_CODE = {};
  Object.keys(STATE_NAMES).forEach(function (c) { STATE_CODE[c] = c; STATE_CODE[STATE_NAMES[c]] = c; });
  STATE_CODE['washington dc'] = 'dc'; STATE_CODE['washington d.c.'] = 'dc'; STATE_CODE['d.c.'] = 'dc';

  function fold(s) { return String(s == null ? '' : s).toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/\s+/g, ' ').trim(); }
  var BY_NAME = {}, BY_NAME_STATE = {};
  CITIES.forEach(function (c) {
    var names = [fold(c[0])].concat(c.slice(4).map(fold));
    names.forEach(function (n) { if (!BY_NAME[n]) BY_NAME[n] = c; BY_NAME_STATE[n + '|' + c[1].toLowerCase()] = c; });
  });

  /* "Garden Grove, CA" / "Los Angeles" / "New Orleans, LA" / "Portland, Maine" / "123 Main St, Santa Ana, CA 92701" -> [lat, lng] or null.
     The state is parsed FIRST: a trailing 2-letter code or full state name (after the zip is dropped) is taken off, and then the city must exist IN THAT STATE.
     So "New Orleans, LA" is New Orleans (not Los Angeles via the alias "la"), "Baton Rouge, LA" and "Alexandria, LA" are unknown (null), and "Portland, Maine" is not Portland, OR.
     With no state in the text, the optional `state` argument (an event row's own state column) plays that part; with neither, the city name alone decides ("LA" and "NYC" are city aliases there). */
  function lookup(text, state) {
    var t = fold(text).replace(/\b\d{5}(-\d{4})?\b/g, ' ').replace(/\s+/g, ' ').trim();
    if (!/orange county/.test(t)) t = t.replace(/\bcounty\b/g, '').replace(/\s+/g, ' ').trim();
    if (!t) return null;
    var segs = t.split(/[,;|\/\u00b7\u2022]/).map(function (x) { return x.trim(); }).filter(Boolean);
    if (!segs.length) return null;
    var st = '', i;
    var last = segs[segs.length - 1];
    if (segs.length > 1 && STATE_CODE[last]) { st = STATE_CODE[last]; segs.pop(); }               // "..., LA" / "..., Maine"
    else {
      var m = /^(.*\S)\s+([a-z]{2}|[a-z]+(?: [a-z]+)?)$/.exec(last);                         // "new orleans la" / "garden grove california"
      if (m && STATE_CODE[m[2]] && (BY_NAME_STATE[m[1] + '|' + STATE_CODE[m[2]]] || segs.length > 1 || /\s/.test(m[1]))) { st = STATE_CODE[m[2]]; segs[segs.length - 1] = m[1]; }
    }
    if (!st && state) st = STATE_CODE[fold(state)] || '';
    var hit = null;
    for (i = segs.length - 1; i >= 0 && !hit; i--) hit = st ? BY_NAME_STATE[segs[i] + '|' + st] : BY_NAME[segs[i]];
    return hit ? [hit[2], hit[3]] : null;
  }

  function hash(s) { var h = 2166136261, i; s = String(s); for (i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); } return h >>> 0; }
  /* Deterministic offset inside ~3.5 km of the city centre (sunflower spiral from a hash), so the same listing always lands on the same spot and neighbours separate when you zoom. */
  function spread(latlng, id) {
    var h = hash(id), r = 0.006 + 0.03 * (((h >>> 8) % 1000) / 1000), a = ((h & 0xff) / 256) * Math.PI * 2;
    return [latlng[0] + r * Math.sin(a), latlng[1] + (r * Math.cos(a)) / Math.max(0.3, Math.cos(latlng[0] * Math.PI / 180))];
  }

  function initials(n) { return (String(n || '?').trim().split(/\s+/).slice(0, 2).map(function (w) { return w.charAt(0); }).join('').toUpperCase()) || '?'; }

  function dayKey(date, tz) {
    try { return new Intl.DateTimeFormat('en-CA', { timeZone: tz || undefined, year: 'numeric', month: '2-digit', day: '2-digit' }).format(date); }
    catch (e) { return new Intl.DateTimeFormat('en-CA', { year: 'numeric', month: '2-digit', day: '2-digit' }).format(date); }
  }
  /* A ticket link is an http(s) URL on a known ticketing host, or one whose path is a tickets page: any other URL (a venue's home page, a social profile) is not a ticket link. */
  var TICKET_HOSTS = ['seatgeek.com', 'ticketmaster.com', 'livenation.com', 'axs.com', 'eventbrite.com', 'dice.fm', 'etix.com', 'tixr.com', 'ticketweb.com', 'stubhub.com', 'vividseats.com', 'posh.vip', 'ra.co', 'shotgun.live', 'universe.com', 'eventim.com', 'tickettailor.com', 'ticketleap.com', 'ticketfly.com', 'seetickets.com', 'tickets.com'];
  function isTicketLink(u) {
    var url;
    try { url = new URL(String(u == null ? '' : u).trim()); } catch (e) { return false; }
    if (url.protocol !== 'https:' && url.protocol !== 'http:') return false;
    var host = url.hostname.toLowerCase().replace(/^www\./, '');
    if (TICKET_HOSTS.some(function (h) { return host === h || host.endsWith('.' + h); })) return true;
    return /(^|\/)tickets?(\/|$)/i.test(url.pathname);
  }
  /* An on-site link only: one leading slash, then not another slash or a backslash ("//host", "/\\host" and "/\/host" are all protocol-relative to a browser), no control characters. */
  function internalPath(h) { h = String(h == null ? '' : h); return /^\/(?![\/\\])[^\\\u0000-\u001f\s]*$/.test(h) ? h : ''; }

  /* Real data only: Tonight = starts on today's date in the event's own time zone (and has not ended); This week = within the next 7 days; Tickets = the row carries a ticket link. */
  function eventBadges(e, now) {
    var out = [], start = new Date(e && e.starts_at), n = now || new Date();
    if (!e || isNaN(start)) return out;
    var end = e.ends_at ? new Date(e.ends_at) : null;
    if (end && !isNaN(end) && end < n) return out;
    var tonight = dayKey(start, e.tz) === dayKey(n, e.tz) && start.getTime() >= n.getTime() - 6 * 3600 * 1000;
    if (tonight) out.push('Tonight');
    else if (start.getTime() > n.getTime() && start.getTime() - n.getTime() <= 7 * 86400000) out.push('This week');
    if (isTicketLink(e.source_url)) out.push('Tickets link');
    return out;
  }

  /* "Springfield, IL" / ("Springfield", "Illinois") -> "springfield|il". The state comes from the explicit argument (an event row's state column) or a
     state suffix on the text (a venue's "City, ST"). A blank city or an unknown state gives '' (no key), so such places never match anything. */
  function placeKey(cityText, state) {
    var segs = fold(cityText).split(',').map(function (x) { return x.trim(); }).filter(Boolean);
    var st = state ? (STATE_CODE[fold(state)] || '') : '';
    if (segs.length > 1 && STATE_CODE[segs[segs.length - 1].replace(/\s+\d{5}(-\d{4})?$/, '')]) { var s2 = STATE_CODE[segs.pop().replace(/\s+\d{5}(-\d{4})?$/, '')]; if (!st) st = s2; else if (s2 !== st) return ''; }
    var city = segs[0] || '';
    return city && st ? city + '|' + st : '';
  }
  /* the same venue = same name AND same city AND same state; '' when any part is missing */
  function venueKey(name, cityText, state) {
    var n = fold(name), pk = placeKey(cityText, state);
    return n && pk ? n + '|' + pk : '';
  }

  /* An event is on the map until it ends: ends_at when it has one, else 6 hours after it starts (a start with no end is a night, not a day). */
  function isLive(e, now) {
    var start = new Date(e && e.starts_at); if (!e || isNaN(start)) return false;
    var end = e.ends_at ? new Date(e.ends_at) : null; if (!end || isNaN(end)) end = new Date(start.getTime() + 6 * 3600 * 1000);
    return end.getTime() >= (now || new Date()).getTime();
  }

  /* Greedy grid-free clustering in screen space. points: [{x, y, ...}]; two pins closer than radius px share one bubble. Order-stable. */
  function cluster(points, radius) {
    var out = [], r2 = radius * radius;
    points.forEach(function (p) {
      var hit = null, i, c, dx, dy;
      for (i = 0; i < out.length; i++) { c = out[i]; dx = c.x - p.x; dy = c.y - p.y; if (dx * dx + dy * dy <= r2) { hit = c; break; } }
      if (hit) { hit.items.push(p); hit.x = (hit.x * (hit.items.length - 1) + p.x) / hit.items.length; hit.y = (hit.y * (hit.items.length - 1) + p.y) / hit.items.length; }
      else out.push({ x: p.x, y: p.y, items: [p] });
    });
    return out;
  }

  /* Listings -> pins. entries: [{id, name, kind, city, state, location, ...}] -> those with a known position (+ how many had none). */
  function place(entries) {
    var pins = [], missing = 0;
    entries.forEach(function (e) {
      var ll = lookup(e.location || e.city, e.state) || (e.city && e.location ? lookup(e.city, e.state) : null);
      if (!ll) { missing++; return; }
      pins.push(Object.assign({}, e, { pos: spread(ll, e.id || e.name) }));
    });
    return { pins: pins, missing: missing };
  }

  var api = { lookup: lookup, spread: spread, initials: initials, eventBadges: eventBadges, isLive: isLive, placeKey: placeKey, venueKey: venueKey, isTicketLink: isTicketLink, internalPath: internalPath, cluster: cluster, place: place, hash: hash, CITIES: CITIES, fold: fold };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.KilConnectMapCore = api;
})(typeof window !== 'undefined' ? window : globalThis);
