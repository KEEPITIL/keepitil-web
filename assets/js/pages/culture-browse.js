/* CULTURE browse layout (Joe via KODE 12-21): Culture = Videos, Shorts, Articles, laid out like FMW Learn / YouTube.
   Chips on top; rows of 16:9 Videos; a row of 9:16 Shorts; Article cover cards. KEEPITIL dark/neon look.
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
  var CH = ['all', 'video', 'short', 'article'];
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
  function isBlockedCode(c) { c = Number(c); return c === 100 || c === 101 || c === 150; }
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
  function cardVideo(r, short) {
    var t = thumb(r), id = ytId(r);
    return '<a class="cb-card ' + (short ? 'cb-short' : 'cb-vid') + '" href="' + esc(r.source_url || '#') + '" data-id="' + esc(id || r.id) + '" data-rid="' + esc(r.id) + '" rel="noopener">'
      + '<span class="cb-thumb">' + (t ? '<img src="' + esc(t) + '" alt="" loading="lazy" decoding="async"/>' : '') + '<span class="cb-play" aria-hidden="true"></span></span>'
      + '<span class="cb-t">' + esc(r.title || 'Untitled') + '</span>'
      + '<span class="cb-m">' + esc(r.creator_name || '') + (r.creator_name && r.published_at ? ' · ' : '') + esc(fmtDate(r.published_at)) + '</span></a>';
  }
  function cardArticle(r) {
    return '<a class="cb-card cb-art" href="' + esc(r.url || '#') + '">'
      + '<span class="cb-thumb">' + (r.image_url ? '<img src="' + esc(r.image_url) + '" alt="" loading="lazy" decoding="async"/>' : '') + '</span>'
      + '<span class="cb-t cb-t-art">' + esc(r.title || 'Untitled') + '</span>'
      + '<span class="cb-m">' + esc(r.artist_name || '') + (r.artist_name && r.published_at ? ' · ' : '') + esc(fmtDate(r.published_at)) + '</span></a>';
  }

  var api = { esc: esc, ytId: ytId, isNative: isNative, thumb: thumb, fmtDate: fmtDate, visible: visible, isBlockedCode: isBlockedCode,
    isBad: isBad, TTL_OEMBED: TTL_OEMBED, TTL_PLAYER: TTL_PLAYER, oembedVerdict: oembedVerdict, nextPlayable: nextPlayable, applyMute: applyMute, cardVideo: cardVideo, cardArticle: cardArticle, CHIPS: CH };
  if (!root.document || typeof root.document.getElementById !== 'function') return api;

  /* ── browser part ── */
  var doc = root.document, $ = function (id) { return doc.getElementById(id); };
  var A = root.KIL_CULTURE_AUDIO = root.KIL_CULTURE_AUDIO || {};
  var box = null, state = { type: 'all', video: [], short: [], article: [], total: { video: 0, short: 0, article: 0 }, shown: { video: 12, short: 30 } };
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
  var VSEL = 'videos?select=id,provider,title,creator_name,source_url,embed_url,thumbnail_url,published_at,is_short&review_status=eq.approved&embed_status=eq.active&order=published_at.desc';

  function render() {
    if (!box) return;
    var t = state.type;
    var v = visible(state.video, bad), s = visible(state.short, bad), a = state.article;
    var showV = t === 'all' || t === 'video', showS = t === 'all' || t === 'short', showA = t === 'all' || t === 'article';
    function sec(id, on) { var e = $(id); if (e) e.hidden = !on; }
    sec('cbSecVideo', showV); sec('cbSecShort', showS); sec('cbSecArticle', showA);
    var vn = t === 'all' ? 8 : state.shown.video;
    $('cbVideoGrid').innerHTML = v.slice(0, vn).map(function (r) { return cardVideo(r, false); }).join('');
    $('cbShortRow').innerHTML = s.slice(0, state.shown.short).map(function (r) { return cardVideo(r, true); }).join('');
    $('cbArtGrid').innerHTML = a.slice(0, t === 'all' ? 6 : 60).map(cardArticle).join('');
    var more = $('cbMoreVideo'); if (more) { var showMore = (t === 'video' && v.length > vn) || (t === 'all' && v.length > 8); more.style.visibility = showMore ? 'visible' : 'hidden'; more.style.display = (t === 'all' || t === 'video') ? '' : 'none'; more.textContent = t === 'all' ? 'See all videos' : 'Show more videos'; }
    [].forEach.call(box.querySelectorAll('.cb-chip'), function (b) { var on = b.getAttribute('data-ch') === t; b.classList.toggle('on', on); b.setAttribute('aria-selected', on ? 'true' : 'false'); });
    [].forEach.call(doc.querySelectorAll('.stats .stat'), function (b) { b.classList.toggle('on', b.getAttribute('data-ch') === t); });
    paintCounts(); verifyVisible();
  }
  function paintCounts() {
    var m = { video: state.total.video, short: state.total.short, article: state.total.article };
    [['cbKV', m.video], ['cbKS', m.short], ['cbKA', m.article]].forEach(function (p) { var e = $(p[0]); if (e && p[1]) e.textContent = p[1] >= 1000 ? (p[1] / 1000).toFixed(1).replace(/\.0$/, '') + 'K' : String(p[1]); });
    [].forEach.call(box.querySelectorAll('.cb-chip .cb-n'), function (e) { var n = m[e.getAttribute('data-k')]; e.textContent = n ? String(n) : ''; });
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

  /* ── player sheet ── */
  var cur = null, curShort = false, softMuted = false;   /* softMuted: started muted only because the tap gesture was spent awaiting the verdict */
  function paintMute() {
    var b = $('cbMute'); if (!b) return;
    b.setAttribute('aria-pressed', A.userMuted ? 'true' : 'false');
    b.setAttribute('aria-label', A.userMuted ? 'Unmute' : 'Mute');
    b.textContent = softMuted ? 'Tap for sound' : (A.userMuted ? 'Sound off' : 'Sound on');
  }
  function closePlayer() {
    var p = $('cbPlayer'); if (!p) return;
    p.hidden = true; softMuted = false; $('cbPlayerBody').innerHTML = ''; doc.documentElement.classList.remove('cb-lock'); cur = null;
    if (A) A.cultureAudioArmed = true;
  }
  /* Tap: the sheet opens at once (empty), the oEmbed verdict is awaited, a bad video is dropped silently and the next one is tried; the iframe never loads for a video that cannot embed. */
  function openPlayer(row, short, hops) {
    var p = $('cbPlayer'), body = $('cbPlayerBody'); if (!p || !body) return;
    cur = row; curShort = !!short; body.className = 'cb-pbody ' + (short ? 'cb-p916' : 'cb-p169'); body.innerHTML = '';
    p.hidden = false; doc.documentElement.classList.add('cb-lock'); paintMute(); A.cultureAudioArmed = true;
    var id = ytId(row), mine = row;
    if (isNative(row) || !id) { mountPlayer(row, short); return; }
    /* Verdict already known good: create and mount the iframe SYNCHRONOUSLY inside the tap, so iOS still counts it as the gesture and sound plays. */
    if (cachedOk(id)) { mountPlayer(row, short); return; }
    /* Otherwise await the verdict, at most 2 s (then mount as unknown, so the sheet is never empty). The gesture may be spent by then, so start muted: the next tap on "Tap for sound" turns it on. */
    verdictCapped(id, VERDICT_CAP).then(function (v) {
      if (cur !== mine) return;   /* closed or switched meanwhile */
      if (v === 'bad') {
        dropDom(id);
        var next = (hops || 0) < 8 ? nextPlayable(short ? state.short : state.video, row, bad) : null;
        if (next) openPlayer(next, short, (hops || 0) + 1); else closePlayer();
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
      var f = body.querySelector('iframe');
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
    var d = ev.data; if (typeof d === 'string') { try { d = JSON.parse(d); } catch (e) { return; } }
    if (d && d.event === 'onError') {
      var code = d.info != null && typeof d.info === 'object' ? d.info.errorCode : d.info;
      if (isBlockedCode(code)) {
        /* Customers never see a fallback message: drop the card silently and play the next one in the same row. */
        var id = ytId(cur), row = cur, short = curShort; if (id) drop(id, TTL_PLAYER);
        var next = nextPlayable(short ? state.short : state.video, row, bad);
        if (next) openPlayer(next, short); else closePlayer();
      }
    }
  });

  function init() {
    box = $('culBrowse'); if (!box) return;
    doc.body.classList.add('cul-browse');
    box.addEventListener('click', function (e) {
      var chip = e.target.closest && e.target.closest('.cb-chip'); if (chip) { setType(chip.getAttribute('data-ch')); return; }
      var more = e.target.closest && e.target.closest('[data-more]'); if (more) { if (state.type === 'all') { setType('video'); return; } state.shown.video += 12; render(); return; }
      var card = e.target.closest && e.target.closest('.cb-vid, .cb-short');
      if (card) {
        var rid = card.getAttribute('data-rid'), list = state.video.concat(state.short), row = list.filter(function (r) { return r.id === rid; })[0];
        if (row && (ytId(row) || isNative(row))) { e.preventDefault(); openPlayer(row, card.classList.contains('cb-short')); }
      }
    });
    $('cbClose').addEventListener('click', closePlayer);
    $('cbPlayer').addEventListener('click', function (e) { if (e.target === $('cbPlayer')) closePlayer(); });
    doc.addEventListener('keydown', function (e) { if (e.key === 'Escape' && cur) closePlayer(); });
    $('cbMute').addEventListener('click', function () {
      if (softMuted) { softMuted = false; var f = $('cbPlayerBody').querySelector('iframe,video'); if (f) applyMute(f, !!A.userMuted); paintMute(); return; }   /* this tap is the gesture: sound on (unless the visitor muted) */
      A.setSharedMute(!A.userMuted);
    });
    /* The header counts (Articles / Videos / Shorts) are doors into the same chips. */
    function statGo(e) {
      var st = e.target.closest && e.target.closest('.stats .stat[data-ch]'); if (!st) return;
      if (e.type === 'keydown' && e.key !== 'Enter' && e.key !== ' ') return;
      e.preventDefault(); setType(st.getAttribute('data-ch'));
    }
    doc.addEventListener('click', statGo); doc.addEventListener('keydown', statGo);
    var q = null; try { q = new URL(root.location.href).searchParams.get('t'); } catch (e) {}
    if (q && CH.indexOf(q) > 0) state.type = q;
    Promise.all([
      get(VSEL + '&is_short=eq.false&limit=40', true).catch(function () { return null; }),
      get(VSEL + '&is_short=eq.true&limit=60', true).catch(function () { return null; }),
      get('blog_articles?select=title,image_url,url,artist_name,published_at&status=eq.published&order=published_at.desc&limit=60', true).catch(function () { return null; })
    ]).then(function (r) {
      if (r[0]) { state.video = r[0].rows; state.total.video = r[0].n; }
      if (r[1]) { state.short = r[1].rows; state.total.short = r[1].n; }
      if (r[2]) { state.article = r[2].rows; state.total.article = r[2].n; }
      /* First screen is verified BEFORE it paints (the skeleton holds the space, so nothing moves): the first 8 videos and first 8 shorts, 1.5 s at most. */
      var first = visible(state.video, bad).slice(0, 8).concat(visible(state.short, bad).slice(0, 8)).map(ytId).filter(Boolean);
      var cap = new Promise(function (res) { root.setTimeout(res, 1500); });
      return Promise.race([Promise.all(first.map(verdict)), cap]);
    }).then(function () { box.classList.add('cb-ready'); render(); });
  }
  if (doc.readyState !== 'loading') init(); else doc.addEventListener('DOMContentLoaded', init);
  return api;
});
