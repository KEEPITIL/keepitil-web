/* KEEPITIL Follow for venue and artist pages (Joe 12-30, feature B).
   It reuses what profiles already have: the `follows` table (RLS: a member reads and writes only their own rows, so follower
   lists stay private), get_profile_stats (public follower COUNT + "am I following"), and trg_event_publish_fanout, which puts
   a bell notification in every follower's inbox when that profile publishes an event, plus web push only for members who
   turned push on. No email is sent from here or from the fanout.
   What gets followed is a real KEEPITIL profile, never a made-up one:
     <div data-kil-follow-artist="djai">         artist page: the artist slug, only when it is a published profile
     <div data-kil-follow-venue>                  venue page: the venue's owner_handle (from ?v=<slug>), only when it is a published profile
   With no profile to follow the mount stays empty and hidden.
   Venue pages (Echo 12-30): the venue's own events and the owner's other events are not told apart yet, so the button says who is followed:
   "Follow <owner name>" (or "Follow organizer"), never a bare "Follow" that reads as the venue. Artist pages follow the artist's own profile.
   Push is a SEPARATE yes: following only puts new events in the bell. A follower who wants a push alert for this profile ticks
   "Also send me a push alert" (kil_follow_push, own row only, default off). Until that RPC exists the box is not shown. */
(function () {
  'use strict';
  var SB_URL = 'https://ovmqtzjfpzrbzrlkxwgw.supabase.co';
  var SB_KEY = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6Im92bXF0empmcHpyYnpybGt4d2d3Iiwicm9sZSI6ImFub24iLCJpYXQiOjE3ODEyMDM5OTEsImV4cCI6MjA5Njc3OTk5MX0.rqFG5illhiePFOnqkKaA7nVSv_LWtJ95HHW1NVIo6CQ';
  var SLUG_RE = /^[a-z0-9][a-z0-9_-]{0,63}$/;

  function cleanSlug(s) { s = String(s == null ? '' : s).trim().toLowerCase(); return SLUG_RE.test(s) ? s : ''; }
  function label(following, n, who) { return (following ? 'Following' : 'Follow') + (who ? ' ' + who : '') + (n > 0 ? ' \u00b7 ' + n : ''); }
  function cleanName(s) { s = String(s == null ? '' : s).replace(/[\u0000-\u001f\u007f<>]/g, '').replace(/\s+/g, ' ').trim(); return s.length > 40 ? s.slice(0, 39) + '\u2026' : s; }

  function rest(path) {
    return fetch(SB_URL + '/rest/v1/' + path, { headers: { apikey: SB_KEY, Authorization: 'Bearer ' + SB_KEY } })
      .then(function (r) { if (!r || r.ok === false) throw new Error('http'); return r.json(); });
  }
  /* a published profile with this slug: { slug, name }, or null */
  function profileExists(slug) {
    if (!slug) return Promise.resolve(null);
    return rest('profile_meta?select=slug,display_name&status=eq.published&slug=eq.' + encodeURIComponent(slug) + '&limit=1')
      .then(function (rows) { return Array.isArray(rows) && rows.length && rows[0].slug === slug ? { slug: slug, name: cleanName(rows[0].display_name) } : null; })
      .catch(function () { return null; });
  }
  function venueOwner(vslug) {
    if (!vslug) return Promise.resolve('');
    return rest('venues?select=owner_handle&status=eq.published&slug=eq.' + encodeURIComponent(vslug) + '&limit=1')
      .then(function (rows) { return Array.isArray(rows) && rows.length ? cleanSlug(rows[0].owner_handle) : ''; })
      .catch(function () { return ''; });
  }
  function ensureSupa() {
    if (window.supabase) return Promise.resolve();
    return new Promise(function (res) {
      var s = document.createElement('script'); s.src = '/assets/js/vendor/supabase-js.min.js'; s.onload = res; s.onerror = res; document.head.appendChild(s);
    });
  }
  function client() {
    try { if (!window.__kilFollowSB && window.supabase) window.__kilFollowSB = window.supabase.createClient(SB_URL, SB_KEY); } catch (e) { /* no client */ }
    return window.__kilFollowSB || null;
  }

  function mount(host, slug, sb, who) {
    var state = { following: false, n: 0, session: null, busy: false, push: null };
    /* Echo 12-30: an account switch (sign-out, another account) must not keep the last account's answers. Every async answer carries the
       generation it was asked in; onAuthStateChange starts a new generation and resets the state, so an older answer is dropped.
       Echo 12-31: dropped means EVERY step of it, the last one too: an old answer draws nothing and never unlocks the push box. The box is
       locked by its own request and unlocked only by that request's answer in the same generation, or by the account switch itself. */
    var gen = 0;
    function uidOf(sess) { return (sess && sess.user && sess.user.id) || null; }
    var btn = document.createElement('button'); btn.type = 'button'; btn.className = 'kil-follow-btn';
    var note = document.createElement('p'); note.className = 'kil-follow-note'; note.setAttribute('role', 'status'); note.setAttribute('aria-live', 'polite');
    /* the separate push yes: shown only to a signed-in follower, and only when the server answers kil_follow_push */
    var pushRow = document.createElement('label'); pushRow.className = 'kil-follow-push'; pushRow.hidden = true;
    var box = document.createElement('input'); box.type = 'checkbox';
    var boxText = document.createElement('span'); boxText.textContent = 'Also send me a push alert when they post an event';
    pushRow.appendChild(box); pushRow.appendChild(boxText);
    function readPush() {
      if (!state.session || !state.following) { state.push = null; return Promise.resolve(); }
      var g = gen;
      return Promise.resolve(sb.rpc('kil_follow_push', { p_slug: slug, p_on: null })).then(function (r) {
        if (g !== gen) return;
        state.push = (r && !r.error && typeof r.data === 'boolean') ? r.data : null;
      }).catch(function () { if (g === gen) state.push = null; })
        .then(function () { if (g === gen) draw(); });
    }
    box.addEventListener('change', function () {
      var want = box.checked, g = gen; box.disabled = true;
      Promise.resolve(sb.rpc('kil_follow_push', { p_slug: slug, p_on: want })).then(function (r) {
        if (g !== gen) return;
        if (!r || r.error || typeof r.data !== 'boolean') { note.textContent = 'That did not go through. Try again.'; return; }
        state.push = r.data;
        note.textContent = state.push ? 'Push alerts on for this profile. Push must also be on for this device in Settings.' : 'Push alerts off for this profile. New events still show in your notifications.';
      }).catch(function () { if (g === gen) note.textContent = 'That did not go through. Try again.'; })
        .then(function () { if (g !== gen) return; box.disabled = false; draw(); });
    });
    function draw() {
      btn.textContent = label(state.following, state.n, who);
      btn.setAttribute('aria-pressed', state.following ? 'true' : 'false');
      btn.classList.toggle('on', state.following);
      btn.disabled = state.busy;
      pushRow.hidden = !(state.following && typeof state.push === 'boolean');
      box.checked = state.push === true;
    }
    function stats() {
      var g = gen;
      return sb.rpc('get_profile_stats', { p_slug: slug }).then(function (r) {
        if (g !== gen) return;
        var d = r && r.data; if (!d || typeof d !== 'object') return;
        state.n = Number(d.followers) || 0; state.following = !!(state.session && d.is_following); draw();
      }).catch(function () { /* count stays as drawn */ });
    }
    btn.addEventListener('click', function () {
      if (state.busy) return;
      if (!state.session) {
        note.textContent = 'Sign in to follow and get a note in your inbox when they post an event.';
        API._go('/login?next=' + encodeURIComponent(location.pathname + location.search));
        return;
      }
      state.busy = true; draw();
      var uid = state.session.user && state.session.user.id, g = gen;
      var q = state.following
        ? sb.from('follows').delete().eq('profile_slug', slug).eq('follower_id', uid)
        : sb.from('follows').insert({ profile_slug: slug, follower_id: uid });
      Promise.resolve(q).then(function (r) {
        if (g !== gen) return;                                 /* the account changed meanwhile: this answer is not about the current one */
        if (r && r.error) { note.textContent = 'That did not go through. Try again.'; return; }
        state.following = !state.following; state.n = Math.max(0, state.n + (state.following ? 1 : -1));
        note.textContent = state.following ? 'Following. New events from them show up in your notifications.' : 'Unfollowed.';
        if (!state.following) state.push = null;
      }).catch(function () { if (g === gen) note.textContent = 'That did not go through. Try again.'; })
        .then(function () { if (g !== gen) return; state.busy = false; draw(); return readPush(); });
    });
    draw();
    host.textContent = ''; host.appendChild(btn); host.appendChild(pushRow); host.appendChild(note); host.hidden = false;
    function onAuth(sess) {
      sess = sess || null;
      if (uidOf(sess) === uidOf(state.session)) { state.session = sess; return null; }   /* a token refresh: same account */
      gen++;
      state.session = sess; state.following = false; state.push = null; state.busy = false; box.disabled = false; note.textContent = '';
      draw();
      var g = gen;
      return stats().then(function () { if (g === gen) return readPush(); });   /* an older account's chain never asks again under the new one */
    }
    try { if (sb.auth && typeof sb.auth.onAuthStateChange === 'function') sb.auth.onAuthStateChange(function (_e, sess) { onAuth(sess); }); } catch (e) { /* no listener: first answer only */ }
    var g0 = gen;
    return Promise.resolve(sb.auth && sb.auth.getSession ? sb.auth.getSession() : null)
      .then(function (r) { if (g0 === gen) state.session = (r && r.data && r.data.session) || null; })
      .catch(function () { if (g0 === gen) state.session = null; })
      .then(function () { if (g0 === gen) return stats(); })
      .then(function () { if (g0 === gen) return readPush(); })
      .then(function () { return { slug: slug, state: state }; });
  }

  /* resolve what this mount follows, then draw the button, or keep it hidden */
  function init(host) {
    if (!host || host.__kilFollow) return Promise.resolve(null);
    host.__kilFollow = 1; host.hidden = true;
    var pick;
    if (host.hasAttribute('data-kil-follow-venue')) {
      var v = ''; try { v = cleanSlug(new URLSearchParams(location.search).get('v')); } catch (e) { v = ''; }
      pick = venueOwner(v).then(profileExists).then(function (p) { return p && { slug: p.slug, who: p.name || 'organizer' }; });
    } else {
      pick = profileExists(cleanSlug(host.getAttribute('data-kil-follow-artist'))).then(function (p) { return p && { slug: p.slug, who: '' }; });
    }
    return pick.then(function (p) {
      if (!p) return null;                                 /* nothing real to follow: no button */
      return ensureSupa().then(function () { var sb = client(); return sb ? mount(host, p.slug, sb, p.who) : null; });
    });
  }
  function css() {
    if (document.getElementById('kil-follow-css')) return;
    var s = document.createElement('style'); s.id = 'kil-follow-css';
    s.textContent = '.kil-follow{margin:14px 0 0}.kil-follow[hidden]{display:none}'
      + '.kil-follow-btn{font:800 .9rem/1 Inter,system-ui,sans-serif;letter-spacing:.04em;min-height:44px;padding:0 20px;border-radius:999px;cursor:pointer;'
      + 'border:1.5px solid var(--accent,#00b4ff);background:transparent;color:var(--accent,#00b4ff)}'
      + '.kil-follow-btn.on{background:var(--accent,#00b4ff);color:#0a0a12}.kil-follow-btn:disabled{opacity:.6;cursor:default}'
      + '.kil-follow-push{display:flex;align-items:center;gap:8px;margin:8px 0 0;font-size:.85rem;color:#d8d4e8;cursor:pointer}.kil-follow-push[hidden]{display:none}'
      + '.kil-follow-push input{width:20px;height:20px;accent-color:var(--accent,#00b4ff)}'
      + '.kil-follow-note{margin:6px 0 0;font-size:.8rem;color:#b6b2c8;min-height:1em}';
    document.head.appendChild(s);
  }
  function boot() { css(); return Promise.all([].map.call(document.querySelectorAll('[data-kil-follow-artist],[data-kil-follow-venue]'), init)); }

  var API = window.KilFollow = { boot: boot, init: init, _label: label, _clean: cleanSlug, _go: function (h) { location.href = h; } };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot); else boot();
})();
