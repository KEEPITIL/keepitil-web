/* CULTURE vertical feed: the SOUND controls (KODE 2026-12-13, Joe via Muse: "TikTok-style vertical feed ... autoplays WITH SOUND").
   The feed itself (full-height snap cards, one player at a time, pause when it leaves, the next one plays as it snaps in) is
   culture-mobile.js + the page CSS. Browsers refuse sound until the visitor has touched the page, so a clip starts muted and
   this adds the two visible controls the audio code needs:
     - a "Tap for sound" pill, shown until the first interaction. That tap (or any click / key / touch anywhere, which
       culture-mobile.js already listens for) unlocks sound for the session, and every clip after plays with the volume on;
     - a mute toggle that stays on screen, so sound can always be turned off and on again.
   Both only show while a VIDEO card is the one in view, and sit over the feed's top-right corner. It adds no content of
   its own: it reads the same cards the feed already shows. */
(function(){
  var A = function(){ return window.KIL_CULTURE_AUDIO || {}; };
  var box, pill, btn, feedcol, pre = null;
  ['pointerdown', 'mousedown', 'touchstart', 'keydown', 'click'].forEach(function(ev){
    window.addEventListener(ev, function(){
      if(pre === null) pre = armed();
      if(ev === 'click') setTimeout(function(){ pre = null; }, 0);
    }, { capture: true, passive: true });
  });
  var ICON_ON  = '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M11 5 6 9H3v6h3l5 4z"/><path d="M15.5 8.5a5 5 0 0 1 0 7"/><path d="M18.5 5.5a9 9 0 0 1 0 13"/></svg>';
  var ICON_OFF = '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M11 5 6 9H3v6h3l5 4z"/><path d="m16 9 5 6"/><path d="m21 9-5 6"/></svg>';

  function desktop(){ try{ return window.matchMedia('(min-width:861px)').matches; }catch(e){ return false; } }
  function armed(){ var a = A(); return !!(a.isArmed && a.isArmed()); }
  function muted(){ return !armed() || !!A().userMuted; }

  function build(){
    if(box) return true;
    var feed = document.getElementById('community-feed'); if(!feed) return false;
    feedcol = feed.closest('.feedcol') || feed;
    box = document.createElement('div');
    box.id = 'culSound'; box.hidden = true;
    pill = document.createElement('button');
    pill.type = 'button'; pill.className = 'cs-pill'; pill.textContent = 'Tap for sound';
    btn = document.createElement('button');
    btn.type = 'button'; btn.className = 'cs-btn';
    box.appendChild(pill); box.appendChild(btn);
    document.body.appendChild(box);
    /* Before the first gesture both controls mean "turn sound on"; after it, the button is a plain mute toggle.
       The page's own "first interaction" listeners run in the capture phase, BEFORE this handler, and arm sound on the very
       press that lands here. So whether sound was already unlocked is read at the START of the gesture (the window, capture,
       before anything else sees it): a press that unlocks sound must not also be read as "mute". */
    function press(ev){
      ev.stopPropagation();
      var a = A(), was = (pre === null) ? armed() : pre;
      pre = null;
      if(!was){ if(!armed() && a.arm) a.arm(); if(a.userMuted && a.setMuted) a.setMuted(false); }
      else if(a.setMuted) a.setMuted(!a.userMuted);
      paint();
    }
    pill.addEventListener('click', press); btn.addEventListener('click', press);
    return true;
  }

  function paint(){
    if(!box) return;
    var m = muted(), a = armed();
    pill.hidden = a;                                   /* the pill goes for good once sound is unlocked */
    btn.innerHTML = m ? ICON_OFF : ICON_ON;
    btn.setAttribute('aria-pressed', m ? 'true' : 'false');
    btn.setAttribute('aria-label', !a ? 'Turn sound on' : (m ? 'Unmute videos' : 'Mute videos'));
    btn.title = btn.getAttribute('aria-label');
  }

  /* Over the feed's top-right corner: the visible column on desktop (the rail is beside it), the screen on a phone. */
  function place(){
    if(!box) return;
    var top, right;
    if(desktop() && feedcol){
      var r = feedcol.getBoundingClientRect();
      top = Math.max(r.top, 66) + 12; right = Math.max(window.innerWidth - r.right, 0) + 12;
    } else {
      top = 12; right = 12;
    }
    box.style.top = 'calc(' + Math.round(top) + 'px + env(safe-area-inset-top,0px))';
    box.style.right = Math.round(right) + 'px';
  }

  /* Show only while the card at the middle of the feed is a video card. */
  function videoInView(){
    if(!feedcol) return false;
    var r = feedcol.getBoundingClientRect(), vh = window.innerHeight || 0;
    if(r.bottom < vh * 0.4 || r.top > vh * 0.6) return false;
    var x = r.left + r.width / 2, y = Math.min(Math.max(vh / 2, r.top + 10), r.bottom - 10);
    var el = document.elementFromPoint(x, y);
    var card = el && el.closest && el.closest('#community-feed > .fcard');
    return !!(card && (card.classList.contains('kil-vid') || card.querySelector('.kil-vid-well video, .kil-vid-well iframe')));
  }

  var t;
  function refresh(){
    if(!build()) return;
    paint(); place();
    box.hidden = !videoInView();
  }
  function soon(){ clearTimeout(t); t = setTimeout(refresh, 90); }

  function start(){
    refresh();
    document.addEventListener('scroll', soon, { capture: true, passive: true });
    window.addEventListener('resize', soon);
    document.addEventListener('kil-culture-audio', refresh);
    var feed = document.getElementById('community-feed');
    if(feed && 'MutationObserver' in window) new MutationObserver(soon).observe(feed, { childList: true });
    var n = 0, iv = setInterval(function(){ refresh(); if(++n > 20 && box) clearInterval(iv); }, 500);   /* the feed paints after the text arrives */
  }
  if(document.readyState !== 'loading') start(); else document.addEventListener('DOMContentLoaded', start);
})();
