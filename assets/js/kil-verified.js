/* VERIFIED-ORGANIZER BADGE (keepitil-web-remaining.md R7). One read: rpc('get_organizer_verified', {p_handle}) answers true only when the member behind the
   handle has finished Stripe payouts onboarding (supabase/migrations/20261207100000_organizer_verified.sql: payouts_enabled + stripe_account_id, columns
   only the Stripe webhook can write). On true, a small "Verified" pill is drawn; on false, an error, a missing function (before the SQL is applied) or no
   client, nothing is drawn and nothing is thrown, so the page never depends on it.
     KilVerified.mount(el, sb, handle)                -> Promise<boolean>   pill appended INSIDE el (event page: the HOST bar)
     KilVerified.mount(el, sb, handle, {after:true})  -> Promise<boolean>   pill placed right AFTER el (profile: under the h1, whose text is rewritten)
     KilVerified.autoProfile(window)                  -> runs once on load: the profile page's pill (see below)
   Calling mount again never stacks a second pill. node --test tests/verified-badge.test.cjs */
(function (root) {
  'use strict';
  var CLS = 'kil-verified';
  var TIP = 'Verified organizer: payouts set up with Stripe';
  function pill(doc) {
    var s = doc.createElement('span');
    s.className = CLS; s.title = TIP;
    var st = s.style;   /* CSSOM, not a style attribute: fine under the page CSP */
    st.display = 'inline-flex'; st.alignItems = 'center'; st.gap = '4px'; st.alignSelf = 'flex-start'; st.width = 'fit-content';
    st.marginLeft = '8px'; st.padding = '2px 8px'; st.borderRadius = '999px'; st.fontSize = '.72rem'; st.fontWeight = '700'; st.letterSpacing = '.04em';
    st.lineHeight = '1.4'; st.color = '#06210f'; st.background = '#3ddc84'; st.whiteSpace = 'nowrap'; st.verticalAlign = 'middle';
    var mark = doc.createElement('span'); mark.setAttribute('aria-hidden', 'true'); mark.textContent = '✓';
    var word = doc.createElement('span'); word.textContent = 'Verified';
    var sr = doc.createElement('span'); sr.textContent = ' organizer';
    sr.style.position = 'absolute'; sr.style.width = '1px'; sr.style.height = '1px'; sr.style.overflow = 'hidden'; sr.style.clip = 'rect(0 0 0 0)'; sr.style.whiteSpace = 'nowrap';
    s.appendChild(mark); s.appendChild(word); s.appendChild(sr);
    return s;
  }
  function existing(el, after) {
    if (after) { var n = el.nextElementSibling; return n && n.classList && n.classList.contains(CLS) ? n : null; }
    return el.querySelector('.' + CLS);
  }
  function mount(el, sb, handle, opt) {
    var after = !!(opt && opt.after);
    var h = handle == null ? '' : String(handle).trim();
    if (!el || !h || !sb || typeof sb.rpc !== 'function') return Promise.resolve(false);
    var call;
    try { call = Promise.resolve(sb.rpc('get_organizer_verified', { p_handle: h })); } catch (e) { return Promise.resolve(false); }
    return call.then(function (r) {
      var ok = !!(r && !r.error && r.data === true);
      var old = existing(el, after);
      if (!ok) { if (old && old.parentNode) old.parentNode.removeChild(old); return false; }
      if (!old) { var p = pill(el.ownerDocument || document); if (after) el.parentNode && el.parentNode.insertBefore(p, el.nextSibling); else el.appendChild(p); }
      return true;
    }, function () { return false; });
  }
  /* PROFILE: profile.html loads this file right AFTER assets/js/pages/profile-main.js (which stays byte-identical, tests/profile-inline-scripts.test.cjs),
     whose top-level SB (the Supabase client) and PROFILE_SLUG are page globals by then. Any other page has no #pfName, so this does nothing there. */
  function autoProfile(win) {
    try {
      var d = win && win.document, h1 = d && d.getElementById('pfName');
      if (!h1 || !win.SB || typeof win.PROFILE_SLUG !== 'string' || !win.PROFILE_SLUG) return Promise.resolve(false);
      return mount(h1, win.SB, win.PROFILE_SLUG, { after: true });
    } catch (e) { return Promise.resolve(false); }
  }
  var api = { mount: mount, autoProfile: autoProfile, CLS: CLS, TIP: TIP };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  root.KilVerified = api;
  if (root.document) autoProfile(root);
})(typeof window !== 'undefined' ? window : globalThis);
