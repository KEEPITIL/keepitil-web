/* KEEPITIL Radio page (/create and /radio): open the player, mount the playlist form, hand questions to the existing KEEPITIL assistant.
   No new endpoint: the playlist form is keepitil-playlist-submit.js, the assistant is the Echo widget (window.KIL_CHAT_OPEN). */
(function () {
  'use strict';
  var open = document.getElementById('radioOpen');
  if (open) open.addEventListener('click', function (ev) {
    /* The radio's outside-click closer (keepitil-radio.js) listens on document: without this the click that opens the drawer
       bubbles up and closes it again in the same tick, so "Open the player" did nothing (seen in the iOS app, 12-13). */
    ev.stopPropagation();
    var b = document.getElementById('kr-live');
    if (b) b.click();
  });

  var host = document.getElementById('radioPlaylistHost');
  if (host) {
    var tries = 0;
    (function mount() {
      if (window.KIL_PLAYLIST_SUBMIT) { window.KIL_PLAYLIST_SUBMIT.mount(host, { context: 'earn' }); return; }
      if (++tries < 40) setTimeout(mount, 150);
    })();
  }

  function ask(q) {
    q = String(q || '').trim();
    if (!q) return;
    var tries = 0;
    (function go() {
      if (typeof window.KIL_CHAT_OPEN === 'function') { setTimeout(function () { window.KIL_CHAT_OPEN(q); }, 0); return; }   /* after the click has bubbled: the assistant's own outside-click closer would shut the panel in the same tick */
      if (++tries < 40) setTimeout(go, 150);
    })();
  }
  var form = document.getElementById('radioAskForm');
  var input = document.getElementById('radioAskInput');
  if (form) form.addEventListener('submit', function (e) {
    e.preventDefault();
    var q = input && input.value;
    if (input) input.value = '';
    ask(q);
  });
  var chips = document.querySelectorAll('.rp-chips button[data-q]');
  for (var i = 0; i < chips.length; i++) chips[i].addEventListener('click', function () { ask(this.getAttribute('data-q')); });
})();
