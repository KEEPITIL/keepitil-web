/* KEEPITIL APP ONLY: the /create (radio) page gets a SLIDE-UP RADIO SHEET, like the FMW app's bottom sheet (Joe 12-29).
   It is a HOST for the radio that already exists: keepitil-radio.js builds the bar, the station tiles and the track queue. This file only moves
   those SAME elements into a draggable sheet. No second player, no second set of controls: the sheet adds no control of its own.
   Gate: the native wrapper (kil-native.js) puts class "kil-native" on <html> before any page script runs. On the website that class is never present, this file returns on its first
   line and the page is byte-for-byte what it was. Works at any width in the app (phone and iPad).
   States: closed (only the handle shows) < peek (handle + now playing + song prev/next + speaker) < full (also the station tiles and the track queue).
   Drag the handle (or the peek row) up/down and release: it snaps to the nearest state, or the next one in the direction of a flick. Swipe down from full goes to peek, from peek to closed.
   The handle is also a button (tap / Enter / Space / arrow keys), Escape steps down. Targets are >= 44px; the sheet sits above the bottom nav and the home indicator (safe-area aware).
   NO PLAY BUTTON in the app (Joe 12-29): the radio is a live station. It starts on the first touch anywhere (keepitil-radio.js), and on phones the speaker button really pauses and
   resumes it, so the page's round play button is hidden here and the page copy stops asking for it. The website keeps its play button. */
(function () {
  'use strict';
  var root = document.documentElement;
  if (!root.classList.contains('kil-native')) return;
  if (document.getElementById('kil-rsheet')) return;

  var STATES = ['closed', 'peek', 'full'];
  var HANDLE = 44;                       /* the handle strip: a 44pt target and the whole of the "closed" sheet */
  var state = 'peek', fullH = 0, peekH = 0, lift = 0, drag = null, mounted = false;
  var clip, sheet, grab, handleBtn, peekHost, body;

  function css() {
    var st = document.createElement('style'); st.id = 'kil-rsheet-css';
    var S = 'html.kil-rsheet #kil-rsheet';
    st.textContent =
      /* the clip box ends exactly where the bottom nav begins: the sheet slides inside it and can never cover the nav or the home indicator */
      'html.kil-rsheet #kil-rsheet-clip{position:fixed;left:0;right:0;top:0;bottom:var(--rs-lift,0px);overflow:hidden;pointer-events:none;z-index:9996;}'
      + S + '{position:absolute;left:0;right:0;bottom:0;pointer-events:auto;height:var(--rs-full,420px);max-width:720px;margin:0 auto;display:flex;flex-direction:column;box-sizing:border-box;'
      + 'background:rgba(9,9,14,.97);-webkit-backdrop-filter:blur(18px);backdrop-filter:blur(18px);border:1px solid rgba(0,255,136,.34);border-bottom:0;border-radius:18px 18px 0 0;'
      + 'box-shadow:0 -14px 40px rgba(0,0,0,.65);color:#fff;transform:translateY(var(--rs-ty,0px));transition:transform .26s cubic-bezier(.2,.8,.2,1);will-change:transform;}'
      + S + '.rs-dragging{transition:none;}'
      + S + ' .rs-grab{flex:0 0 auto;touch-action:none;cursor:grab;-webkit-user-select:none;user-select:none;}'
      + S + ' .rs-handle{display:flex;align-items:center;justify-content:center;gap:10px;width:100%;min-height:' + HANDLE + 'px;padding:0;border:0;background:transparent;color:#8fe9bd;font:700 .7rem/1 system-ui,sans-serif;letter-spacing:.14em;cursor:grab;}'
      + S + ' .rs-handle:focus-visible{outline:3px solid #00ff88;outline-offset:-3px;border-radius:14px;}'
      + S + ' .rs-pill{display:block;width:44px;height:5px;border-radius:3px;background:rgba(255,255,255,.4);}'
      + S + ' .rs-peek{flex:0 0 auto;display:flex;align-items:center;gap:8px;padding:0 14px 12px 16px;min-height:68px;box-sizing:border-box;}'
      /* the website's own bar, moved here: static, one compact row, 44px targets */
      + S + ' #kil-radio{position:static!important;display:flex!important;flex:1 1 auto;min-width:0;align-items:center;gap:8px;height:auto!important;min-height:56px;padding:0!important;background:transparent!important;border:0!important;box-shadow:none!important;overflow:hidden;}'
      + S + ' #kil-radio>*{align-self:center;}'
      + S + ' #kil-radio #kr-live,' + S + ' #kil-radio .kr-tk-side,' + S + ' #kil-radio #kr-wave,' + S + ' #kil-radio #kr-shuffle,' + S + ' #kil-radio #kr-repeat,' + S + ' #kil-radio #kr-chat,' + S + ' #kil-radio #kil-mini-dot{display:none!important;}'
      + S + ' #kil-radio .krb-tracks{position:static!important;transform:none!important;flex:1 1 auto;min-width:0;display:flex!important;align-items:center;gap:8px;height:56px;}'
      + S + ' #kil-radio #kr-tk-cur{flex:1 1 auto;min-width:0;display:flex!important;flex-direction:row;align-items:center;gap:12px;width:auto!important;order:-1;}'   /* what is playing first, then the three buttons together on the right */
      + S + ' #kil-radio #kr-tk-cur .kr-tkart{flex:0 0 auto!important;width:auto!important;height:56px!important;max-width:72px;border-radius:4px!important;object-fit:contain!important;}'   /* the WHOLE cover at its own shape (station covers are 2:3), never cropped (Joe 12-29) */
      + S + ' #kr-drawer .kr-tcart,' + S + ' #kr-drawer .kr-st img{object-fit:contain;}'
      + S + ' #kil-radio #kr-tk-cur .kr-tkmeta{min-width:0;text-align:left;}'
      + S + ' #kil-radio #kr-tk-cur .kr-tkt{display:block;max-width:100%;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;font-size:.9rem;font-weight:600;}'
      + S + ' #kil-radio #kr-tk-cur .kr-tkp{font-size:.62rem;opacity:.8;}'
      + S + ' #kil-radio .kr-nav,' + S + ' #kil-radio .kr-util{flex:0 0 44px;width:44px!important;height:44px!important;min-width:44px;min-height:44px;padding:0!important;border-radius:50%;display:inline-flex!important;align-items:center;justify-content:center;}'
      /* previous, next and speaker are one matching set: same size, same quiet fill, solid icons, no outlines */
      + S + ' #kil-radio .kr-nav,' + S + ' #kil-radio #kr-mute{background:rgba(255,255,255,.1)!important;color:#fff!important;border:0!important;box-shadow:none!important;transition:background .15s,transform .15s;}'
      + S + ' #kil-radio .kr-nav:active,' + S + ' #kil-radio #kr-mute:active{background:rgba(255,255,255,.22)!important;transform:scale(.94);}'
      + S + ' #kil-radio .kr-nav:focus-visible,' + S + ' #kil-radio #kr-mute:focus-visible{outline:3px solid #00ff88;outline-offset:2px;}'
      + S + ' #kil-radio #kr-mute[aria-pressed="true"]{background:#fff!important;color:#0a0a0f!important;}'
      + S + ' #kil-radio .kr-nav svg,' + S + ' #kil-radio #kr-mute svg{display:block;width:22px!important;height:22px!important;}'
      /* ONE prev/next-track pair: the bar's. The drawer's NOW PLAYING copy (#kr-np-prev/#kr-np-next) would be a second pair for the same two actions. */
      + S + ' #kr-drawer .kr-npnav{display:none!important;}'
      + S + ' #kil-radio .kr-ctrls{flex:0 0 auto;display:flex;align-items:center;gap:2px;}'
      + 'html.kil-rsheet #radioPlay{display:none!important;}'
      + S + ' .rs-body{flex:1 1 auto;min-height:0;overflow:auto;-webkit-overflow-scrolling:touch;padding:0 12px calc(12px + env(safe-area-inset-bottom,0px));}'
      /* the drawer's own tiles and queue, in flow; its desktop-only chrome (header, chat column) stays out of the sheet */
      + S + ' #kr-drawer{position:static!important;display:flex!important;flex-direction:column;transform:none!important;max-height:none!important;width:100%!important;border:0!important;background:transparent!important;box-shadow:none!important;border-radius:0!important;}'
      + S + ' #kr-drawer .kr-hdr,' + S + ' #kr-drawer .kr-chatcol,' + S + ' #kr-drawer .kr-createtile,' + S + ' #kr-drawer #kr-createhost{display:none!important;}'
      + S + ' #kr-drawer .kr-two{display:block!important;}'
      + S + ' #kr-drawer .kr-st{min-width:44px;min-height:44px;}'
      + S + ' #kr-drawer .kr-railbtn,' + S + ' #kr-drawer .kr-npnav{min-width:44px;min-height:44px;}'
      + 'html.kil-rsheet body{padding-bottom:calc(var(--rs-visible,0px) + var(--rs-lift,0px));}'
      + '@media (prefers-reduced-motion:reduce){' + S + ',' + S + ' #kil-radio .kr-nav,' + S + ' #kil-radio #kr-mute{transition:none!important;}}';
    document.head.appendChild(st);
  }

  function build() {
    sheet = document.createElement('div');
    sheet.id = 'kil-rsheet'; sheet.setAttribute('role', 'dialog'); sheet.setAttribute('aria-label', 'KEEPITIL Radio'); sheet.setAttribute('data-state', state);
    sheet.innerHTML =
      '<div class="rs-grab" id="rs-grab"><button type="button" class="rs-handle" id="rs-handle" aria-expanded="true" aria-label="KEEPITIL Radio. Drag or press to slide the radio up or down"><span class="rs-pill" aria-hidden="true"></span></button></div>'
      + '<div class="rs-peek" id="rs-peek"></div>'
      + '<div class="rs-body" id="rs-body"></div>';
    clip = document.createElement('div'); clip.id = 'kil-rsheet-clip'; clip.appendChild(sheet); document.body.appendChild(clip);
    grab = sheet.querySelector('#rs-grab'); handleBtn = sheet.querySelector('#rs-handle'); peekHost = sheet.querySelector('#rs-peek'); body = sheet.querySelector('#rs-body');
  }

  /* ── geometry: the sheet sits on the bottom nav (measured, like the radio bar did) and never taller than the screen ── */
  function measure() {
    var nav = document.getElementById('kil-bnav'); lift = 0;
    if (nav && getComputedStyle(nav).display !== 'none') { var r = nav.getBoundingClientRect(); if (r.height > 0 && r.height < 200) lift = Math.max(0, Math.round(window.innerHeight - r.top)); }
    peekH = HANDLE + Math.max(68, peekHost.offsetHeight);
    fullH = Math.max(peekH + 120, Math.min(Math.round(window.innerHeight * 0.72), 640, window.innerHeight - lift - 16));
    root.style.setProperty('--rs-lift', lift + 'px'); root.style.setProperty('--rs-full', fullH + 'px');
  }
  function tyFor(s) { return s === 'full' ? 0 : s === 'peek' ? fullH - peekH : fullH - HANDLE; }
  function apply(s, animate) {
    if (STATES.indexOf(s) < 0) s = 'peek';
    state = s; sheet.setAttribute('data-state', s); sheet.classList.toggle('rs-dragging', animate === false);
    sheet.style.setProperty('--rs-ty', tyFor(s) + 'px');
    root.style.setProperty('--rs-visible', (fullH - tyFor(s)) + 'px');
    handleBtn.setAttribute('aria-expanded', s === 'closed' ? 'false' : 'true');
    syncRadioState();
  }
  function step(dir) { var i = STATES.indexOf(state) + dir; if (i >= 0 && i < STATES.length) apply(STATES[i]); }

  /* ── drag: pointer events on the handle strip and on empty parts of the peek row ── */
  /* One drag engine, two input paths. Pointer events drive mouse/pen (and touch where there are no touch events). On a touch screen the drag runs on TOUCH events:
     in the app's WKWebView the native scroll view took the vertical pan before touch-action applied (pointercancel, the page scrolled and bounced, the sheet never closed),
     and only a non-passive touchmove that calls preventDefault reliably keeps the pan. A tap is untouched: no preventDefault on touchstart/touchend, so the click still fires. */
  var HAS_TOUCH = 'ontouchstart' in window;
  function begin(target, y, ts, id, el) {
    if (target && target.closest && target !== grab && target !== handleBtn && target.closest('button,input,a,[role=slider]') && !target.closest('#rs-handle')) return false;
    drag = { y0: y, t0: ts, ty0: tyFor(state), moved: false, id: id, lastY: y, lastT: ts, v: 0 };
    return true;
  }
  function advance(y, ts, id, ev) {
    if (!drag || id !== drag.id) return;
    var dy = y - drag.y0;
    if (!drag.moved && Math.abs(dy) < 6) return;
    drag.moved = true;
    var dt = Math.max(1, ts - drag.lastT); drag.v = (y - drag.lastY) / dt; drag.lastY = y; drag.lastT = ts;
    var ty = Math.min(tyFor('closed'), Math.max(0, drag.ty0 + dy));
    sheet.classList.add('rs-dragging'); sheet.style.setProperty('--rs-ty', ty + 'px'); drag.ty = ty;
    if (ev && ev.cancelable) ev.preventDefault();
  }
  function finish(id) {
    if (!drag || id !== drag.id) return;
    var d = drag; drag = null; sheet.classList.remove('rs-dragging');
    if (!d.moved) return;                               /* a tap: the click handler on the handle button decides */
    d.suppressClick = true; setTimeout(function () { d.suppressClick = false; }, 0); lastDrag = d;
    var order = ['full', 'peek', 'closed'], pts = order.map(tyFor), ty = d.ty != null ? d.ty : d.ty0, best = 0;
    if (Math.abs(d.v) > 0.5) {                          /* a flick goes one state in its direction */
      var cur = order.indexOf(nearest(ty)); best = d.v > 0 ? Math.min(order.length - 1, cur + 1) : Math.max(0, cur - 1);
    } else best = order.indexOf(nearest(ty));
    apply(order[best]);
  }
  function viaTouch(e) { return HAS_TOUCH && e.pointerType === 'touch'; }
  function onDown(e) {
    if (viaTouch(e)) return;
    if (e.button != null && e.button > 0) return;
    if (begin(e.target, e.clientY, e.timeStamp, e.pointerId)) { try { e.currentTarget.setPointerCapture(e.pointerId); } catch (x) {} }
  }
  function onMove(e) { if (!viaTouch(e)) advance(e.clientY, e.timeStamp, e.pointerId, e); }
  function onUp(e) { if (!viaTouch(e)) finish(e.pointerId); }
  function tStart(e) { if (drag || !e.touches || e.touches.length !== 1) return; var t = e.touches[0]; begin(e.target, t.clientY, e.timeStamp, 't' + t.identifier); }
  function tMove(e) { if (!drag || !e.touches) return; for (var i = 0; i < e.touches.length; i++) if ('t' + e.touches[i].identifier === drag.id) { advance(e.touches[i].clientY, e.timeStamp, drag.id, e); if (drag && e.cancelable) e.preventDefault(); return; } }
  function tEnd(e) { if (drag && String(drag.id).charAt(0) === 't') finish(drag.id); }
  var lastDrag = null;
  function nearest(ty) { var best = 'full', bd = 1e9; ['full', 'peek', 'closed'].forEach(function (s) { var dd = Math.abs(tyFor(s) - ty); if (dd < bd) { bd = dd; best = s; } }); return best; }
  function wire() {
    [grab, peekHost].forEach(function (el) { el.addEventListener('pointerdown', onDown); el.addEventListener('pointermove', onMove); el.addEventListener('pointerup', onUp); el.addEventListener('pointercancel', onUp);
      el.addEventListener('touchstart', tStart, { passive: true }); el.addEventListener('touchmove', tMove, { passive: false }); el.addEventListener('touchend', tEnd); el.addEventListener('touchcancel', tEnd); });
    handleBtn.addEventListener('click', function () {
      if (lastDrag && lastDrag.suppressClick) return;
      if (state === 'closed') apply('peek'); else if (state === 'peek') apply('full'); else apply('peek');
    });
    sheet.addEventListener('click', function () { setTimeout(function () { if (state === 'full') ensureDrawer(); }, 0); });   /* after the radio's own outside-click handler ran */
    sheet.addEventListener('keydown', function (e) {
      if (e.key === 'Escape') { step(-1); }
      else if (e.target === handleBtn && e.key === 'ArrowUp') { e.preventDefault(); step(1); }
      else if (e.target === handleBtn && e.key === 'ArrowDown') { e.preventDefault(); step(-1); }
    });
    /* The speaker is the one on/off control here. Before the radio has ever played, a tap on it means "turn it on", not "mute": run the page's own start path and keep the tap from the mute handler. */
    var started = false;
    document.addEventListener('kil-radio-play', function (e) { if (e.detail && e.detail.playing) started = true; });
    sheet.addEventListener('click', function (e) {
      var sp = e.target && e.target.closest && e.target.closest('#kr-mute'), play = document.getElementById('radioPlay');
      if (!sp || !play || started || sp.getAttribute('aria-pressed') === 'true') return;
      e.stopPropagation(); e.preventDefault(); play.click();
    }, true);
    window.addEventListener('resize', relayout);
    if (typeof ResizeObserver === 'function') { try { var ro = new ResizeObserver(relayout); ro.observe(peekHost); var nav = document.getElementById('kil-bnav'); if (nav) ro.observe(nav); } catch (e) {} }
    [400, 1200, 2500].forEach(function (t) { setTimeout(relayout, t); });
  }
  function relayout() { if (!mounted || drag) return; measure(); apply(state, false); sheet.classList.remove('rs-dragging'); }

  /* ── reuse: move the EXISTING controls in (never create a second one) ── */
  /* the bar's text arrows, redrawn as solid skip icons (same buttons, same handlers, same labels) */
  function skipIcon(btn, d) { if (btn && !btn.querySelector('svg')) btn.innerHTML = '<svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true" focusable="false"><path d="' + d + '"/></svg>'; }
  function adopt() {
    var bar = document.getElementById('kil-radio');
    if (!bar) return false;
    skipIcon(document.getElementById('kr-prev'), 'M6 5h2.4v14H6zM19 5.6v12.8a.7.7 0 0 1-1.1.6L9.4 12.6a.7.7 0 0 1 0-1.2L17.9 5a.7.7 0 0 1 1.1.6z');
    skipIcon(document.getElementById('kr-next'), 'M15.6 5H18v14h-2.4zM5 5.6v12.8a.7.7 0 0 0 1.1.6l8.5-6.4a.7.7 0 0 0 0-1.2L6.1 5A.7.7 0 0 0 5 5.6z');
    if (bar.parentNode !== peekHost) peekHost.appendChild(bar);
    bar.style.removeProperty('display'); bar.style.removeProperty('bottom');
    return true;
  }
  var drawerDone = false;
  function ensureDrawer() {
    if (typeof window.KIL_SET_RADIO_UI !== 'function') return;
    window.KIL_SET_RADIO_UI('drawer');                  /* builds the station tiles + track queue once, and (re)asserts the radio's "drawer" state so its carousel keeps repainting */
    if (drawerDone) return;
    var d = document.getElementById('kr-drawer');
    if (!d) return;
    body.appendChild(d); drawerDone = true;
    if (typeof window.__kilRadioState === 'function') try { window.__kilRadioState(); } catch (e) {}
  }
  /* The radio closes its drawer on ANY click outside the drawer and the bar (a document handler written for the desktop panel). Our handle and sheet body are outside both, so a tap there set the
     radio's state to "compact" while this sheet still showed the drawer: the NOW PLAYING queue then stopped repainting and sat on "The station is still connecting..." forever. While the sheet
     is full, the radio is told to stay in "drawer"; when the sheet leaves full it is told to go compact (which also hands the chat back). */
  function syncRadioState() {
    if (state === 'full') ensureDrawer();
    else if (drawerDone && typeof window.KIL_SET_RADIO_UI === 'function') window.KIL_SET_RADIO_UI('compact');
  }

  function mount() {
    if (mounted) return; mounted = true;
    css(); build();
    root.classList.add('kil-rsheet');
    adopt();
    wire();
    if (typeof window.__kilRadioState === 'function') try { window.__kilRadioState(); } catch (e) {}
    measure(); apply('peek', false); sheet.classList.remove('rs-dragging');
    /* the radio bar re-asserts its own visibility on timers and resize: keep re-adopting until it settles */
    [300, 900, 2000].forEach(function (t) { setTimeout(function () { adopt(); relayout(); }, t); });
  }
  window.__kilRadioSheet = { state: function () { return state; }, set: function (s) { apply(s); }, STATES: STATES.slice() };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', mount); else mount();
})();
