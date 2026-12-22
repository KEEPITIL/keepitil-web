/* CULTURE bell = one combined inbox (Joe via KODE 12-22): a full-screen page with a back arrow and two tabs, Notifications | Messages.
   Notifications reuse what KEEPITIL already has: the `notifications` table (RLS: a member reads/updates only their own rows), the same query keepitil-notify.js
   makes for the nav bell. Messages: KEEPITIL has no member messaging yet (dm_threads / dm_messages exist but have no policies and nothing in the site uses them),
   so the tab shows an honest empty state and reads nothing. No new backend. Signed out: a sign-in prompt. The bell badge shows the unread notification count.
   Opening the Notifications tab marks them read, exactly like the nav bell panel did. Pure helpers are exported for the unit tests. */
(function (root, factory) {
  var api = factory(root);
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.KilInbox = api;
})(typeof self !== 'undefined' ? self : this, function (root) {
  'use strict';

  function esc(s) { return String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;'); }
  function ago(iso, now) {
    var t = new Date(iso).getTime(); if (!iso || isNaN(t)) return '';
    var s = Math.max(0, ((now == null ? Date.now() : now) - t) / 1000);
    if (s < 60) return 'just now'; if (s < 3600) return Math.floor(s / 60) + 'm ago'; if (s < 86400) return Math.floor(s / 3600) + 'h ago';
    if (s < 604800) return Math.floor(s / 86400) + 'd ago'; return new Date(t).toLocaleDateString();
  }
  /* only same-site paths or https links are followed; anything else (javascript:, data:) becomes "#" */
  function safeLink(l) { l = String(l || ''); return (/^\/(?!\/)/.test(l) || /^https:\/\//i.test(l)) ? l : '#'; }
  function unreadCount(rows) { return (rows || []).filter(function (r) { return r && !r.read; }).length; }
  function badgeText(n) { return n > 9 ? '9+' : String(n); }
  function itemHtml(x, now) {
    return '<a class="ci-item' + (x.read ? '' : ' unread') + '" href="' + esc(safeLink(x.link)) + '"><div class="ci-t">' + esc(x.title) + '</div>'
      + (x.body ? '<div class="ci-b">' + esc(x.body) + '</div>' : '') + '<div class="ci-ago">' + esc(ago(x.created_at, now)) + '</div></a>';
  }
  var api = { esc: esc, ago: ago, safeLink: safeLink, unreadCount: unreadCount, badgeText: badgeText, itemHtml: itemHtml, open: function () {}, close: function () {} };
  if (!root.document || typeof root.document.getElementById !== 'function') return api;

  var doc = root.document, view = null, tab = 'notifications', client = null, session = null, items = [];
  function host() { return (root.KilCultureBrowse && root.KilCultureBrowse.host) || null; }

  function ensureClient(cb) {
    function make() {
      try {
        if (!root.__kilNSB && root.supabase) {
          var H = host(); if (H && H.sb) root.__kilNSB = root.supabase.createClient(H.sb.U, H.sb.K);   /* the public anon config Culture already ships; the member's session is read from the same storage the site uses */
        }
      } catch (e) {}
      client = root.__kilNSB || null; cb();
    }
    if (root.supabase || root.__kilNSB) { make(); return; }
    var s = doc.createElement('script'); s.src = '/assets/js/vendor/supabase-js.min.js'; s.onload = make; s.onerror = make; doc.head.appendChild(s);
  }
  function getSession(cb) {
    if (!client) { cb(null); return; }
    try { client.auth.getSession().then(function (r) { cb((r && r.data && r.data.session) || null); }, function () { cb(null); }); } catch (e) { cb(null); }
  }
  function loadNotifications(cb) {
    if (!client || !session) { cb([]); return; }
    try {
      client.from('notifications').select('*').eq('user_id', session.user.id).order('created_at', { ascending: false }).limit(30)
        .then(function (r) { cb((r && r.data) || []); }, function () { cb([]); });
    } catch (e) { cb([]); }
  }
  function setBadge(n) { var b = doc.getElementById('cbBellBadge'); if (!b) return; if (n > 0) { b.textContent = badgeText(n); b.hidden = false; } else b.hidden = true; }

  function paint() {
    if (!view) return;
    [].forEach.call(view.querySelectorAll('.ci-tab'), function (t) { var on = t.getAttribute('data-tab') === tab; t.classList.toggle('on', on); t.setAttribute('aria-selected', on ? 'true' : 'false'); });
    var body = view.querySelector('.ci-body'), now = Date.now();
    if (tab === 'messages') {
      body.innerHTML = '<div class="ci-empty">No messages yet.<br/>Messages from other members will show up here.</div>';
    } else if (!session) {
      body.innerHTML = '<div class="ci-empty">Sign in to see your notifications.<br/><a href="/profile">Sign in</a></div>';
    } else if (!items.length) {
      body.innerHTML = '<div class="ci-empty">No notifications yet.</div>';
    } else {
      body.innerHTML = items.map(function (x) { return itemHtml(x, now); }).join('');
    }
  }
  function markRead() {
    if (!client || !session || !unreadCount(items)) return;
    try { client.from('notifications').update({ read: true }).eq('user_id', session.user.id).eq('read', false).then(function () { setBadge(0); }, function () {}); } catch (e) {}
  }
  function setTab(t) { tab = t === 'messages' ? 'messages' : 'notifications'; paint(); if (tab === 'notifications') markRead(); }

  function close() { if (!view) return; view.hidden = true; view.innerHTML = ''; doc.documentElement.classList.remove('cb-lock'); doc.removeEventListener('keydown', onKey); }
  function onKey(e) { if (e.key === 'Escape' && view && !view.hidden) { var H = host(); if (H) H.ovClose('inbox'); } }

  function open() {
    var H = host(); view = doc.getElementById('cbInbox'); if (!H || !view) return false;
    view.hidden = false; doc.documentElement.classList.add('cb-lock'); tab = 'notifications'; items = [];
    H.ovOpen('inbox', close);
    view.innerHTML = '<div class="ci-top"><button type="button" class="ci-back" aria-label="Back"><svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M15 5l-7 7 7 7"/></svg></button><h2>Inbox</h2></div>'
      + '<div class="ci-tabs" role="tablist"><button type="button" class="ci-tab on" role="tab" data-tab="notifications">Notifications</button><button type="button" class="ci-tab" role="tab" data-tab="messages">Messages</button></div>'
      + '<div class="ci-body" role="tabpanel"><div class="ci-empty">Loading…</div></div>';
    view.querySelector('.ci-back').addEventListener('click', function () { H.ovClose('inbox'); });
    view.querySelector('.ci-tabs').addEventListener('click', function (e) { var t = e.target.closest && e.target.closest('.ci-tab'); if (t) setTab(t.getAttribute('data-tab')); });
    doc.addEventListener('keydown', onKey);
    ensureClient(function () {
      getSession(function (s) {
        session = s;
        loadNotifications(function (rows) { items = rows; setBadge(unreadCount(rows)); if (view && !view.hidden) { paint(); if (tab === 'notifications') markRead(); } });
      });
    });
    return true;
  }
  /* the bell badge before the inbox is opened: only for a signed-in member */
  function refreshBadge() { ensureClient(function () { getSession(function (s) { session = s; if (s) loadNotifications(function (rows) { items = rows; setBadge(unreadCount(rows)); }); }); }); }
  if (doc.readyState !== 'loading') root.setTimeout(refreshBadge, 600); else doc.addEventListener('DOMContentLoaded', function () { root.setTimeout(refreshBadge, 600); });

  api.open = open; api.close = close;
  return api;
});
