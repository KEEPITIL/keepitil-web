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

  function paint(on) {
    play.setAttribute('aria-pressed', on ? 'true' : 'false');
    play.setAttribute('aria-label', on ? 'Pause KEEPITIL Radio' : 'Play KEEPITIL Radio');
    if (now && !on && !widget) now.textContent = 'Press play to listen';
  }
  /* BUSY + 15 s TIMEOUT (12-30). Pressing play (or switching station) is answered at once: the button shows a spinner (data-busy, aria-busy) and the status says what is happening.
     If no PLAY event arrives within 15 s the button goes back to idle, the status says it could not start and offers "Try again", and 'kil-radio-fail' tells the sheet/bar to say the same. */
  var BUSY_MS = 15000, busyTimer = null;
  function setBusy(on, msg) {
    if (busyTimer) { clearTimeout(busyTimer); busyTimer = null; }
    if (on) {
      play.setAttribute('data-busy', '1'); play.setAttribute('aria-busy', 'true');
      if (now) now.textContent = msg || 'Tuning in…';
      busyTimer = setTimeout(fail, BUSY_MS);
    } else { play.removeAttribute('data-busy'); play.removeAttribute('aria-busy'); }
  }
  function fail() {
    busyTimer = null; busy = false; live = false;
    play.removeAttribute('data-busy'); play.removeAttribute('aria-busy'); paint(false);
    if (now) {
      now.textContent = 'The radio could not start. ';
      var b = document.createElement('button'); b.type = 'button'; b.className = 'rp-retry'; b.textContent = 'Try again';
      b.addEventListener('click', function () { now.textContent = 'Tuning in…'; retry(); });
      now.appendChild(b);
    }
    try { document.dispatchEvent(new CustomEvent('kil-radio-fail', { detail: { message: 'Could not start. Tap play to try again.' } })); } catch (e) {}
  }
  function retry() {
    setBusy(true);
    if (viaRadio('play')) return;
    busy = true; start();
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
    widget.bind(window.SC.Widget.Events.PLAY, function () { setBusy(false); paint(true); title(); });
    widget.bind(window.SC.Widget.Events.PAUSE, function () { setBusy(false); paint(false); });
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
      busy = false; fail();
    })();
  }
  /* The radio's own widget is THE widget (keepitil-radio.js __kilRadioToggle). A second SC.Widget on a frame the bar already made ready never receives READY, so it would never run a
     command (button stuck on "Tuning in..."). Its PLAY/PAUSE and now-playing come back as events. The code below only runs on a page where the radio script is absent. */
  var live = false, cur = '';
  document.addEventListener('kil-radio-play', function (e) {
    live = !!(e.detail && e.detail.playing); busy = false; setBusy(false); paint(live);
    if (live && now) now.textContent = cur ? 'Now playing: ' + cur : 'Now playing';
    else if (!live && now && /^Tuning in/.test(now.textContent)) now.textContent = 'Press play to listen';
  });
  document.addEventListener('kil-radio-busy', function (e) { setBusy(true, (e.detail && e.detail.message) || 'Loading…'); });   /* the radio is switching station: its old player is gone */
  document.addEventListener('kil-radio-state', function (e) {
    cur = (e.detail && e.detail.current) || cur;
    if (live && now && cur) now.textContent = 'Now playing: ' + cur;
  });
  function viaRadio(force) { return typeof window.__kilRadioToggle === 'function' && window.__kilRadioToggle(force) === true; }
  play.addEventListener('click', function () {
    var wasOn = play.getAttribute('aria-pressed') === 'true';
    if (viaRadio()) { if (!wasOn) setBusy(true); return; }   /* the radio answers with kil-radio-play; show that it is working until it does (spinner at once, 15 s limit) */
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
    setBusy(true);
    start();
  });
})();
