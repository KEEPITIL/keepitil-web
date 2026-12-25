/* KEEPITIL Discover directory (/discover/…).
   Crawlable city pages. The homepage stays the interactive explorer.

   DATA — read only, on each visit, never baked into the HTML.
   Supabase project ovmqtzjfpzrbzrlkxwgw, anon key already used by the homepage.
   public.events: status = published, starts_at >= now, show_on_explore is null or
   true, and event_password_hash IS NULL. The hash is a filter only. It is not
   selected (anon can read that column; these pages must not).
   public.city_geo: city, state, county, tz. There is no slug column; slugs are
   derived (Los Angeles → los-angeles). A city value of "LA" with state CA is
   treated as los-angeles.
   Ticket links come from events.source_url. public.ticketing_links is readable
   and empty, and the anon role has no URL column on it, so it is not queried.
   Cards open the live event page /event?e=<slug>. (The unlaunched /show, /browse
   and /member pages were removed as dead pages, Joe 2026-11-22.) This file does
   not sell anything and does not change a price.

   WEEKEND WINDOW
   "This weekend" is Friday 00:00:00.000 through Sunday 23:59:59.999 in the city
   time zone (city_geo.tz, else the page fallback, America/Los_Angeles here).
   Monday–Thursday uses the upcoming Friday–Sunday. Friday–Sunday uses the
   weekend already in progress. starts_at >= now still drops a night that has
   already started, so a stale Friday does not stay up on Saturday.
   "Next 30 days" is the following 30 days, excluding events already listed
   under this weekend. Anything later that is still published and upcoming is
   listed under "Further ahead" — real rows are not dropped and not invented.
   There is no daily static rebuild. GitHub Pages has no cron here. Sitemap
   lastmod is the day the template shipped. The list itself is computed at view time.

   GENRE NORMALIZATION
   events.genres is free text. Live rows are space-separated ("house electronica",
   "ebm industrial") and often blank. Commas, slashes, and hyphens are separators
   too, so "tech-house" and "tech house" are the same phrase.
   Phrases are matched before leftover tokens:
     tech house                         → house AND techno
       (dual-tag: a tech-house night belongs on both genre pages)
     deep / progressive / acid / afro / melodic / organic / bass / hard house → house
     hard / melodic / minimal / industrial / hypnotic / peak time / raw techno → techno
     a bare "house" or "techno" token   → that tag
   ebm, industrial (without techno), trance, electronica, drum and bass, dubstep,
   and anything else are NOT house or techno. A blank genre is not guessed.
   Only techno has a page in this set. The house rules exist so the dual-tag is
   one map when a house URL is added later.

   City pages are a shell plus this script. An empty answer and a failed request
   are different. Neither one invents an event.
*/
(function (root) {
  'use strict';

  var SUPA_URL = 'https://ovmqtzjfpzrbzrlkxwgw.supabase.co';
  /* Same anon key the homepage already ships. Not a new credential. */
  var SUPA_KEY = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6Im92bXF0empmcHpyYnpybGt4d2d3Iiwicm9sZSI6ImFub24iLCJpYXQiOjE3ODEyMDM5OTEsImV4cCI6MjA5Njc3OTk5MX0.rqFG5illhiePFOnqkKaA7nVSv_LWtJ95HHW1NVIo6CQ';

  /* Explicit columns. event_password_hash is intentionally absent. */
  var EVENT_COLUMNS = 'id,slug,title,venue,city,state,county,starts_at,ends_at,tz,genres,cover_url,source_url,show_on_explore';
  var EVENT_LIMIT = 200;
  var EXPLORE_OR = 'show_on_explore.is.null,show_on_explore.eq.true';

  /* Mirrors the homepage ticket-product test so SeatGeek day-pass rows collapse. */
  var TICKET_PRODUCT = /\b(ga|vip|general admission|early bird|presale|upgrade|meet (and|&) greet|(\d+\s*)?day pass|weekend pass|friday pass|saturday pass|sunday pass|3 day|2 day|\d\s*day)\b/i;

  /* Longer phrases first. "tech house" must be claimed before the bare tokens. */
  var GENRE_PHRASES = [
    ['tech house', ['house', 'techno']],
    ['deep house', ['house']],
    ['progressive house', ['house']],
    ['acid house', ['house']],
    ['afro house', ['house']],
    ['melodic house', ['house']],
    ['organic house', ['house']],
    ['bass house', ['house']],
    ['hard house', ['house']],
    ['hard techno', ['techno']],
    ['melodic techno', ['techno']],
    ['minimal techno', ['techno']],
    ['industrial techno', ['techno']],
    ['hypnotic techno', ['techno']],
    ['peak time techno', ['techno']],
    ['raw techno', ['techno']]
  ];

  var WD = { Sun: 0, Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6 };

  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }

  function safeUrl(u) {
    var s = String(u == null ? '' : u).trim();
    if (/^https:\/\/[^\s<>"'\\]+$/i.test(s)) return s;
    return '';
  }

  function citySlug(name) {
    return String(name == null ? '' : name)
      .normalize('NFD').replace(/[\u0300-\u036f]/g, '')
      .toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');
  }

  function eventCitySlug(e) {
    var s = citySlug(e && e.city);
    if (s === 'la' && String((e && e.state) || '').toUpperCase() === 'CA') return 'los-angeles';
    return s;
  }

  /* a cover on a host that refuses hotlinking is never requested (assets/js/kil-img-host.js; the card then uses the no-cover layout) */
  function noDeadHost(u) {
    try { var H = (typeof module !== 'undefined' && module.exports) ? require('./kil-img-host.js') : root.KilImgHost; return H && u ? H.clean(u) : u; } catch (e) { return u; }
  }
  function norm(s) {
    return String(s == null ? '' : s)
      .normalize('NFD').replace(/[\u0300-\u036f]/g, '')
      .toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
  }

  function genreTags(raw) {
    var s = String(raw == null ? '' : raw).toLowerCase().replace(/[-_/|,+]+/g, ' ').replace(/\s+/g, ' ').trim();
    var tags = {};
    GENRE_PHRASES.forEach(function (pair) {
      var phrase = pair[0];
      if (!phrase || s.indexOf(phrase) === -1) return;
      pair[1].forEach(function (t) { tags[t] = 1; });
      s = s.split(phrase).join(' ');
    });
    s.split(' ').forEach(function (tok) {
      if (tok === 'house' || tok === 'techno') tags[tok] = 1;
    });
    return Object.keys(tags);
  }

  function genreLabels(raw) {
    var s = String(raw == null ? '' : raw).toLowerCase().replace(/[/|,+]+/g, ' ').replace(/[-_]+/g, ' ').replace(/\s+/g, ' ').trim();
    if (!s) return [];
    var labels = [];
    GENRE_PHRASES.forEach(function (pair) {
      var phrase = pair[0];
      if (s.indexOf(phrase) === -1) return;
      labels.push(phrase);
      s = s.split(phrase).join(' ');
    });
    s.split(' ').forEach(function (tok) {
      if (tok && tok !== 'and' && labels.indexOf(tok) === -1) labels.push(tok);
    });
    return labels.slice(0, 6);
  }

  function safeTz(tz, fallback) {
    var want = tz || fallback || 'America/Los_Angeles';
    try {
      Intl.DateTimeFormat('en-US', { timeZone: want }).format(0);
      return want;
    } catch (e) {
      return fallback || 'America/Los_Angeles';
    }
  }

  function zonedParts(date, tz) {
    var fmt = new Intl.DateTimeFormat('en-US', {
      timeZone: tz,
      weekday: 'short',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      hourCycle: 'h23'
    });
    var out = { year: 0, month: 0, day: 0, hour: 0, minute: 0, second: 0, weekday: '' };
    fmt.formatToParts(date).forEach(function (p) {
      if (p.type === 'literal') return;
      if (p.type === 'weekday') out.weekday = p.value;
      else out[p.type] = parseInt(p.value, 10);
    });
    /* Some engines report midnight as hour 24 on the previous calendar day. */
    if (out.hour === 24) {
      out.hour = 0;
      var rolled = new Date(Date.UTC(out.year, out.month - 1, out.day + 1));
      out.year = rolled.getUTCFullYear();
      out.month = rolled.getUTCMonth() + 1;
      out.day = rolled.getUTCDate();
    }
    return out;
  }

  function tzOffsetMs(date, tz) {
    var p = zonedParts(date, tz);
    return Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second) - date.getTime();
  }

  /** UTC instant whose wall clock in tz is the given civil time. Two passes cover DST. */
  function zonedTimeToUtc(y, m, d, h, mi, s, tz) {
    var naive = Date.UTC(y, m - 1, d, h, mi, s);
    var corrected = naive - tzOffsetMs(new Date(naive), tz);
    return new Date(naive - tzOffsetMs(new Date(corrected), tz));
  }

  function addDays(y, m, d, n) {
    var dt = new Date(Date.UTC(y, m - 1, d + n));
    return { year: dt.getUTCFullYear(), month: dt.getUTCMonth() + 1, day: dt.getUTCDate() };
  }

  function weekendBounds(now, tz) {
    tz = safeTz(tz);
    now = now instanceof Date ? now : new Date(now);
    var p = zonedParts(now, tz);
    var wd = WD[p.weekday];
    if (wd == null) wd = 5;
    var delta = wd === 5 ? 0 : wd === 6 ? -1 : wd === 0 ? -2 : (5 - wd);
    var fri = addDays(p.year, p.month, p.day, delta);
    var sun = addDays(fri.year, fri.month, fri.day, 2);
    var start = zonedTimeToUtc(fri.year, fri.month, fri.day, 0, 0, 0, tz);
    var end = zonedTimeToUtc(sun.year, sun.month, sun.day, 23, 59, 59, tz);
    end = new Date(end.getTime() + 999);
    return { start: start, end: end, tz: tz };
  }

  function localDateKey(iso, tz) {
    var d = new Date(iso);
    if (isNaN(d.getTime())) return '';
    var p = zonedParts(d, safeTz(tz));
    return p.year + '-' + String(p.month).padStart(2, '0') + '-' + String(p.day).padStart(2, '0');
  }

  function titleStem(title) {
    var cut = String(title || '').split(' - ')[0];
    cut = cut.replace(/\s*\((?:1[0-9]|2[0-9])\+\)\s*$/, '');
    return norm(cut);
  }

  function isProduct(title) { return TICKET_PRODUCT.test(String(title || '')); }

  function betterRow(a, b) {
    var ap = isProduct(a.title), bp = isProduct(b.title);
    if (ap !== bp) return ap ? b : a;
    return String(a.title || '').length <= String(b.title || '').length ? a : b;
  }

  function copyRow(e) {
    var o = {};
    Object.keys(e || {}).forEach(function (k) {
      if (k === 'event_password_hash') return;
      o[k] = e[k];
    });
    o.also = [];
    return o;
  }

  function pushAlso(keep, drop) {
    var url = safeUrl(drop.source_url);
    var title = drop.title || 'Tickets';
    if (keep.also.some(function (x) { return x.title === title && x.url === url; })) return;
    if (url && url === safeUrl(keep.source_url) && title === keep.title) return;
    keep.also.push({ title: title, url: url });
  }

  /* A page with no genre of its own (the city hub "EDM events", "Raves this weekend", the /discover/ directory) is an ELECTRONIC list: it shows only events whose own genres say so.
     The tags were always right (Macy Gray = "pop rnb rock soul"); the lists just did not look at them. A blank genre is not guessed, same rule as the genre pages. */
  var ELECTRONIC_RE = /(^| )(electronic|electronica|edm|house|techno|trance|dubstep|dnb|ebm|rave|drum and bass|bass music)( |$)/;
  function isElectronic(raw) {
    var s = String(raw == null ? '' : raw).toLowerCase().replace(/[-_/|,+&]+/g, ' ').replace(/\s+/g, ' ').trim();
    return !!s && ELECTRONIC_RE.test(s);
  }
  /* Records that are not a night out: a parking / add-on / upgrade product listed as an event, or a start time that is exactly 12:00 AM local (the importer's "unknown time").
     They stay out of every list until verified. A time or venue is never invented to replace them. */
  var NOT_AN_EVENT_RE = /\bparking\b|\b(add[- ]?ons?|upgrades?|shuttle|lockers?|camping)\b/i;
  function unlistable(e, tz) {
    if (!e) return true;
    if (NOT_AN_EVENT_RE.test(String(e.venue || '')) || NOT_AN_EVENT_RE.test(String(e.title || ''))) return true;
    try {
      var p = new Intl.DateTimeFormat('en-GB', { timeZone: safeTz(e.tz || tz), hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(new Date(e.starts_at));
      if (p === '00:00') return true;
    } catch (x) {}
    return false;
  }

  function dedupe(events, tz) {
    var groups = Object.create(null);
    var order = [];
    (events || []).forEach(function (e, i) {
      var row = copyRow(e);
      var venue = norm(row.venue);
      var stem = titleStem(row.title);
      var day = localDateKey(row.starts_at, row.tz || tz);
      var key = (venue && stem && day) ? (day + '|' + venue + '|' + stem) : ('solo|' + i);
      var hit = groups[key];
      if (!hit) {
        groups[key] = row;
        order.push(key);
        return;
      }
      var keep = betterRow(hit, row);
      var drop = keep === hit ? row : hit;
      if (keep !== hit) {
        keep.also = (hit.also || []).slice();
        groups[key] = keep;
      }
      (drop.also || []).forEach(function (extra) { pushAlso(groups[key], extra); });
      pushAlso(groups[key], drop);
    });
    return order.map(function (k) { return groups[k]; });
  }

  function matchesCity(e, slug, state) {
    if (!slug) return true;
    if (eventCitySlug(e) !== slug) return false;
    if (state && e.state && String(e.state).toUpperCase() !== String(state).toUpperCase()) return false;
    return true;
  }

  /**
   * Published, upcoming, on explore, not password-protected, then city + genre.
   * Password-protected rows are dropped if a hash is present on the object.
   * The live query already excludes them without returning the hash.
   */
  function prepare(events, opts) {
    opts = opts || {};
    var now = opts.now instanceof Date ? opts.now : new Date(opts.now || Date.now());
    var tz = safeTz(opts.tz, opts.fallbackTz);
    var nowMs = now.getTime();
    var list = (events || []).filter(function (e) {
      if (!e || !e.starts_at || e.event_password_hash || e.password_protected === true) return false;
      if (e.status && e.status !== 'published') return false;
      if (e.show_on_explore === false) return false;
      var t = new Date(e.starts_at).getTime();
      if (isNaN(t) || t < nowMs) return false;
      if (!matchesCity(e, opts.city, opts.state)) return false;
      if (opts.genre && genreTags(e.genres).indexOf(opts.genre) === -1) return false;
      if (!opts.genre && !isElectronic(e.genres)) return false;
      if (unlistable(e, tz)) return false;
      return true;
    });
    list = dedupe(list, tz);
    list.sort(function (a, b) { return String(a.starts_at).localeCompare(String(b.starts_at)); });
    var bounds = weekendBounds(now, tz);
    var end30 = nowMs + 30 * 24 * 60 * 60 * 1000;
    var weekend = [], upcoming = [], later = [];
    list.forEach(function (e) {
      var t = new Date(e.starts_at).getTime();
      if (t >= bounds.start.getTime() && t <= bounds.end.getTime()) weekend.push(e);
      else if (t < end30) upcoming.push(e);
      else later.push(e);
    });
    return { weekend: weekend, upcoming: upcoming, later: later, bounds: bounds, tz: tz, now: now };
  }

  function tzFromGeo(geos, cityName, state, fallback) {
    var want = citySlug(cityName);
    var hit = null;
    (geos || []).some(function (g) {
      if (!g || citySlug(g.city) !== want) return false;
      if (state && g.state && String(g.state).toUpperCase() !== String(state).toUpperCase()) return false;
      hit = g;
      return true;
    });
    return safeTz(hit && hit.tz, fallback || 'America/Los_Angeles');
  }

  function whenLabel(e, tz) {
    var d = e && e.starts_at ? new Date(e.starts_at) : null;
    if (!d || isNaN(d.getTime())) return '';
    var zone = safeTz(e.tz || tz);
    try {
      var day = new Intl.DateTimeFormat('en-US', { timeZone: zone, weekday: 'short', month: 'short', day: 'numeric' }).format(d);
      if (/^https?:\/\/(?:www\.)?seatgeek\.com\/[^?#]*-20\d\d-\d\d-\d\d-3-30-am(?:[\/?#]|$)/i.test(String((e && e.source_url) || ''))) return day;   /* SeatGeek "time TBD" is filed at 3:30 AM: date only */
      var time = new Intl.DateTimeFormat('en-US', { timeZone: zone, hour: 'numeric', minute: '2-digit' }).format(d);
      return day + ' · ' + time;
    } catch (err) {
      return d.toISOString().slice(0, 16).replace('T', ' ');
    }
  }

  function formatUpdated(now, tz) {
    try {
      return new Intl.DateTimeFormat('en-US', { timeZone: safeTz(tz), month: 'short', day: 'numeric', year: 'numeric' }).format(now);
    } catch (e) {
      return '';
    }
  }

  function description(n, opts) {
    opts = opts || {};
    var date = formatUpdated(opts.now instanceof Date ? opts.now : new Date(opts.now || Date.now()), opts.tz);
    var city = opts.cityName || 'this city';
    var updated = date ? (' Updated ' + date + '.') : '';
    if (opts.view === 'weekend') {
      if (n < 1) return 'No published events this weekend in ' + city + '.' + updated;
      return n + ' electronic / rave ' + (n === 1 ? 'event' : 'events') + ' this weekend in ' + city + '.' + updated;
    }
    var what = opts.genreLabel ? (String(opts.genreLabel).toLowerCase() + ' ') : 'electronic / rave ';
    if (n < 1) return 'No published upcoming ' + what + 'events in ' + city + '.' + updated;
    return n + ' upcoming ' + what + (n === 1 ? 'event' : 'events') + ' in ' + city + '.' + updated;
  }

  function eventHref(e) {
    var slug = String((e && e.slug) || '').toLowerCase().replace(/[^a-z0-9-]/g, '');
    return slug ? ('/event?e=' + encodeURIComponent(slug)) : '';
  }

  function card(e, tz) {
    var href = eventHref(e);
    var ticket = safeUrl(e.source_url);
    var title = e.title || 'Event';
    var when = whenLabel(e, tz);
    var where = [e.venue, e.city].filter(Boolean).join(' · ');
    var labels = genreLabels(e.genres);
    var cover = noDeadHost(safeUrl(e.cover_url));
    var mediaInner = cover
      ? '<img src="' + esc(cover) + '" alt="" loading="lazy" decoding="async">'
      : '<span class="disc-dow">' + esc(when ? when.split(' · ')[0] : 'Night') + '</span>';
    var media = href
      ? '<a class="disc-media" href="' + esc(href) + '" tabindex="-1" aria-hidden="true">' + mediaInner + '</a>'
      : '<div class="disc-media">' + mediaInner + '</div>';
    var titleHtml = href ? '<a href="' + esc(href) + '">' + esc(title) + '</a>' : esc(title);
    var actions = '';
    if (ticket) {
      actions = '<p class="disc-actions"><a class="disc-tix" href="' + esc(ticket) + '" target="_blank" rel="noopener noreferrer">Tickets</a></p>';
    } else if (href) {
      actions = '<p class="disc-actions"><a class="disc-tix" href="' + esc(href) + '">Event page</a></p>';
    }
    var also = (e.also || []).filter(function (x) { return x && x.title; });
    var alsoHtml = also.length
      ? '<p class="disc-also">Also listed: ' + also.map(function (x) {
          return x.url
            ? '<a href="' + esc(x.url) + '" target="_blank" rel="noopener noreferrer">' + esc(x.title) + '</a>'
            : esc(x.title);
        }).join(', ') + '</p>'
      : '';
    return '<article class="disc-card" data-slug="' + esc(String(e.slug || '')) + '">' + media +
      '<div class="disc-body">' +
      (when ? '<time datetime="' + esc(e.starts_at) + '">' + esc(when) + '</time>' : '') +
      '<h3>' + titleHtml + '</h3>' +
      (where ? '<p class="disc-where">' + esc(where) + '</p>' : '') +
      (labels.length ? '<p class="disc-genres">' + labels.map(function (g) { return '<span class="disc-chip">' + esc(g) + '</span>'; }).join('') + '</p>' : '') +
      actions + alsoHtml +
      '</div></article>';
  }

  function section(title, events, tz, emptyHtml) {
    var count = events.length ? '<p class="disc-seccount" data-total="' + events.length + '">' + events.length + (events.length === 1 ? ' event' : ' events') + '</p>' : '';
    var body = events.length
      ? '<div class="disc-grid">' + events.map(function (e) { return card(e, tz); }).join('') + '</div>'
      : (emptyHtml || '');
    if (!body) return '';
    return '<section class="disc-sec"><h2>' + esc(title) + '</h2>' + count + body + '</section>';
  }

  function emptyBlock(state) {
    var city = esc(state.cityName || 'this city');
    if (state.genre) {
      var label = esc(state.genreLabel || state.genre);
      var back = esc(state.cityHref || '/discover/');
      return '<div class="disc-empty"><p class="disc-empty-t">No published ' + label.toLowerCase() + ' events in ' + city + ' right now.</p>' +
        '<p>Nights with no genre, or a different one, are not added here to fill the page. The <a href="' + back + '">' + city + ' calendar</a> lists every published event. <a href="/submit-event">Submit an event</a> if one is missing.</p></div>';
    }
    return '<div class="disc-empty"><p class="disc-empty-t">We&#39;re refreshing listings for ' + city + ' — <a href="/submit-event">submit an event</a>.</p>' +
      '<p>No published upcoming events. This page does not add placeholder listings.</p></div>';
  }

  function renderLists(state) {
    state = state || {};
    if (state.failed) {
      return '<div class="disc-empty disc-failed" role="alert"><p class="disc-empty-t">Events couldn&#39;t load.</p>' +
        '<p>Check your connection and try again. Nothing is filled in while the list is down.</p>' +
        '<button type="button" class="disc-retry">Try again</button></div>';
    }
    var weekend = state.weekend || [];
    var upcoming = state.upcoming || [];
    var later = state.later || [];
    var total = weekend.length + upcoming.length + later.length;
    if (!total) return emptyBlock(state);
    var tz = state.tz;
    var html = '';
    if (state.view === 'weekend' || weekend.length) {
      html += section('This weekend', weekend, tz, state.view === 'weekend'
        ? '<p class="disc-note">No published events in ' + esc(state.cityName || 'this city') + ' this weekend (Friday 12:00 AM through Sunday 11:59 PM, ' + esc(tz || '') + ').</p>'
        : '');
    }
    if (upcoming.length) html += section('Next 30 days', upcoming, tz, '');
    if (later.length) html += section('Further ahead', later, tz, '');
    if (state.truncated) html += '<p class="disc-note">Showing the first ' + EVENT_LIMIT + ' published upcoming events.</p>';
    return html;
  }

  function usState(s) {
    return /^(AL|AK|AZ|AR|CA|CO|CT|DE|DC|FL|GA|HI|IA|ID|IL|IN|KS|KY|LA|MA|MD|ME|MI|MN|MO|MS|MT|NC|ND|NE|NH|NJ|NM|NV|NY|OH|OK|OR|PA|RI|SC|SD|TN|TX|UT|VA|VT|WA|WI|WV|WY)$/.test(String(s || '').toUpperCase());
  }

  function eventNode(e) {
    if (!e || !e.title || !e.starts_at || isNaN(new Date(e.starts_at).getTime())) return null;
    var href = eventHref(e);
    var page = href ? ('https://keepitil.com' + href) : '';
    var ticket = safeUrl(e.source_url);
    var image = noDeadHost(safeUrl(e.cover_url));
    var locName = e.venue || e.city || '';
    if (!locName) return null;
    var address = { '@type': 'PostalAddress' };
    if (e.city) address.addressLocality = e.city;
    if (e.state) address.addressRegion = e.state;
    if (usState(e.state)) address.addressCountry = 'US';
    var node = {
      '@type': 'Event',
      name: e.title,
      startDate: e.starts_at,
      eventStatus: 'https://schema.org/EventScheduled',
      eventAttendanceMode: 'https://schema.org/OfflineEventAttendanceMode',
      location: { '@type': 'Place', name: locName, address: address }
    };
    if (e.ends_at && !isNaN(new Date(e.ends_at).getTime())) node.endDate = e.ends_at;
    if (page) node.url = page;
    else if (ticket) node.url = ticket;
    if (image) node.image = image;
    if (ticket) node.offers = { '@type': 'Offer', url: ticket, availability: 'https://schema.org/InStock' };
    return node;
  }

  function itemList(events, pageUrl, name) {
    var items = [];
    (events || []).forEach(function (e) {
      var node = eventNode(e);
      if (!node) return;
      items.push({ '@type': 'ListItem', position: items.length + 1, item: node });
    });
    return {
      '@context': 'https://schema.org',
      '@type': 'ItemList',
      name: name || 'Events',
      url: pageUrl || undefined,
      numberOfItems: items.length,
      itemListElement: items
    };
  }

  function amazonHref(query) {
    return 'https://www.amazon.com/s?k=' + encodeURIComponent(query) + '&tag=tuitea09-20';
  }

  function merchHref(content) {
    return 'https://www.illestratedlifestyle.com/collections/all-merch?utm_source=keepitil&utm_medium=site&utm_campaign=discover-seo&utm_content=' + encodeURIComponent(content || 'discover');
  }

  function flat(part) {
    return (part.weekend || []).concat(part.upcoming || [], part.later || []);
  }

  function buildEventsQuery(client, nowIso, cityExact) {
    var q = client.from('events').select(EVENT_COLUMNS)
      .eq('status', 'published')
      .gte('starts_at', nowIso)
      .eq('password_protected', false)   // needs the #39 migration: the hash itself is not readable by API roles
      .or(EXPLORE_OR);
    /* Only that city's rows are requested. Without this the query returns the first 200 published events of ALL cities by date and the page then filters to its city, so a city page lost events as other cities were added (Los Angeles showed 50 of its 51). A string = one exact city, an array = spellings of one city. */
    if (Array.isArray(cityExact)) { if (cityExact.length) q = q.in('city', cityExact); }
    else if (cityExact) q = q.eq('city', cityExact);
    return q.order('starts_at', { ascending: true })
      .limit(EVENT_LIMIT);
  }

  /* DIRECTORY INDEX (/discover/): every city that has at least one published upcoming event, with its count, so an event in a city that has no
     hand-made page (Long Beach, San Diego, Oakland...) still appears on /discover. Same filters as the city pages; only city + state are read. */
  var CITY_PAGE = 1000;          /* the API's row cap per request */
  var CITY_MAX_PAGES = 6;        /* read at most 6000 rows; past that the index says so */
  var CITY_ROWS_LIMIT = CITY_PAGE * CITY_MAX_PAGES;
  var CITY_COLUMNS = 'id,city,state,title,venue,starts_at,tz,genres';   /* what the city view's de-duplication needs, so a chip count equals what that city shows */
  function buildCitiesQuery(client, nowIso, from, to) {
    from = from || 0; to = to == null ? CITY_PAGE - 1 : to;
    return client.from('events').select(CITY_COLUMNS)
      .eq('status', 'published')
      .gte('starts_at', nowIso)
      .eq('password_protected', false)
      .or(EXPLORE_OR)
      .order('id', { ascending: true })   /* stable order, so pages never skip or repeat a row */
      .range(from, to);
  }

  /* One request returns at most CITY_PAGE rows, and with ~40 cities x 50 events the list is longer than that: read page after page until a short page. */
  async function loadCityRows(client, nowIso) {
    var all = [];
    for (var p = 0; p < CITY_MAX_PAGES; p++) {
      var r = await safe(buildCitiesQuery(client, nowIso, p * CITY_PAGE, (p + 1) * CITY_PAGE - 1));
      if (!ok(r)) return { failed: true, rows: [], truncated: false };
      var d = r.data || [];
      all = all.concat(d);
      if (d.length < CITY_PAGE) return { failed: false, rows: all, truncated: false };
    }
    return { failed: false, rows: all, truncated: true };
  }

  /* Counts are AFTER the city view's own de-duplication (same title stem + venue + local day collapse to one card), so a chip never says more than the city shows. */
  function cityList(rows, fallbackTz, geos) {
    var groups = Object.create(null), order = [];
    (rows || []).forEach(function (e) {
      if (!e || !String(e.city || '').trim()) return;
      if (e.status && e.status !== 'published') return;
      if (e.show_on_explore === false || e.password_protected === true) return;
      var slug = eventCitySlug(e);
      if (!slug) return;
      var st = String(e.state || '').toUpperCase();
      var key = slug + '|' + st;
      var g = groups[key];
      if (!g) {
        g = groups[key] = { slug: slug, state: st, name: slug === 'los-angeles' ? 'Los Angeles' : String(e.city).trim(), n: 0, rows: [] };
        order.push(key);
      }
      g.rows.push(e);
    });
    var tzOf = function (g) { return tzFromGeo(geos, g.name, g.state, fallbackTz || 'America/Los_Angeles'); };
    return order.map(function (k) {
      var g = groups[k];
      /* each city is de-duplicated in ITS OWN timezone, the same tzFromGeo() the city view uses, so a chip never differs from the city view for a non-Pacific city (the old code used one LA timezone for all) */
      var gtz = tzOf(g);
      g.n = dedupe(g.rows.filter(function (e) { return isElectronic(e.genres) && !unlistable(e, gtz); }), gtz).length;   /* a chip counts what the city view lists */
      delete g.rows;
      g.href = (g.slug === 'los-angeles' && (!g.state || g.state === 'CA'))
        ? '/discover/los-angeles/'
        : '#city=' + encodeURIComponent(g.name) + (g.state ? '&state=' + encodeURIComponent(g.state) : '');
      return g;
    }).filter(function (c) { return c.n > 0; })   /* a city with no electronic, listable event has no chip (no "0 events") */
      .sort(function (a, b) { return b.n - a.n || a.name.localeCompare(b.name); });
  }

  function renderCities(list, opts) {
    opts = opts || {};
    if (opts.failed) {
      return '<div class="disc-empty disc-failed" role="alert"><p class="disc-empty-t">Cities couldn&#39;t load.</p>' +
        '<p>Check your connection and try again.</p><button type="button" class="disc-retry">Try again</button></div>';
    }
    if (!list || !list.length) return '';
    var items = list.map(function (c) {
      var label = c.name + (c.state ? ', ' + c.state : '') + ' · ' + c.n + (c.n === 1 ? ' event' : ' events');
      return '<li><a href="' + esc(c.href) + '">' + esc(label) + '</a></li>';
    }).join('');
    return '<section class="disc-links"><h2>Upcoming events by city</h2><ul>' + items + '</ul>' +
      (opts.truncated ? '<p class="disc-note">Counts cover the first ' + CITY_ROWS_LIMIT + ' published upcoming events.</p>' : '') + '</section>';
  }

  /* #city=Long%20Beach&state=CA -> { city, state } or null. Only plain city names are accepted. */
  function parseCityHash(hash) {
    var m = String(hash || '').replace(/^#/, '');
    if (!m) return null;
    var city = '', state = '';
    var ok = m.split('&').every(function (kv) {
      var i = kv.indexOf('=');
      if (i < 1) return false;
      var k = kv.slice(0, i), v;
      try { v = decodeURIComponent(kv.slice(i + 1)); } catch (e) { return false; }
      if (k === 'city') { city = v; return true; }
      if (k === 'state') { state = v; return true; }
      return false;
    });
    if (!ok || !/^[A-Za-z0-9][A-Za-z0-9 .'\u2019-]{1,59}$/.test(city)) return null;
    if (state && !/^[A-Za-z]{2}$/.test(state)) return null;
    return { city: city, state: state.toUpperCase() };
  }

  async function safe(p) { try { return await p; } catch (e) { return { data: null, error: e }; } }
  /* city_geo only refines the timezone (the fallback is LA), so it must never hold the page: if supabase-js is still retrying after GEO_TIMEOUT_MS, give up on it (data null, error 'timeout') and paint. */
  var GEO_TIMEOUT_MS = 1500;
  function geoFetch(client, ms) {
    var t, limit = ms > 0 ? ms : GEO_TIMEOUT_MS;
    var timeout = new Promise(function (res) { t = setTimeout(function () { res({ data: null, error: new Error('timeout') }); }, limit); });
    return Promise.race([safe(client.from('city_geo').select('city,state,county,tz')), timeout]).then(function (r) { clearTimeout(t); return r; });
  }
  function ok(r) { return !!r && !r.error; }

  /* knownGeos: city_geo rows already fetched by the caller (the /discover/ index loads them once, in parallel with the city rows); omit it and load() fetches city_geo itself. */
  async function load(client, cfg, now, knownGeos) {
    now = now || new Date();
    var ev = await safe(buildEventsQuery(client, now.toISOString(), cfg.cityExact));
    if (!ok(ev)) return { failed: true, now: now };
    var geos = knownGeos;
    if (!Array.isArray(geos)) { var geo = await geoFetch(client, cfg.geoTimeoutMs); geos = ok(geo) ? (geo.data || []) : []; }
    var tz = tzFromGeo(geos, cfg.cityName, cfg.state, cfg.fallbackTz || 'America/Los_Angeles');
    var part = prepare(ev.data || [], {
      now: now, tz: tz, city: cfg.city, state: cfg.state, genre: cfg.genre || ''
    });
    return {
      failed: false,
      now: now,
      tz: tz,
      part: part,
      truncated: (ev.data || []).length >= EVENT_LIMIT
    };
  }

  function eventsForSchema(cfg, part) {
    if (!part) return [];
    /* The weekend page's ItemList is only the Friday–Sunday rows. Later nights
       stay in the HTML, but they are not labeled as this weekend in the schema. */
    if (cfg.view === 'weekend') return part.weekend || [];
    return flat(part);
  }

  function schemaName(cfg) {
    if (cfg.view === 'weekend') return 'Raves this weekend in ' + cfg.cityName;
    if (cfg.genreLabel) return cfg.genreLabel + ' events in ' + cfg.cityName;
    return 'Electronic events in ' + cfg.cityName;
  }

  function countLine(part, cfg) {
    var all = flat(part);
    var n = all.length;
    var city = cfg.cityName || 'this city';
    if (cfg.view === 'weekend') {
      var w = part.weekend.length;
      return w + (w === 1 ? ' event' : ' events') + ' this weekend. ' + n + ' published upcoming in ' + city + '.';
    }
    var noun = n === 1 ? 'event' : 'events';
    var line = n + ' published upcoming ' + noun;
    if (cfg.genreLabel) line += ' tagged ' + cfg.genreLabel.toLowerCase();
    line += ' in ' + city + '.';
    line += part.weekend.length
      ? (' ' + part.weekend.length + ' this weekend.')
      : ' None of them fall this weekend.';
    return line;
  }

  /* the list is drawn: give back the screen reserved for it (.disc-reserve), so a short list or a failure shows no blank */
  function settle(el) { if (el && el.style) el.style.minHeight = '0'; }

  /* SEARCH: a visitor types part of an event's name, venue, city or genre; every word must appear. Filters the cards already on the page, nothing is fetched. */
  function searchMatch(text, q) {
    var words = norm(q).split(' ').filter(Boolean);
    if (!words.length) return true;
    var hay = norm(text);
    return words.every(function (w) { return hay.indexOf(w) !== -1; });
  }
  function applySearch(rootEl, q) {
    var cards = rootEl.querySelectorAll('.disc-card'), shown = 0;
    for (var i = 0; i < cards.length; i++) {
      var hit = searchMatch(cards[i].textContent, q);
      cards[i].hidden = !hit;
      if (hit) shown++;
    }
    var secs = rootEl.querySelectorAll('.disc-sec');
    for (var j = 0; j < secs.length; j++) {
      secs[j].hidden = !!norm(q) && !secs[j].querySelector('.disc-card:not([hidden])');
      /* the section total follows the search: "1 of 12 events" while narrowed, "12 events" when cleared */
      var sc = secs[j].querySelector ? secs[j].querySelector('.disc-seccount') : null;
      if (sc && sc.getAttribute) {
        var tot = Number(sc.getAttribute('data-total')) || 0, vis = secs[j].querySelectorAll ? secs[j].querySelectorAll('.disc-card:not([hidden])').length : tot;
        sc.textContent = (norm(q) && vis !== tot) ? (vis + ' of ' + tot + (tot === 1 ? ' event' : ' events')) : (tot + (tot === 1 ? ' event' : ' events'));
      }
    }
    var st = root.document.getElementById('disc-q-status');
    if (st) st.textContent = !norm(q) ? '' : (shown ? shown + (shown === 1 ? ' event matches' : ' events match') + ' \u201c' + String(q).trim() + '\u201d.' : 'No events match \u201c' + String(q).trim() + '\u201d. Clear the search to see them all.');
    return shown;
  }
  /* A list with nothing to search (empty city, failed load, loading, hash cleared) must not keep the previous city's box with its typed text and "1 event matches" status. */
  function hideSearch() {
    var box = root.document.getElementById('disc-search');
    if (!box) return;
    box.hidden = true;
    var inp = box.querySelector ? box.querySelector('input') : null;
    if (inp) inp.value = '';
    var st = root.document.getElementById('disc-q-status');
    if (st) st.textContent = '';
  }
  function addSearch(rootEl) {
    if (!rootEl.querySelector('.disc-card')) { hideSearch(); return; }
    var box = root.document.getElementById('disc-search');
    if (box) box.hidden = false;
    if (!box) {
      box = root.document.createElement('div');
      box.id = 'disc-search'; box.className = 'disc-search';
      box.innerHTML = '<label for="disc-q">Search events</label><input id="disc-q" type="search" placeholder="Event name, venue or genre" autocomplete="off" maxlength="80"><p id="disc-q-status" role="status" aria-live="polite"></p>';
      rootEl.parentNode.insertBefore(box, rootEl);
      box.querySelector('input').addEventListener('input', function () { applySearch(rootEl, this.value); });
    }
    applySearch(rootEl, box.querySelector('input').value);   /* a redraw keeps what was typed */
  }

  function draw(rootEl, cfg, result, pageUrl) {
    var state = { failed: result.failed, view: cfg.view, cityName: cfg.cityName, genre: cfg.genre, genreLabel: cfg.genreLabel, cityHref: cfg.cityHref, tz: result.tz, truncated: result.truncated };
    if (!result.failed && result.part) {
      state.weekend = result.part.weekend;
      state.upcoming = result.part.upcoming;
      state.later = result.part.later;
      state.tz = result.part.tz;
    }
    rootEl.innerHTML = renderLists(state);
    settle(rootEl);
    if (result.failed) hideSearch();
    if (!result.failed) { try { addSearch(rootEl); } catch (e) { /* the list is already drawn; search is an extra */ } }
    var count = root.document.getElementById('disc-count');
    var meta = root.document.querySelector('meta[name="description"]');
    if (result.failed) {
      if (count) count.textContent = 'The event list didn\u2019t load.';
      return;
    }
    var all = flat(result.part);
    var listed = eventsForSchema(cfg, result.part);
    var n = cfg.view === 'weekend' ? result.part.weekend.length : all.length;
    var text = description(n, { now: result.now, tz: result.tz, cityName: cfg.cityName, view: cfg.view, genreLabel: cfg.genreLabel });
    if (count) count.textContent = countLine(result.part, cfg);
    if (cfg.noMeta) return;   /* the directory index keeps its own description and has no ItemList */
    if (meta) meta.setAttribute('content', text);
    var prev = root.document.getElementById('disc-jsonld');
    if (prev) prev.remove();
    if (!listed.length) return;
    var s = root.document.createElement('script');
    s.id = 'disc-jsonld';
    s.type = 'application/ld+json';
    s.textContent = JSON.stringify(itemList(listed, pageUrl, schemaName(cfg))).replace(/</g, '\\u003c');
    root.document.head.appendChild(s);
  }

  function mount(rootEl, cfg) {
    if (!rootEl || !cfg) return;
    var pageUrl = '';
    try {
      var link = root.document.querySelector('link[rel="canonical"]');
      pageUrl = link && link.href ? link.href : '';
    } catch (e) {}
    var run = async function () {
      rootEl.innerHTML = '<p class="disc-loading">Loading published events\u2026</p>';
      if (!root.supabase || !root.supabase.createClient) {
        draw(rootEl, cfg, { failed: true }, pageUrl);
        return;
      }
      var client;
      try { client = root.supabase.createClient(SUPA_URL, SUPA_KEY); }
      catch (e) { draw(rootEl, cfg, { failed: true }, pageUrl); return; }
      var result = await load(client, cfg, new Date());
      draw(rootEl, cfg, result, pageUrl);
    };
    if (!rootEl.__discBound) {
      rootEl.__discBound = true;
      rootEl.addEventListener('click', function (ev) {
        var b = ev.target && ev.target.closest ? ev.target.closest('.disc-retry') : null;
        if (b) run();
      });
    }
    return run();
  }

  /* /discover/ index: list every city that has published upcoming events; #city=... opens that city's events below the list. */
  function mountCities(citiesEl, listsEl, cfg) {
    if (!citiesEl || !listsEl) return;
    var client = null, cities = [], geos = null;   /* city_geo, fetched once by run() and reused by every city view */
    function mk() {
      if (client) return client;
      if (!root.supabase || !root.supabase.createClient) return null;
      try { client = root.supabase.createClient(SUPA_URL, SUPA_KEY); } catch (e) { client = null; }
      return client;
    }
    var countEl = root.document.getElementById('disc-count');
    var gen = 0;   /* every openCity() takes a number; only the newest one may draw, so a slow reply for an earlier pick (or one that lands after the hash was cleared) is dropped */
    async function openCity() {
      var mine = ++gen;
      var sel = parseCityHash(root.location && root.location.hash);
      if (!sel) { listsEl.innerHTML = ''; hideSearch(); if (countEl) countEl.textContent = cities.length ? 'Pick a city to see its events.' : ''; return; }
      var c = mk();
      if (!c) { listsEl.innerHTML = renderLists({ failed: true }); hideSearch(); return; }
      hideSearch();
      listsEl.innerHTML = '<p class="disc-loading">Loading published events\u2026</p>';
      var cfg2 = { city: citySlug(sel.city), cityName: sel.city, state: sel.state, cityExact: sel.city, view: 'hub', genre: '', noMeta: true,
        cityHref: '/discover/#city=' + encodeURIComponent(sel.city) + (sel.state ? '&state=' + encodeURIComponent(sel.state) : ''), fallbackTz: cfg.fallbackTz || 'America/Los_Angeles' };
      var result = await load(c, cfg2, new Date(), geos);
      if (mine !== gen) return;   /* a newer pick (or a cleared hash) owns the screen now: no draw, no retry button, no count */
      draw(listsEl, cfg2, result, '');
    }
    async function run() {
      citiesEl.innerHTML = '<p class="disc-loading">Loading cities\u2026</p>';
      var c = mk();
      if (!c) { citiesEl.innerHTML = renderCities(null, { failed: true }); settle(citiesEl); return; }
      var both = await Promise.all([loadCityRows(c, new Date().toISOString()), geoFetch(c, cfg.geoTimeoutMs)]);   /* one round trip, not two in a row; city_geo gives up after GEO_TIMEOUT_MS */
      var r = both[0], geo = both[1];
      if (r.failed) { citiesEl.innerHTML = renderCities(null, { failed: true }); settle(citiesEl); return; }
      geos = ok(geo) ? (geo.data || []) : [];   /* city_geo failing is not fatal: tzFromGeo falls back to the LA timezone */
      cities = cityList(r.rows, cfg.fallbackTz, geos);
      citiesEl.innerHTML = renderCities(cities, { truncated: r.truncated });
      settle(citiesEl);
      await openCity();
    }
    if (!citiesEl.__discBound) {
      citiesEl.__discBound = true;
      citiesEl.addEventListener('click', function (ev) {
        var b = ev.target && ev.target.closest ? ev.target.closest('.disc-retry') : null;
        if (b) run();
      });
      listsEl.addEventListener('click', function (ev) {
        var b = ev.target && ev.target.closest ? ev.target.closest('.disc-retry') : null;
        if (b) openCity();
      });
      if (root.addEventListener) root.addEventListener('hashchange', openCity);
    }
    return run();
  }

  function boot() {
    /* The page config is DATA (a non-executable JSON block, CSP: no inline script), with the old window.KIL_DISCOVER global still honoured. */
    var cfg = root.KIL_DISCOVER;
    if (!cfg && root.document) { try { var cb = root.document.getElementById('kil-discover-config'); if (cb) cfg = root.KIL_DISCOVER = JSON.parse(cb.textContent); } catch (e) { cfg = null; } }
    if (!cfg || cfg.kind === 'static') return;
    if (cfg.kind === 'cities') {
      mountCities(root.document.getElementById('disc-cities'), root.document.getElementById('disc-lists'), cfg);
      return;
    }
    var el = root.document && root.document.getElementById('disc-lists');
    if (!el) return;
    mount(el, cfg);
  }

  if (typeof root.document !== 'undefined') {
    if (root.document.readyState === 'loading') root.document.addEventListener('DOMContentLoaded', boot);
    else boot();
  }

  var api = {
    EVENT_COLUMNS: EVENT_COLUMNS,
    EXPLORE_OR: EXPLORE_OR,
    EVENT_LIMIT: EVENT_LIMIT,
    esc: esc,
    safeUrl: safeUrl,
    citySlug: citySlug,
    eventCitySlug: eventCitySlug,
    genreTags: genreTags,
    genreLabels: genreLabels,
    weekendBounds: weekendBounds,
    prepare: prepare,
    dedupe: dedupe,
    description: description,
    renderLists: renderLists,
    itemList: itemList,
    eventsForSchema: eventsForSchema,
    countLine: countLine,
    amazonHref: amazonHref,
    merchHref: merchHref,
    buildEventsQuery: buildEventsQuery,
    buildCitiesQuery: buildCitiesQuery,
    loadCityRows: loadCityRows,
    CITY_PAGE: CITY_PAGE,
    CITY_COLUMNS: CITY_COLUMNS,
    CITY_ROWS_LIMIT: CITY_ROWS_LIMIT,
    cityList: cityList,
    renderCities: renderCities,
    parseCityHash: parseCityHash,
    tzFromGeo: tzFromGeo,
    load: load,
    mount: mount,
    mountCities: mountCities,
    GEO_TIMEOUT_MS: GEO_TIMEOUT_MS,
    isElectronic: isElectronic,
    unlistable: unlistable,
    searchMatch: searchMatch,
    applySearch: applySearch,
    settle: settle
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.KilDiscover = api;
})(typeof window !== 'undefined' ? window : globalThis);
