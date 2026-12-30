/* KEEPITIL — rules for the site when it runs INSIDE the KEEPITIL iOS app (1.x live shell, keepitil-app #103).
 *
 * The app loads the live keepitil.com. Its frozen native layer adds one marker (html.kil-app) and loads THIS file; every 1.x change to what the
 * app shows ships here, as a website change. On the website (no html.kil-app) this file does nothing. It replaces what the 1.0 bundle's
 * app-src/kil-native.js did for App Review:
 *   1. Sign-in is email + password only: the Google and Apple web buttons are hidden (4.8 needs no Sign in with Apple when no third-party login shows).
 *   2. The 18+ gate: a full-screen self-declaration on first use, remembered on this device (same key as 1.0: kil-age-gate-v1).
 *   3. Ticket links: a partner event app (Posh, Resident Advisor, Eventbrite, DICE) gets a one-time "You're leaving KEEPITIL" note; any other
 *      outside ticket host becomes a plain "Tickets sold by the organizer" line (never a dead button). The app opens partners in the Safari view.
 *      3.1.3(e) covers IN-PERSON events only (Echo 12-30). On an event page the server's answer decides (html[data-kil-event-delivery], set by
 *      kil-event-policies.js from events.online_url): "online" -> no Buy, no ticket link of any kind, only the text "Get tickets on keepitil.com";
 *      no answer yet or none at all -> Buy and outside ticket links stay hidden (fail closed). Off the event page, outside ticket buttons are hidden.
 *   4. No shop, services, early access, games, Earn (affiliate links), app catalog or AI chat (Echo) inside the app: links hidden, pages sent home.
 * The app's own native policy (KILLinkPolicy) still refuses payment hosts and shop pages whatever this file does: this file only narrows further.
 * No HTML strings, no third-party calls, nothing stored but the age answer and the partner notes seen.
 */
(function () {
  'use strict';
  var de = document.documentElement;
  var api = {};
  if (typeof window !== 'undefined') window.KilApp = api;
  function inApp() { return !!(de && de.classList && de.classList.contains('kil-app')); }

  var PARTNER_HOSTS = { 'posh.vip': 'Posh', 'ra.co': 'Resident Advisor', 'eventbrite.com': 'Eventbrite', 'dice.fm': 'DICE' };
  var SITE_HOSTS = { 'keepitil.com': true, 'www.keepitil.com': true };
  /* pages the app never shows (the native shell refuses /shop, /services and /early-access on its own) */
  var HIDDEN_PATHS = /^\/(shop|services|early-access|games|earn|app|apps)(\/|\.html$|$)/i;
  var HIDDEN_HOSTS = /(^|\.)(illestratedlifestyle\.com|myshopify\.com|stripe\.com|amazon\.com|freecash\.com|distrokid\.com)$/i;
  var TIX_SEL = '.cta-tix,.cta-vip,.ev-tix,[data-kt="ticket_click"],[data-kt="vip_click"]';
  var AGE_KEY = 'kil-age-gate-v1';

  function parse(href) { try { return new URL(String(href), location.href); } catch (_) { return null; } }
  function sitePath(u) { return (u && (u.protocol === 'https:' || u.protocol === 'http:') && !u.username && !u.password && !u.port && SITE_HOSTS[u.hostname.toLowerCase()]) ? u.pathname : null; }
  function partnerFor(href) {
    var u = parse(href); if (!u || u.protocol !== 'https:' || u.username || u.password || u.port) return null;
    var h = u.hostname.toLowerCase();
    for (var k in PARTNER_HOSTS) if (Object.prototype.hasOwnProperty.call(PARTNER_HOSTS, k) && (h === k || h.slice(-(k.length + 1)) === '.' + k)) return PARTNER_HOSTS[k];
    return null;
  }
  /* a link the app never follows: a hidden site page or a store / payment / affiliate host */
  function hiddenHref(href) {
    var u = parse(href); if (!u) return false;
    var p = sitePath(u);
    if (p !== null) return HIDDEN_PATHS.test(p);
    return (u.protocol === 'https:' || u.protocol === 'http:') && HIDDEN_HOSTS.test(u.hostname);
  }
  /* an outside ticket link that is neither the site nor a partner (SeatGeek, Ticketmaster, a venue's own shop ...) */
  function deadTicketHref(href) {
    var u = parse(href); if (!u || (u.protocol !== 'https:' && u.protocol !== 'http:')) return false;
    if (u.username || u.password) return true;
    return sitePath(u) === null && !partnerFor(href);
  }
  function isEventPage() { return /^\/event(\.html)?\/?$|^\/event\/[^/]+\/?(index\.html)?$/.test(location.pathname); }
  /* the SERVER's answer only (kil-event-policies.js): 'online' | 'in_person' | 'unknown' */
  function delivery() { var v = de.getAttribute('data-kil-event-delivery'); return v === 'online' || v === 'in_person' ? v : 'unknown'; }
  api.delivery = delivery;
  api.partnerFor = partnerFor; api.hiddenHref = hiddenHref; api.deadTicketHref = deadTicketHref;

  /* ---- 1 + 4: CSS first (no flash of a hidden control) ---- */
  function addStyle() {
    if (document.getElementById('kil-app-style')) return;
    var st = document.createElement('style'); st.id = 'kil-app-style';
    st.textContent =
      '.kil-app #btn-google,.kil-app #btn-apple,.kil-app .social-login,.kil-app .kil-social-or{display:none!important}' +
      '.kil-app #kilo-btn,.kil-app #kilo-panel,.kil-app #kilo-gate{display:none!important}' +
      '.kil-app a[href^="/shop"],.kil-app a[href^="/services"],.kil-app a[href^="/early-access"],.kil-app a[href^="/games"],.kil-app a[href^="/earn"],' +
      '.kil-app a[href="/app"],.kil-app a[href^="/app/"],.kil-app a[href^="/apps"],.kil-app a[href*="keepitil.com/shop"],.kil-app a[href*="illestratedlifestyle.com"],' +
      '.kil-app a[href*="myshopify.com"],.kil-app a[href*="stripe.com"],.kil-app a[href*="amazon.com"],.kil-app a[href*="freecash.com"],.kil-app a[href*="distrokid.com"]{display:none!important}' +
      '.kil-app.kil-age-pending body>*:not(#kil-age-gate){visibility:hidden!important}' +
      /* event page: Buy and the ticket bar only once the server said in-person */
      '.kil-app.kil-ev-hold #ev-tixfoot,.kil-app.kil-ev-hold #tf-buy,.kil-app.kil-ev-hold #ev-ownbuy{display:none!important}' +
      '.kil-app.kil-ev-online #ev-tickets .tixrow:not(.free),.kil-app.kil-ev-online #tix-fee{display:none!important}';
    (document.head || de).appendChild(st);
  }
  /* the "or" divider just above the social buttons has no id: hide the element right before .social-login when it is a short divider */
  function hideSocialDivider(root) {
    var s = (root || document).querySelectorAll('.social-login');
    for (var i = 0; i < s.length; i++) { var prev = s[i].previousElementSibling; if (prev && !prev.id && /^\s*or\s*$/i.test(prev.textContent || '')) prev.classList.add('kil-social-or'); }
  }
  function hideLinks(root) {
    var a = (root || document).querySelectorAll('a[href]');
    for (var i = 0; i < a.length; i++) if (!a[i].getAttribute('data-kil-hidden') && hiddenHref(a[i].getAttribute('href'))) { a[i].setAttribute('data-kil-hidden', '1'); a[i].style.display = 'none'; }
  }

  /* ---- 2: 18+ gate ---- */
  function ageState(store) { try { var v = store.getItem(AGE_KEY); return v === '18+' ? 'ok' : v === 'under' ? 'under' : 'ask'; } catch (_) { return 'ask'; } }
  function ageGate(doc, store) {
    var st = ageState(store), old = doc.getElementById('kil-age-gate');
    if (st === 'ok') { if (old) old.remove(); de.classList.remove('kil-age-pending'); return 'ok'; }
    de.classList.add('kil-age-pending');
    if (old || !doc.body) return st;
    var w = doc.createElement('div'); w.id = 'kil-age-gate';
    w.setAttribute('role', 'dialog'); w.setAttribute('aria-modal', 'true'); w.setAttribute('aria-label', 'Age check');
    w.setAttribute('style', 'position:fixed;top:0;right:0;bottom:0;left:0;z-index:2147483647;background:#0d0d0d;color:#fff;display:flex;align-items:center;justify-content:center;padding:24px;font:16px/1.45 system-ui,sans-serif;text-align:center;visibility:visible');
    var box = doc.createElement('div'); box.setAttribute('style', 'max-width:360px;width:100%'); w.appendChild(box);
    function el(tag, text, style) { var e = doc.createElement(tag); if (text) e.textContent = text; if (style) e.setAttribute('style', style); return e; }
    function btn(text, bg, fn) { var b = el('button', text, 'display:block;width:100%;margin:10px 0 0;padding:14px;border-radius:12px;border:0;font:600 16px system-ui,sans-serif;color:#fff;background:' + bg); b.setAttribute('type', 'button'); b.addEventListener('click', fn); return b; }
    var inner = null;
    function show(state) {
      if (inner) box.removeChild(inner);
      inner = el('div'); box.appendChild(inner);
      if (state === 'under') {
        inner.appendChild(el('h2', 'KEEPITIL is for ages 18 and over', 'margin:0 0 10px;font-size:22px'));
        inner.appendChild(el('p', "You told us you are under 18, so you can't use the app.", 'margin:0;opacity:.8'));
        return;
      }
      inner.appendChild(el('h2', 'Are you 18 or older?', 'margin:0 0 10px;font-size:22px'));
      inner.appendChild(el('p', 'KEEPITIL is for people 18 and over. Confirm your age to continue.', 'margin:0 0 14px;opacity:.8'));
      inner.appendChild(btn('I am 18 or older', '#2e7d32', function () {
        try { store.setItem(AGE_KEY, '18+'); } catch (_) {}
        w.remove(); de.classList.remove('kil-age-pending'); de.style.overflow = '';
      }));
      inner.appendChild(btn('I am under 18', '#444', function () { try { store.setItem(AGE_KEY, 'under'); } catch (_) {} show('under'); }));
    }
    show(st);
    de.style.overflow = 'hidden';
    doc.body.appendChild(w);
    return st;
  }
  api.ageGate = ageGate;

  /* ---- 3: ticket links ---- */
  function hasNoteBeside(a) {
    var kids = a.parentNode && a.parentNode.children;
    for (var i = 0; kids && i < kids.length; i++) if (kids[i] !== a && kids[i].className === 'kil-tix-note') return true;
    return false;
  }
  function ticketNotice(a) {
    if (!a || a.getAttribute('data-kil-notix')) return false;
    a.setAttribute('data-kil-notix', '1'); a.style.display = 'none';
    if ((a.closest && a.closest('.evx-actions')) || hasNoteBeside(a)) return true;   // a Discover card: no note (the event page says it); one note per row
    var s = document.createElement('span');
    s.className = 'kil-tix-note'; s.setAttribute('data-kil-notix', '1'); s.textContent = 'Tickets sold by the organizer';
    s.style.cssText = 'display:inline-block;padding:10px 0;opacity:.8;font-weight:600';
    if (a.parentNode) a.parentNode.insertBefore(s, a);
    return true;
  }
  /* the event page's "Opens <host> in a new tab: you are leaving KEEPITIL" line goes when no ticket button is left to leave through */
  function dropLeavingLine() {
    var l = document.getElementById('ev-leaving'); if (!l) return;
    var tix = document.querySelectorAll(TIX_SEL);
    for (var i = 0; i < tix.length; i++) if (!tix[i].getAttribute('data-kil-notix') && tix[i].style.display !== 'none') return;
    l.remove();
  }
  function outside(h) { return /^https?:\/\//i.test(h) && sitePath(parse(h)) === null; }
  function hideTix(a) { if (!a.getAttribute('data-kil-notix')) { a.setAttribute('data-kil-notix', '1'); a.style.display = 'none'; } }
  /* online event: one plain line, no link */
  function onlineNote() {
    if (document.getElementById('kil-online-tix')) return;
    var anchor = document.getElementById('ev-tickets') || document.getElementById('ev-tixfoot') || document.querySelector(TIX_SEL);
    if (!anchor || !anchor.parentNode) return;
    var s = document.createElement('p'); s.id = 'kil-online-tix'; s.className = 'kil-tix-note'; s.textContent = 'Get tickets on keepitil.com';
    s.style.cssText = 'padding:10px 0;opacity:.8;font-weight:600';
    anchor.parentNode.insertBefore(s, anchor);
  }
  function fixTickets(root) {
    var list = (root || document).querySelectorAll(TIX_SEL), i, h;
    if (!isEventPage()) {                                     /* Discover cards, profiles...: no outside ticket button in the app; Details opens the event */
      for (i = 0; i < list.length; i++) { h = list[i].getAttribute('href') || ''; if (outside(h)) hideTix(list[i]); }
      return;
    }
    var d = delivery();
    de.classList.toggle('kil-ev-hold', d !== 'in_person');
    de.classList.toggle('kil-ev-online', d === 'online');
    if (d === 'online') { for (i = 0; i < list.length; i++) hideTix(list[i]); onlineNote(); dropLeavingLine(); return; }
    for (i = 0; i < list.length; i++) {
      h = list[i].getAttribute('href') || '';
      if (!outside(h)) continue;
      if (d !== 'in_person') { list[i].style.visibility = 'hidden'; continue; }   /* waiting for the server: not tappable, not removed */
      list[i].style.visibility = '';
      if (deadTicketHref(h)) ticketNotice(list[i]);
    }
    dropLeavingLine();
  }
  api.fixTickets = fixTickets;
  function leavingNote(url, name, store) {
    var key = 'kil-partner-ok:' + name;
    try { if (store.getItem(key) === '1') { location.href = url; return 'went'; } } catch (_) {}
    if (document.getElementById('kil-leaving')) return 'open';
    var w = document.createElement('div'); w.id = 'kil-leaving';
    w.setAttribute('style', 'position:fixed;inset:0;z-index:2147483000;background:rgba(0,0,0,.78);display:flex;align-items:center;justify-content:center;padding:24px');
    var box = document.createElement('div');
    box.setAttribute('role', 'dialog'); box.setAttribute('aria-modal', 'true'); box.setAttribute('aria-label', "You're leaving KEEPITIL");
    box.setAttribute('style', 'max-width:340px;background:#12121c;color:#fff;border:1px solid #333;border-radius:14px;padding:20px;font:15px/1.4 Inter,system-ui,sans-serif');
    var h = document.createElement('b'); h.textContent = 'You\u2019re leaving KEEPITIL'; h.setAttribute('style', 'display:block;font-size:18px;margin-bottom:8px');
    var p = document.createElement('div'); p.textContent = 'Tickets for this event are sold by ' + name + '. KEEPITIL does not process that payment.';
    var row = document.createElement('div'); row.setAttribute('style', 'display:flex;gap:10px;margin-top:16px');
    function b(text, style, fn) { var x = document.createElement('button'); x.type = 'button'; x.textContent = text; x.setAttribute('style', 'flex:1;padding:12px;border-radius:10px;' + style); x.addEventListener('click', fn); return x; }
    row.appendChild(b('Cancel', 'border:1px solid #444;background:none;color:#fff', function () { w.remove(); }));
    row.appendChild(b('Continue', 'border:0;background:#00b4ff;color:#000;font-weight:700', function () { try { store.setItem(key, '1'); } catch (_) {} w.remove(); location.href = url; }));
    box.appendChild(h); box.appendChild(p); box.appendChild(row); w.appendChild(box);
    document.body.appendChild(w);
    return 'asked';
  }
  api.leavingNote = leavingNote;

  function onClick(e) {
    var a = e.target && e.target.closest && e.target.closest('a[href]');
    if (!a) return;
    var href = a.getAttribute('href') || '';
    if (!href || href[0] === '#' || /^(mailto:|tel:|sms:|javascript:)/i.test(href)) return;
    if (hiddenHref(href)) { e.preventDefault(); e.stopImmediatePropagation(); return; }
    if (!/^https?:\/\//i.test(href) || !a.matches(TIX_SEL)) return;
    if (sitePath(parse(href)) !== null) return;
    e.preventDefault(); e.stopImmediatePropagation();
    if (!isEventPage() || delivery() !== 'in_person') return;   /* never out to a ticket seller unless the server said in-person */
    var name = partnerFor(href);
    if (name) leavingNote(href, name, window.localStorage); else { ticketNotice(a); dropLeavingLine(); }
  }

  /* window.open and form submits follow the same rule as links (Duet #753): a hidden page or a store / payment / affiliate host is never opened */
  function guardOpen(win) {
    var orig = win.open;
    if (typeof orig !== 'function' || orig.__kilApp) return;
    var wrapped = function (url) { if (url != null && hiddenHref(String(url))) return null; return orig.apply(win, arguments); };
    wrapped.__kilApp = true; win.open = wrapped;
  }
  /* script submits (form.submit() fires no submit event; requestSubmit does, but is wrapped too) follow the same rule (Duet #756) */
  function guardForms(win) {
    var F = win.HTMLFormElement && win.HTMLFormElement.prototype; if (!F) return;
    ['submit', 'requestSubmit'].forEach(function (k) {
      var orig = F[k]; if (typeof orig !== 'function' || orig.__kilApp) return;
      var wrapped = function (submitter) {
        var sub = k === 'requestSubmit' && submitter && submitter.getAttribute ? submitter.getAttribute('formaction') : null;
        var act = sub || (this && this.getAttribute ? this.getAttribute('action') : '') || '';
        if (act && hiddenHref(act)) return undefined;
        return orig.apply(this, arguments);
      };
      wrapped.__kilApp = true; F[k] = wrapped;
    });
  }
  api.guardForms = guardForms;
  function onSubmit(e) {
    var f = e.target; if (!f || !f.getAttribute) return;
    var sub = e.submitter && e.submitter.getAttribute && e.submitter.getAttribute('formaction');
    var act = sub || f.getAttribute('action') || '';
    if (act && hiddenHref(act)) { e.preventDefault(); e.stopImmediatePropagation(); }
  }
  api.guardOpen = guardOpen;

  function boot() {
    if (!inApp()) return;
    var p = location.pathname;
    if (HIDDEN_PATHS.test(p)) { location.replace('/'); return; }
    addStyle();
    if (isEventPage() && delivery() !== 'in_person') de.classList.add('kil-ev-hold');   /* no Buy flash before the server answers */
    guardOpen(window); guardForms(window);
    document.addEventListener('click', onClick, true);
    document.addEventListener('submit', onSubmit, true);
    function ready() {
      try { ageGate(document, window.localStorage); } catch (_) {}
      hideSocialDivider(document); hideLinks(document); fixTickets(document);
      if (window.MutationObserver) new MutationObserver(function () { try { hideSocialDivider(document); hideLinks(document); fixTickets(document); } catch (_) {} })
        .observe(document.body, { childList: true, subtree: true });
      document.addEventListener('kil:event-delivery', function () { try { fixTickets(document); } catch (_) {} });
      /* every rule is in place: show the page (the shell kept it hidden), and drop a "Couldn't load" screen if this arrived late */
      api.ready = true; de.classList.remove('kil-app-loading');
      var fail = document.getElementById('kil-app-fail'); if (fail && fail.parentNode) fail.parentNode.removeChild(fail);
    }
    try { if (ageState(window.localStorage) !== 'ok') de.classList.add('kil-age-pending'); } catch (_) {}
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', ready); else ready();
  }
  api.boot = boot;
  boot();
})();
