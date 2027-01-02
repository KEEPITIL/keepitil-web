/* KEEPITIL public host profile (PR B): a visitor sees the host's events as Upcoming (soonest first) and Past (latest first). Same flag as the host studio (kil-host-studio.js): OFF in production.
   It wraps profile-main.js's renderShows for visitors only; the owner's own feed (chips, tickets) is untouched, and so is which events the server returns. */
(function (root) {
  'use strict';
  function split(events, now) {
    var up = [], past = [];
    (events || []).forEach(function (e) {
      if (String(e.status || 'published').toLowerCase() !== 'published') return;
      var t = e.starts_at ? Date.parse(e.starts_at) : NaN;
      (!isNaN(t) && t + 12 * 3600 * 1000 < now ? past : up).push(e);   /* no date yet = still upcoming */
    });
    function at(e) { var t = Date.parse(e.starts_at); return isNaN(t) ? Infinity : t; }
    up.sort(function (a, b) { return at(a) - at(b) || 0; }); past.sort(function (a, b) { return at(b) - at(a) || 0; });
    return { upcoming: up, past: past };
  }
  function draw(win, events, now) {
    var el = win.document.getElementById('shows-list'); if (!el) return;
    var s = split(events, now == null ? Date.now() : now);
    function head(t) { return '<h3 class="hp-h" style="grid-column:1/-1;width:100%;margin:12px 0 4px">' + t + '</h3>'; }
    /* a past event offers no ticket button: it says Ended, with its year */
    function card(e, ended) {
      var o = win.dbToEv(e, 'mine');
      if (ended) { o.tix = ''; o.tags = 'Ended · ' + new Date(e.starts_at).getFullYear(); }
      return win.evFlyer(o);
    }
    function list(a, ended) { return a.map(function (e) { return card(e, ended); }).join(''); }
    var h = (s.upcoming.length ? head('Upcoming') + list(s.upcoming, false) : '') + (s.past.length ? head('Past') + list(s.past, true) : '');
    el.innerHTML = h || '<div class="pf-empty">No events yet.</div>';
  }
  function install(win) {
    var base = win.renderShows;
    if (typeof base !== 'function' || !win.KilHostStudio || !win.KilHostStudio.enabled()) return false;
    win.renderShows = function () {
      base.apply(this, arguments);
      var owner = typeof win.CAN_EDIT === 'function' && win.CAN_EDIT();
      if (!owner && !win.IS_DEMO) draw(win, win.MY_EVENTS);
    };
    win.renderShows();
    return true;
  }
  var api = { split: split, draw: draw, install: install };
  if (typeof module === 'object' && module.exports) module.exports = api; else install(root);
})(typeof window !== 'undefined' ? window : globalThis);
