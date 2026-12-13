/* YouTube relay for the iOS app. Loaded only by /yt-embed.html; see the comment there.
   Query: v=<11-char video id | videoseries>, po=<parent origin> (used only when location.ancestorOrigins is
   missing), plus player options from the PASS list. Anything else is ignored. */
(function () {
  var PARENTS = /^(capacitor:\/\/localhost|https:\/\/(www\.)?keepitil\.com|http:\/\/localhost(:\d+)?|http:\/\/127\.0\.0\.1(:\d+)?)$/;
  var YT = /^https:\/\/www\.youtube(-nocookie)?\.com$/;
  var PASS = ['autoplay', 'mute', 'playsinline', 'rel', 'modestbranding', 'enablejsapi', 'loop', 'playlist', 'start', 'end',
    'controls', 'list', 'listType', 'cc_load_policy', 'iv_load_policy', 'fs', 'hl', 'color', 'disablekb'];
  var qs = new URLSearchParams(location.search);
  var id = qs.get('v') || '';
  if (!/^([A-Za-z0-9_-]{11}|videoseries)$/.test(id)) return;
  var inner = new URL('https://www.youtube-nocookie.com/embed/' + id);
  PASS.forEach(function (k) { var v = qs.get(k); if (v != null && /^[A-Za-z0-9_,.-]{0,200}$/.test(v)) inner.searchParams.set(k, v); });
  inner.searchParams.set('playsinline', '1');
  if (inner.searchParams.get('enablejsapi') === '1') inner.searchParams.set('origin', location.origin);
  var po = (location.ancestorOrigins && location.ancestorOrigins.length) ? location.ancestorOrigins[0] : (qs.get('po') || '');
  if (!PARENTS.test(po) || window.parent === window) po = null;

  var f = document.createElement('iframe');
  f.title = 'KEEPITIL video player';
  f.src = inner.href;
  f.setAttribute('allow', 'autoplay; encrypted-media; picture-in-picture; fullscreen');
  f.setAttribute('allowfullscreen', '');
  f.setAttribute('referrerpolicy', 'strict-origin-when-cross-origin');
  document.body.appendChild(f);

  window.addEventListener('message', function (ev) {
    if (!po) return;
    if (ev.source === window.parent && ev.origin === po) {            /* page -> player (listening, commands) */
      if (f.contentWindow) f.contentWindow.postMessage(ev.data, inner.origin);
    } else if (ev.source === f.contentWindow && YT.test(ev.origin)) { /* player -> page (onReady, infoDelivery, onError) */
      window.parent.postMessage(ev.data, po);
    }
  });
  if (po) window.parent.postMessage(JSON.stringify({ event: 'kilRelay', state: 'up' }), po);
})();
