/* KEEPITIL /create (and its twin /radio): RADIO play button, CHATS entry, CREATE AN EVENT entry.
   Nothing here needs a new endpoint. Playing needs no account: the button mounts the radio's own SoundCloud player (the same frame the shell bar uses) and drives it directly,
   so it works signed out, on phones where the shell hides the bar, and on desktop. The old "Open the player" button clicked the shell bar's drawer, which is a
   chat/account surface and hidden on phones, so signed out it appeared to do nothing. Chats and Create an event DO need an account: signed out they are sign-in links
   that come straight back (/apply?next=...); once a session exists they point at the real pages. */
(function () {
  'use strict';

  function signedIn() {
    try {
      for (var i = 0; i < localStorage.length; i++) {
        var k = localStorage.key(i);
        if (k && k.indexOf('-auth-token') > -1) {
          var j = JSON.parse(localStorage.getItem(k) || 'null');
          if (j && j.access_token) return true;
        }
      }
    } catch (e) {}
    return false;
  }
  if (signedIn()) {
    var chats = document.getElementById('chatsOpen');
    if (chats) chats.setAttribute('href', '/profile?tab=chat');
    var ev = document.getElementById('createEventBtn');
    if (ev) ev.setAttribute('href', '/create-event');
  }

  var play = document.getElementById('radioPlay');
  var now = document.getElementById('radioNow');
  if (!play) return;
  var widget = null, busy = false, bound = false;
  /* THE APP HAS NO PLAY BUTTON (radio-sheet.js hides it): the first touch anywhere starts the radio and the speaker button pauses/resumes it, so the copy says that instead. */
  var APP = document.documentElement.classList.contains('kil-native');
  function idle() {
    if (!APP) return 'Press play to listen';
    var sp = document.getElementById('kr-mute');
    return sp && sp.getAttribute('aria-pressed') === 'true' ? 'Tap the speaker to listen' : 'Tap anywhere to listen';
  }
  if (APP) {
    var lead = document.querySelector('#radioListen .rp-lead');
    if (lead) lead.textContent = 'Live music from the KEEPITIL community.';
    if (now) now.textContent = idle();
    /* the touch that starts the radio also says so; if nothing plays within 12 s the idle line comes back */
    document.addEventListener('pointerdown', function () {
      if (!now || live) return;
      now.textContent = 'Tuning in…';
      setTimeout(function () { if (!live && /^Tuning in/.test(now.textContent)) now.textContent = idle(); }, 12000);
    }, { capture: true, passive: true, once: true });
  }

  function paint(on) {
    play.setAttribute('aria-pressed', on ? 'true' : 'false');
    play.setAttribute('aria-label', on ? 'Pause KEEPITIL Radio' : 'Play KEEPITIL Radio');
    if (now && !on && !widget) now.textContent = idle();
  }
  function title() {
    if (!widget || !now) return;
    try {
      widget.getCurrentSound(function (s) {
        if (s && s.title && now) now.textContent = 'Now playing: ' + s.title + (s.user && s.user.username ? ' · ' + s.user.username : '');
      });
    } catch (e) {}
  }
  function bind() {
    if (bound || !widget || !window.SC) return;
    bound = true;
    widget.bind(window.SC.Widget.Events.PLAY, function () { paint(true); title(); });
    widget.bind(window.SC.Widget.Events.PAUSE, function () { paint(false); });
  }
  /* Get the frame in the page (the radio mounts it on its own first gesture, but only when its bar is visible; ask for it directly so phones work). */
  function ensureFrame() {
    if (!document.getElementById('kil-sc') && typeof window.__kilMountRadio === 'function') window.__kilMountRadio();
    return document.getElementById('kil-sc');
  }
  function start() {
    var tries = 0;
    (function wait() {
      var f = ensureFrame();
      if (viaRadio('play')) { busy = false; return; }
      if (f && window.SC && f.contentWindow) {
        try { widget = window.SC.Widget(f); } catch (e) { widget = null; }
      }
      if (widget) {
        bind();
        widget.isPaused(function (paused) {
          busy = false;
          if (paused) { try { widget.setVolume(80); } catch (e) {} widget.play(); }
          else widget.pause();
        });
        return;
      }
      if (++tries < 80) { setTimeout(wait, 150); return; }
      busy = false;
      if (now) now.textContent = 'The radio could not start. Check your connection and press play again.';
    })();
  }
  /* The radio's own widget is THE widget (keepitil-radio.js __kilRadioToggle). A second SC.Widget on a frame the bar already made ready never receives READY, so it would never run a
     command (button stuck on "Tuning in..."). Its PLAY/PAUSE and now-playing come back as events. The code below only runs on a page where the radio script is absent. */
  var live = false, cur = '';
  document.addEventListener('kil-radio-play', function (e) {
    live = !!(e.detail && e.detail.playing); busy = false; paint(live);
    if (live && now) now.textContent = cur ? 'Now playing: ' + cur : 'Now playing';
    else if (!live && now && (APP || /^Tuning in/.test(now.textContent))) now.textContent = idle();
  });
  document.addEventListener('kil-radio-state', function (e) {
    cur = (e.detail && e.detail.current) || cur;
    if (live && now && cur) now.textContent = 'Now playing: ' + cur;
  });
  function viaRadio(force) { return typeof window.__kilRadioToggle === 'function' && window.__kilRadioToggle(force) === true; }
  play.addEventListener('click', function () {
    var wasOn = play.getAttribute('aria-pressed') === 'true';
    if (viaRadio(wasOn ? undefined : 'play')) {   /* shown as stopped = start it, never toggle a stream that is just coming up back off */
      if (!wasOn && now) now.textContent = 'Tuning in…';
      return;   /* the radio answers with kil-radio-play; show that it is working until it does */
    }
    if (busy) return;
    if (widget) {
      busy = true;
      widget.isPaused(function (paused) {
        busy = false;
        if (paused) { try { widget.setVolume(80); } catch (e) {} widget.play(); } else widget.pause();
      });
      return;
    }
    busy = true;
    if (now) now.textContent = 'Tuning in…';
    start();
  });
})();
