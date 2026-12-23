/* CULTURE Shorts viewer (Joe via KODE 12-22): tapping a Short opens a full-screen vertical player that autoplays; swipe up/down (or the arrows / Up-Down keys)
   for the next / previous one, like YouTube Shorts or TikTok. Back (the arrow, the phone's back gesture, Esc) returns to where you were in the Culture page.
   One slide per Short in a scroll-snap rail; only the slide on screen holds a player (the others are just a poster), so a swipe never loads more than one video.
   The first Short is mounted inside the tap (iOS counts that as the gesture, so it starts with sound unless the visitor muted). A Short reached by swiping
   starts muted (iOS refuses sound without a tap) with a "Tap for sound" button; that tap is remembered for the visit (sessionStorage), after which the next
   Shorts try to start with sound. The shield over each video turns taps into pause / play and lets swipes scroll the rail.
   Everything plays through the in-page embed (youtube-nocookie, the yt-embed relay swap in the app); nothing leaves the app. Needs culture-browse.js (its `host`).
   Pure helpers are exported for the unit tests. */
(function (root, factory) {
  var api = factory(root);
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.KilShorts = api;
})(typeof self !== 'undefined' ? self : this, function (root) {
  'use strict';
  var SND_KEY = 'kil_cul_snd', MAX = 60;

  /* ── pure helpers ── */
  function clampIndex(i, n) { i = Math.round(Number(i)); if (!(n > 0) || isNaN(i)) return 0; return Math.max(0, Math.min(n - 1, i)); }
  /* the slide after a swipe: dir +1 next, -1 previous, never past the ends */
  function stepIndex(i, dir, n) { return clampIndex(i + (dir < 0 ? -1 : 1), n); }
  /* the embed address for one Short: autoplay, looped, no controls (the shield gives tap-to-pause), muted or not */
  function embedSrc(id, muted, origin) {
    return 'https://www.youtube-nocookie.com/embed/' + id + '?autoplay=1&playsinline=1&controls=0&rel=0&modestbranding=1&loop=1&playlist=' + id
      + '&enablejsapi=1&mute=' + (muted ? 1 : 0) + (origin ? '&origin=' + encodeURIComponent(origin) : '');
  }
  var api = { clampIndex: clampIndex, stepIndex: stepIndex, embedSrc: embedSrc, MAX: MAX, open: function () {}, close: function () {} };
  if (!root.document || typeof root.document.getElementById !== 'function') return api;

  /* ── browser part ── */
  var doc = root.document, view = null, rail = null, H = null, rows = [], active = -1, io = null, softMuted = false, paused = false, mountToken = 0;

  function host() { return (root.KilCultureBrowse && root.KilCultureBrowse.host) || null; }
  function soundOk() { try { return root.sessionStorage.getItem(SND_KEY) === '1'; } catch (e) { return false; } }
  function setSoundOk() { try { root.sessionStorage.setItem(SND_KEY, '1'); } catch (e) {} }
  function frameOf(i) { var sl = rail && rail.children[i]; return sl ? sl.querySelector('.cs-frame') : null; }
  function mediaOf(i) { var f = frameOf(i); return f ? f.querySelector('iframe,video') : null; }
  function post(el, func, args) { try { el.contentWindow.postMessage(JSON.stringify({ event: 'command', func: func, args: args || [] }), '*'); } catch (e) {} }
  function paintSound() {
    var b = view && view.querySelector('#csSound'); if (!b) return;
    var off = H.A.userMuted || softMuted;
    b.textContent = softMuted ? 'Tap for sound' : (off ? 'Sound off' : 'Sound on');
    b.setAttribute('aria-pressed', off ? 'true' : 'false');
  }
  function unmount(i) { var m = mediaOf(i); if (m && m.parentNode) m.parentNode.removeChild(m); }

  /* put the player into slide i. gesture = true only for the Short opened by the tap itself */
  function mount(i, gesture) {
    var f = frameOf(i), row = rows[i]; if (!f || !row) return;
    var id = H.ytId(row), token = ++mountToken; paused = false;
    var muted = !!H.A.userMuted || (!gesture && !soundOk());
    softMuted = !H.A.userMuted && muted;
    paintSound();
    function put() {
      if (token !== mountToken || i !== active) return;
      unmount(i);
      if (H.isNative(row)) {
        var v = doc.createElement('video'); v.setAttribute('playsinline', ''); v.setAttribute('autoplay', ''); v.setAttribute('loop', ''); v.src = row.embed_url; v.muted = muted; v.volume = 0.5;
        f.insertBefore(v, f.firstChild); return;
      }
      var fr = doc.createElement('iframe');
      fr.title = row.title || 'Short'; fr.setAttribute('allow', 'autoplay; encrypted-media; picture-in-picture; fullscreen'); fr.setAttribute('allowfullscreen', ''); fr.setAttribute('referrerpolicy', 'strict-origin-when-cross-origin');
      fr.src = embedSrc(id, muted, root.location.origin);
      fr.setAttribute('data-gen', String(token));
      fr.addEventListener('load', function () {
        try { fr.contentWindow.postMessage(JSON.stringify({ event: 'listening', id: 1, channel: 'widget' }), '*'); } catch (e) {}
        post(fr, 'addEventListener', ['onError']);
        if (!muted) H.applyMute(fr, false);
      });
      f.insertBefore(fr, f.firstChild);
    }
    if (H.isNative(row) || !id) { put(); return; }
    if (H.cachedOk(id)) { put(); return; }   /* verdict known good: the iframe is created synchronously (inside the tap for the first Short) */
    H.verdictCapped(id, 2000).then(function (v) {
      if (v === 'bad') {
        /* a LATE bad verdict may only touch the DOM if this very mount is still the live one: same token, viewer open, same slide, same row. Otherwise (closed, reopened, swiped on, list changed) just remember the verdict. */
        if (token !== mountToken || !rail || !view || view.hidden || active !== i || rows[i] !== row) { if (id) H.drop(id, 7 * 86400000); return; }
        removeSlide(i, id); return;
      }
      put();
    });
  }

  /* a Short that cannot be embedded is dropped silently and the viewer moves on */
  function removeSlide(i, id) {
    if (id) H.drop(id, 7 * 86400000);
    if (!rail) return;
    var sl = rail.children[i]; if (!sl) return;
    var wasActive = i === active;
    rows.splice(i, 1); sl.parentNode.removeChild(sl);
    if (!rows.length) { H.ovClose('shorts'); return; }
    if (wasActive) { active = -1; var j = clampIndex(i, rows.length); goTo(j, false); }
    else if (i < active) active -= 1;
  }

  function activate(i, gesture) {
    if (i === active || i < 0 || i >= rows.length) return;
    if (active >= 0) unmount(active);
    active = i; mount(i, !!gesture);
  }
  function goTo(i, smooth) {
    i = clampIndex(i, rows.length); var sl = rail.children[i]; if (!sl) return;
    try { rail.scrollTo({ top: sl.offsetTop, behavior: smooth ? 'smooth' : 'auto' }); } catch (e) { rail.scrollTop = sl.offsetTop; }
    if (!smooth) activate(i, false);
  }

  function build() {
    view.innerHTML = '<div class="cs-rail" id="csRail" tabindex="-1"></div>'
      + '<div class="cs-top"><button type="button" id="csBack" aria-label="Back"><svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M15 5l-7 7 7 7"/></svg></button><button type="button" id="csSound" aria-pressed="false">Sound on</button></div>'
      + '<div class="cs-nav"><button type="button" id="csUp" aria-label="Previous Short">&#9650;</button><button type="button" id="csDown" aria-label="Next Short">&#9660;</button></div>';
    rail = view.querySelector('#csRail');
    rail.innerHTML = rows.map(function (r) {
      var t = H.thumb(r);
      return '<section class="cs-slide"><div class="cs-frame"' + (t ? ' style="background-image:url(' + H.esc(t).replace(/\(|\)/g, '') + ')"' : '') + '><div class="cs-shield" aria-label="Pause or play"></div>'
        + '<div class="cs-cap"><b>' + H.esc(r.title || 'Untitled') + '</b><span>' + H.metaLine(r.creator_name, r.published_at) + '</span></div></div></section>';
    }).join('');
    if ('IntersectionObserver' in root) {
      io = new root.IntersectionObserver(function (es) {
        es.forEach(function (e) { if (e.isIntersecting && e.intersectionRatio >= 0.6) activate([].indexOf.call(rail.children, e.target), false); });
      }, { root: rail, threshold: [0.6] });
      [].forEach.call(rail.children, function (sl) { io.observe(sl); });
    }
    view.querySelector('#csBack').addEventListener('click', function () { H.ovClose('shorts'); });
    view.querySelector('#csUp').addEventListener('click', function () { goTo(stepIndex(active, -1, rows.length), true); });
    view.querySelector('#csDown').addEventListener('click', function () { goTo(stepIndex(active, 1, rows.length), true); });
    view.querySelector('#csSound').addEventListener('click', function () {
      var m = mediaOf(active);
      if (softMuted) { softMuted = false; setSoundOk(); if (H.A.userMuted) H.A.setSharedMute(false); if (m) H.applyMute(m, false); }   /* this tap is the gesture: sound on, and remembered */
      else { var next = !H.A.userMuted; H.A.setSharedMute(next); if (m) H.applyMute(m, next); if (!next) setSoundOk(); }
      paintSound();
    });
    rail.addEventListener('click', function (e) {
      if (!(e.target.closest && e.target.closest('.cs-shield'))) return;
      var m = mediaOf(active); if (!m) return;
      paused = !paused;
      if (m.tagName === 'VIDEO') { if (paused) m.pause(); else m.play(); } else post(m, paused ? 'pauseVideo' : 'playVideo');
    });
  }

  function onKey(e) {
    if (!view || view.hidden) return;
    if (e.key === 'Escape') H.ovClose('shorts');
    else if (e.key === 'ArrowDown') { e.preventDefault(); goTo(stepIndex(active, 1, rows.length), true); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); goTo(stepIndex(active, -1, rows.length), true); }
  }
  root.addEventListener('message', function (ev) {
    if (!view || view.hidden || active < 0 || !/^https:\/\/(www\.)?youtube(-nocookie)?\.com$/.test(ev.origin)) return;
    /* Only the ACTIVE slide's own frame, from the current mount, may skip or report; anything else (a stale frame, another iframe, a native card with no frame) is ignored. */
    var af = mediaOf(active);
    if (!af || af.tagName !== 'IFRAME' || !af.contentWindow || ev.source !== af.contentWindow || af.getAttribute('data-gen') !== String(mountToken)) return;
    var d = ev.data; if (typeof d === 'string') { try { d = JSON.parse(d); } catch (e) { return; } }
    if (d && d.event === 'onError') {
      var code = d.info != null && typeof d.info === 'object' ? d.info.errorCode : d.info;
      if (H.isBlockedCode(code)) { var bid = H.ytId(rows[active]); if (H.report) H.report(bid, code); removeSlide(active, bid); }
    }
  });

  function close() {
    if (!view) return;
    mountToken++;
    if (io) { io.disconnect(); io = null; }
    view.hidden = true; view.innerHTML = ''; rail = null; rows = []; active = -1; softMuted = false; paused = false;
    doc.documentElement.classList.remove('cb-lock');
    doc.removeEventListener('keydown', onKey);
  }

  /* open the viewer on `row` within `list` (the Shorts the page is showing) */
  function open(list, row) {
    H = host(); view = doc.getElementById('cbShorts'); if (!H || !view) return false;
    rows = (list || []).filter(function (r) { return H.ytId(r) || H.isNative(r); }).slice(0, MAX);
    var start = 0; for (var k = 0; k < rows.length; k++) if (rows[k] === row || (row && rows[k].id === row.id)) { start = k; break; }
    if (!rows.length) return false;
    if (start >= MAX) { rows = [row]; start = 0; }
    view.hidden = false; active = -1; doc.documentElement.classList.add('cb-lock');
    H.ovOpen('shorts', close);
    build();
    var sl = rail.children[start]; try { rail.scrollTop = sl.offsetTop; } catch (e) {}
    activate(start, true);   /* inside the tap */
    doc.addEventListener('keydown', onKey);
    return true;
  }
  api.open = open; api.close = close;
  return api;
});
