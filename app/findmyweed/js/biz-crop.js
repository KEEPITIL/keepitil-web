// Crop frame for business images (photos manager, deal images): the owner picks a ratio, sees EXACTLY the frame that will be stored, drags (or uses the sliders) to
// choose the part that stays, and the picture is cut to that ratio in the browser BEFORE it is uploaded. The preview is drawn on a <canvas> from the decoded
// image, so the page needs no blob: or data: image source (the account page's CSP is untouched). Pure maths is exported for tests. No fetch, no innerHTML.
(function (root) {
  var RATIOS = { '3:2': [3, 2], '1:1': [1, 1], '16:9': [16, 9], '4:5': [4, 5] };
  var QUALITY = 0.85;
  function clamp(v, lo, hi) { v = Number(v); if (!isFinite(v)) v = lo; return Math.max(lo, Math.min(hi, v)); }
  // the part of a w x h picture a rw:rh frame shows: the biggest rw:rh rectangle, shrunk by zoom (1 to 4), placed by fx / fy (0 = left / top edge, 1 = right / bottom edge)
  function cropRect(w, h, rw, rh, fx, fy, zoom) {
    w = Number(w); h = Number(h); rw = Number(rw); rh = Number(rh);
    if (!(w >= 1) || !(h >= 1) || !(rw > 0) || !(rh > 0) || !isFinite(w + h + rw + rh)) return null;
    var r = rw / rh, cw, ch, z = clamp(zoom == null ? 1 : zoom, 1, 4);
    if (w / h > r) { ch = h; cw = h * r; } else { cw = w; ch = w / r; }
    cw /= z; ch /= z;
    return { sx: (w - cw) * clamp(fx == null ? 0.5 : fx, 0, 1), sy: (h - ch) * clamp(fy == null ? 0.5 : fy, 0, 1), sw: cw, sh: ch };
  }
  // the size the stored picture has: the frame's ratio, longest side at most max (never enlarged beyond the cut itself)
  function outSize(rect, max) {
    var m = max || 1920, s = Math.min(1, m / Math.max(rect.sw, rect.sh));
    return { w: Math.max(1, Math.round(rect.sw * s)), h: Math.max(1, Math.round(rect.sh * s)) };
  }
  function ratioOf(key) { return RATIOS[key] || RATIOS['3:2']; }
  function toBlob(canvas, type, q) { return new Promise(function (res) { try { canvas.toBlob(function (b) { res(b || null); }, type, q); } catch (e) { res(null); } }); }
  // -> Promise<File|Blob|null>: the chosen part of the decoded picture as a JPEG at the frame's ratio
  function cut(win, bmp, rect, name) {
    var size = outSize(rect, 1920), c = win.document.createElement('canvas'), ctx;
    c.width = size.w; c.height = size.h; ctx = c.getContext && c.getContext('2d'); if (!ctx) return Promise.resolve(null);
    ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, size.w, size.h);
    ctx.drawImage(bmp, rect.sx, rect.sy, rect.sw, rect.sh, 0, 0, size.w, size.h);
    return toBlob(c, 'image/jpeg', QUALITY).then(function (b) { return b && b.size > 5 * 1024 * 1024 ? toBlob(c, 'image/jpeg', 0.6) : b; }).then(function (b) {
      if (!b) return null;
      var n = String(name || 'photo').replace(/\.[A-Za-z0-9]+$/, '') + '.jpg';
      return typeof win.File === 'function' ? new win.File([b], n, { type: 'image/jpeg' }) : b;
    });
  }
  function el(doc, tag, cls, text) { var e = doc.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; }
  function slider(doc, label, act, min, max, step, value) {
    var l = el(doc, 'label', 'crop-slide', label), i = el(doc, 'input'); i.type = 'range'; i.min = String(min); i.max = String(max); i.step = String(step); i.value = String(value); i.setAttribute('data-act', act); l.appendChild(i);
    return { label: l, input: i };
  }
  // open(doc, win, host, file, { ratio: '3:2', title, useLabel }) -> Promise<{ file } | null>  (null: cancelled, or the picture could not be read: { error: 'dimension' })
  function open(doc, win, host, file, opts) {
    opts = opts || {}; var key = RATIOS[opts.ratio] ? opts.ratio : '3:2', rr = ratioOf(key);
    if (typeof win.createImageBitmap !== 'function' || !win.document) return Promise.resolve({ file: file });   // no decoder here: send it as it is, the server has the last word
    return Promise.resolve().then(function () { return win.createImageBitmap(file, { imageOrientation: 'from-image' }); }).then(function (bmp) {
      return new Promise(function (resolve) {
        var box = el(doc, 'div', 'crop'); box.setAttribute('data-act', 'crop'); box.setAttribute('role', 'group'); box.setAttribute('aria-label', 'Crop: ' + (opts.title || 'picture'));
        box.appendChild(el(doc, 'h3', null, opts.title || 'Choose the part that shows'));
        box.appendChild(el(doc, 'p', 'muted', 'Frame ' + key + '. Drag the picture, or use the sliders. This is exactly what visitors will see.'));
        var cv = el(doc, 'canvas', 'crop-frame'); cv.setAttribute('data-act', 'crop-canvas'); cv.setAttribute('data-ratio', key); cv.setAttribute('aria-label', 'Preview at ' + key);
        var fw = key === '16:9' ? 640 : key === '3:2' ? 600 : 480; cv.width = fw; cv.height = Math.round(fw * rr[1] / rr[0]); box.appendChild(cv);
        var sx = slider(doc, 'Left to right', 'crop-x', 0, 100, 1, 50), sy = slider(doc, 'Up and down', 'crop-y', 0, 100, 1, 50), sz = slider(doc, 'Zoom', 'crop-zoom', 100, 300, 5, 100);
        box.appendChild(sx.label); box.appendChild(sy.label); box.appendChild(sz.label);
        var row = el(doc, 'div', 'dash-row'), use = el(doc, 'button', 'btn', opts.useLabel || 'Use this picture'), no = el(doc, 'button', 'btn ghost', 'Cancel');
        use.type = 'button'; use.setAttribute('data-act', 'crop-use'); no.type = 'button'; no.setAttribute('data-act', 'crop-cancel'); row.appendChild(use); row.appendChild(no); box.appendChild(row);
        host.appendChild(box);
        var st = { fx: 0.5, fy: 0.5, z: 1 };
        function rect() { return cropRect(bmp.width, bmp.height, rr[0], rr[1], st.fx, st.fy, st.z); }
        function draw() {
          var r = rect(), ctx = cv.getContext && cv.getContext('2d'); if (!r || !ctx) return;
          ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, cv.width, cv.height); ctx.drawImage(bmp, r.sx, r.sy, r.sw, r.sh, 0, 0, cv.width, cv.height);
        }
        function sync() { sx.input.value = String(Math.round(st.fx * 100)); sy.input.value = String(Math.round(st.fy * 100)); sz.input.value = String(Math.round(st.z * 100)); draw(); }
        sx.input.addEventListener('input', function () { st.fx = clamp(sx.input.value, 0, 100) / 100; draw(); });
        sy.input.addEventListener('input', function () { st.fy = clamp(sy.input.value, 0, 100) / 100; draw(); });
        sz.input.addEventListener('input', function () { st.z = clamp(sz.input.value, 100, 300) / 100; draw(); });
        // drag the picture inside the frame: moving right shows more of the left side (the picture follows the finger)
        var drag = null;
        cv.addEventListener('pointerdown', function (e) { drag = { x: e.clientX, y: e.clientY, fx: st.fx, fy: st.fy }; if (cv.setPointerCapture && e.pointerId != null) { try { cv.setPointerCapture(e.pointerId); } catch (x) { /* not capturable */ } } });
        cv.addEventListener('pointermove', function (e) {
          if (!drag) return; var r = rect(), b = cv.getBoundingClientRect ? cv.getBoundingClientRect() : { width: cv.width, height: cv.height };
          var slackX = bmp.width - r.sw, slackY = bmp.height - r.sh, kx = b.width ? r.sw / b.width : 0, ky = b.height ? r.sh / b.height : 0;   // picture pixels per screen pixel
          if (slackX > 0) st.fx = clamp(drag.fx - ((e.clientX - drag.x) * kx) / slackX, 0, 1);
          if (slackY > 0) st.fy = clamp(drag.fy - ((e.clientY - drag.y) * ky) / slackY, 0, 1);
          sync();
        });
        function end() { drag = null; }
        cv.addEventListener('pointerup', end); cv.addEventListener('pointercancel', end);
        function done(v) { if (box.parentNode) box.parentNode.removeChild(box); if (bmp.close) bmp.close(); resolve(v); }
        no.addEventListener('click', function () { done(null); });
        use.addEventListener('click', function () {
          use.disabled = true;
          cut(win, bmp, rect(), file && file.name).then(function (f) { if (!f) { use.disabled = false; done({ error: 'dimension' }); return; } done({ file: f }); }, function () { done({ error: 'dimension' }); });
        });
        sync();
      });
    }, function () { return { file: file }; });
  }
  var api = { RATIOS: RATIOS, cropRect: cropRect, outSize: outSize, ratioOf: ratioOf, cut: cut, open: open };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.FMW_BIZ_CROP = api;
})(typeof window !== 'undefined' ? window : globalThis);
