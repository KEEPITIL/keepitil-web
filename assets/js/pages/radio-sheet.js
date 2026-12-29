/* KEEPITIL APP ONLY: the /create (radio) page gets a SLIDE-UP RADIO SHEET, like the FMW app's bottom sheet (Joe 12-29).
   It is a HOST for the radio that already exists: keepitil-radio.js builds the bar, the station tiles and the track queue, radio-page.js owns the play button. This file only moves
   those SAME elements into a draggable sheet. No second player, no second set of controls. The sheet adds exactly one thing that has no existing control: station prev/next (the
   website bar has no station stepper, only tiles).
   Gate: the native wrapper (kil-native.js) puts class "kil-native" on <html> before any page script runs. On the website that class is never present, this file returns on its first
   line and the page is byte-for-byte what it was. Works at any width in the app (phone and iPad).
   States: closed (only the handle shows) < peek (handle + play + now playing + song prev/next + mute) < full (also the station tiles, the track queue and the station stepper).
   Drag the handle (or the peek row) up/down and release: it snaps to the nearest state, or the next one in the direction of a flick. Swipe down from full goes to peek, from peek to closed.
   The handle is also a button (tap / Enter / Space / arrow keys), Escape steps down. Targets are >= 44px; the sheet sits above the bottom nav and the home indicator (safe-area aware). */
(function () {
  'use strict';
  var root = document.documentElement;
  if (!root.classList.contains('kil-native')) return;
  if (document.getElementById('kil-rsheet')) return;

  var STATES = ['closed', 'peek', 'full'];
  var HANDLE = 44;                       /* the handle strip: a 44pt target and the whole of the "closed" sheet */
  var state = 'peek', fullH = 0, peekH = 0, lift = 0, drag = null, mounted = false;
  var clip, sheet, grab, handleBtn, peekHost, body, stationName;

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
      + S + ' .rs-peek{flex:0 0 auto;display:flex;align-items:center;gap:8px;padding:2px 10px 8px;min-height:64px;box-sizing:border-box;}'
      /* the website's own bar, moved here: static, one compact row, 44px targets */
      + S + ' #kil-radio{position:static!important;display:flex!important;flex:1 1 auto;min-width:0;align-items:center;gap:6px;height:auto!important;min-height:56px;padding:0!important;background:transparent!important;border:0!important;box-shadow:none!important;overflow:hidden;}'
      + S + ' #kil-radio>*{align-self:center;}'
      + S + ' #kil-radio #kr-live,' + S + ' #kil-radio .kr-tk-side,' + S + ' #kil-radio #kr-wave,' + S + ' #kil-radio #kr-shuffle,' + S + ' #kil-radio #kr-repeat,' + S + ' #kil-radio #kr-chat,' + S + ' #kil-radio #kil-mini-dot{display:none!important;}'
      + S + ' #kil-radio .krb-tracks{position:static!important;transform:none!important;flex:1 1 auto;min-width:0;display:flex!important;align-items:center;gap:4px;height:56px;}'
      + S + ' #kil-radio #kr-tk-cur{flex:1 1 auto;min-width:0;display:flex!important;flex-direction:row;align-items:center;gap:8px;width:auto!important;}'
      + S + ' #kil-radio #kr-tk-cur .kr-tkart{flex:0 0 40px;width:40px!important;height:40px!important;border-radius:8px;object-fit:cover;}'
      + S + ' #kil-radio #kr-tk-cur .kr-tkmeta{min-width:0;text-align:left;}'
      + S + ' #kil-radio #kr-tk-cur .kr-tkt{display:block;max-width:100%;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;font-size:.8rem;}'
      + S + ' #kil-radio #kr-tk-cur .kr-tkp{font-size:.62rem;opacity:.8;}'
      + S + ' #kil-radio .kr-nav,' + S + ' #kil-radio .kr-util,' + S + ' .rs-st-nav{flex:0 0 44px;width:44px!important;height:44px!important;min-width:44px;min-height:44px;padding:0!important;border-radius:50%;font-size:1.3rem;}'
      + S + ' #kil-radio .kr-nav{background:rgba(255,255,255,.08)!important;color:#fff!important;border:1px solid rgba(0,255,136,.34)!important;box-shadow:none!important;}'
      + S + ' #kil-radio .kr-ctrls{flex:0 0 auto;display:flex;align-items:center;gap:2px;}'
      + S + ' #radioPlay{flex:0 0 52px;width:52px!important;height:52px!important;min-width:52px;min-height:52px;margin:0!important;}'
      + S + ' #radioPlay svg{width:26px;height:26px;}'
      + S + ' .rs-body{flex:1 1 auto;min-height:0;overflow:auto;-webkit-overflow-scrolling:touch;padding:0 12px calc(12px + env(safe-area-inset-bottom,0px));}'
      + S + ' .rs-stepper{display:flex;align-items:center;justify-content:space-between;gap:8px;margin:2px 0 6px;}'
      + S + ' .rs-st-name{flex:1 1 auto;text-align:center;font:700 .85rem/1.2 system-ui,sans-serif;letter-spacing:.08em;color:#8fe9bd;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;}'
      + S + ' .rs-st-nav{border:1px solid rgba(0,255,136,.34);background:transparent;color:#fff;cursor:pointer;}'
      /* the drawer's own tiles and queue, in flow; its desktop-only chrome (header, chat column) stays out of the sheet */
      + S + ' #kr-drawer{position:static!important;display:flex!important;flex-direction:column;transform:none!important;max-height:none!important;width:100%!important;border:0!important;background:transparent!important;box-shadow:none!important;border-radius:0!important;}'
      + S + ' #kr-drawer .kr-hdr,' + S + ' #kr-drawer .kr-chatcol,' + S + ' #kr-drawer .kr-createtile,' + S + ' #kr-drawer #kr-createhost{display:none!important;}'
      + S + ' #kr-drawer .kr-two{display:block!important;}'
      + S + ' #kr-drawer .kr-st{min-width:44px;min-height:44px;}'
      + S + ' #kr-drawer .kr-railbtn,' + S + ' #kr-drawer .kr-npnav{min-width:44px;min-height:44px;}'
      + 'html.kil-rsheet body{padding-bottom:calc(var(--rs-visible,0px) + var(--rs-lift,0px));}'
      + '@media (prefers-reduced-motion:reduce){' + S + '{transition:none;}}';
    document.head.appendChild(st);
  }

  function build() {
    sheet = document.createElement('div');
    sheet.id = 'kil-rsheet'; sheet.setAttribute('role', 'dialog'); sheet.setAttribute('aria-label', 'KEEPITIL Radio'); sheet.setAttribute('data-state', state);
    sheet.innerHTML =
      '<div class="rs-grab" id="rs-grab"><button type="button" class="rs-handle" id="rs-handle" aria-expanded="true" aria-label="KEEPITIL Radio. Drag or press to slide the radio up or down"><span class="rs-pill" aria-hidden="true"></span></button></div>'
      + '<div class="rs-peek" id="rs-peek"></div>'
      + '<div class="rs-body" id="rs-body"><div class="rs-stepper" id="rs-stepper"><button type="button" class="rs-st-nav" id="rs-st-prev" aria-label="Previous station">\u2039</button><span class="rs-st-name" id="rs-st-name" aria-live="polite"></span><button type="button" class="rs-st-nav" id="rs-st-next" aria-label="Next station">\u203a</button></div></div>';
    clip = document.createElement('div'); clip.id = 'kil-rsheet-clip'; clip.appendChild(sheet); document.body.appendChild(clip);
    grab = sheet.querySelector('#rs-grab'); handleBtn = sheet.querySelector('#rs-handle'); peekHost = sheet.querySelector('#rs-peek'); body = sheet.querySelector('#rs-body'); stationName = sheet.querySelector('#rs-st-name');
  }

  /* ── geometry: the sheet sits on the bottom nav (measured, like the radio bar did) and never taller than the screen ── */
  function measure() {
    var nav = document.getElementById('kil-bnav'); lift = 0;
    if (nav && getComputedStyle(nav).display !== 'none') { var r = nav.getBoundingClientRect(); if (r.height > 0 && r.height < 200) lift = Math.max(0, Math.round(window.innerHeight - r.top)); }
    peekH = HANDLE + Math.max(64, peekHost.offsetHeight);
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
    if (s === 'full') ensureDrawer();
  }
  function step(dir) { var i = STATES.indexOf(state) + dir; if (i >= 0 && i < STATES.length) apply(STATES[i]); }

  /* ── drag: pointer events on the handle strip and on empty parts of the peek row ── */
  function onDown(e) {
    if (e.button != null && e.button > 0) return;
    if (e.target.closest && e.target !== grab && e.target !== handleBtn && e.target.closest('button,input,a,[role=slider]') && !e.target.closest('#rs-handle')) return;
    drag = { y0: e.clientY, t0: e.timeStamp, ty0: tyFor(state), moved: false, id: e.pointerId, lastY: e.clientY, lastT: e.timeStamp, v: 0 };
    try { e.currentTarget.setPointerCapture(e.pointerId); } catch (x) {}
  }
  function onMove(e) {
    if (!drag || e.pointerId !== drag.id) return;
    var dy = e.clientY - drag.y0;
    if (!drag.moved && Math.abs(dy) < 6) return;
    drag.moved = true;
    var dt = Math.max(1, e.timeStamp - drag.lastT); drag.v = (e.clientY - drag.lastY) / dt; drag.lastY = e.clientY; drag.lastT = e.timeStamp;
    var ty = Math.min(tyFor('closed'), Math.max(0, drag.ty0 + dy));
    sheet.classList.add('rs-dragging'); sheet.style.setProperty('--rs-ty', ty + 'px'); drag.ty = ty;
    if (e.cancelable) e.preventDefault();
  }
  function onUp(e) {
    if (!drag || e.pointerId !== drag.id) return;
    var d = drag; drag = null; sheet.classList.remove('rs-dragging');
    if (!d.moved) return;                               /* a tap: the click handler on the handle button decides */
    d.suppressClick = true; setTimeout(function () { d.suppressClick = false; }, 0); lastDrag = d;
    var order = ['full', 'peek', 'closed'], pts = order.map(tyFor), ty = d.ty != null ? d.ty : d.ty0, best = 0;
    if (Math.abs(d.v) > 0.5) {                          /* a flick goes one state in its direction */
      var cur = order.indexOf(nearest(ty)); best = d.v > 0 ? Math.min(order.length - 1, cur + 1) : Math.max(0, cur - 1);
    } else best = order.indexOf(nearest(ty));
    apply(order[best]);
  }
  var lastDrag = null;
  function nearest(ty) { var best = 'full', bd = 1e9; ['full', 'peek', 'closed'].forEach(function (s) { var dd = Math.abs(tyFor(s) - ty); if (dd < bd) { bd = dd; best = s; } }); return best; }
  function wire() {
    [grab, peekHost].forEach(function (el) { el.addEventListener('pointerdown', onDown); el.addEventListener('pointermove', onMove); el.addEventListener('pointerup', onUp); el.addEventListener('pointercancel', onUp); });
    handleBtn.addEventListener('click', function () {
      if (lastDrag && lastDrag.suppressClick) return;
      if (state === 'closed') apply('peek'); else if (state === 'peek') apply('full'); else apply('peek');
    });
    sheet.addEventListener('keydown', function (e) {
      if (e.key === 'Escape') { step(-1); }
      else if (e.target === handleBtn && e.key === 'ArrowUp') { e.preventDefault(); step(1); }
      else if (e.target === handleBtn && e.key === 'ArrowDown') { e.preventDefault(); step(-1); }
    });
    window.addEventListener('resize', relayout);
    if (typeof ResizeObserver === 'function') { try { var ro = new ResizeObserver(relayout); ro.observe(peekHost); var nav = document.getElementById('kil-bnav'); if (nav) ro.observe(nav); } catch (e) {} }
    [400, 1200, 2500].forEach(function (t) { setTimeout(relayout, t); });
  }
  function relayout() { if (!mounted || drag) return; measure(); apply(state, false); sheet.classList.remove('rs-dragging'); }

  /* ── reuse: move the EXISTING controls in (never create a second one) ── */
  function adopt() {
    var bar = document.getElementById('kil-radio'), play = document.getElementById('radioPlay');
    if (!bar) return false;
    if (play && play.parentNode !== peekHost) peekHost.appendChild(play);
    if (bar.parentNode !== peekHost) peekHost.appendChild(bar);
    bar.style.removeProperty('display'); bar.style.removeProperty('bottom');
    return true;
  }
  var drawerDone = false;
  function ensureDrawer() {
    if (drawerDone) return;
    if (typeof window.KIL_SET_RADIO_UI !== 'function') return;
    window.KIL_SET_RADIO_UI('drawer');                  /* builds the station tiles + track queue once, from the engine's own data */
    var d = document.getElementById('kr-drawer');
    if (!d) return;
    body.appendChild(d); drawerDone = true;
    if (typeof window.__kilRadioState === 'function') try { window.__kilRadioState(); } catch (e) {}
  }
  function paintStation(ev) {
    var dt = ev && ev.detail; if (!dt) return;
    stationName.textContent = dt.playlist || '';
  }
  function stepStation(dir) {
    if (typeof window.__kilRadioPlaylists !== 'function' || typeof window.__kilRadioSelect !== 'function') return;
    var p = window.__kilRadioPlaylists(); if (!p || !p.list || p.list.length < 2) return;
    window.__kilRadioSelect(p.index + dir);
  }

  function mount() {
    if (mounted) return; mounted = true;
    css(); build();
    root.classList.add('kil-rsheet');
    adopt();
    wire();
    sheet.querySelector('#rs-st-prev').addEventListener('click', function () { stepStation(-1); });
    sheet.querySelector('#rs-st-next').addEventListener('click', function () { stepStation(1); });
    document.addEventListener('kil-radio-state', paintStation);
    if (typeof window.__kilRadioState === 'function') try { window.__kilRadioState(); } catch (e) {}
    measure(); apply('peek', false); sheet.classList.remove('rs-dragging');
    /* the radio bar re-asserts its own visibility on timers and resize: keep re-adopting until it settles */
    [300, 900, 2000].forEach(function (t) { setTimeout(function () { adopt(); relayout(); }, t); });
  }
  window.__kilRadioSheet = { state: function () { return state; }, set: function (s) { apply(s); }, STATES: STATES.slice() };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', mount); else mount();
})();
