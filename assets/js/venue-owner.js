/* KEEPITIL venue owner panel (paid listing): edit details, request routing, photos (1500px floor, owner-uploaded only), request inbox.
 * Mounted by venue-main.js ONLY when LISTING_CONTROLS is true (flag ships false). It shows nothing unless listing_can_edit says the signed-in user owns
 * a PAID listing; a lapsed subscription removes the panel and the public page stays as it was. All writes go through RPCs that re-check on the server. */
(function (root) {
  'use strict';
  var MIN_SIDE = 1500, MAX_BYTES = 12 * 1024 * 1024, TYPES = ['image/jpeg', 'image/png', 'image/webp'];
  var RPC = {
    venue: { set: 'set_my_venue', setPriv: 'set_my_venue_private', getPriv: 'my_venue_private', reqs: 'my_listing_requests', photo: 'add_listing_photo', folder: 'venue' },
    brand: { set: 'set_my_brand', setPriv: 'set_my_brand_private', getPriv: 'my_brand_private', reqs: 'my_brand_requests', photo: 'add_brand_photo', folder: 'brand' }
  };

  /* ---------- pure rules (unit-tested) ---------- */
  function photoOk(w, h, bytes, type) {
    if (!(w > 0 && h > 0)) return 'We could not read that image.';
    if (Math.max(w, h) < MIN_SIDE) return 'Photos must be at least ' + MIN_SIDE + ' px on the longest side (this one is ' + Math.max(w, h) + ' px).';
    if (bytes > MAX_BYTES) return 'That photo is over 12 MB.';
    if (TYPES.indexOf(type) < 0) return 'Use a JPG, PNG or WebP photo.';
    return '';
  }
  /* The storage service reports a row-level-security denial as HTTP 400 with {"statusCode":"403","message":"new row violates row-level security policy"}, NOT as HTTP 403
     (seen on the real local Supabase stack, 12-13). Read the body too, so a lapsed or non-owner upload says "not allowed" instead of a generic failure. */
  function uploadFailure(status, body) {
    var j = null; try { j = typeof body === 'string' ? JSON.parse(body) : body; } catch (e) { j = null; }
    var code = String((j && (j.statusCode || j.status_code)) || status);
    var msg = String((j && j.message) || '');
    if (status === 401 || status === 403 || code === '403' || code === '401' || /row-level security/i.test(msg)) return 'You are not allowed to upload photos to this listing (it needs an active paid listing that you own).';
    if (status === 413 || code === '413') return 'That photo is too large.';
    if (code === '415' || /mime type/i.test(msg)) return 'Use a JPG, PNG or WebP photo.';
    return 'The upload failed. Try again.';
  }
  function safeName(n) { var m = /\.([a-z0-9]{3,4})$/i.exec(n || ''); return Date.now().toString(36) + Math.random().toString(36).slice(2, 8) + '.' + (m ? m[1].toLowerCase().replace('jpeg', 'jpg') : 'jpg'); }
  function publicUrl(supaUrl, slug, name, folder) { return supaUrl + '/storage/v1/object/public/listing-photos/' + (folder || 'venue') + '/' + slug + '/' + name; }
  /* the fields the owner form can send: trimmed strings, whole numbers, and only keys the server accepts */
  function patchFrom(f) {
    var p = {};
    ['tagline', 'about', 'address', 'city', 'phone', 'booking_note', 'rental_terms', 'capacity_summary'].forEach(function (k) { if (typeof f[k] === 'string') p[k] = f[k].trim(); });
    ['capacity_min', 'capacity_max'].forEach(function (k) { if (f[k] !== '' && f[k] != null) { var n = parseInt(f[k], 10); if (n >= 0 && n < 100000) p[k] = n; } });
    if (typeof f.categories === 'string') p.categories = f.categories.split(',').map(function (x) { return x.trim(); }).filter(Boolean).slice(0, 12);
    if (f.rate_mode === 'rates' || f.rate_mode === 'quote') p.rate_mode = f.rate_mode;
    return p;
  }
  function routingFrom(f) { return { email: String(f.request_email || '').trim().toLowerCase(), phone: String(f.request_phone || '').trim() }; }
  function routingOk(r) { return (!r.email || /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(r.email)) ? '' : 'That email address does not look right.'; }
  function whatHappens(r) { return r.email ? 'Quote requests are emailed to ' + r.email + '.' : r.phone ? 'No request email: visitors see ' + r.phone + ' to call. No form.' : 'Nothing set: the request form is hidden. Add an email or phone.'; }

  /* ---------- DOM ---------- */
  function el(doc, tag, props, kids) { var n = doc.createElement(tag); props = props || {}; Object.keys(props).forEach(function (k) { if (k === 'text') n.textContent = props[k]; else n.setAttribute(k, props[k]); }); (kids || []).forEach(function (c) { n.appendChild(c); }); return n; }
  function dims(file, doc) {
    return new Promise(function (res) {
      var u = (root.URL || URL).createObjectURL(file), i = new (doc.defaultView.Image)();
      i.onload = function () { res([i.naturalWidth, i.naturalHeight]); (root.URL || URL).revokeObjectURL(u); };
      i.onerror = function () { res([0, 0]); }; i.src = u;
    });
  }

  function mount(v, ctx) {
    var doc = ctx.doc || document, SB = ctx.SB, kind = ctx.kind === 'brand' ? 'brand' : 'venue';
    if (!SB || !v || !v.slug) return Promise.resolve(false);
    var call = function (n, a) { return Promise.resolve(SB.rpc(n, a)).then(function (r) { if (r && r.error) throw r.error; return r && r.data; }); };
    return SB.auth.getSession().then(function (s) {
      if (!(s && s.data && s.data.session)) return false;
      return call('listing_can_edit', { p_kind: kind, p_slug: v.slug }).then(function (can) {
        if (can !== true) return false;
        build(v, ctx, doc, call, s.data.session, kind); return true;
      });
    }).catch(function () { return false; });
  }

  function build(v, ctx, doc, call, session, kind) {
    var R = RPC[kind], host = doc.getElementById('vBody') || doc.body, old = doc.getElementById('ownerPanel'); if (old && old.parentNode) old.parentNode.removeChild(old);
    var box = el(doc, 'section', { id: 'ownerPanel', class: 'sec' });
    box.appendChild(el(doc, 'h2', { text: 'Manage this listing' }));
    var msg = el(doc, 'div', { class: 'msg' }); 
    function say(t, bad) { msg.className = 'msg ' + (bad ? 'err' : 'ok'); msg.textContent = t; }
    var form = el(doc, 'div', { class: 'card' }); box.appendChild(form);
    var inputs = {};
    function field(key, label, val, tag) {
      var id = 'op_' + key, l = el(doc, 'label', { for: id, text: label }), i = el(doc, tag || 'input', { id: id });
      if (tag === 'textarea') { i.rows = 4; i.value = val || ''; } else i.value = val == null ? '' : val;
      inputs[key] = i; form.appendChild(l); form.appendChild(i);
    }
    field('tagline', 'Tagline', v.tagline); field('about', 'About', v.about, 'textarea');
    if (kind === 'venue') {
      field('address', 'Address', v.address); field('city', 'City', v.city);
      field('phone', 'Public phone', v.phone); field('capacity_min', 'Capacity from', v.capacity_min); field('capacity_max', 'Capacity up to', v.capacity_max);
      field('booking_note', 'Note shown with the request form', v.booking_note, 'textarea');
      var rm = el(doc, 'select', { id: 'op_rate_mode' }); rm.appendChild(el(doc, 'option', { value: 'quote', text: 'Request a quote (no prices shown)' })); rm.appendChild(el(doc, 'option', { value: 'rates', text: 'Show my rates' }));
      rm.value = v.rate_mode === 'rates' ? 'rates' : 'quote'; inputs.rate_mode = rm; form.appendChild(el(doc, 'label', { for: 'op_rate_mode', text: 'Pricing' })); form.appendChild(rm);
    } else {
      field('city', 'City', v.city); field('phone', 'Public phone', v.phone); field('categories', 'Categories (comma separated)', (v.categories || []).join(', '));
    }
    var save = el(doc, 'button', { type: 'button', class: 'btn prim', text: 'Save details' });
    save.addEventListener('click', function () {
      var f = {}; Object.keys(inputs).forEach(function (k) { f[k] = inputs[k].value; });
      call(R.set, { p_slug: v.slug, p_patch: patchFrom(f) }).then(function () { say('Saved ✓ Refresh to see the public page.'); }).catch(function (e) { say('Could not save: ' + (e.message || e), true); });
    }); form.appendChild(save);

    var rt = el(doc, 'div', { class: 'card' }); rt.appendChild(el(doc, 'h3', { text: 'Where requests go' })); box.appendChild(rt);
    var em = el(doc, 'input', { type: 'email', id: 'op_request_email', placeholder: 'bookings@yourvenue.com', 'aria-label': 'Request email' }), ph = el(doc, 'input', { type: 'tel', id: 'op_request_phone', placeholder: 'Phone for quote calls', 'aria-label': 'Request phone' });
    var note = el(doc, 'p', { class: 'mini' }); rt.appendChild(em); rt.appendChild(ph); rt.appendChild(note);
    function sync() { note.textContent = whatHappens(routingFrom({ request_email: em.value, request_phone: ph.value || v.phone })); } em.addEventListener('input', sync); ph.addEventListener('input', sync);
    call(R.getPriv, { p_slug: v.slug }).then(function (rows) { var r = Array.isArray(rows) ? rows[0] : rows; if (r) { em.value = r.request_email || ''; ph.value = r.request_phone || ''; } sync(); }).catch(sync);
    var rs = el(doc, 'button', { type: 'button', class: 'btn prim', text: 'Save routing' });
    rs.addEventListener('click', function () {
      var r = routingFrom({ request_email: em.value, request_phone: ph.value }), bad = routingOk(r); if (bad) { say(bad, true); return; }
      call(R.setPriv, { p_slug: v.slug, p_request_email: r.email, p_request_phone: r.phone }).then(function () { say('Saved ✓'); }).catch(function (e) { say('Could not save: ' + (e.message || e), true); });
    }); rt.appendChild(rs);

    var ph2 = el(doc, 'div', { class: 'card' }); ph2.appendChild(el(doc, 'h3', { text: 'Photos' })); box.appendChild(ph2);
    ph2.appendChild(el(doc, 'p', { class: 'mini', text: 'Your own photos only, at least ' + MIN_SIDE + ' px on the longest side.' }));
    var file = el(doc, 'input', { type: 'file', accept: TYPES.join(','), id: 'op_photo', 'aria-label': 'Add a photo' }); ph2.appendChild(file);
    file.addEventListener('change', function () {
      var f = file.files && file.files[0]; if (!f) return;
      dims(f, doc).then(function (d) {
        var bad = photoOk(d[0], d[1], f.size, f.type); if (bad) { say(bad, true); return; }
        var name = safeName(f.name); say('Uploading…');
        return fetch(ctx.supaUrl + '/storage/v1/object/listing-photos/' + R.folder + '/' + v.slug + '/' + name, { method: 'POST', headers: { authorization: 'Bearer ' + session.access_token, 'content-type': f.type, 'x-upsert': 'false' }, body: f })
          .then(function (r) { if (r.ok) return r; return r.text().then(function (t) { throw new Error(uploadFailure(r.status, t)); }, function () { throw new Error(uploadFailure(r.status, '')); }); })
          .then(function () { return call(R.photo, { p_slug: v.slug, p_url: publicUrl(ctx.supaUrl, v.slug, name, R.folder), p_w: d[0], p_h: d[1] }); })
          .then(function () { say('Photo added ✓ Refresh to see it.'); });
      }).catch(function (e) { say('Could not add the photo: ' + (e.message || e), true); });
    });

    var inbox = el(doc, 'div', { class: 'card' }); inbox.appendChild(el(doc, 'h3', { text: 'Requests' })); box.appendChild(inbox);
    call(R.reqs, { p_slug: v.slug }).then(function (rows) {
      if (!rows || !rows.length) { inbox.appendChild(el(doc, 'p', { class: 'mini', text: 'No requests yet.' })); return; }
      rows.slice(0, 50).forEach(function (r) {
        var line = [r.contact_name, r.contact_email, r.contact_phone, r.event_type, r.preferred_date, r.guest_count ? r.guest_count + ' guests' : '', r.notes, r.message].filter(Boolean).join(' · ');
        inbox.appendChild(el(doc, 'p', { text: line }));
      });
    }).catch(function () { inbox.appendChild(el(doc, 'p', { class: 'mini', text: 'Could not load requests.' })); });
    box.appendChild(msg); host.appendChild(box);
  }

  var api = { photoOk: photoOk, uploadFailure: uploadFailure, safeName: safeName, publicUrl: publicUrl, patchFrom: patchFrom, routingFrom: routingFrom, routingOk: routingOk, whatHappens: whatHappens, mount: mount, MIN_SIDE: MIN_SIDE };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  root.KilVenueOwner = api;
})(typeof window !== 'undefined' ? window : globalThis);
