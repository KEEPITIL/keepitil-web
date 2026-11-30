// Dashboard "About / Learn" tab (site.json "posts", default false): marketing and educational posts for a NON-RETAIL listing (cultivator, manufacturer, distributor, lab, brand): a title, text and up to 4 pictures.
// Built against the W26 draft RPCs (docs/proposed/migrations/W26_listing_posts.DRAFT.sql: fmw.post_list / post_save / post_delete). Until that migration is applied the probe fails and the tab is not drawn at all.
// Pictures REUSE the media pipeline: each goes through fmw-upload-media as category "flyer" (re-encoded, 5 MB), and the post only links it. The SERVER enforces the content rules (no prices or currency, no sales claims);
// the line under the text box only tells the owner what they are. Owner / manager write; an editor reads. textContent only, no storage.
(function (root) {
  var MAX_PICS = 4, MAX_RAW = 15 * 1024 * 1024;
  var COPY = {
    tab: 'About / Learn', title: 'About / Learn', note: 'Share how you grow, make or test, and teach customers about the plant. Posts show on your public page once published.',
    rule: 'Education and about-us only: no prices, no discounts or sales claims, no "buy now" language. Posts that break this are refused.',
    newPost: 'New post', fTitle: 'Title', fBody: 'Text', fPics: 'Pictures (up to 4)', picHint: 'JPEG, PNG or WebP. Large photos are shrunk to fit for you.', fPub: 'Published (visible on your public page)',
    save: 'Save post', saved: 'Saved.', saveFail: 'Could not save. Check the title and text and try again.', del: 'Delete', deleted: 'Post deleted. Its pictures stay in your library.', edit: 'Edit', cancel: 'Cancel', removePic: 'Remove picture',
    draft: 'Draft', live: 'Published', none: 'No posts yet.', loading: 'Loading…', unavailable: 'Could not load posts. Try again in a moment.', readOnly: 'Only an owner or manager can write posts.',
    picFail: 'A picture could not be uploaded. You can save without it.', badPic: 'Pictures must be JPEG, PNG or WebP.', tooMany: 'A post can have up to 4 pictures.', confirmDel: 'Delete this post?'
  };
  function el(doc, tag, cls, text) { var e = doc.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; }
  var ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i, PATH = /^[0-9a-f-]{36}\/flyer\/[0-9a-f-]{36}\.(jpg|webp|png)$/;
  function isNonRetail(biz) { return !!(biz && biz.caps && biz.caps.consumer_menu !== true && (biz.caps.wholesale === true || biz.caps.brand === true || biz.caps.lab === true)); }
  function cleanPosts(a) {
    return (Array.isArray(a) ? a : []).filter(function (p) { return p && typeof p.id === 'string' && ID.test(p.id) && typeof p.title === 'string' && typeof p.body === 'string'; }).slice(0, 20).map(function (p) {
      return { id: p.id, title: p.title.slice(0, 120), body: p.body.slice(0, 2000), published: p.published === true,
        images: (Array.isArray(p.images) ? p.images : []).filter(function (i) { return i && typeof i.id === 'string' && ID.test(i.id) && typeof i.path === 'string' && PATH.test(i.path); }).slice(0, MAX_PICS).map(function (i) { return { id: i.id, path: i.path }; }) };
    });
  }
  function okType(f) { return !!f && /^image\/(jpeg|png|webp)$/.test(f.type || '') && (!f.size || f.size <= MAX_RAW); }
  function mount(doc, panel, ctx) {
    var role = ctx.biz && ctx.biz.role, canEdit = role === 'owner' || role === 'manager';
    panel.appendChild(el(doc, 'h2', null, COPY.title)); panel.appendChild(el(doc, 'p', 'muted', COPY.note));
    var say = el(doc, 'p', 'muted'); say.setAttribute('role', 'status'); say.setAttribute('aria-live', 'polite');
    var listBox = el(doc, 'div'), formBox = el(doc, 'div'); panel.appendChild(formBox); panel.appendChild(listBox); panel.appendChild(say);
    function why(r) { return (ctx.why ? ctx.why(r, COPY.saveFail) : COPY.saveFail); }
    // ---- the picture upload: the same function as every other photo (category "flyer"); resolves { path, id } or { error }
    function upload(file) {
      var cfg = ctx.win.FMW_CONFIG && ctx.win.FMW_CONFIG.authProject, f = ctx.win.fetch, U = ctx.win.FMW_UPLOAD_IMAGE; if (!cfg || !cfg.url || !ctx.token || typeof f !== 'function') return Promise.resolve({ error: 'other' });
      return (U ? U.prepare(ctx.win, file, 'flyer') : Promise.resolve({ file: file })).then(function (p) {
        if (p.error) return { error: p.error };
        var fd = new ctx.win.FormData(); fd.append('file', p.file); fd.append('category', 'flyer');
        return Promise.resolve().then(function () { return f.call(ctx.win, cfg.url + '/functions/v1/fmw-upload-media', { method: 'POST', headers: { apikey: cfg.anonKey, Authorization: 'Bearer ' + ctx.token }, body: fd }); })
          .then(function (r) {
            if (!(r && r.ok && r.json)) return { error: 'other' };
            return r.json().then(function (j) {
              var m = j && (j.media || j), pa = m && m.path, id = m && m.id;
              if (typeof pa !== 'string' || !PATH.test(pa)) return { error: 'other' };
              if (typeof id === 'string' && ID.test(id)) return { path: pa, id: id };
              return Promise.resolve(ctx.rpc('media_list', {})).then(function (x) { var rows = x && x.ok && Array.isArray(x.data) ? x.data : [], hit = rows.filter(function (y) { return y && (y.path === pa || y.storage_path === pa) && typeof y.id === 'string' && ID.test(y.id); })[0]; return hit ? { path: pa, id: hit.id } : { error: 'other' }; });
            }, function () { return { error: 'other' }; });
          }, function () { return { error: 'network' }; });
      });
    }
    // a picture uploaded for a save that then fails is an ORPHAN (it would count toward the 30-flyer cap): delete exactly those uploads, never a picture that was already linked or is on an event
    function dropOrphans(list) {
      var cfg = ctx.win.FMW_CONFIG && ctx.win.FMW_CONFIG.authProject, f = ctx.win.fetch; if (!list.length || !cfg || typeof f !== 'function') return Promise.resolve();
      return Promise.all(list.map(function (id) { return Promise.resolve(f.call(ctx.win, cfg.url + '/functions/v1/fmw-upload-media', { method: 'POST', headers: { 'Content-Type': 'application/json', apikey: cfg.anonKey, Authorization: 'Bearer ' + ctx.token }, body: JSON.stringify({ action: 'delete', id: id }) })).then(function () {}, function () {}); }));
    }
    function form(post) {
      formBox.textContent = ''; var f = el(doc, 'form', 'card'); f.appendChild(el(doc, 'h3', null, post ? COPY.edit : COPY.newPost));
      function field(label, node, hint) { var l = el(doc, 'label', 'field'); l.appendChild(el(doc, 'span', null, label)); l.appendChild(node); if (hint) l.appendChild(el(doc, 'span', 'muted', hint)); f.appendChild(l); }
      var ti = el(doc, 'input'); ti.type = 'text'; ti.name = 'title'; ti.setAttribute('maxlength', '120'); ti.value = post ? post.title : '';
      var bo = el(doc, 'textarea'); bo.name = 'body'; bo.setAttribute('maxlength', '2000'); bo.setAttribute('rows', '8'); bo.value = post ? post.body : '';
      field(COPY.fTitle, ti); field(COPY.fBody, bo, COPY.rule);
      var keep = post ? post.images.slice() : [], keepBox = el(doc, 'div');
      function drawKeep() { keepBox.textContent = ''; keep.forEach(function (im, i) { var r = el(doc, 'p', 'muted', 'Picture ' + (i + 1) + ' '); r.appendChild((function () { var b = el(doc, 'button', 'btn ghost', COPY.removePic); b.type = 'button'; b.setAttribute('data-act', 'post-pic-remove'); b.addEventListener('click', function () { keep.splice(i, 1); drawKeep(); }); return b; })()); keepBox.appendChild(r); }); }
      drawKeep(); f.appendChild(keepBox);
      var fi = el(doc, 'input'); fi.type = 'file'; fi.name = 'pics'; fi.setAttribute('accept', 'image/jpeg,image/png,image/webp'); fi.setAttribute('multiple', 'multiple'); field(COPY.fPics, fi, COPY.picHint);
      var pl = el(doc, 'input'); pl.type = 'checkbox'; pl.name = 'published'; pl.checked = post ? post.published : false; var pw = el(doc, 'label', 'check'); pw.appendChild(pl); pw.appendChild(el(doc, 'span', null, ' ' + COPY.fPub)); f.appendChild(pw);
      var err = el(doc, 'p', 'muted'); err.setAttribute('role', 'alert'); f.appendChild(err);
      var save = el(doc, 'button', 'btn', COPY.save); save.type = 'submit'; save.setAttribute('data-act', 'post-save'); f.appendChild(save);
      var cancel = el(doc, 'button', 'btn ghost', COPY.cancel); cancel.type = 'button'; cancel.addEventListener('click', function () { formBox.textContent = ''; showNew(); }); f.appendChild(cancel);
      f.addEventListener('submit', function (e) {
        if (e && e.preventDefault) e.preventDefault(); err.textContent = '';
        var files = fi.files ? Array.prototype.slice.call(fi.files) : [];
        if (files.some(function (x) { return !okType(x); })) { err.textContent = COPY.badPic; return; }
        if (keep.length + files.length > MAX_PICS) { err.textContent = COPY.tooMany; return; }
        save.setAttribute('disabled', 'disabled');
        var ids = keep.map(function (x) { return x.id; }), fresh = [];
        files.reduce(function (p, file) { return p.then(function (okSoFar) { if (!okSoFar) return false; return upload(file).then(function (u) { if (u.error) { err.textContent = COPY.picFail; return false; } ids.push(u.id); fresh.push(u.id); return true; }); }); }, Promise.resolve(true)).then(function (ok) {
          if (!ok) { return dropOrphans(fresh).then(function () { save.removeAttribute('disabled'); }); }
          var body = { title: ti.value, body: bo.value, published: pl.checked === true, media_ids: ids }; if (post) body.id = post.id;
          return Promise.resolve(ctx.rpc('post_save', { p: body })).then(function (r) {
            if (r && r.ok) { save.removeAttribute('disabled'); say.textContent = COPY.saved; formBox.textContent = ''; showNew(); load(); return; }
            err.textContent = why(r); return dropOrphans(fresh).then(function () { save.removeAttribute('disabled'); });
          });
        });
      });
      formBox.appendChild(f);
    }
    function showNew() { if (!canEdit) return; formBox.textContent = ''; var b = el(doc, 'button', 'btn', COPY.newPost); b.type = 'button'; b.setAttribute('data-act', 'post-new'); b.addEventListener('click', function () { form(null); }); formBox.appendChild(b); }
    function load() {
      listBox.textContent = ''; listBox.appendChild(el(doc, 'p', 'muted', COPY.loading));
      Promise.resolve(ctx.rpc('post_list', {})).then(function (r) {
        listBox.textContent = ''; if (!(r && r.ok)) { listBox.appendChild(el(doc, 'p', 'muted', COPY.unavailable)); return; }
        var posts = cleanPosts(r.data); if (!posts.length) { listBox.appendChild(el(doc, 'p', 'muted', COPY.none)); return; }
        posts.forEach(function (p) {
          var c = el(doc, 'div', 'biz-menu-row'), t = el(doc, 'div', 'biz-menu-txt'); t.appendChild(el(doc, 'p', null, p.title)); t.appendChild(el(doc, 'p', 'muted', (p.published ? COPY.live : COPY.draft) + (p.images.length ? ' · ' + p.images.length + (p.images.length === 1 ? ' picture' : ' pictures') : ''))); c.appendChild(t);
          if (canEdit) {
            var e = el(doc, 'button', 'btn ghost', COPY.edit); e.type = 'button'; e.setAttribute('data-act', 'post-edit'); e.addEventListener('click', function () { form(p); });
            var d = el(doc, 'button', 'btn ghost', COPY.del); d.type = 'button'; d.setAttribute('data-act', 'post-delete'); d.setAttribute('aria-label', COPY.del + ': ' + p.title);
            d.addEventListener('click', function () {
              if (ctx.win.confirm && ctx.win.confirm(COPY.confirmDel) === false) return;
              Promise.resolve(ctx.rpc('post_delete', { p_id: p.id })).then(function (r2) {
                if (!(r2 && r2.ok)) { say.textContent = why(r2); return; }
                say.textContent = COPY.deleted; load();   // only the post and its links go: the pictures stay in the owner's library (they may be on an event); the owner deletes media there as usual
              });
            });
            c.appendChild(e); c.appendChild(d);
          }
          listBox.appendChild(c);
        });
      });
    }
    if (!canEdit) panel.appendChild(el(doc, 'p', 'muted', COPY.readOnly)); showNew(); load();
  }
  function probe(rpc, win) {
    var cfg = (win && win.FMW_CONFIG) || root.FMW_CONFIG; if (!(cfg && cfg.posts === true)) return Promise.resolve(false);
    return Promise.resolve(rpc('post_list', {})).then(function (r) { return !!(r && r.ok && Array.isArray(r.data)); });
  }
  var list = root.FMW_DASHBOARD_TABS = root.FMW_DASHBOARD_TABS || [];
  list.push({ key: 'posts', label: COPY.tab, roles: ['owner', 'manager', 'editor'], when: isNonRetail, probe: probe, mount: mount });
  var api = { probe: probe, mount: mount, cleanPosts: cleanPosts, okType: okType, COPY: COPY };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.FMW_BIZ_POSTS = api;
})(typeof window !== 'undefined' ? window : globalThis);
