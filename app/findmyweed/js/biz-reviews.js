// Dashboard "Reviews" tab: the approved reviews of this business (fmw.my_reviews) and one owner reply per review (fmw.reply_to_review). The server decides who may read (owner / manager / editor)
// and who may reply (owner / manager); this file draws the answer. Text and form controls only, textContent only, no markup, no network of its own. Registers in window.FMW_DASHBOARD_TABS.
(function (root) {
  function el(doc, tag, cls, text) { var e = doc.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; }
  var UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
  // the answer is untrusted JSON: keep a fixed shape, strings as strings, ratings 1..5, ids that look like ids
  function clean(data) {
    if (!data || typeof data !== 'object') return null;
    var rows = (Array.isArray(data.reviews) ? data.reviews : []).filter(function (r) { return r && typeof r.id === 'string' && UUID.test(r.id) && Number(r.rating) >= 1 && Number(r.rating) <= 5; }).map(function (r) {
      var rep = r.reply && typeof r.reply === 'object' && typeof r.reply.body === 'string' ? { body: r.reply.body.slice(0, 1000), date: String(r.reply.date || '').slice(0, 10) } : null;
      return { id: r.id, rating: Math.floor(Number(r.rating)), body: String(r.body == null ? '' : r.body).slice(0, 1000), date: String(r.date || '').slice(0, 10), reply: rep };
    });
    var n = Number(data.count), avg = data.average == null ? null : Number(data.average);
    return { count: isFinite(n) && n >= 0 ? Math.floor(n) : rows.length, average: avg != null && isFinite(avg) && avg >= 1 && avg <= 5 ? Math.round(avg * 10) / 10 : null, reviews: rows };
  }
  function stars(n) { return new Array(n + 1).join('★') + new Array(6 - n).join('☆'); }
  // one review card: stars + date, the text, the owner's reply (when there is one), and a reply box for an owner / manager (an existing reply is edited behind "Edit reply")
  function card(doc, copy, r, canReply, onReply) {
    var li = el(doc, 'li', 'rev'); li.setAttribute('data-id', r.id); li.setAttribute('data-replied', r.reply ? 'true' : 'false');
    var head = el(doc, 'p', 'rev-rating'), st = el(doc, 'span', 'rev-stars', stars(r.rating)); st.setAttribute('aria-hidden', 'true'); head.appendChild(st);
    head.appendChild(el(doc, 'span', null, ' ' + copy.rating(r.rating) + (r.date ? ' · ' + r.date : ''))); li.appendChild(head);
    if (!r.reply && canReply) li.appendChild(el(doc, 'span', 'rev-tag', copy.needsTag));
    li.appendChild(el(doc, 'p', 'rev-body', r.body));
    if (r.reply) { var rp = el(doc, 'div', 'rev-reply'); rp.appendChild(el(doc, 'p', 'rev-reply-h', copy.replyHead + (r.reply.date ? ' · ' + r.reply.date : ''))); rp.appendChild(el(doc, 'p', null, r.reply.body)); li.appendChild(rp); }
    if (canReply) {
      var label = el(doc, 'label', null, copy.replyLabel), ta = el(doc, 'textarea'); ta.maxLength = 1000; ta.value = r.reply ? r.reply.body : ''; label.appendChild(ta);
      var btn = el(doc, 'button', 'btn ghost', r.reply ? copy.replyEdit : copy.replySend); btn.type = 'button'; var st2 = el(doc, 'p', 'muted'); st2.setAttribute('role', 'status');
      var form = el(doc, 'div', 'rev-form'); form.appendChild(label); form.appendChild(btn); form.appendChild(st2);
      if (r.reply) {   // an existing reply: the box opens with "Edit reply"; saving sends it
        label.hidden = true; var open = false;
        btn.addEventListener('click', function () {
          if (!open) { open = true; label.hidden = false; return; }
          var v0 = String(ta.value || '').trim(); if (!v0) return; st2.textContent = '';
          onReply(r.id, v0).then(function (ok) { st2.textContent = ok ? copy.replySaved : copy.replyFail; });
        });
      } else btn.addEventListener('click', function () {
        var v = String(ta.value || '').trim(); if (!v) return;
        st2.textContent = '';
        onReply(r.id, v).then(function (ok) { st2.textContent = ok ? copy.replySaved : copy.replyFail; });
      });
      li.appendChild(form);
    }
    return li;
  }
  function draw(doc, box, copy, data, canReply, onReply) {
    box.textContent = '';
    var d = clean(data);
    if (!d) { box.appendChild(el(doc, 'p', 'muted', copy.error)); return false; }
    box.appendChild(el(doc, 'h3', 'rev-sum-text', copy.summary(d.count, d.count ? d.average : null)));
    if (!d.reviews.length) { box.appendChild(el(doc, 'p', 'muted', copy.none)); return true; }
    // average + how the ratings are spread (counted from the reviews listed here, so it can never disagree with the cards)
    var counts = [0, 0, 0, 0, 0, 0]; d.reviews.forEach(function (r) { counts[r.rating]++; });
    var sum = el(doc, 'div', 'rev-summary'), big = el(doc, 'div', 'rev-big');
    big.appendChild(el(doc, 'span', 'rev-avg-n', d.average == null ? '—' : String(d.average)));
    var bs = el(doc, 'span', 'rev-stars', d.average == null ? '' : stars(Math.round(d.average))); bs.setAttribute('aria-hidden', 'true'); big.appendChild(bs);
    big.appendChild(el(doc, 'span', 'rev-avg-l', d.average == null ? '' : copy.average(d.average))); sum.appendChild(big);
    var dist = el(doc, 'ul', 'rev-dist'); dist.setAttribute('aria-label', copy.distTitle);
    var most = Math.max.apply(null, counts.slice(1)) || 1;
    for (var n = 5; n >= 1; n--) {
      var li = el(doc, 'li'); li.setAttribute('aria-label', copy.distRow(n, counts[n])); li.setAttribute('data-stars', String(n));
      li.appendChild(el(doc, 'span', 'rev-dist-l', copy.starWord(n)));
      var track = el(doc, 'span', 'rev-dist-track'), fill = el(doc, 'span', 'rev-dist-fill'), w = Math.round(counts[n] / most * 100); fill.setAttribute('data-w', String(w)); if (fill.style) fill.style.width = w + '%'; track.appendChild(fill); li.appendChild(track);
      li.appendChild(el(doc, 'span', 'rev-dist-n', String(counts[n]))); dist.appendChild(li);
    }
    sum.appendChild(dist); box.appendChild(sum);
    // filters: all / needs a reply (only an owner or manager can reply, so only they get the second one)
    var needs = d.reviews.filter(function (r) { return !r.reply; }), mode = 'all', listBox = el(doc, 'div', 'rev-listbox'), fb = [];
    function render() {
      fb.forEach(function (f) { f.b.setAttribute('aria-pressed', f.key === mode ? 'true' : 'false'); });
      listBox.textContent = '';
      var rows = mode === 'needs' ? needs : d.reviews;
      if (!rows.length) { listBox.appendChild(el(doc, 'p', 'muted', copy.allReplied)); return; }
      var ul = el(doc, 'ul', 'rev-list'); rows.forEach(function (r) { ul.appendChild(card(doc, copy, r, canReply, onReply)); }); listBox.appendChild(ul);
    }
    if (canReply) {
      var bar = el(doc, 'div', 'rev-filters'); bar.setAttribute('role', 'group'); bar.setAttribute('aria-label', copy.filterLabel);
      [['all', copy.filterAll(d.reviews.length)], ['needs', copy.filterNeeds(needs.length)]].forEach(function (f) {
        var b = el(doc, 'button', 'btn ghost', f[1]); b.type = 'button'; b.setAttribute('data-filter', f[0]); b.setAttribute('aria-pressed', 'false'); b.addEventListener('click', function () { mode = f[0]; render(); }); bar.appendChild(b); fb.push({ b: b, key: f[0] });
      });
      box.appendChild(bar);
    }
    box.appendChild(listBox); render();
    if (!canReply) box.appendChild(el(doc, 'p', 'muted', copy.viewerNote));
    return true;
  }
  function mount(doc, panel, ctx) {
    var C = (ctx.win && ctx.win.FMW_COPY) || root.FMW_COPY || {}, copy = C.bizDash && C.bizDash.reviews;
    if (!copy) return;
    var role = ctx.biz && ctx.biz.role, canReply = role === 'owner' || role === 'manager';
    panel.appendChild(el(doc, 'h2', null, copy.title)); panel.appendChild(el(doc, 'p', 'muted', copy.note));
    var out = el(doc, 'div', 'rev-out'); out.setAttribute('aria-live', 'polite'); panel.appendChild(out);
    function load() {
      out.textContent = ''; out.appendChild(el(doc, 'p', 'muted', copy.loading));
      ctx.rpc('my_reviews', {}).then(function (r) {
        if (!r || !r.ok) { out.textContent = ''; out.appendChild(el(doc, 'p', 'muted', copy.error)); var b = el(doc, 'button', 'btn ghost', copy.retry); b.type = 'button'; b.addEventListener('click', load); out.appendChild(b); return; }
        draw(doc, out, copy, r.data, canReply, function (id, body) { return ctx.rpc('reply_to_review', { p_review: id, p_body: body }).then(function (x) { if (x && x.ok) load(); return !!(x && x.ok); }); });
      });
    }
    load();
  }
  var list = root.FMW_DASHBOARD_TABS = root.FMW_DASHBOARD_TABS || [];
  // DORMANT until site.json "bizReviews" is true (FMW_CONFIG.bizReviews): the reviews SQL (P3 reviews draft) is not applied yet, so an always-on tab would show every owner a load error
  if (root.FMW_CONFIG && root.FMW_CONFIG.bizReviews === true) list.push({ key: 'reviews', label: function (C) { return C && C.bizDash && C.bizDash.reviews ? C.bizDash.reviews.tab : 'Reviews'; }, roles: ['owner', 'manager', 'editor'], mount: mount });
  var api = { clean: clean, draw: draw, mount: mount };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.FMW_BIZ_REVIEWS = api;
})(typeof window !== 'undefined' ? window : globalThis);
