/* CREATE page (/create and /radio): RADIO · EVENT · CHAT (Founder 2026-12-13).
   One filter bar at the top picks the view. RADIO is the default and is a full-screen player for the ONE site radio
   (keepitil-radio.js): every control here calls that player's public hooks (__kilRadioSelect, __kilRadioSong,
   __kilRadioPlaylists, the kil-radio-state broadcast), so this page never starts a second stream.
   EVENT links to the event creator, which asks for a login only at the final step. CHAT is locked until signed in.
   No new endpoint: the playlist form is keepitil-playlist-submit.js and saved tracks stay on this device. */
(function () {
  'use strict';
  var $ = function (id) { return document.getElementById(id); };
  var TABS = ['radio', 'event', 'chat'];

  /* ── signed in? The same test the shell uses: Supabase keeps its session under sb-<ref>-auth-token. ── */
  function signedIn() {
    try {
      for (var i = 0; i < localStorage.length; i++) {
        var k = localStorage.key(i);
        if (/^sb-.*-auth-token$/.test(k) && localStorage.getItem(k)) return true;
      }
    } catch (e) {}
    return false;
  }

  /* ── TABS ───────────────────────────────────────────────────────────────────────────────── */
  function initialTab() {
    var t = '';
    try { t = (new URLSearchParams(location.search).get('tab') || location.hash.replace('#', '') || '').toLowerCase(); } catch (e) {}
    return TABS.indexOf(t) > -1 ? t : 'radio';
  }
  function select(tab, focus) {
    TABS.forEach(function (t) {
      var b = $('ct-tab-' + t), p = $('ct-' + t), on = t === tab;
      if (b) { b.setAttribute('aria-selected', on ? 'true' : 'false'); b.tabIndex = on ? 0 : -1; if (on && focus) b.focus(); }
      if (p) p.hidden = !on;
    });
    document.documentElement.classList.toggle('ct-on-radio', tab === 'radio');
    if (tab === 'chat') paintChat();
    try {
      var u = new URL(location.href);
      if (tab === 'radio') u.searchParams.delete('tab'); else u.searchParams.set('tab', tab);
      history.replaceState(null, '', u.pathname + u.search);
    } catch (e) {}
    try { window.scrollTo(0, 0); } catch (e) {}
  }
  var bar = document.querySelector('.ct-bar');
  if (bar) {
    bar.addEventListener('click', function (e) {
      var b = e.target.closest('.ct-tab'); if (b) select(b.getAttribute('data-tab'));
    });
    bar.addEventListener('keydown', function (e) {
      var b = e.target.closest('.ct-tab'); if (!b) return;
      var i = TABS.indexOf(b.getAttribute('data-tab'));
      if (e.key === 'ArrowRight') i = (i + 1) % TABS.length;
      else if (e.key === 'ArrowLeft') i = (i + TABS.length - 1) % TABS.length;
      else if (e.key === 'Home') i = 0;
      else if (e.key === 'End') i = TABS.length - 1;
      else return;
      e.preventDefault(); select(TABS[i], true);
    });
  }

  /* ── CHAT: locked until signed in ───────────────────────────────────────────────────────── */
  function paintChat() {
    var inn = signedIn();
    if ($('ccLocked')) $('ccLocked').hidden = inn;
    if ($('ccOpen')) $('ccOpen').hidden = !inn;
    var tb = $('ct-tab-chat'); if (tb) tb.setAttribute('aria-label', inn ? 'Chat' : 'Chat (log in to unlock)');
  }
  paintChat();
  window.addEventListener('storage', paintChat);

  select(initialTab());

  /* ── RADIO ──────────────────────────────────────────────────────────────────────────────── */
  function hook(name) {
    if (typeof window[name] === 'function') return window[name];
    try { if (window.top !== window && typeof window.top[name] === 'function') return window.top[name].bind(window.top); } catch (e) {}
    return null;
  }
  function call(name) {
    var f = hook(name); if (!f) return undefined;
    try { return f.apply(null, [].slice.call(arguments, 1)); } catch (e) { return undefined; }
  }
  function esc(s) { return String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;'); }
  function msg(t) { var m = $('crMsg'); if (m) m.textContent = t || ''; }

  var STATE = { index: 0, playlist: '', current: '', next: '' };
  var stationsPainted = '';

  function stations() { var r = call('__kilRadioPlaylists'); return (r && r.list) ? r : { list: [], index: 0 }; }

  function paintStations() {
    var r = stations(), ul = $('crStations');
    if (!ul || !r.list.length) return;
    var key = r.list.map(function (p) { return p.name; }).join('|') + '#' + r.index;
    if (key === stationsPainted) return;
    stationsPainted = key;
    ul.innerHTML = r.list.map(function (p, i) {
      var art = p.art ? ' style="background-image:url(\'' + esc(p.art) + '\')"' : '';
      return '<li><button type="button" class="cr-st" data-i="' + i + '"' + art + (i === r.index ? ' aria-current="true"' : '') +
        ' aria-label="' + esc(p.name || 'Station') + (i === r.index ? ', playing now' : '') + '"><b>' + esc(p.name || 'Station') + '</b></button></li>';
    }).join('');
    var cur = r.list[r.index] || {};
    var bg = $('crBg'); if (bg) bg.style.backgroundImage = cur.art ? 'url("' + String(cur.art).replace(/"/g, '%22') + '")' : '';
  }
  var stUl = $('crStations');
  if (stUl) stUl.addEventListener('click', function (e) {
    var b = e.target.closest('.cr-st'); if (!b) return;
    call('__kilRadioSelect', parseInt(b.getAttribute('data-i'), 10) || 0);
    setTimeout(paintAll, 300);
  });

  function paintNow() {
    var r = stations(), cur = r.list[r.index] || {};
    var name = STATE.playlist || cur.name || '';
    if ($('crStation')) $('crStation').textContent = name || 'KEEPITIL Radio';
    if ($('crNow')) $('crNow').textContent = STATE.current ? 'Now playing: ' + STATE.current : 'Tap the speaker to listen live.';
    if ($('crUpNext')) $('crUpNext').textContent = STATE.next ? 'Up next: ' + STATE.next : '';
    paintSaveBtn();
  }

  /* The bar's own mute button holds the real state (aria-pressed); its wave animates only while audio plays. */
  function barEl(id) { var e = document.getElementById(id); if (!e) { try { e = window.top.document.getElementById(id); } catch (x) {} } return e; }
  function audioState() {
    var m = barEl('kr-mute'), w = barEl('kr-wave');
    return { muted: !!(m && m.getAttribute('aria-pressed') === 'true'), playing: !!(w && w.classList.contains('on')) };
  }
  function paintMute() {
    var b = $('crMute'); if (!b) return;
    var s = audioState();
    var label = s.muted ? 'Unmute the radio' : (s.playing ? 'Mute the radio' : 'Turn the radio on');
    b.setAttribute('aria-label', label); b.title = label;
    b.setAttribute('aria-pressed', s.playing && !s.muted ? 'true' : 'false');
  }
  function onMute() {
    var s = audioState(), m = barEl('kr-mute');
    /* Not yet playing: the radio's own first-gesture listener (touchstart / mousemove / keydown) has already started
       it during this tap, so toggling mute here would silence the audio this tap just turned on. */
    if (!s.playing && !s.muted) { msg('Starting the radio…'); setTimeout(function () { paintMute(); msg(''); }, 900); return; }
    if (m) m.click();
    var pop = barEl('kr-volpop'); if (pop) pop.hidden = true;   /* the volume pop-up belongs to the hidden bar */
    setTimeout(paintMute, 120);
  }
  if ($('crMute')) $('crMute').addEventListener('click', onMute);
  if ($('crPrev')) $('crPrev').addEventListener('click', function () { if (call('__kilRadioSong', -1) === false) msg('Tap the speaker first to start the radio.'); });
  if ($('crNext')) $('crNext').addEventListener('click', function () { if (call('__kilRadioSong', 1) === false) msg('Tap the speaker first to start the radio.'); });
  function stepStation(d) {
    var r = stations(); if (!r.list.length) return;
    call('__kilRadioSelect', r.index + d);
    setTimeout(paintAll, 300);
  }
  if ($('crPrevSt')) $('crPrevSt').addEventListener('click', function () { stepStation(-1); });
  if ($('crNextSt')) $('crNextSt').addEventListener('click', function () { stepStation(1); });

  /* ── SAVED TRACKS: kept on this device. The radio has no account-side track store, so saving never claims more. ── */
  var SAVED_KEY = 'kil_saved_tracks_v1';
  function readSaved() { try { var a = JSON.parse(localStorage.getItem(SAVED_KEY) || '[]'); return Array.isArray(a) ? a : []; } catch (e) { return []; } }
  function writeSaved(a) { try { localStorage.setItem(SAVED_KEY, JSON.stringify(a.slice(0, 200))); } catch (e) {} }
  function currentTrack() {
    var now = call('__kilNow');
    var snd = now && now.list && now.list[now.idx];
    if (snd && (snd.permalink_url || snd.title)) {
      return {
        id: String(snd.id || snd.permalink_url || snd.title),
        title: snd.title || STATE.current || 'Untitled',
        artist: (snd.user && snd.user.username) || '',
        url: /^https:\/\//.test(snd.permalink_url || '') ? snd.permalink_url : '',
        art: /^https:\/\//.test(snd.artwork_url || '') ? String(snd.artwork_url).replace(/-(t67x67|large|t120x120|badge|small|tiny|mini)\./, '-t300x300.') : '',
        station: STATE.playlist || ''
      };
    }
    if (STATE.current) return { id: 't:' + STATE.current, title: STATE.current, artist: '', url: '', art: '', station: STATE.playlist || '' };
    return null;
  }
  function isSaved(t) { return !!t && readSaved().some(function (x) { return x.id === t.id; }); }
  function paintSaveBtn() {
    var b = $('crSave'); if (!b) return;
    var t = currentTrack(), on = isSaved(t);
    b.setAttribute('aria-pressed', on ? 'true' : 'false');
    b.textContent = on ? '♥ Saved' : '♥ Save track';
  }
  function paintSaved() {
    var ul = $('crSaved'); if (!ul) return;
    var a = readSaved();
    if (!a.length) { ul.innerHTML = '<li class="cr-empty" style="background:none;border:0;padding:0">Nothing saved yet. Tap ♥ Save track while a song you like is playing.</li>'; return; }
    ul.innerHTML = a.map(function (t, i) {
      var name = t.url ? '<a href="' + esc(t.url) + '" target="_blank" rel="noopener noreferrer">' + esc(t.title) + '</a>' : '<span style="color:#fff">' + esc(t.title) + '</span>';
      return '<li>' + (t.art ? '<img src="' + esc(t.art) + '" alt="" loading="lazy">' : '<img alt="">') +
        '<div class="t">' + name + '<span>' + esc([t.artist, t.station].filter(Boolean).join(' · ')) + '</span></div>' +
        '<button type="button" data-rm="' + i + '" aria-label="Remove ' + esc(t.title) + ' from saved tracks">✕</button></li>';
    }).join('');
  }
  if ($('crSave')) $('crSave').addEventListener('click', function () {
    var t = currentTrack(); if (!t) { msg('Start the radio first, then save the track that is playing.'); return; }
    var a = readSaved(), i = -1;
    a.forEach(function (x, j) { if (x.id === t.id) i = j; });
    if (i > -1) { a.splice(i, 1); msg('Removed from your saved tracks.'); }
    else { t.at = Date.now(); a.unshift(t); msg('Saved: ' + t.title); }
    writeSaved(a); paintSaved(); paintSaveBtn();
  });
  if ($('crSaved')) $('crSaved').addEventListener('click', function (e) {
    var b = e.target.closest('button[data-rm]'); if (!b) return;
    var a = readSaved(); a.splice(parseInt(b.getAttribute('data-rm'), 10), 1); writeSaved(a); paintSaved(); paintSaveBtn();
  });

  /* ── CREATE A PLAYLIST: the existing submission form, mounted in place ── */
  var host = $('radioPlaylistHost');
  if (host) {
    var tries = 0;
    (function mount() {
      if (window.KIL_PLAYLIST_SUBMIT) { window.KIL_PLAYLIST_SUBMIT.mount(host, { context: 'earn' }); return; }
      if (++tries < 40) setTimeout(mount, 150);
    })();
  }
  if ($('crToPlaylist')) $('crToPlaylist').addEventListener('click', function () {
    var s = $('radioPlaylist'); if (s && s.scrollIntoView) s.scrollIntoView({ behavior: 'smooth', block: 'start' });
  });

  /* ── keep everything in step with the one radio ── */
  function paintAll() { paintStations(); paintNow(); paintMute(); }
  document.addEventListener('kil-radio-state', function (e) {
    var d = (e && e.detail) || {};
    if (typeof d.index === 'number') STATE.index = d.index;
    if (d.playlist != null) STATE.playlist = d.playlist;
    if (d.current) STATE.current = d.current;
    if (d.next != null) STATE.next = d.next;
    paintAll();
  });
  paintSaved();
  paintAll();
  var n = 0, iv = setInterval(function () { paintAll(); if (++n > 600) clearInterval(iv); }, 1000);   /* reads only; stops after 10 minutes */
})();
