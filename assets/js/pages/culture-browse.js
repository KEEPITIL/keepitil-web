/* CULTURE browse layout (Joe via KODE 12-21/22, Muse's YouTube-mobile design): a YouTube-app header (search + one bell, then the pills All | Articles | Videos | Shorts) and sections in this order: Articles, Videos, Shorts (Joe 12-22: 1.) Articles 2.) videos 3.) shorts) (an empty one is hidden). A Short opens the full-screen vertical viewer (culture-shorts.js); a Video opens the watch page (player, title, source, description, recommended); the bell opens the inbox (culture-inbox.js).
   Chips on top (All / Articles / Videos / Shorts, the only filter); full-width 16:9 video cards with a duration badge, a round channel avatar, a bold 2-line title and a grey 'channel · date' line; a horizontal row of 9:16 Shorts; Article cover cards. Whole card is the tap target. KEEPITIL dark/purple look.
   Reads the tables Culture already reads (public.videos: approved + embed_status active; public.blog_articles: published).
   Nothing is invented: a card shows only what its row carries. The skeleton in culture/index.html has the SAME box sizes, so the first
   paint is the final layout and the data only fills it in (no layout shift).
   Playback opens in one player sheet. It is started by the visitor's tap, so sound is allowed; ONE shared mute state
   (KIL_CULTURE_AUDIO.userMuted, kept for the session) drives YouTube iframes and native <video> alike, and the legacy feed's sound button reads it too.
   Videos that cannot be embedded (YouTube error 100/101/150, or oEmbed 401/404 = embedding off, age-restricted, private, gone)
   are dropped silently (the player moves on to the next item) and remembered on this device. A customer never sees an error or a fallback link.
   Pure helpers are exported on window.KilCultureBrowse for the unit tests. */
(function (root, factory) {
  var api = factory(root);
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.KilCultureBrowse = api;
})(typeof self !== 'undefined' ? self : this, function (root) {
  'use strict';

  /* the public anon config Culture already ships (culture-supabase-cfg.js); RLS limits anon to approved + active rows */
  var SB = { U: 'https://ovmqtzjfpzrbzrlkxwgw.supabase.co', K: 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6Im92bXF0empmcHpyYnpybGt4d2d3Iiwicm9sZSI6ImFub24iLCJpYXQiOjE3ODEyMDM5OTEsImV4cCI6MjA5Njc3OTk5MX0.rqFG5illhiePFOnqkKaA7nVSv_LWtJ95HHW1NVIo6CQ' };
  var CH = ['all', 'article', 'video', 'short'];
  var BAD_KEY = 'kil_cul_bad', OK_KEY = 'kil_cul_ok', MUTE_KEY = 'kil_cul_muted';

  /* ── pure helpers ── */
  function esc(s) { return String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;'); }
  function ytId(row) {
    var s = (row && (row.embed_url || row.source_url)) || '';
    var m = String(s).match(/(?:\/embed\/|\/shorts\/|[?&]v=|youtu\.be\/)([A-Za-z0-9_-]{11})(?![A-Za-z0-9_-])/);
    return m ? m[1] : '';
  }
  function isNative(row) { return /\.(mp4|webm|mov)(\?|$)/i.test((row && row.embed_url) || ''); }
  function thumb(row) {
    if (row && row.thumbnail_url) return row.thumbnail_url;
    var id = ytId(row); return id ? 'https://i.ytimg.com/vi/' + id + '/hqdefault.jpg' : '';
  }
  /* 75 -> 1:15, 3725 -> 1:02:05; nothing when the row has no duration (never a made-up one) */
  function fmtDur(sec) {
    sec = Math.round(Number(sec)); if (!(sec > 0) || sec > 359999) return '';
    var h = Math.floor(sec / 3600), m = Math.floor(sec % 3600 / 60), s = sec % 60;
    return h ? h + ':' + (m < 10 ? '0' : '') + m + ':' + (s < 10 ? '0' : '') + s : m + ':' + (s < 10 ? '0' : '') + s;
  }
  /* round channel avatar: the channel's first letter (the tables carry no channel picture) */
  function initial(name) { var m = String(name || '').trim().match(/[A-Za-z0-9]/); return m ? m[0].toUpperCase() : ''; }
  function fmtDate(iso) {
    var d = new Date(iso); if (!iso || isNaN(d)) return '';
    return ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'][d.getUTCMonth()] + ' ' + d.getUTCDate() + ', ' + d.getUTCFullYear();
  }
  /* Verdicts are remembered on this device WITH an expiry (a number, ms since epoch). 1 = legacy "bad, no expiry". */
  var DAY = 86400000, TTL_OEMBED = DAY, TTL_PLAYER = 7 * DAY;
  function isBad(bad, id, now) { var v = bad && bad[id]; return !!v && (v === 1 || v > (now == null ? Date.now() : now)); }
  /* The rows to show: anything flagged bad (and not expired) on this device is hidden. */
  function visible(rows, bad, now) { return (rows || []).filter(function (r) { var id = ytId(r); return !(id && isBad(bad, id, now)); }); }
  /* YouTube player error codes that mean "cannot play embedded". */
  function isBlockedCode(c) { c = Number(c); return c === 5 || c === 100 || c === 101 || c === 150 || c === 152; }
  /* oEmbed status -> can it embed? 200 yes; 401 (embedding off / age-restricted) and 404 (gone / private) no; anything else: unknown, keep. */
  function oembedVerdict(status) { return status === 401 || status === 404 ? 'bad' : (status === 200 ? 'ok' : 'unknown'); }   /* 403 / 429 / 5xx = rate limit or outage: never cached, never hides */
  /* One shared mute state. el can be a native <video>/<audio> (muted property) or a YouTube iframe (postMessage). */
  function applyMute(el, muted) {
    if (!el) return;
    if (typeof el.muted === 'boolean') { el.muted = !!muted; if (!muted && el.volume === 0) el.volume = 0.5; return; }
    try { el.contentWindow.postMessage(JSON.stringify({ event: 'command', func: muted ? 'mute' : 'unMute', args: [] }), '*'); } catch (e) {}
    if (!muted) { try { el.contentWindow.postMessage(JSON.stringify({ event: 'command', func: 'setVolume', args: [50] }), '*'); } catch (e) {} }
  }
  /* The item after `row` in `list` that can still play (skips hidden ones); none -> null. */
  function nextPlayable(list, row, bad) {
    var vis = visible(list, bad), i = -1;
    for (var k = 0; k < (list || []).length; k++) { if (list[k] === row || (row && list[k].id === row.id)) { i = k; break; } }
    for (var j = i + 1; j < list.length; j++) { var id = ytId(list[j]); if (!(id && isBad(bad, id)) && (id || isNative(list[j]))) return list[j]; }
    return vis.length && i < 0 ? vis[0] : null;
  }
  /* search: every word of the query must appear in the title, the channel/artist or the genre (case-insensitive); an empty query matches all */
  function matches(row, q) {
    q = String(q || '').toLowerCase().trim(); if (!q) return true;
    var hay = [row && row.title, row && row.creator_name, row && row.artist_name, row && row.genre].join(' ').toLowerCase();
    return q.split(/\s+/).every(function (w) { return hay.indexOf(w) >= 0; });
  }
  /* the videos to recommend after `row`: same genre first, then the rest, each newest first; the row itself and hidden ones left out */
  function recommend(list, row, bad, max) {
    var g = row && row.genre ? String(row.genre).toLowerCase() : '', same = [], rest = [];
    visible(list, bad).forEach(function (r) {
      if (!r || (row && r.id === row.id) || !(ytId(r) || isNative(r))) return;
      (g && r.genre && String(r.genre).toLowerCase() === g ? same : rest).push(r);
    });
    function newest(a, b) { return (Date.parse(b.published_at) || 0) - (Date.parse(a.published_at) || 0); }
    return same.sort(newest).concat(rest.sort(newest)).slice(0, max || 20);
  }
  function metaLine(who, iso) { return esc(who || '') + (who && iso ? ' · ' : '') + esc(fmtDate(iso)); }
  function cardVideo(r, short) {
    var t = thumb(r), id = ytId(r), d = fmtDur(r.duration_seconds), who = r.creator_name, ini = initial(who);
    var head = '<a class="cb-card ' + (short ? 'cb-short' : 'cb-vid') + '" href="' + esc(r.source_url || '#') + '" data-id="' + esc(id || r.id) + '" data-rid="' + esc(r.id) + '" rel="noopener">'
      + '<span class="cb-thumb">' + (t ? '<img src="' + esc(t) + '" alt="" loading="lazy" decoding="async"/>' : '') + '<span class="cb-play" aria-hidden="true"></span>' + (d ? '<span class="cb-dur">' + d + '</span>' : '') + '</span>';
    var title = '<span class="cb-t">' + esc(r.title || 'Untitled') + '</span>', meta = '<span class="cb-m">' + metaLine(who, r.published_at) + '</span>';
    if (short) return head + title + meta + '</a>';
    return head + '<span class="cb-info"><span class="cb-av" aria-hidden="true">' + esc(ini) + '</span><span class="cb-tx">' + title + meta + '</span></span></a>';
  }
  function cardArticle(r) {
    return '<a class="cb-card cb-art" href="' + esc(r.url || '#') + '">'
      + '<span class="cb-thumb">' + (r.image_url ? '<img src="' + esc(r.image_url) + '" alt="" loading="lazy" decoding="async"/>' : '') + '</span>'
      + '<span class="cb-body"><span class="cb-t cb-t-art">' + esc(r.title || 'Untitled') + '</span>'
      + '<span class="cb-m">' + metaLine(r.artist_name, r.published_at) + '</span></span></a>';
  }

  /* Some published blog_articles rows have no page (held for a sharp photo, or pulled), so their card would open a 404. `pages` are the built article addresses (the "All articles" list on /culture/, kept
     equal to the files by tests/article-index.test.cjs). An /article/ row not among them is left out; with no list, nothing is filtered. */
  function articleKey(u) { return String(u || '').replace(/^https?:\/\/(www\.)?keepitil\.com/i, '').replace(/[?#].*$/, '').replace(/\/+$/, ''); }
  function builtOnly(rows, pages) {
    var have = {}; (pages || []).forEach(function (p) { have[articleKey(p)] = true; });
    return (rows || []).filter(function (r) { var k = articleKey(r && r.url); return !!k && (!pages || !pages.length || k.indexOf('/article/') !== 0 || have[k] === true); });
  }

  var api = { builtOnly: builtOnly, esc: esc, ytId: ytId, isNative: isNative, thumb: thumb, fmtDate: fmtDate, visible: visible, isBlockedCode: isBlockedCode,
    isBad: isBad, TTL_OEMBED: TTL_OEMBED, TTL_PLAYER: TTL_PLAYER, oembedVerdict: oembedVerdict, nextPlayable: nextPlayable, applyMute: applyMute, cardVideo: cardVideo, fmtDur: fmtDur, initial: initial, cardArticle: cardArticle, CHIPS: CH, matches: matches, recommend: recommend };
  if (!root.document || typeof root.document.getElementById !== 'function') return api;

  /* ── browser part ── */
  var doc = root.document, $ = function (id) { return doc.getElementById(id); };
  function builtPages() { return [].map.call(doc.querySelectorAll('.cul-index a[href]'), function (a) { return a.getAttribute('href'); }); }
  root.kilBuiltArticles = function (rows) { return builtOnly(rows, builtPages()); };
  var A = root.KIL_CULTURE_AUDIO = root.KIL_CULTURE_AUDIO || {};
  var box = null, state = { type: 'all', q: '', video: [], short: [], article: [], total: { video: 0, short: 0, article: 0 }, shown: { video: 12, short: 30 } };
  var bad = {}, okIds = {};
  try { bad = JSON.parse(root.localStorage.getItem(BAD_KEY) || '{}') || {}; okIds = JSON.parse(root.localStorage.getItem(OK_KEY) || '{}') || {}; } catch (e) {}
  function save() { try { root.localStorage.setItem(BAD_KEY, JSON.stringify(bad)); root.localStorage.setItem(OK_KEY, JSON.stringify(okIds)); } catch (e) {} }
  try { if (root.sessionStorage.getItem(MUTE_KEY) === '1') A.userMuted = true; } catch (e) {}

  A.setSharedMute = function (m) {
    A.userMuted = !!m;
    try { root.sessionStorage.setItem(MUTE_KEY, m ? '1' : '0'); } catch (e) {}
    var f = $('cbPlayerBody') && $('cbPlayerBody').querySelector('iframe,video'); if (f) applyMute(f, !!m);
    paintMute();
    try { doc.dispatchEvent(new CustomEvent('kil-culture-audio')); } catch (e) {}
  };

  function get(path, count) {
    var h = { apikey: SB.K, Authorization: 'Bearer ' + SB.K };
    if (count) h.Prefer = 'count=exact';
    return root.fetch(SB.U + '/rest/v1/' + path, { headers: h }).then(function (r) {
      if (!r.ok) throw new Error('http ' + r.status);
      var cr = r.headers.get('content-range'), n = cr ? Number(String(cr).split('/')[1]) : NaN;
      return r.json().then(function (rows) { return { rows: rows, n: isNaN(n) ? rows.length : n }; });
    });
  }
  var VSEL = 'videos?select=id,provider,title,creator_name,source_url,embed_url,thumbnail_url,duration_seconds,published_at,is_short,description,genre&review_status=eq.approved&embed_status=eq.active&order=published_at.desc';

  function render() {
    if (!box) return;
    var t = state.type;
    var q = state.q, mq = function (r) { return matches(r, q); };
    var v = visible(state.video, bad).filter(mq), s = visible(state.short, bad).filter(mq), a = state.article.filter(mq);
    var showV = t === 'all' || t === 'video', showS = t === 'all' || t === 'short', showA = t === 'all' || t === 'article';
    var ready = box.classList.contains('cb-ready');
    box.classList.toggle('cb-viewall', t === 'all');
    /* a section with no items is hidden (never filled with fake ones); before the data lands the skeleton keeps its space */
    function sec(id, on, n) { var e = $(id); if (e) e.hidden = !on || (ready && !n); }
    sec('cbSecArticle', showA, a.length); sec('cbSecVideo', showV, v.length); sec('cbSecShort', showS, s.length);
    var vn = t === 'all' ? (q ? 24 : 8) : state.shown.video;
    $('cbVideoGrid').innerHTML = v.slice(0, vn).map(function (r) { return cardVideo(r, false); }).join('');
    $('cbShortRow').innerHTML = s.slice(0, state.shown.short).map(function (r) { return cardVideo(r, true); }).join('');
    $('cbArtGrid').innerHTML = a.slice(0, t === 'all' ? (q ? 24 : 6) : 60).map(cardArticle).join('');
    var more = $('cbMoreVideo'); if (more) { more.style.visibility = (t === 'video' && v.length > vn) ? 'visible' : 'hidden'; more.style.display = t === 'video' ? '' : 'none'; more.textContent = 'Show more videos'; }
    /* "See all" in a section head opens that section (only in the All view) */
    [].forEach.call(box.querySelectorAll('.cb-all'), function (b) { b.style.visibility = t === 'all' ? 'visible' : 'hidden'; });
    [].forEach.call(box.querySelectorAll('.cb-chip'), function (b) { var on = b.getAttribute('data-ch') === t; b.classList.toggle('on', on); b.setAttribute('aria-selected', on ? 'true' : 'false'); });
    var nr = $('cbNoRes'); if (nr) nr.hidden = !ready || ((showV ? v.length : 0) + (showS ? s.length : 0) + (showA ? a.length : 0)) > 0;
    verifyVisible();
  }
  function setType(t) {
    if (CH.indexOf(t) < 0) t = 'all';
    state.type = t; render();
    try { var u = new URL(root.location.href); if (t === 'all') u.searchParams.delete('t'); else u.searchParams.set('t', t); root.history.replaceState(null, '', u.pathname + u.search + u.hash); } catch (e) {}
    if (box && box.scrollIntoView && root.scrollY > box.offsetTop) box.scrollIntoView({ block: 'start' });
  }

  /* ── embed check ──
     verdict(id) -> Promise 'ok' | 'bad' | 'unknown'. Cached on this device with an expiry (ok and oEmbed-bad 24h; player-error bad 7d).
     A 403 / 429 / 5xx is NOT cached and never hides anything. Used before first paint (first screen), before a tap opens the player,
     and for cards that scroll into view. */
  var pending = {}, VERDICT_CAP = 2000;
  function cachedOk(id) { return !!(okIds[id] && okIds[id] > Date.now()); }
  /* verdict() capped: if YouTube has not answered in capMs the caller gets 'unknown' (the fetch itself keeps going and still fills the cache). */
  function verdictCapped(id, capMs) {
    return new Promise(function (res) { var done = false, t = root.setTimeout(function () { if (!done) { done = true; res('unknown'); } }, capMs); verdict(id).then(function (v) { if (!done) { done = true; root.clearTimeout(t); res(v); } }); });
  }
  function verdict(id) {
    if (!/^[A-Za-z0-9_-]{11}$/.test(id || '')) return Promise.resolve('unknown');
    var now = Date.now();
    if (isBad(bad, id, now)) return Promise.resolve('bad');
    if (okIds[id] && okIds[id] > now) return Promise.resolve('ok');
    if (pending[id]) return pending[id];
    pending[id] = root.fetch('https://www.youtube.com/oembed?format=json&url=' + encodeURIComponent('https://www.youtube.com/watch?v=' + id))
      .then(function (r) {
        var v = oembedVerdict(r.status);
        if (v === 'bad') { bad[id] = Date.now() + TTL_OEMBED; save(); } else if (v === 'ok') { okIds[id] = Date.now() + TTL_OEMBED; save(); }
        return v;
      }).catch(function () { return 'unknown'; }).then(function (v) { delete pending[id]; return v; });
    return pending[id];
  }
  function dropDom(id) {
    [].forEach.call(doc.querySelectorAll('.cb-card[data-id="' + id + '"]'), function (c) { if (c.parentNode) c.parentNode.removeChild(c); });
  }
  /* FLAG FOR REVIEW (never a hide): the edge function cannot read YouTube from Supabase's IPs (bot wall), so the player is the sensor. When YouTube refuses a video in OUR player
     (100/101/150/152/5) we tell the server once per video per session; public.flag_video_unplayable only records a flag (rate limited, anon, no videos write) and an admin or the hourly SQL decides. Fire and forget. */
  var reported = {};
  function report(id, code) {
    if (!id || reported[id] || !/^[A-Za-z0-9_-]{11}$/.test(id) || !isBlockedCode(code) || Number(code) === 5 || !root.fetch) return;   /* 5 = the HTML5 player failed on THIS device: skip, but it says nothing about the video, so never report it */
    reported[id] = 1;
    try {
      root.fetch(SB.U + '/rest/v1/rpc/flag_video_unplayable', { method: 'POST', headers: { apikey: SB.K, Authorization: 'Bearer ' + SB.K, 'Content-Type': 'application/json' }, body: JSON.stringify({ p_external_id: id, p_code: Number(code) }) })
        .then(function () {}, function () {});
    } catch (e) {}
  }
  function drop(id, ttl) { bad[id] = Date.now() + (ttl || TTL_PLAYER); save(); dropDom(id); }
  var queue = [], running = 0, io = null;
  function pump() {
    while (running < 3 && queue.length) {
      (function (id) { running++; verdict(id).then(function (v) { if (v === 'bad') dropDom(id); }).then(function () { running--; pump(); }); })(queue.shift());
    }
  }
  function verifyVisible() {
    if (!('IntersectionObserver' in root)) return;
    if (!io) io = new root.IntersectionObserver(function (es) {
      es.forEach(function (e) {
        if (!e.isIntersecting) return; io.unobserve(e.target);
        var id = e.target.getAttribute('data-id');
        if (id && queue.indexOf(id) < 0) { queue.push(id); pump(); }
      });
    }, { rootMargin: '300px' });
    [].forEach.call(box.querySelectorAll('.cb-vid[data-id], .cb-short[data-id]'), function (c) { io.observe(c); });
  }

  /* ── overlays (watch page, shorts viewer, inbox) share one back-stack: the phone's back gesture / browser Back closes the top one and returns to where you were ── */
  var ovStack = [];
  function ovIndex(name) { for (var i = ovStack.length - 1; i >= 0; i--) if (ovStack[i].name === name) return i; return -1; }
  function ovOpen(name, closeFn) {
    if (ovIndex(name) >= 0) return;
    ovStack.push({ name: name, close: closeFn });
    try { root.history.pushState({ kilOv: name }, ''); } catch (e) {}
  }
  /* UI close (back arrow, Esc): through history when the entry is ours, so the stack and the address agree */
  function ovClose(name) {
    var i = ovIndex(name); if (i < 0) return;
    var viaHistory = false; try { viaHistory = !!(root.history.state && root.history.state.kilOv) && i === ovStack.length - 1; } catch (e) {}
    if (viaHistory) { try { root.history.back(); return; } catch (e) {} }
    var e2 = ovStack.splice(i, 1)[0]; e2.close();
  }
  root.addEventListener('popstate', function () { var t = ovStack.pop(); if (t) t.close(); });
  function closeAllOverlays() { while (ovStack.length) ovStack.pop().close(); }

  /* ── player sheet = the watch page for videos ── */
  var cur = null, curShort = false, softMuted = false, playerGen = 0;   /* playerGen: one number per opened player; a YouTube error counts only from THAT player's own frame */   /* softMuted: started muted only because the tap gesture was spent awaiting the verdict */
  function paintMute() {
    var b = $('cbMute'); if (!b) return;
    b.setAttribute('aria-pressed', A.userMuted ? 'true' : 'false');
    b.setAttribute('aria-label', A.userMuted ? 'Unmute' : 'Mute');
    b.textContent = softMuted ? 'Tap for sound' : (A.userMuted ? 'Sound off' : 'Sound on');
  }
  function closePlayer() {
    var p = $('cbPlayer'); if (!p) return;
    p.hidden = true; softMuted = false; $('cbPlayerBody').innerHTML = ''; doc.documentElement.classList.remove('cb-lock'); cur = null; playerGen++;
    if (A) A.cultureAudioArmed = true;
  }
  function renderWatch(row, short) {
    var w = $('cbWatch'); if (!w) return;
    $('cbWTitle').textContent = row.title || '';
    $('cbWMeta').innerHTML = metaLine(row.creator_name, row.published_at);
    var d = String(row.description || '').trim(), db = $('cbWDescBox');
    if (db) { db.hidden = !d; db.classList.remove('open'); $('cbWDesc').textContent = d; var bt = $('cbWDescBtn'); bt.textContent = 'Show more'; bt.setAttribute('aria-expanded', 'false'); bt.hidden = d.length < 120 && d.indexOf('\n') < 0; }
    var rec = short ? [] : recommend(state.video, row, bad, 20);
    $('cbWRecH').hidden = !rec.length;
    $('cbWRec').innerHTML = rec.map(function (r) {
      var t = thumb(r), dur = fmtDur(r.duration_seconds);
      return '<button type="button" class="cb-rc" data-rid="' + esc(r.id) + '"><span class="cb-thumb">' + (t ? '<img src="' + esc(t) + '" alt="" loading="lazy" decoding="async"/>' : '') + (dur ? '<span class="cb-dur">' + dur + '</span>' : '') + '</span>'
        + '<span class="cb-tx"><span class="cb-t">' + esc(r.title || 'Untitled') + '</span><span class="cb-m">' + metaLine(r.creator_name, r.published_at) + '</span></span></button>';
    }).join('');
    $('cbPlayer').scrollTop = 0;
  }
  /* Tap: the sheet opens at once (empty), the oEmbed verdict is awaited, a bad video is dropped silently and the next one is tried; the iframe never loads for a video that cannot embed. */
  function openPlayer(row, short, hops) {
    var p = $('cbPlayer'), body = $('cbPlayerBody'); if (!p || !body) return;
    playerGen++; cur = row; curShort = !!short; body.className = 'cb-pbody ' + (short ? 'cb-p916' : 'cb-p169'); body.innerHTML = '';
    if (p.hidden) ovOpen('watch', closePlayer);
    renderWatch(row, short);
    p.hidden = false; doc.documentElement.classList.add('cb-lock'); paintMute(); A.cultureAudioArmed = true;
    var id = ytId(row), mine = playerGen;   /* this open's own number: reopening the SAME row (A, B, A) never lets the first A's late answer act on the latest watch */
    if (isNative(row) || !id) { mountPlayer(row, short); return; }
    /* Verdict already known good: create and mount the iframe SYNCHRONOUSLY inside the tap, so iOS still counts it as the gesture and sound plays. */
    if (cachedOk(id)) { mountPlayer(row, short); return; }
    /* Otherwise await the verdict, at most 2 s (then mount as unknown, so the sheet is never empty). The gesture may be spent by then, so start muted: the next tap on "Tap for sound" turns it on. */
    verdictCapped(id, VERDICT_CAP).then(function (v) {
      if (playerGen !== mine) return;   /* closed, switched or reopened meanwhile */
      if (v === 'bad') {
        dropDom(id);
        var next = (hops || 0) < 8 ? nextPlayable(short ? state.short : state.video, row, bad) : null;
        if (next) openPlayer(next, short, (hops || 0) + 1); else ovClose('watch');
        return;
      }
      mountPlayer(row, short, !A.userMuted);
    });
  }
  function mountPlayer(row, short, startMuted) {
    var p = $('cbPlayer'), body = $('cbPlayerBody'); if (!p || !body) return;
    var id = ytId(row), mute = !!A.userMuted || !!startMuted;
    softMuted = !!startMuted;
    if (isNative(row)) {
      body.innerHTML = '<video controls playsinline autoplay src="' + esc(row.embed_url) + '"></video>';
      var v = body.querySelector('video'); v.muted = mute; v.volume = 0.5;
    } else if (id) {
      body.innerHTML = '<iframe title="' + esc(row.title || 'Video') + '" allow="autoplay; encrypted-media; picture-in-picture; fullscreen" allowfullscreen referrerpolicy="strict-origin-when-cross-origin" src="https://www.youtube-nocookie.com/embed/'
        + id + '?autoplay=1&playsinline=1&rel=0&modestbranding=1&enablejsapi=1&mute=' + (mute ? 1 : 0) + '&origin=' + encodeURIComponent(root.location.origin) + '"></iframe>';
      var f = body.querySelector('iframe'); f.setAttribute('data-gen', String(playerGen));
      f.addEventListener('load', function () {
        try { f.contentWindow.postMessage(JSON.stringify({ event: 'listening', id: 1, channel: 'widget' }), '*'); } catch (e) {}
        ['onError'].forEach(function (ev) { try { f.contentWindow.postMessage(JSON.stringify({ event: 'command', func: 'addEventListener', args: [ev] }), '*'); } catch (e) {} });
        applyMute(f, !!A.userMuted || softMuted);   /* a soft-muted mount (gesture spent awaiting the verdict) stays muted until the "Tap for sound" tap */
      });
    } else { return; }
    $('cbPlayerTitle').textContent = row.title || '';
    paintMute();
    $('cbClose').focus();
  }
  root.addEventListener('message', function (ev) {
    if (!cur || !/^https:\/\/(www\.)?youtube(-nocookie)?\.com$/.test(ev.origin)) return;
    /* Only the CURRENT player's own frame may skip or report: a late error from the previous video, another frame on the page or a native card (no frame) is ignored. */
    var pf = $('cbPlayerBody') && $('cbPlayerBody').querySelector('iframe');
    if (!pf || !pf.contentWindow || ev.source !== pf.contentWindow || pf.getAttribute('data-gen') !== String(playerGen)) return;
    var d = ev.data; if (typeof d === 'string') { try { d = JSON.parse(d); } catch (e) { return; } }
    if (d && d.event === 'onError') {
      var code = d.info != null && typeof d.info === 'object' ? d.info.errorCode : d.info;
      if (isBlockedCode(code)) {
        /* Customers never see a fallback message: drop the card silently and play the next one in the same row. */
        var id = ytId(cur), row = cur, short = curShort; if (id) { drop(id, TTL_PLAYER); report(id, code); }
        var next = nextPlayable(short ? state.short : state.video, row, bad);
        if (next) openPlayer(next, short); else ovClose('watch');
      }
    }
  });

  function resetHome() {
    closeAllOverlays();
    state.q = ''; state.shown.video = 12; var si = $('cbSearch'); if (si) si.value = '';
    state.type = 'all'; render();
    try { var u = new URL(root.location.href); u.searchParams.delete('t'); root.history.replaceState(null, '', u.pathname + u.search + u.hash); } catch (e) {}
    try { root.scrollTo(0, 0); } catch (e) {}
  }
  /* what the Shorts viewer and the inbox need from this module */
  api.host = { sb: SB, ytId: ytId, isNative: isNative, thumb: thumb, esc: esc, metaLine: metaLine, applyMute: applyMute, A: A, cachedOk: cachedOk, verdictCapped: verdictCapped, drop: drop, report: report, isBlockedCode: isBlockedCode,
    ovOpen: ovOpen, ovClose: ovClose, paintMute: paintMute, closeAllOverlays: closeAllOverlays, resetHome: resetHome, state: function () { return state; } };

  function init() {
    box = $('culBrowse'); if (!box) return;
    doc.body.classList.add('cul-browse');
    box.addEventListener('click', function (e) {
      var chip = e.target.closest && e.target.closest('.cb-chip'); if (chip) { setType(chip.getAttribute('data-ch')); return; }
      var all = e.target.closest && e.target.closest('.cb-all'); if (all) { setType(all.getAttribute('data-ch')); return; }
      var more = e.target.closest && e.target.closest('[data-more]'); if (more) { state.shown.video += 12; render(); return; }
      var card = e.target.closest && e.target.closest('.cb-vid, .cb-short');
      if (card) {
        var rid = card.getAttribute('data-rid'), list = state.video.concat(state.short), row = list.filter(function (r) { return r.id === rid; })[0];
        if (row && (ytId(row) || isNative(row))) {
          e.preventDefault();
          var isShort = card.classList.contains('cb-short');
          if (isShort && root.KilShorts) root.KilShorts.open(visible(state.short, bad).filter(function (r) { return matches(r, state.q); }), row);   /* full-screen vertical viewer */
          else openPlayer(row, isShort);                                                                                                         /* watch page */
        }
      }
    });
    $('cbClose').addEventListener('click', function () { ovClose('watch'); });
    $('cbPlayer').addEventListener('click', function (e) {
      var rc = e.target.closest && e.target.closest('.cb-rc');
      if (rc) { var rid = rc.getAttribute('data-rid'), row = state.video.filter(function (r) { return r.id === rid; })[0]; if (row) openPlayer(row, false); return; }   /* recommended: plays in place */
      var db = e.target.closest && e.target.closest('#cbWDescBtn');
      if (db) { var bx = $('cbWDescBox'), on = !bx.classList.contains('open'); bx.classList.toggle('open', on); db.textContent = on ? 'Show less' : 'Show more'; db.setAttribute('aria-expanded', on ? 'true' : 'false'); }
    });
    doc.addEventListener('keydown', function (e) { if (e.key === 'Escape' && cur) ovClose('watch'); });
    /* header: search (filters the Culture content on the page as you type) and the bell (inbox) */
    var sf = $('cbSearchForm'), si = $('cbSearch'), st = null;
    if (sf) sf.addEventListener('submit', function (e) { e.preventDefault(); if (si) si.blur(); });
    if (si) si.addEventListener('input', function () { root.clearTimeout(st); st = root.setTimeout(function () { state.q = si.value; state.shown.video = 12; render(); }, 120); });
    var bell = $('cbBell'); if (bell) bell.addEventListener('click', function () { if (root.KilInbox) root.KilInbox.open(); });
    /* tapping Culture in the nav, even when already here, goes back to the Culture home: All, top of the page, nothing open, search cleared */
    doc.addEventListener('click', function (e) {
      if (e.defaultPrevented) return;
      var a = e.target.closest && e.target.closest('a[href]'); if (!a || (box && box.contains(a))) return;
      var u; try { u = new URL(a.href, root.location.href); } catch (x) { return; }
      if (u.origin !== root.location.origin || u.search || u.hash) return;
      if (u.pathname.replace(/\/+$/, '') !== '/culture' || root.location.pathname.replace(/\/+$/, '') !== '/culture') return;
      e.preventDefault(); resetHome();
    });
    $('cbMute').addEventListener('click', function () {
      if (softMuted) { softMuted = false; var f = $('cbPlayerBody').querySelector('iframe,video'); if (f) applyMute(f, !!A.userMuted); paintMute(); return; }   /* this tap is the gesture: sound on (unless the visitor muted) */
      A.setSharedMute(!A.userMuted);
    });
    var q = null; try { q = new URL(root.location.href).searchParams.get('t'); } catch (e) {}
    if (q && CH.indexOf(q) > 0) state.type = q;
    Promise.all([
      get(VSEL + '&is_short=eq.false&limit=40', true).catch(function () { return null; }),
      get(VSEL + '&is_short=eq.true&limit=60', true).catch(function () { return null; }),
      get('blog_articles?select=title,image_url,url,artist_name,published_at&status=eq.published&order=published_at.desc&limit=60', true).catch(function () { return null; })
    ]).then(function (r) {
      if (r[0]) { state.video = r[0].rows; state.total.video = r[0].n; }
      if (r[1]) { state.short = r[1].rows; state.total.short = r[1].n; }
      if (r[2]) { state.article = builtOnly(r[2].rows, builtPages()); state.total.article = state.article.length; }
      /* First screen is verified BEFORE it paints (the skeleton holds the space, so nothing moves): the first 8 videos and first 8 shorts, 1.5 s at most. */
      var first = visible(state.video, bad).slice(0, 8).concat(visible(state.short, bad).slice(0, 8)).map(ytId).filter(Boolean);
      var cap = new Promise(function (res) { root.setTimeout(res, 1500); });
      return Promise.race([Promise.all(first.map(verdict)), cap]);
    }).then(function () { box.classList.add('cb-ready'); render(); });
  }
  if (doc.readyState !== 'loading') init(); else doc.addEventListener('DOMContentLoaded', init);
  return api;
});
