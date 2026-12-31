/* KEEPITIL 2.0 T7: post-event recap on the event page. OFF until window.KIL_FLAGS.eventRecap===true. Organizer adds photos + a playlist link; an admin approves photos,
   which then show in the event Gallery. Visitors get the playlist and a follow button for the organizer. */
(function (root) {
  var SB_URL = 'https://ovmqtzjfpzrbzrlkxwgw.supabase.co';
  var SB_KEY = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6Im92bXF0empmcHpyYnpybGt4d2d3Iiwicm9sZSI6ImFub24iLCJpYXQiOjE3ODEyMDM5OTEsImV4cCI6MjA5Njc3OTk5MX0.rqFG5illhiePFOnqkKaA7nVSv_LWtJ95HHW1NVIo6CQ';
  function on() { return !!(root.KIL_FLAGS && root.KIL_FLAGS.eventRecap === true); }
  function slugOf(loc) {
    var m = /[?&](?:e|slug)=([a-z0-9][a-z0-9-]{0,200})(?![a-z0-9-])/i.exec((loc && loc.search) || '') || /^\/event\/([a-z0-9][a-z0-9-]{0,200})\/?$/i.exec((loc && loc.pathname) || '');
    return m ? m[1].toLowerCase() : '';
  }
  function el(doc, tag, cls, text) { var n = doc.createElement(tag); if (cls) n.className = cls; if (text) n.textContent = text; return n; }
  /* redraw through a canvas: at most 1600px, and camera data (place, device) is left behind */
  function shrink(file) {
    return new Promise(function (ok, no) {
      var url = root.URL.createObjectURL(file), img = new root.Image();
      img.onload = function () {
        var s = Math.min(1, 1600 / Math.max(img.width, img.height)), c = root.document.createElement('canvas');
        c.width = Math.round(img.width * s); c.height = Math.round(img.height * s); c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
        root.URL.revokeObjectURL(url); c.toBlob(function (b) { if (b) ok(b); else no(new Error('image')); }, 'image/jpeg', 0.85);
      };
      img.onerror = function () { no(new Error('image')); };
      img.src = url;
    });
  }

  function mount(host, sb, slug, opts) {
    opts = opts || {};
    if (!on() || !host || !slug || !sb || typeof sb.rpc !== 'function') return Promise.resolve();
    var doc = host.ownerDocument;
    function call(name, args) { return Promise.resolve(sb.rpc(name, args)).then(function (r) { return r && !r.error ? r.data : null; }, function () { return null; }); }
    function upload(file) {
      return Promise.resolve(sb.auth.getSession()).then(function (r) {
        var u = r && r.data && r.data.session && r.data.session.user; if (!u) return { error: 'signed_out' };
        return Promise.resolve((opts.shrink || shrink)(file)).then(function (blob) {
          var path = u.id + '/event-recaps/' + Date.now() + '-' + Math.random().toString(36).slice(2, 8) + '.jpg', bucket = sb.storage.from('chat-images');
          return Promise.resolve(bucket.upload(path, blob, { contentType: 'image/jpeg' })).then(function (res) {
            if (res.error) return { error: 'upload' };
            return call('kil_recap_add', { p_slug: slug, p_url: bucket.getPublicUrl(path).data.publicUrl });
          });
        });
      }).then(function (r) { return r || { error: 'failed' }; }, function () { return { error: 'failed' }; });
    }
    function photo(p, d, msg) {
      var li = el(doc, 'li', 'rc-photo');
      var img = el(doc, 'img'); img.src = p.url; img.alt = 'Recap photo'; img.loading = 'lazy'; img.style.cssText = 'width:96px;height:96px;object-fit:cover;border-radius:10px';
      li.appendChild(img); li.appendChild(el(doc, 'span', '', p.status === 'published' ? 'In the gallery' : 'Waiting for review'));
      function act(label, name) {
        var b = el(doc, 'button', 'rc-btn', label); b.type = 'button'; b.style.cssText = 'min-height:44px';
        b.addEventListener('click', function () { b.disabled = true; call(name, { p_id: p.id }).then(function (r) { if (r && r.ok) return load(); b.disabled = false; msg.textContent = 'That did not go through.'; }); });
        li.appendChild(b);
      }
      if (d.can_review && p.status !== 'published') act('Approve', 'kil_recap_approve');
      act('Remove', 'kil_recap_remove');
      return li;
    }
    var note = '';
    function draw(d) {
      host.textContent = ''; host.hidden = true; host.style.display = 'none';
      if (!d || !d.ok) return;
      var manage = d.can_edit || d.can_review, playlist = /^https:\/\//.test(d.playlist_url || '') ? d.playlist_url : '';
      if (!manage && !playlist) return;          /* nothing to recap yet: the page stays as it was */
      host.hidden = false; host.style.display = '';
      host.appendChild(el(doc, 'div', 'esec-h', 'Recap'));
      if (playlist) { var a = el(doc, 'a', 'rc-playlist', 'Play the night’s playlist'); a.href = playlist; a.target = '_blank'; a.rel = 'noopener noreferrer'; host.appendChild(a); }
      if (d.follow) {
        host.appendChild(el(doc, 'p', 'rc-next', 'Follow for the next one.'));
        var f = el(doc, 'div', 'kil-follow'); f.setAttribute('data-kil-follow-artist', d.follow); host.appendChild(f);
        var kf = opts.follow || root.KilFollow; if (kf && kf.init) kf.init(f);
      }
      if (!manage) return;
      var msg = el(doc, 'p', 'rc-msg', note); msg.setAttribute('role', 'status'); note = '';
      if (d.can_edit) {
        var lab = el(doc, 'label', 'rc-field', 'Playlist link'); var inp = el(doc, 'input'); inp.type = 'url'; inp.maxLength = 400; inp.placeholder = 'https://'; inp.value = playlist; inp.style.cssText = 'display:block;width:100%;min-height:44px';
        lab.appendChild(inp); host.appendChild(lab);
        var save = el(doc, 'button', 'rc-btn', 'Save link'); save.type = 'button'; save.style.cssText = 'min-height:44px';
        save.addEventListener('click', function () {
          call('kil_recap_save', { p_slug: slug, p_playlist: inp.value.trim() || null }).then(function (r) {
            if (r && r.ok) { note = 'Saved.'; return load(); }
            msg.textContent = r && r.error === 'bad_link' ? 'Use a link that starts with https://' : 'Could not save the link.';
          });
        });
        host.appendChild(save);
        var pl = el(doc, 'label', 'rc-field', 'Add photos (up to 10). We review them before they show.'); var file = el(doc, 'input'); file.type = 'file'; file.accept = 'image/jpeg,image/png,image/webp'; file.multiple = true; file.style.cssText = 'display:block;min-height:44px';
        pl.appendChild(file); host.appendChild(pl);
        file.addEventListener('change', function () {
          var files = [].slice.call(file.files || [], 0, 10); if (!files.length) return;
          file.disabled = true; msg.textContent = 'Uploading…';
          var bad = '';
          files.reduce(function (chain, one) { return chain.then(function () { return upload(one).then(function (r) { if (r.error) bad = r.error; }); }); }, Promise.resolve()).then(function () {
            note = bad === 'too_many' ? 'This recap already has 10 photos.' : bad ? 'Some photos did not upload.' : 'Uploaded. Waiting for review.';
            return load();
          });
        });
      }
      var list = el(doc, 'ul', 'rc-photos'); list.style.cssText = 'list-style:none;padding:0;display:flex;flex-wrap:wrap;gap:12px';
      (d.photos || []).forEach(function (p) { list.appendChild(photo(p, d, msg)); });
      host.appendChild(list); host.appendChild(msg);
    }
    function load() { return call('kil_recap_get', { p_slug: slug }).then(draw); }
    return load();
  }

  var api = { mount: mount, slugOf: slugOf };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else {
    root.KilRecap = api;
    var start = function () {
      if (!on() || !root.supabase) return;
      mount(root.document.getElementById('ev-recap'), root.supabase.createClient(SB_URL, SB_KEY), slugOf(root.location));
    };
    if (root.document.readyState === 'loading') root.document.addEventListener('DOMContentLoaded', start); else start();
  }
})(typeof window !== 'undefined' ? window : globalThis);
