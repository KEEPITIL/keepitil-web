// Maps page, PHONE: the card list is a slide-up bottom sheet over the map (owner direction 2026-11-29; the pattern only, our own look). The sheet is the page's own .mp-left column: this file adds a drag handle + a count line on top,
// moves the page's ad carousel and footer into the scrolling body, and gives it three snap states: peek (handle + count + the first card's edge), half and full. Drag the handle, tap it, or use the keyboard:
// Enter / Space on the handle cycles peek > half > full > peek, Escape returns to peek. The handle is a button with aria-expanded (false at peek) and a polite status names the state. It never covers the bottom bar
// (CSS: bottom = the bar's height). prefers-reduced-motion drops the slide (CSS). Text goes in with textContent only; no network, no storage, no markup is parsed. Desktop (768px and up) is not touched.
(function (root) {
  var SNAPS = ['peek', 'half', 'full'];
  function next(cur) { var i = SNAPS.indexOf(cur); return SNAPS[(i + 1) % SNAPS.length]; }
  // the snap nearest to a dragged height; a flick (velocity, px/ms, negative = upward) moves one step further in its direction
  function nearest(h, heights, vy) {
    var best = 0, d = Infinity; heights.forEach(function (x, i) { var k = Math.abs(h - x); if (k < d) { d = k; best = i; } });
    if (typeof vy === 'number' && Math.abs(vy) > 0.6) best = Math.max(0, Math.min(heights.length - 1, best + (vy < 0 ? 1 : -1)));
    return SNAPS[best];
  }
  function el(doc, tag, cls, text) { var e = doc.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; }
  function init(doc, win, copy) {
    var body = doc.body;
    if (!body || body.getAttribute('data-map') !== '1' || !win.matchMedia || !win.matchMedia('(max-width:767px)').matches) return null;
    var sheet = doc.querySelector('.mp-left'), lock = doc.getElementById('lockrows');
    if (!sheet || sheet.getAttribute('data-sheet') === '1' || !copy) return null;
    sheet.setAttribute('data-sheet', '1'); sheet.id = sheet.id || 'sheet';
    var head = el(doc, 'div', 'sheet-head'), grip = el(doc, 'span', 'sheet-grip'), count = el(doc, 'span', 'sheet-count'), hint = el(doc, 'span', 'sr'), handle = el(doc, 'button', 'sheet-handle'), live = el(doc, 'div', 'sr');
    grip.setAttribute('aria-hidden', 'true'); handle.type = 'button'; handle.setAttribute('aria-expanded', 'false'); handle.setAttribute('aria-controls', 'sheet-body'); handle.setAttribute('aria-label', copy.sheetLabel);
    handle.appendChild(grip); handle.appendChild(count); handle.appendChild(hint); head.appendChild(handle); live.setAttribute('role', 'status'); live.setAttribute('aria-live', 'polite'); head.appendChild(live);
    var inner = el(doc, 'div', 'sheet-body'); inner.id = 'sheet-body';
    var kids = Array.prototype.slice.call(sheet.childNodes); kids.forEach(function (k) { inner.appendChild(k); });
    var ads = doc.querySelector('.cat-top'), foot = doc.querySelector('footer.foot');
    // the Prime ad + Featured strip stay on the page: after the cards, before the footer, so the peek shows the first card's edge (to put them first: insertBefore(ads, inner.firstChild))
    if (ads) { ads.className += ' in-sheet'; inner.appendChild(ads); }
    if (foot) { foot.className += ' in-sheet'; inner.appendChild(foot); }
    sheet.setAttribute('role', 'region'); sheet.setAttribute('aria-label', copy.sheetLabel); sheet.appendChild(head); sheet.appendChild(inner);
    var snap = 'peek', n = 0;
    function metrics() {
      var nav = doc.getElementById('mnav'), navH = nav && nav.getBoundingClientRect ? nav.getBoundingClientRect().height : 0, top = lock ? lock.getBoundingClientRect().bottom : 248, avail = Math.max(200, win.innerHeight - top - navH);
      body.style.setProperty('--maps-top', Math.round(top) + 'px');
      var peek = parseFloat(win.getComputedStyle(body).getPropertyValue('--peek-h')) || 148;
      return { peek: peek, half: Math.round(avail / 2), full: Math.round(avail) };
    }
    function paint() {
      sheet.setAttribute('data-snap', snap); handle.setAttribute('aria-expanded', snap === 'peek' ? 'false' : 'true');
      if (snap === 'peek') inner.setAttribute('inert', ''); else inner.removeAttribute('inert');   // the peek shows only the first card's edge: it is not a tap target or a Tab stop until the sheet opens
      hint.textContent = copy.sheetState[snap];
    }
    function set(s, o) { if (SNAPS.indexOf(s) < 0) return; var changed = s !== snap; snap = s; sheet.style.height = ''; sheet.classList.remove('dragging'); paint(); if (changed) live.textContent = copy.sheetState[s]; if (o && o.focus) handle.focus(); }
    function setCount(c) { n = typeof c === 'number' && c >= 0 ? Math.floor(c) : 0; count.textContent = n ? copy.sheetCount(n) : ''; }
    // drag: pointer events on the head (touch-action none); a movement under 6px is a tap and the button's own click cycles; a real drag snaps to the nearest state and swallows the click that follows
    var drag = null, swallow = false;
    head.addEventListener('pointerdown', function (e) { if (e.button && e.button !== 0) return; var m = metrics(); drag = { y: e.clientY, t: Date.now(), h: sheet.getBoundingClientRect().height, m: m, moved: false, id: e.pointerId }; try { head.setPointerCapture(e.pointerId); } catch (x) { /* no capture: the move events still arrive on the head */ } });
    head.addEventListener('pointermove', function (e) {
      if (!drag || e.pointerId !== drag.id) return; var dy = e.clientY - drag.y; if (!drag.moved && Math.abs(dy) < 6) return;
      drag.moved = true; sheet.classList.add('dragging'); sheet.style.height = Math.max(drag.m.peek, Math.min(drag.m.full, drag.h - dy)) + 'px';
    });
    function end(e) {
      if (!drag || (e && e.pointerId !== drag.id)) return; var d = drag; drag = null;
      if (!d.moved) { sheet.classList.remove('dragging'); return; }
      swallow = true; win.setTimeout(function () { swallow = false; }, 350);
      var h = sheet.getBoundingClientRect().height, vy = (e ? e.clientY - d.y : 0) / Math.max(1, Date.now() - d.t);
      set(nearest(h, [d.m.peek, d.m.half, d.m.full], vy));
    }
    head.addEventListener('pointerup', end); head.addEventListener('pointercancel', end);
    handle.addEventListener('click', function (e) { if (swallow) { e.preventDefault(); return; } set(next(snap)); });
    sheet.addEventListener('click', function (e) { if (snap === 'peek' && !head.contains(e.target)) set('half'); });   // a tap on the card edge opens the sheet (the inert body hands the tap to the sheet)
    sheet.addEventListener('keydown', function (e) { if (e.key === 'Escape' && snap !== 'peek') { e.preventDefault(); set('peek', { focus: true }); } });
    win.addEventListener('resize', function () { metrics(); });
    metrics(); paint();
    return { set: set, get: function () { return snap; }, setCount: setCount, handle: handle, sheet: sheet, metrics: metrics };
  }
  var api = { init: init, next: next, nearest: nearest, SNAPS: SNAPS };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.FMW_MAPSHEET = api;
})(typeof window !== 'undefined' ? window : globalThis);
