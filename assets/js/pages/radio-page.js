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

  /* Listen in the app: the link is a universal link (AASA /listen/*). Only iPhone/iPad can use it, so only they see it; everyone else keeps the web player. */
  var appLink = document.getElementById('radioApp');
  if (appLink && /iPhone|iPad|iPod/.test(navigator.userAgent || '')) appLink.hidden = false;

  var play = document.getElementById('radioPlay');
  var now = document.getElementById('radioNow');
  if (!play) return;
  var widget = null, busy = false, bound = false;

  function paint(on) {
    play.setAttribute('aria-pressed', on ? 'true' : 'false');
    play.setAttribute('aria-label', on ? 'Pause KEEPITIL Radio' : 'Play KEEPITIL Radio');
    if (now && !on && !widget) now.textContent = 'Press play to listen';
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
  play.addEventListener('click', function () {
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
