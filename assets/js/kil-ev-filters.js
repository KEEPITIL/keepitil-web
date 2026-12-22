/* KEEPITIL Discover extra filters (homepage explorer, index.html): date range, price, venue, and the default area.
   Pure helpers, no DOM, so they are unit tested (assets/js/kil-ev-filters.test.mjs). Reads only fields the cards already carry:
   e.date ('YYYY-MM-DD', the event's own local date), e.price ('FREE' | '$20' | 'From $20' | 'Tickets' = the row says nothing), e.venue, e.state.
   Nothing is guessed: an event whose price is unknown is neither Free nor Paid, so the Free/Paid filters never claim what the row does not say. */
(function (root, factory) {
  var api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.KilEvFilters = api;
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  function pad(n) { return (n < 10 ? '0' : '') + n; }
  function ymd(d) { return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate()); }
  function addDays(d, n) { var x = new Date(d.getFullYear(), d.getMonth(), d.getDate() + n); return x; }

  /* [from, to] inclusive 'YYYY-MM-DD' for a date-range key, from the visitor's local "now". Unknown key -> null (no date filter).
     weekend: Friday..Sunday. Mon-Thu = the coming one; Fri-Sun = the one in progress (today through Sunday).
     week: today..today+6. month: today..last day of this calendar month. today: today only. */
  function range(key, now) {
    var d = now ? new Date(now.getFullYear(), now.getMonth(), now.getDate()) : new Date();
    var dow = d.getDay();   // 0 Sun .. 6 Sat
    if (key === 'today') return [ymd(d), ymd(d)];
    if (key === 'week') return [ymd(d), ymd(addDays(d, 6))];
    if (key === 'weekend') {
      var from = (dow === 0) ? d : (dow >= 5 ? d : addDays(d, 5 - dow));
      var to = (dow === 0) ? d : addDays(d, 7 - dow);   // the Sunday of the same week (Sun itself: today)
      return [ymd(from), ymd(to)];
    }
    if (key === 'month') return [ymd(d), ymd(new Date(d.getFullYear(), d.getMonth() + 1, 0))];
    return null;
  }
  function inRange(date, key, now) {
    var r = range(key, now); if (!r) return true;
    var s = String(date || '').slice(0, 10);
    return s >= r[0] && s <= r[1];
  }

  /* 'free' | 'paid' | '' (unknown) from the card's price label. */
  function priceKind(price) {
    var p = String(price || '').trim();
    if (!p) return '';
    if (/^free$/i.test(p)) return 'free';
    if (/\d/.test(p) && !/^\$?0(\.0+)?$/.test(p.replace(/^from\s+/i, ''))) return 'paid';
    return '';
  }
  function priceOk(price, want) { return !want || priceKind(price) === want; }

  function venueOk(venue, want) { return !want || String(venue || '') === want; }

  /* Venues present in a list of events, most events first, capped so the picker stays short. [{v, n}] */
  function venues(events, cap) {
    var c = {};
    (events || []).forEach(function (e) { var v = e && e.venue; if (v) c[v] = (c[v] || 0) + 1; });
    return Object.keys(c).map(function (v) { return { v: v, n: c[v] }; })
      .sort(function (a, b) { return b.n - a.n || (a.v < b.v ? -1 : 1); }).slice(0, cap || 60);
  }

  /* The area a first-time visitor lands on. California for now; a later step reads the visitor's state or country by setting
     window.KIL_REGION = { state: 'NY' } before the explorer loads (or returns '' for "all areas"). Only used when that state really has events. */
  function defaultState(events, region) {
    var st = (region && typeof region.state === 'string') ? region.state.toUpperCase() : 'CA';
    if (!st) return '';
    var has = (events || []).some(function (e) { return e && String(e.state || '').toUpperCase() === st; });
    return has ? st : '';
  }


  /* Joe 12-22: Discover must always open on events. Walk the default filters from narrowest to widest until something matches:
     (state + category) -> (any state + category) -> (any state, any category). Among the matches prefer upcoming ones and start on the
     first month at or after today's month (else the first month there is). Returns {state, cat, month, widened}; month '' = no events at all. */
  function settleDefaults(events, today, want) {
    want = want || {}; var evs = (events || []).filter(function (e) { return e && e.date; });
    var td = String(today || ''), tm = td.slice(0, 7);
    var ladder = [[want.state || '', want.cat || ''], ['', want.cat || ''], ['', '']], seen = {};
    for (var i = 0; i < ladder.length; i++) {
      var st = ladder[i][0], ct = ladder[i][1], key = st + '|' + ct; if (seen[key]) continue; seen[key] = 1;
      var m = evs.filter(function (e) { return (!st || String(e.state || '').toUpperCase() === st.toUpperCase()) && (!ct || (e.ecat || 'music') === ct); });
      if (!m.length) continue;
      var up = td ? m.filter(function (e) { return e.date >= td; }) : m; if (up.length) m = up;
      var months = {}; m.forEach(function (e) { months[e.date.slice(0, 7)] = 1; });
      var ks = Object.keys(months).sort(), pick = ks.filter(function (k) { return !tm || k >= tm; })[0] || ks[0];
      return { state: st, cat: ct, month: pick, widened: key !== ((want.state || '') + '|' + (want.cat || '')) };
    }
    return { state: '', cat: '', month: '', widened: false };
  }

  return { settleDefaults: settleDefaults, range: range, inRange: inRange, priceKind: priceKind, priceOk: priceOk, venueOk: venueOk, venues: venues, defaultState: defaultState };
});
