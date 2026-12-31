/* KEEPITIL 2.0 T7: post-event recap on the event page. OFF until window.KIL_FLAGS.eventRecap===true. Organizer adds photos + a playlist link. A waiting photo is in the PRIVATE
   event-media bucket; an admin approves it (on the event page or /recap-review), which copies it to the public bucket so the event Gallery shows it. Visitors get the playlist and a follow button for the organizer. */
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

  var PRIVATE = 'event-media', PUBLIC = 'chat-images';
  /* the server side of a photo: shared by the event page and the review list */
  function tools(sb, opts) {
    function call(name, args) { return Promise.resolve(sb.rpc(name, args)).then(function (r) { return r && !r.error ? r.data : null; }, function () { return null; }); }
    function uid() { return Promise.resolve(sb.auth.getSession()).then(function (r) { var u = r && r.data && r.data.session && r.data.session.user; return u ? u.id : ''; }); }
    function name() { return Date.now() + '-' + Math.random().toString(36).slice(2, 8) + '.jpg'; }
    function failed() { return { error: 'failed' }; }
    function drop(path) { return path ? Promise.resolve(sb.storage.from(PRIVATE).remove([path])).then(function () {}, function () {}) : Promise.resolve(); }
    return {
      call: call,
      upload: function (slug, file) {
        return uid().then(function (u) {
          if (!u) return { error: 'signed_out' };
          return Promise.resolve((opts.shrink || shrink)(file)).then(function (blob) {
            var path = 'recap/' + u + '/' + slug + '/' + name();
            return Promise.resolve(sb.storage.from(PRIVATE).upload(path, blob, { contentType: 'image/jpeg' })).then(function (res) {
              return res.error ? { error: 'upload' } : call('kil_recap_add', { p_slug: slug, p_path: path });
            });
          });
        }).then(function (r) { return r || failed(); }, failed);
      },
      approve: function (p) {
        return uid().then(function (u) {
          return Promise.resolve(sb.storage.from(PRIVATE).download(p.url)).then(function (d) {
            if (!u || d.error) return null;
            var path = u + '/event-recaps/' + name(), bucket = sb.storage.from(PUBLIC);
            return Promise.resolve(bucket.upload(path, d.data, { contentType: 'image/jpeg' })).then(function (res) {
              if (res.error) return null;
              return call('kil_recap_approve', { p_id: p.id, p_url: bucket.getPublicUrl(path).data.publicUrl }).then(function (r) { return r && r.ok ? drop(r.path).then(function () { return r; }) : r; });
            });
          });
        }).then(function (r) { return r || failed(); }, failed);
      },
      remove: function (p) { return call('kil_recap_remove', { p_id: p.id }).then(function (r) { return r && r.ok ? drop(r.path).then(function () { return r; }) : r || failed(); }); },
      /* a waiting photo has no public address: ask for a short-lived signed one */
      show: function (img, url) {
        if (/^https:\/\//.test(url)) { img.src = url; return; }
        Promise.resolve(sb.storage.from(PRIVATE).createSignedUrl(url, 600)).then(function (r) { if (r && r.data && r.data.signedUrl) img.src = r.data.signedUrl; }, function () {});
      }
    };
  }
  function photo(doc, t, p, review, msg, reload, label) {
    var li = el(doc, 'li', 'rc-photo');
    var img = el(doc, 'img'); img.alt = 'Recap photo'; img.loading = 'lazy'; img.style.cssText = 'width:96px;height:96px;object-fit:cover;border-radius:10px';
    t.show(img, p.url); li.appendChild(img); li.appendChild(label || el(doc, 'span', '', p.status === 'published' ? 'In the gallery' : 'Waiting for review'));
    function act(text, fn) {
      var b = el(doc, 'button', 'rc-btn', text); b.type = 'button'; b.style.cssText = 'min-height:44px';
      b.addEventListener('click', function () { b.disabled = true; fn(p).then(function (r) { if (r && r.ok) return reload(); b.disabled = false; msg.textContent = 'That did not go through.'; }); });
      li.appendChild(b);
    }
    if (review && p.status !== 'published') act('Approve', t.approve);
    act('Remove', t.remove);
    return li;
  }
  function list(doc) { var u = el(doc, 'ul', 'rc-photos'); u.style.cssText = 'list-style:none;padding:0;display:flex;flex-wrap:wrap;gap:12px'; return u; }

  /* /recap-review: every waiting photo, so approving does not depend on visiting each event page. The server answers admins only. */
  function queue(host, sb, opts) {
    opts = opts || {};
    if (!on() || !host || !sb || typeof sb.rpc !== 'function') return Promise.resolve();
    var doc = host.ownerDocument, t = tools(sb, opts);
    function load() {
      return t.call('kil_recap_queue', {}).then(function (d) {
        host.textContent = '';
        if (!d || !d.ok) { host.appendChild(el(doc, 'p', 'rc-msg', 'Sign in with a KEEPITIL team account to review recap photos.')); return; }
        if (!d.rows.length) { host.appendChild(el(doc, 'p', 'rc-msg', 'Nothing is waiting.')); return; }
        var msg = el(doc, 'p', 'rc-msg', ''); msg.setAttribute('role', 'status');
        var ul = list(doc);
        d.rows.forEach(function (p) {
          var a = el(doc, 'a', 'rc-event', p.title || p.slug); a.href = '/event?e=' + encodeURIComponent(p.slug);
          ul.appendChild(photo(doc, t, p, true, msg, load, a));
        });
        host.appendChild(ul); host.appendChild(msg);
      });
    }
    return load();
  }

  function mount(host, sb, slug, opts) {
    opts = opts || {};
    if (!on() || !host || !slug || !sb || typeof sb.rpc !== 'function') return Promise.resolve();
    var doc = host.ownerDocument, t = tools(sb, opts), call = t.call;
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
          files.reduce(function (chain, one) { return chain.then(function () { return t.upload(slug, one).then(function (r) { if (r.error) bad = r.error; }); }); }, Promise.resolve()).then(function () {
            note = bad === 'too_many' ? 'This recap already has 10 photos.' : bad ? 'Some photos did not upload.' : 'Uploaded. Waiting for review.';
            return load();
          });
        });
      }
      var ul = list(doc);
      (d.photos || []).forEach(function (p) { ul.appendChild(photo(doc, t, p, d.can_review, msg, load)); });
      host.appendChild(ul); host.appendChild(msg);
    }
    function load() { return call('kil_recap_get', { p_slug: slug }).then(draw); }
    return load();
  }

  var api = { mount: mount, queue: queue, slugOf: slugOf };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else {
    root.KilRecap = api;
    var start = function () {
      if (!on() || !root.supabase) return;
      var ev = root.document.getElementById('ev-recap'), q = root.document.getElementById('recap-queue');
      if (ev) mount(ev, root.supabase.createClient(SB_URL, SB_KEY), slugOf(root.location));
      if (q) queue(q, root.supabase.createClient(SB_URL, SB_KEY));
    };
    if (root.document.readyState === 'loading') root.document.addEventListener('DOMContentLoaded', start); else start();
  }
})(typeof window !== 'undefined' ? window : globalThis);
