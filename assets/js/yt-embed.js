/* yt-embed.html: a keepitil.com (https) frame around the YouTube player, so the player sees an http(s) referrer/origin when the app (capacitor://) embeds it.
   ?v=<11-char id>&autoplay=1&mute=1&loop=1. Inline playback (playsinline=1) is always on. Messages are relayed parent <-> player untouched. */
(function(){
  'use strict';
  var q = new URLSearchParams(location.search);
  var id = q.get('v') || '';
  if(!/^[A-Za-z0-9_-]{11}$/.test(id)) return;
  var on = function(k, d){ var v = q.get(k); return v === null ? d : (v === '1' ? '1' : '0'); };
  var src = 'https://www.youtube-nocookie.com/embed/' + id
    + '?autoplay=' + on('autoplay', '1') + '&mute=' + on('mute', '1') + '&playsinline=1&rel=0&modestbranding=1&enablejsapi=1'
    + '&origin=' + encodeURIComponent(location.origin)
    + (on('loop', '0') === '1' ? '&loop=1&playlist=' + id : '');
  var f = document.createElement('iframe');
  f.src = src; f.title = 'Video player';
  f.setAttribute('allow', 'autoplay; encrypted-media; picture-in-picture');
  f.setAttribute('allowfullscreen', '');
  f.setAttribute('referrerpolicy', 'strict-origin-when-cross-origin');
  document.body.appendChild(f);
  window.addEventListener('message', function(ev){
    if(ev.source === parent && f.contentWindow){ f.contentWindow.postMessage(ev.data, '*'); }
    else if(ev.source === f.contentWindow && parent !== window){ parent.postMessage(ev.data, '*'); }
  });
})();
