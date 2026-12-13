/* KEEPITIL Radio page (/create and /radio): open the player, mount the playlist form, hand questions to the existing KEEPITIL assistant.
   No new endpoint: the playlist form is keepitil-playlist-submit.js, the assistant is the Echo widget (window.KIL_CHAT_OPEN). */
(function () {
  'use strict';
  var open = document.getElementById('radioOpen');
  /* "Open the player" opens the shell bar's drawer where a bar is on screen (desktop). On phones the shell hides the bar on purpose (radio lives only on this page), so the
     old click went to a hidden button and nothing happened (Muse stress test 12-13, clicked twice). There the button opens a small player right on the page, driven by the
     radio's own page hooks (__kilRadioSelect / __kilRadioSong / the kil-radio-state event), the same ones EARN uses. */
  function barOnScreen() {
    var bar = document.getElementById('kil-radio');
    if (!bar) return false;
    var r = bar.getBoundingClientRect();
    return r.width > 0 && r.height > 0 && getComputedStyle(bar).display !== 'none';
  }
  function inlinePlayer() {
    var host = document.getElementById('radioInline');
    if (host) { host.hidden = !host.hidden; open.setAttribute('aria-expanded', host.hidden ? 'false' : 'true'); return; }
    host = document.createElement('div');
    host.id = 'radioInline'; host.className = 'rp-inline'; host.setAttribute('role', 'group'); host.setAttribute('aria-label', 'KEEPITIL Radio player');
    host.innerHTML =
      '<div class="rp-now" id="radioNow" role="status" aria-live="polite">Tuning in\u2026</div>' +
      '<div class="rp-row">' +
        '<button type="button" class="rp-btn rp-sm" id="radioPrevSt" aria-label="Previous station">\u2039 Station</button>' +
        '<button type="button" class="rp-btn rp-sm" id="radioPrevSong" aria-label="Previous song">\u23EE</button>' +
        '<button type="button" class="rp-btn rp-sm" id="radioNextSong" aria-label="Next song">\u23ED</button>' +
        '<button type="button" class="rp-btn rp-sm" id="radioNextSt" aria-label="Next station">Station \u203A</button>' +
      '</div>';
    open.insertAdjacentElement('afterend', host);
    open.setAttribute('aria-expanded', 'true');
    var st = { index: 0, count: 0 };
    document.addEventListener('kil-radio-state', function (e) {
      var d = (e && e.detail) || {}; st.index = d.index | 0; st.count = d.count | 0;
      var n = document.getElementById('radioNow'); if (!n) return;
      n.textContent = (d.playlist ? d.playlist : 'KEEPITIL Radio') + (d.current ? ' \u00B7 ' + d.current : '');
    });
    function station(dir) { if (typeof window.__kilRadioSelect === 'function') window.__kilRadioSelect(st.index + dir); }
    function song(dir) { if (typeof window.__kilRadioSong === 'function' && window.__kilRadioSong(dir)) return; station(dir); }
    document.getElementById('radioPrevSt').addEventListener('click', function () { station(-1); });
    document.getElementById('radioNextSt').addEventListener('click', function () { station(1); });
    document.getElementById('radioPrevSong').addEventListener('click', function () { song(-1); });
    document.getElementById('radioNextSong').addEventListener('click', function () { song(1); });
    /* start playing now (this click is the gesture): the first station change mounts the player */
    station(1);
  }
  if (open) open.addEventListener('click', function () {
    var b = document.getElementById('kr-live');
    if (b && barOnScreen()) { b.click(); return; }
    inlinePlayer();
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
      if (typeof window.KIL_CHAT_OPEN === 'function') { window.KIL_CHAT_OPEN(q); return; }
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
