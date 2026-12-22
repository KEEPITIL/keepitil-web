/* KEEPITIL review before public listing (Joe's KEEPITIL Website Finish Plan 2026-12-05; KODE: KEEPITIL approval, option b).
   A published organizer event waits for KEEPITIL before it is listed: its page works by direct link at once (share it, set up tickets), and it shows on
   Discover, search and the homepage calendar after an admin approves it. Stored by the DRAFT SQL 20261205160000_event_listing_review.
   UNTIL THAT SQL IS APPLIED: kil_my_listing_reviews does not exist, mine() answers ok:false, and every page keeps today's copy and behaviour.
   Shared by /create-event (done screen + the "goes live" sentences), /dashboard (a badge per event) and /listing-review (the admin queue).
   Everything from the server is set with textContent; nothing is parsed as HTML. */
(function (root) {
  'use strict';
  var SLUG_RE = /^[a-z0-9][a-z0-9-]{0,200}$/;
  var PENDING_NOTE = 'In KEEPITIL review. The page works for anyone with its link; it shows on Discover and search once KEEPITIL approves it.';

  function call(sb, name, args) {
    return new Promise(function (resolve) {
      try { Promise.resolve(sb.rpc(name, args)).then(function (r) { resolve(r || { error: { message: 'no answer' } }); }, function (e) { resolve({ error: e || { message: 'failed' } }); }); }
      catch (e) { resolve({ error: e }); }
    });
  }
  /* { ok, map: { slug: { state, note } } }. ok is false when the server has no review gate yet (or the call failed). Never rejects. */
  function mine(sb) {
    return call(sb, 'kil_my_listing_reviews', {}).then(function (r) {
      if (r.error || !Array.isArray(r.data)) return { ok: false, map: {} };
      var map = {};
      r.data.forEach(function (x) {
        if (x && typeof x.slug === 'string' && (x.state === 'pending' || x.state === 'approved' || x.state === 'rejected')) map[x.slug] = { state: x.state, note: typeof x.note === 'string' ? x.note : '' };
      });
      return { ok: true, map: map };
    });
  }
  /* the static "goes live as soon as you submit it" sentences carry their reviewed wording in data-lr-copy; swapped only once the gate exists */
  function gateCopy(doc) {
    if (!doc || !doc.querySelectorAll) return 0;
    var n = 0;
    Array.prototype.forEach.call(doc.querySelectorAll('[data-lr-copy]'), function (el) { el.textContent = el.getAttribute('data-lr-copy'); n++; });
    return n;
  }
  /* the wizard's done screen for a gated event (null = keep the existing copy) */
  function doneCopy(info, listed, edited) {
    if (!info) return null;
    if (info.state === 'pending') return { icon: '⏳', h: edited ? 'Saved. Still in KEEPITIL review' : 'Submitted for KEEPITIL review', held: true,
      p: 'Your event page is up and works for anyone with its link, so you can share it and set up tickets now. ' +
         (listed === false ? 'You chose unlisted, so it stays link-only after KEEPITIL approves it. ' : 'It shows on Discover, search and the homepage calendar after KEEPITIL approves it, and your followers hear about it then. ') +
         'You can edit it from the dashboard.' };
    if (info.state === 'rejected') return { icon: '✋', h: 'Saved. Not listed on KEEPITIL', held: true,
      p: 'KEEPITIL did not list this event' + (info.note ? ': ' + info.note : '') + '. Its page still works by direct link. Fix it, then ask for review again from your dashboard.' };
    return null;
  }
  /* after Publish / Save in the wizard: repaint the done screen when the event is in review. els = { icon, h, p } */
  function afterPublish(sb, slug, listed, edited, els, doc) {
    return mine(sb).then(function (r) {
      if (!r.ok) return null;
      gateCopy(doc || (typeof document !== 'undefined' ? document : null));
      var c = doneCopy(r.map[slug], listed, edited);
      if (c && els) { if (els.icon) els.icon.textContent = c.icon; if (els.h) els.h.textContent = c.h; if (els.p) els.p.textContent = c.p; }
      return c;
    });
  }
  /* the dashboard: a review line under each gated event card ([data-slug]); a rejected one gets "Ask for review again" */
  function decorate(listEl, sb, doc) {
    doc = doc || (typeof document !== 'undefined' ? document : null);
    return mine(sb).then(function (r) {
      if (!r.ok || !listEl) return r;
      gateCopy(doc);
      Array.prototype.forEach.call(listEl.querySelectorAll('[data-slug]'), function (card) {
        var slug = card.getAttribute('data-slug'), info = r.map[slug];
        var old = card.querySelector('.lr-line'); if (old) old.parentNode.removeChild(old);
        if (!info || info.state === 'approved') return;
        var badge = card.querySelector('.ev-badge');
        if (badge && /^(Live|Sold out)$/.test(badge.textContent)) { badge.textContent = info.state === 'pending' ? 'In KEEPITIL review' : 'Not listed'; badge.className = 'ev-badge review'; }
        var line = doc.createElement('div'); line.className = 'org-reason lr-line';
        line.textContent = info.state === 'pending' ? PENDING_NOTE : 'Not listed on KEEPITIL' + (info.note ? ': ' + info.note : '') + '. The page still works by direct link. ';
        if (info.state === 'rejected') {
          var b = doc.createElement('button'); b.type = 'button'; b.className = 'lr-again'; b.textContent = 'Ask for review again';
          b.addEventListener('click', function () {
            b.disabled = true; b.textContent = 'Sending…';
            call(sb, 'kil_request_listing_review', { p_slug: slug }).then(function (x) {
              var d = x && x.data;
              if (x.error || !d || d.error) { b.disabled = false; b.textContent = (d && d.message) || 'Could not send. Try again.'; return; }
              line.textContent = PENDING_NOTE;
              if (badge) badge.textContent = 'In KEEPITIL review';
            });
          });
          line.appendChild(b);
        }
        var anchor = card.querySelector('.ev-meta');
        if (anchor) anchor.parentNode.insertBefore(line, anchor); else card.appendChild(line);
      });
      return r;
    });
  }

  /* ---------- the admin queue (/listing-review) ---------- */
  function when(iso, tz) {
    try { return iso ? new Date(iso).toLocaleString('en-US', { timeZone: tz || 'America/Los_Angeles', month: 'short', day: 'numeric', year: 'numeric', hour: 'numeric', minute: '2-digit' }) : 'Date TBD'; }
    catch (e) { return String(iso || ''); }
  }
  function el(doc, tag, cls, text) { var e = doc.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; }
  function row(doc, sb, x, state, reload, msg) {
    var r = el(doc, 'div', 'lr-row');
    var top = el(doc, 'div', 'lr-top');
    var a = el(doc, 'a', 'lr-title', x.title || x.slug);
    if (SLUG_RE.test(String(x.slug || ''))) { a.href = '/event?e=' + encodeURIComponent(x.slug); a.target = '_blank'; a.rel = 'noopener noreferrer'; }
    top.appendChild(a);
    top.appendChild(el(doc, 'span', 'lr-status', String(x.status || '')));
    r.appendChild(top);
    r.appendChild(el(doc, 'div', 'lr-meta', [when(x.starts_at, x.tz), x.venue, x.city, x.owner_handle ? '@' + x.owner_handle : ''].filter(Boolean).join(' · ')));
    if (x.review_reason) r.appendChild(el(doc, 'div', 'lr-meta', 'Automatic hold: ' + x.review_reason));
    if (x.note) r.appendChild(el(doc, 'div', 'lr-meta', 'Note to organizer: ' + x.note));
    var acts = el(doc, 'div', 'lr-acts');
    var note = el(doc, 'input', 'lr-note'); note.type = 'text'; note.maxLength = 500; note.placeholder = 'Why not (the organizer reads this)';
    note.setAttribute('aria-label', 'Note to the organizer for ' + (x.title || x.slug));
    function decide(decision, btn) {
      btn.disabled = true;
      call(sb, 'kil_admin_review_listing', { p_slug: x.slug, p_decision: decision, p_note: decision === 'reject' ? note.value : null }).then(function (res) {
        var d = res && res.data;
        if (res.error || !d || d.error) { btn.disabled = false; msg((d && d.message) || 'Could not save. Try again.'); return; }
        msg((decision === 'approve' ? 'Approved: ' : 'Not listed: ') + (x.title || x.slug));
        reload();
      });
    }
    if (state !== 'approved') { var ok = el(doc, 'button', 'lr-approve', 'Approve'); ok.type = 'button'; ok.addEventListener('click', function () { decide('approve', ok); }); acts.appendChild(ok); }
    if (state !== 'rejected') {
      acts.appendChild(note);
      var no = el(doc, 'button', 'lr-reject', state === 'approved' ? 'Take off Discover' : 'Reject'); no.type = 'button';
      no.addEventListener('click', function () { if (!note.value.trim()) { msg('Write the note first: the organizer reads it.'); note.focus(); return; } decide('reject', no); });
      acts.appendChild(no);
    }
    r.appendChild(acts);
    return r;
  }
  /* mounts the queue into el. Admins only (is_admin true); before the SQL the queue says it is not switched on. */
  function mountQueue(box, sb, doc, state) {
    doc = doc || (typeof document !== 'undefined' ? document : null);
    state = state || 'pending';
    function msg(t) { var m = box.querySelector('.lr-msg'); if (m) m.textContent = t; }
    function paint(nodes) { while (box.firstChild) box.removeChild(box.firstChild); nodes.forEach(function (n) { box.appendChild(n); }); }
    return call(sb, 'is_admin', {}).then(function (a) {
      if (a.error || a.data !== true) { paint([el(doc, 'p', 'lr-empty', 'KEEPITIL team only. Log in with a team account.')]); return 'not_admin'; }
      return call(sb, 'kil_admin_listing_queue', { p_state: state }).then(function (q) {
        var tabs = el(doc, 'div', 'lr-tabs');
        [['pending', 'Waiting'], ['rejected', 'Not listed'], ['approved', 'Approved']].forEach(function (t) {
          var b = el(doc, 'button', 'lr-tab' + (t[0] === state ? ' on' : ''), t[1]); b.type = 'button'; b.setAttribute('aria-pressed', t[0] === state ? 'true' : 'false');
          b.addEventListener('click', function () { mountQueue(box, sb, doc, t[0]); });
          tabs.appendChild(b);
        });
        var live = el(doc, 'p', 'lr-msg'); live.setAttribute('role', 'status');
        if (q.error) { paint([tabs, live, el(doc, 'p', 'lr-empty', 'The review queue is not switched on yet (DRAFT SQL 20261205160000 is not applied).')]); return 'not_ready'; }
        var d = q.data;
        if (!Array.isArray(d)) { paint([tabs, live, el(doc, 'p', 'lr-empty', (d && d.message) || 'Could not load the queue.')]); return 'error'; }
        var reload = function () { mountQueue(box, sb, doc, state); };
        var list = d.map(function (x) { return row(doc, sb, x || {}, state, reload, function (t) { live.textContent = t; }); });
        paint([tabs, live].concat(list.length ? list : [el(doc, 'p', 'lr-empty', state === 'pending' ? 'Nothing is waiting for review.' : 'None.')]));
        return list.length;
      });
    });
  }

  var api = { mine: mine, gateCopy: gateCopy, doneCopy: doneCopy, afterPublish: afterPublish, decorate: decorate, mountQueue: mountQueue, PENDING_NOTE: PENDING_NOTE };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.KilListingReview = api;
})(typeof window !== 'undefined' ? window : globalThis);
