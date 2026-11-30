// Find My Weed sign up / sign in: FRONT END ONLY (draft). Runs on signup.html.
// - Inert unless site.json "accounts" is true (js/site-config.js). Off: the page only says accounts are coming soon.
//   "claims" true (needs accounts) adds the business path. Both default to false.
// - The FIRST choice is Customer or Business; each path shows only its own words (js/signup-copy.js: customer / business /
//   shared), so customers never see business pricing or pitch, and businesses never see the customer material.
// - Business is LICENSE FIRST: age (21+), then the license details, checked by the server. NO price or payment link is in any
//   file this page loads (owner 2026-11-22: "keep it public to verified business owners only"; "they need business license
//   and verified email"). A verified license says "License verified. Confirm your email to see pricing" and goes on to the
//   email step (the license number + legal name ride along in the sign-up metadata). Back from the emailed link, the license
//   is checked AGAIN with the user's own token (so the verified result is recorded for THAT account), then the server's
//   fmw.business_pricing() answers: prices + payment links only for a confirmed email AND a verified license; anything
//   else shows no prices. Flagged / not found / pending show no prices either. Without the back end the stub says pending.
// - Eligibility at signup: 21+; 18 to 20 only with a valid medical cannabis recommendation or medical ID card, and then a
//   MEDICAL-ONLY account; under 18 never gets an account. Business accounts: 21+.
// - The theme picker (light / dark, through js/theme.js) is the LAST step.
// - NO network and NO storage here: no fetch, XMLHttpRequest, beacon or socket, nothing written to storage or cookies. The
//   date of birth and email stay in the form fields and are dropped when the step changes. The only thing kept is the light /
//   dark choice, by js/theme.js, as the existing Dark mode toggle already does. Finishing says accounts are coming soon.
// Text goes in with textContent only. The pure rules are exported for node tests (tests/signup.test.js).
(function (root) {
  // An Event Organizer license, as the state issues it: CEO + 2-digit year, 7 digits, -LIC (CEO22-0000009-LIC; tools/export-business.js LICENSE_FORMATS.events).
  // The older C6- prefix is still accepted: nothing issued under it is known to us, but refusing a real holder would lock them out.
  var ORGANIZER_LICENSE = /^(CEO\d{2}-\d{7}-LIC|C6-[\w-]+)$/i;
  'use strict';
  var TZ = 'America/Los_Angeles';   // every listing is in California: the age check uses California's date

  // Today's date in California as { y, m, d }.
  function todayParts(now) {
    var s = new Intl.DateTimeFormat('en-CA', { timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit' }).format(now || new Date());
    return parseDate(s);
  }
  // "YYYY-MM-DD" (what <input type=date> gives) -> { y, m, d }, or null for anything that is not a real calendar date.
  function parseDate(s) {
    var m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(s == null ? '' : s).trim());
    if (!m) return null;
    var y = +m[1], mo = +m[2], d = +m[3], t = new Date(Date.UTC(y, mo - 1, d));
    if (t.getUTCFullYear() !== y || t.getUTCMonth() !== mo - 1 || t.getUTCDate() !== d) return null;
    return { y: y, m: mo, d: d };
  }
  // Whole years from dob to today (a birthday counts from that day; 29 Feb counts from 1 Mar in other years).
  function ageOn(dob, today) {
    var a = today.y - dob.y;
    if (today.m < dob.m || (today.m === dob.m && today.d < dob.d)) a--;
    return a;
  }
  function ageOf(dobStr, now) {
    var dob = parseDate(dobStr), t = todayParts(now);
    if (!dob) return null;
    var a = ageOn(dob, t);
    return a < 0 || a > 120 ? null : a;
  }
  // The signup rule. Returns { ok: true, cls: 'adult_21' | 'medical_18_20' } or { ok: false, reason, stop }.
  // stop: true = no account on this path (nothing more to ask); stop: false = fix the answer and try again.
  function eligibility(dobStr, medical, audience, now) {
    if (!String(dobStr == null ? '' : dobStr).trim()) return { ok: false, reason: 'dob-missing', stop: false };
    var a = ageOf(dobStr, now);
    if (a === null) return { ok: false, reason: 'dob-invalid', stop: false };
    if (a < 18) return { ok: false, reason: 'under-18', stop: true };
    if (audience === 'business') return a >= 21 ? { ok: true, cls: 'adult_21' } : { ok: false, reason: 'business-under-21', stop: true };
    if (a >= 21) return { ok: true, cls: 'adult_21' };
    return medical === true ? { ok: true, cls: 'medical_18_20' } : { ok: false, reason: 'need-medical', stop: false };
  }
  // Ask the medical question only of customers aged 18 to 20.
  function asksMedical(dobStr, audience, now) { var a = ageOf(dobStr, now); return audience !== 'business' && a !== null && a >= 18 && a < 21; }
  // The steps of a path, in order. The theme picker is always LAST on sign up. "choose" only when there are two audiences.
  // preset: the audience was picked before the page opened (List Your Business -> ?as=business), so the choose screen is never shown and
  // is not counted: the first screen the visitor sees is step 1.
  function steps(mode, twoAudiences, audience, preset) {
    var s = twoAudiences && !preset ? ['choose', 'start'] : ['start'];
    if (preset && audience === 'services' && mode === 'signup') s = [];
    if (preset && audience === 'business' && mode === 'signup') s = [];   // "List your business" opens on the first real question (step 1 = the 21+ check), not on a blank intro screen
    if (mode === 'signin') return s.concat(['signin']);
    if (mode !== 'signup') return s;
    if (audience === 'services') return (twoAudiences && !preset ? ['choose'] : []).concat(['svcform', 'theme']);   // Services (site.json "services", js/services-signup.js): ONE form (21+, email, the listing), then the theme
    if (audience === 'business') return s.concat(['bizform', 'theme']);   // ONE form (21+, license, email), then the theme
    var mid = [];
    return s.concat(['eligibility'], mid, ['email', 'theme']);
  }
  // A state license number as the state record writes it, e.g. C10-0000123-LIC (format only; the record check is the back end's).
  function licenseOk(s) { var t = String(s == null ? '' : s).trim().toUpperCase(); return /^[A-Z]{1,4}\d{0,2}-\d{7}-LIC$/.test(t) || /^CCL\d{2}-\d{7}$/.test(t) || /^DCC-\d{8}$/.test(t); }
  function phoneOk(s) { s = String(s == null ? '' : s).replace(/[\s().+-]/g, ''); return s === '' || /^1?\d{10}$/.test(s); }
  // The license check is NOT wired: this stub is the only verifier the page uses, and it always answers "pending".
  function verifyStub() { return { status: 'pending' }; }
  // The emailed link's return, from the URL hash: { ok: true, kind, token[, license, legalName] } when it carries a session
  // (#access_token=...), { ok: false } when the project answered with an error (#error=... / #error_code=..., e.g. an expired
  // or used link), else null. kind / license / legalName are read from the token's own claims (user_metadata) for the wording
  // and as the INPUT of the server's re-check only; the server decides. The token is kept in memory only, never stored.
  // Where the "signed in" step sends the visitor (2026-11-24, option b): always the fixed page account.html. Behind FMW_CONFIG.favorites, a valid
  // listing slug in this page's own query (?save=<id>, kept by the emailed link's return address) rides along as account.html?save=<id>, where the
  // visible confirm does the save. The slug rule is js/save-id.js (shared with the account and listing pages); anything else is plain account.html.
  function sid() { return root.FMW_SAVEID || (typeof require === 'function' ? require('./save-id.js') : null); }
  function returnHref(search, cfg) {
    var S = sid(), v = S ? S.fromSearch(search, cfg) : '';
    return v ? 'account?save=' + encodeURIComponent(v) : 'account';
  }
  // The address the emailed link returns to (redirect_to): this page WITHOUT its query string or hash, plus only what the return needs: mode=signin,
  // as=business when the visitor came that way, and a valid save slug. No other query (tracking, decoys, anything unvalidated) rides in the email.
  function signInReturn(loc, cfg, business) {
    var base = String((loc && loc.href) || '').split('#')[0].split('?')[0].replace(/\/index\.html$/, '/').replace(/\/([a-z0-9-]+)\.html$/, function (m, name) { return '/' + name; }), q = ['mode=signin'], S = sid(), v = S ? S.fromSearch((loc && loc.search) || '', cfg) : '';
    if (business) q.unshift('as=business');
    if (v) q.push('save=' + encodeURIComponent(v));
    return base + '?' + q.join('&');
  }
  function linkReturn(hash) {
    var h = String(hash == null ? '' : hash).replace(/^#/, '');
    if (!h) return null;
    var q = {};
    h.split('&').forEach(function (kv) { var i = kv.indexOf('='); if (i > 0) { try { q[kv.slice(0, i)] = decodeURIComponent(kv.slice(i + 1).replace(/\+/g, ' ')); } catch (e) { /* skip a bad pair */ } } });
    if (q.error || q.error_code) return { ok: false, code: q.error_code || q.error };
    if (!q.access_token) return null;
    var out = { ok: true, kind: 'customer', token: q.access_token };
    if (q.type === 'recovery' || q.type === 'invite') out.type = q.type;   // the "forgot password" link, or a STAFF INVITE: either way the page asks for a (new) password
    try {
      var part = q.access_token.split('.')[1].replace(/-/g, '+').replace(/_/g, '/');
      var claims = JSON.parse(typeof atob === 'function' ? atob(part + '==='.slice((part.length + 3) % 4)) : Buffer.from(part, 'base64').toString());
      var md = (claims && claims.user_metadata) || {};
      if (md.kind === 'services') { out.kind = 'services'; if (md.svc && typeof md.svc === 'object') out.svc = md.svc; }   // a Services account: its application rides in the metadata until it is sent (js/services-signup.js)
      if (md.kind === 'business') {
        out.kind = 'business';
        if (licenseOk(md.license)) { out.license = String(md.license).trim().toUpperCase(); out.legalName = String(md.legal_name || ''); }
      }
    } catch (e) { /* not a readable token: the neutral wording */ }
    return out;
  }
  function emailOk(s) { s = String(s == null ? '' : s).trim(); return s.length <= 254 && /^[^\s@]+@[^\s@.]+(\.[^\s@.]+)+$/.test(s); }

  // ------------------------------------------------------------------------------------------------ the page
  function app(doc, win, opts) {
    var CFG = win.FMW_CONFIG || {}, SC = win.FMW_SIGNUP_COPY, S = SC.shared;
    // THE back-end seam: site.json "authProject" (null today) names the owner's chosen project (option A or B). Only with it set
    // AND an auth module loaded (window.FMW_AUTH, the auth PR) does a real license check run; otherwise the stub (pending).
    var AUTH = CFG.authProject && win.FMW_AUTH && typeof win.FMW_AUTH.verifyLicense === 'function' ? win.FMW_AUTH : null;
    // the server check is async (a Promise); the stub and test verifiers answer at once. Both go through ONE handler.
    var backend = AUTH ? function (d) { return AUTH.verifyLicense(AUTH.token ? AUTH.token() : null, d); } : null;
    var verify = (opts && opts.verify) || backend || verifyStub;   // node tests pass a verifier; the page has none today
    var box = doc.getElementById('signup'), title = doc.getElementById('signup-title'), prog = doc.getElementById('signup-step');
    if (!box || !title) return null;
    var accounts = CFG.accounts === true, business = accounts && CFG.claims === true;
    var PWU = win.FMW_PASSWORD_UI || (typeof require === 'function' ? require('./password-ui.js') : null);   // the password rules + field (js/password-ui.js)
    var st = { audience: business ? null : 'customer', organizer: false, plain: false, mode: null, step: null, cls: null, unlocked: false, lic: null, preset: false };
    var wanted = /(?:^|[?&])as=business(?:&|$)/.test((win.location && win.location.search) || ''), wantedOrg = /(?:^|[?&])as=organizer(?:&|$)/.test((win.location && win.location.search) || '');   // ?as=organizer: the same business path for a licensed EVENT ORGANIZER
    // the menu's "Sign in" (signup.html?mode=signin) opens the sign-in path, not the sign-up one
    var wantedCust = /(?:^|[?&])as=customer(?:&|$)/.test((win.location && win.location.search) || '');   // ?as=customer opens the customer sign-up directly (the signed-out More page's "Create an account")
    var wantedSvc = /(?:^|[?&])as=services(?:&|$)/.test((win.location && win.location.search) || '');   // ?as=services opens the Services path directly (flag-gated, below)
    var wantSignin = /(?:^|[?&])mode=signin(?:&|$)/.test((win.location && win.location.search) || '');
    // ?license=C10-0000123-LIC (the listing page's "Claim this listing"): the number of the listing being claimed. Only a well-formed state number counts; the business form then shows it locked.
    var claimLic = (function () { var m = /(?:^|[?&])license=([^&#]*)/.exec((win.location && win.location.search) || ''), v = ''; if (m) { try { v = decodeURIComponent(m[1]); } catch (e) { v = ''; } } v = v.trim().toUpperCase(); return v && licenseOk(v) ? v : ''; })();
    // back from the emailed link: the project's Auth puts the session (#access_token=...) or the error (#error_code=...) in the
    // URL hash. Read once here, then drop it from the address bar and history (a token must never stay in a URL).
    var ret = linkReturn((win.location && win.location.hash) || '');

    function el(tag, cls, text) { var e = doc.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; }
    function clear(n) { while (n.firstChild) n.removeChild(n.firstChild); }
    function W() { return st.audience === 'business' && st.organizer ? Object.assign({}, SC.business, SC.organizer || {}) : SC[st.audience] || {}; }   // the chosen audience's words ONLY
    function button(text, act, cls, type) { var b = el('button', cls || 'btn', text); b.type = type || 'button'; b.setAttribute('data-act', act); return b; }
    function backLink() { var a = el('a', 'btn ghost', S.backToSearch); a.href = './'; return a; }
    function head(text, stepIdx) {
      title.textContent = text;
      // The choose screen is shared by both paths. Their lengths differ (customer 5, business 6), so it does not
      // publish a total. After a path is chosen the total is that path's real length and stays the same on every step.
      if (prog) { var total = stepIdx && st.step !== 'choose' ? counted().length : 0; prog.textContent = stepIdx ? S.step(stepIdx, total) : ''; prog.hidden = !stepIdx; }
    }
    function focusTitle() { if (title.focus) title.focus(); }
    function path() { return steps(st.mode || 'signup', business, st.audience, st.preset); }   // before Sign up / Sign in is picked, count the sign-up path
    // The choose screen is not a numbered step (it shows no count), so counting starts at the first screen the visitor fills in: Step 1 on both the customer and the business path.
    function counted() { return path().filter(function (x) { return x !== 'choose'; }); }
    function idx(step) { return counted().indexOf(step) + 1; }
    function go(step) { st.step = step; render(); focusTitle(); }
    function back() {
      var all = path(), prev = all[all.indexOf(st.step) - 1] || 'start';
      if (prev === 'start' || prev === 'choose') { st.mode = null; st.cls = null; }   // back to the start forgets the path taken
      if (prev === 'choose') { st.audience = null; st.organizer = false; }
      go(prev);
    }
    function actions() { var a = el('div', 'actions'); for (var i = 0; i < arguments.length; i++) a.appendChild(arguments[i]); return a; }
    function form(onSubmit) {
      var f = el('form', 'signup-form');
      f.setAttribute('method', 'post');   // never a GET: nothing typed can end up in a URL
      f.setAttribute('novalidate', '');
      f.addEventListener('submit', function (e) { e.preventDefault(); onSubmit(); });
      return f;
    }
    function field(label, hint, input) {
      var l = el('label', 'field'); l.appendChild(el('span', null, label)); l.appendChild(input);
      if (hint) l.appendChild(el('span', 'hint', hint));
      return l;
    }
    function select(name, options) {
      var sel = el('select'); sel.name = name;
      var o0 = el('option', null, SC.business.pick); o0.value = ''; sel.appendChild(o0);
      options.forEach(function (x) { var o = el('option', null, x); o.value = x; sel.appendChild(o); });
      return sel;
    }
    function input(type, name, auto) { var i = el('input'); i.type = type; i.name = name; if (auto) i.setAttribute('autocomplete', auto); return i; }
    function errorLine() { var p = el('p', 'form-error'); p.setAttribute('role', 'alert'); return p; }
    function stop(name, t, body) {   // the end of this path: no account
      st.step = 'stopped'; clear(box); head(t, 0); box.setAttribute('data-step', 'stopped');
      var s = el('div', 'state error'); s.setAttribute('role', 'alert'); s.setAttribute('data-state', name);
      s.appendChild(el('p', null, body)); s.appendChild(backLink()); box.appendChild(s); focusTitle();
    }
    function ended(step, name, t, body) {   // an end state that is not an error (pending / flagged verification)
      st.step = step; clear(box); head(t, 0); box.setAttribute('data-step', step);
      var s = el('div', 'state info'); s.setAttribute('role', 'status'); s.setAttribute('data-state', name);
      s.appendChild(el('p', null, body)); s.appendChild(backLink()); box.appendChild(s); focusTitle();
    }
    function done() {   // the end: with a back end the sign-in link went out (email / sign-in step); without one nothing is sent or kept
      st.step = 'done'; clear(box); head(AUTH ? S.sentTitle : S.soonTitle, 0); box.setAttribute('data-step', 'done');
      var s = el('div', 'state info'); s.setAttribute('role', 'status'); s.setAttribute('data-state', AUTH ? 'link-sent' : 'coming-soon');
      if (st.audience === 'business' && st.unlocked) {   // after a verified license: open the link, then the pricing shows
        s.appendChild(el('h2', null, W().nextTitle));
        var ol = el('ol', 'claim-steps'); W().nextSteps.forEach(function (x) { ol.appendChild(el('li', null, x)); }); s.appendChild(ol);
      }
      s.appendChild(el('p', null, AUTH ? (st.withPassword ? S.sentBodyUp : S.sentBody) : S.soonBody));
      if (AUTH && st.audience === 'business' && st.unlocked) s.appendChild(el('p', null, W().sentBusiness));
      if (st.mode === 'signup') s.appendChild(el('p', null, S.soonTheme));
      s.appendChild(backLink()); box.appendChild(s); focusTitle();
    }

    // ONE sender for both email steps. No back end: straight on (nothing is sent). With one: the submit button is disabled
    // while the request is out; only an accepted request moves on; a refused one (rate limit, bad address) or a network
    // failure shows S.sendFailed and lets the visitor try again.
    function send(f, err, email, meta, next, password) {
      if (password && AUTH && AUTH.signUpWithPassword) {   // sign-up WITH a password: the account is created with it and the project emails the confirmation link
        var bu = f.querySelector ? f.querySelector('[data-act="continue"]') : null; if (bu) bu.disabled = true; err.textContent = '';
        var failU = function () { if (bu) bu.disabled = false; err.textContent = S.sendFailed; err.setAttribute('data-reason', 'send-failed'); }, ru;
        try { ru = AUTH.signUpWithPassword(email, password, meta, signInReturn(win.location, win.FMW_CONFIG, wanted)); } catch (e) { return failU(); }
        return Promise.resolve(ru).then(function (r) { if (r && r.ok) { st.withPassword = true; next(); } else failU(); }, failU);
      }
      if (!(AUTH && AUTH.requestSignIn)) return next();
      var btn = f.querySelector ? f.querySelector('[data-act="continue"]') : null;
      if (btn) btn.disabled = true;
      err.textContent = '';
      var fail = function () { if (btn) btn.disabled = false; err.textContent = S.sendFailed; err.setAttribute('data-reason', 'send-failed'); };
      var res;
      try { res = AUTH.requestSignIn(email, meta, signInReturn(win.location, win.FMW_CONFIG, wanted)); } catch (e) { return fail(); }
      return Promise.resolve(res).then(function (r) { if (r && r.ok) next(); else fail(); }, fail);
    }
    function cleanUrl() { var l = win.location || {}; return String(l.href || '').split('#')[0]; }

    // Back from the emailed link as a business: re-check the license with the user's OWN token (records it for this account),
    // then ask the server for pricing. Only { allowed: true } from fmw.business_pricing() shows prices and payment links.
    function loadPricing(si) {
      var B = SC.business, tok = ret.token;
      var wait = el('p', 'muted', B.pricingLoading); wait.setAttribute('data-state', 'pricing-loading'); si.appendChild(wait);
      var recheck = ret.license ? Promise.resolve(AUTH.verifyLicense(tok, { licenseNumber: ret.license, legalName: ret.legalName, category: '' })).catch(function () { return null; }) : Promise.resolve(null);
      return recheck.then(function () { return AUTH.pricing(tok); }).then(function (r) { return r || {}; }, function () { return { allowed: false, reason: 'error' }; }).then(function (r) {
        if (wait.parentNode) wait.parentNode.removeChild(wait);
        if (r.allowed === true && r.pricing && Array.isArray(r.pricing.sections)) return showPricing(si, r.pricing);
        var errd = r.reason === 'error', appr = r.reason === 'approval';   // appr: licence checked, the team has not confirmed the claim yet
        var s = el('section', 'card'); s.setAttribute('data-state', errd ? 'pricing-error' : appr ? 'pricing-approval' : 'pricing-locked');
        s.appendChild(el('h2', null, errd ? B.pricingErrorTitle : appr ? B.pricingApprovalTitle : B.pricingLockedTitle)); s.appendChild(el('p', null, errd ? B.pricingErrorBody : appr ? B.pricingApprovalBody : B.pricingLockedBody));
        if (!appr) { var mail = el('a', 'btn ghost', B.contact); mail.href = B.contactHref; mail.setAttribute('data-act', 'contact'); s.appendChild(mail); }   // the error and locked cards say "contact us": now there is something to click (mailto only)
        si.appendChild(s); si.appendChild(backLink());
      });
    }
    function showPricing(si, P) {
      var B = SC.business, s = el('section', 'card pitch pricing'); s.setAttribute('data-state', 'pricing');
      box.setAttribute('data-step', 'pricing');
      s.appendChild(el('h2', null, B.pricingTitle)); s.appendChild(el('p', null, B.pricingIntro));
      P.sections.forEach(function (sec) {
        if (!sec || !Array.isArray(sec.items)) return;
        s.appendChild(el('h3', null, String(sec.title || '')));
        if (sec.intro) s.appendChild(el('p', 'muted', String(sec.intro)));
        var ul = el('ul', 'ranks plans');
        sec.items.forEach(function (it) {
          var li = el('li', 'plan'); li.appendChild(el('strong', null, String(it.name || ''))); li.appendChild(el('span', 'plan-price', ' ' + String(it.price || '')));
          // NO payment links are drawn, whatever the server sends: billing is by invoice (the contact link below)
          if (it.note) li.appendChild(el('p', 'muted', String(it.note)));
          ul.appendChild(li);
        });
        s.appendChild(ul);
      });
      if (/^mailto:[^\s"<>]+$/.test(String(P.contact || ''))) {   // the contact address comes with the pricing (server), mailto only
        var c = el('p', 'muted', B.pricingPay + ' '); var m = el('a', null, B.contact); m.href = P.contact; c.appendChild(m); s.appendChild(c);
      }
      si.appendChild(s); si.appendChild(backLink());
    }

    // the signed-in screen (back from an emailed link, or after a password sign-in): where the visitor stands, a link to the account, and the business pricing check for a business
    function signedInView(info) {
      ret = info;
      st.step = 'signed-in'; clear(box); head(S.inTitle, 0); box.setAttribute('data-step', 'signed-in');
      var si = el('div', 'state info'); si.setAttribute('role', 'status'); si.setAttribute('data-state', 'signed-in');
      si.appendChild(el('p', null, info.kind === 'business' ? S.inBodyBusiness : S.inBody));
      var acct = el('a', 'btn', S.accountLink); acct.href = returnHref((win.location && win.location.search) || '', win.FMW_CONFIG); si.appendChild(acct);
      box.appendChild(si);
      if (info.kind === 'services' && SVCS()) SVCS().signedIn(svcCtx(), info, si);   // send the application the sign-up carried, then say where it stands
      if (info.kind === 'business' && business && AUTH && typeof AUTH.pricing === 'function') { st.audience = 'business'; loadPricing(si); }
      else si.appendChild(backLink());
      focusTitle();
    }
    // the brand block above the sign-in forms (the Find My Weed logo on the brand band) and the "no account yet" link under them
    function brandBlock() { var brand = el('div', 'signin-brand'), lg = el('span', 'logo'); lg.appendChild(doc.createTextNode('Find My ')); lg.appendChild(el('span', null, 'Weed')); brand.appendChild(lg); brand.setAttribute('data-brand', 'fmw'); box.appendChild(brand); }
    function signupAlt() {
      var alt = el('p', 'signin-alt', S.noAccount + ' '), su = el('a', null, S.signUpLink); su.href = '#'; su.setAttribute('data-act', 'to-signup');
      su.addEventListener('click', function (ev) { if (ev && ev.preventDefault) ev.preventDefault(); st.mode = 'signup'; st.plain = false; if (st.preset && st.audience === 'business') { go('bizform'); } else { st.audience = business ? null : 'customer'; st.organizer = false; go(business ? 'choose' : 'start'); } });
      alt.appendChild(su); box.appendChild(alt);
    }
    // keep a session (password sign-in, recovery): the persistent store when it works, else the per-tab token (same as the emailed link's return)
    function keepSession(sess, tok) {
      var kept = false;
      try { if (sess && win.FMW_SESSION_STORE && win.FMW_SESSION_STORE.save) kept = win.FMW_SESSION_STORE.save(sess.access, sess.refresh, sess.expiresIn); } catch (e) { kept = false; }
      try { if (!kept && tok && win.sessionStorage) win.sessionStorage.setItem('fmw_token', tok); } catch (e) { /* no storage */ }
    }

    // Services (site.json "services", default false): the context the Services path draws with (js/services-signup.js). Inert unless the flag is on AND that script is loaded.
    var SVCS = function () { return CFG.services === true && win.FMW_SERVICES_SIGNUP ? win.FMW_SERVICES_SIGNUP : null; };
    function svcCtx() { return { doc: doc, win: win, box: box, st: st, S: S, el: el, button: button, field: field, input: input, form: form, errorLine: errorLine, actions: actions, head: head, idx: idx, go: go, back: back, stop: stop, send: send, PWU: PWU, emailOk: emailOk, eligibility: eligibility, fmt: fmt, todayParts: todayParts }; }

    var VIEWS = {
      choose: function () {
        head(S.chooseTitle, idx('choose'));
        box.appendChild(el('p', 'muted', S.chooseIntro));
        var c = el('div', 'choices');
        [['customer', S.chooseCustomer, S.chooseCustomerHint], ['business', S.chooseBusiness, S.chooseBusinessHint], ['organizer', S.chooseOrganizer, S.chooseOrganizerHint]].forEach(function (x) {
          var link = x[0] === 'business' && st.mode !== 'signin';   // the Business card is a real link to the SAME path as List Your Business: signup?as=business (opens on the 21+ check, no intro screen)
          var b = link ? el('a', 'choice') : button(null, x[0], 'choice');
          if (link) { b.href = 'signup?as=business'; b.setAttribute('data-act', x[0]); }
          b.appendChild(el('strong', null, x[1])); b.appendChild(el('span', null, x[2]));
          b.addEventListener('click', function () { st.audience = x[0] === 'organizer' ? 'business' : x[0]; st.organizer = x[0] === 'organizer'; go(st.mode === 'signin' ? 'signin' : 'start'); });
          c.appendChild(b);
        });
        if (st.mode !== 'signin' && SVCS()) SVCS().addChoice(c, svcCtx());   // the third card: Services (flag-gated)
        box.appendChild(c);
        // already have an account: the branded sign-in page (the plain sign-in has no account type: the link works for every kind)
        var al = el('p', 'signin-alt', S.haveAccount + ' '), asi = el('a', null, S.signInLink); asi.href = '#'; asi.setAttribute('data-act', 'to-signin');
        asi.addEventListener('click', function (ev) { if (ev && ev.preventDefault) ev.preventDefault(); st.mode = 'signin'; st.audience = 'customer'; st.organizer = false; st.plain = true; go('signin'); });
        al.appendChild(asi); box.appendChild(al);
      },
      start: function () {
        var w = W();
        head(w.startTitle, idx('start'));
        box.appendChild(el('p', 'muted', st.audience === 'customer' && win.FMW_CONFIG && win.FMW_CONFIG.orderAhead === true && w.startIntroOrderAhead ? w.startIntroOrderAhead : w.startIntro));   // "order ahead" is named only while site.json orderAhead is on
        if (st.audience === 'business') {   // the process only: no plans or prices before a verified license
          var how = el('section', 'card'); how.appendChild(el('h2', null, w.howTitle));
          var ol = el('ol', 'claim-steps'); w.how.forEach(function (x) { ol.appendChild(el('li', null, x)); }); how.appendChild(ol); box.appendChild(how);
        }
        var create = button(w.create, 'create'), signin = button(w.signIn, 'signin', 'btn ghost');
        create.addEventListener('click', function () { st.mode = 'signup'; go(st.audience === 'business' ? 'bizform' : 'eligibility'); });
        signin.addEventListener('click', function () { st.mode = 'signin'; go('signin'); });
        box.appendChild(actions(create, signin));
        if (business) { var b = button(S.back, 'back', 'btn ghost'); b.addEventListener('click', back); box.appendChild(actions(b)); }
      },
      eligibility: function () {
        var w = W(), aud = st.audience;
        head(w.eligTitle, idx('eligibility'));
        var f = form(submit), err = errorLine();
        f.appendChild(el('p', null, w.eligRule));
        var dob = input('date', 'dob', 'bday');
        dob.setAttribute('max', fmt(todayParts()));
        dob.setAttribute('required', '');
        f.appendChild(field(S.dobLabel, S.dobHint, dob));
        var med = null, medRow = null;
        if (aud === 'customer') {   // the medical question exists on the customer path only, shown for ages 18 to 20
          med = input('checkbox', 'medical'); medRow = el('label', 'check'); medRow.appendChild(med); medRow.appendChild(el('span', null, w.medicalLabel));
          medRow.hidden = true; f.appendChild(medRow);
          var sync = function () { medRow.hidden = !asksMedical(dob.value, aud); if (medRow.hidden) med.checked = false; };
          dob.addEventListener('input', sync); dob.addEventListener('change', sync);
        }
        f.appendChild(err);
        var bk = button(S.back, 'back', 'btn ghost'); bk.addEventListener('click', back);
        f.appendChild(actions(button(S.next, 'continue', 'btn', 'submit'), bk));
        box.appendChild(f);
        function submit() {
          var r = eligibility(dob.value, !!(med && med.checked), aud);
          if (r.ok) { st.cls = r.cls; return go('email'); }
          if (r.reason === 'under-18') return stop('under-18', S.under18Title, S.under18Body);
          if (r.reason === 'business-under-21') return stop('business-under-21', w.under21Title, w.under21Body);
          if (medRow) medRow.hidden = !asksMedical(dob.value, aud);
          err.textContent = r.reason === 'dob-missing' ? S.dobMissing : r.reason === 'need-medical' ? w.needMedical : S.dobInvalid;
          err.setAttribute('data-reason', r.reason);
        }
      },
      email: function () {
        var w = W();
        head(w.emailTitle, idx('email'));
        var f = form(submit), err = errorLine(), em = input('email', 'email', 'email');
        if (st.cls === 'medical_18_20') { var n = el('p', 'note-line', w.medicalOnly); n.setAttribute('data-state', 'medical-only'); f.appendChild(n); }
        if (st.audience === 'business' && st.unlocked) { var v = el('p', 'note-line', w.verifiedNote); v.setAttribute('data-state', 'license-verified'); f.appendChild(v); }
        f.appendChild(field(S.emailLabel, S.emailHintUp, em));
        var pw = PWU.field(doc, { name: 'password', label: S.pwNew, autocomplete: 'new-password', strength: true }); f.appendChild(pw.wrap);
        f.appendChild(err);
        var bk = button(S.back, 'back', 'btn ghost'); bk.addEventListener('click', back);
        f.appendChild(actions(button(S.next, 'continue', 'btn', 'submit'), bk));
        box.appendChild(f);
        function submit() {
          if (!emailOk(em.value)) { err.textContent = S.emailBad; return; }
          if (PWU.problem(pw.input.value)) { err.textContent = S.pwShort; return; }
          // with a back end: the email-first sign-in link, ALWAYS tagged app = 'findmyweed' (js/fmw-auth.js) so the
          // account never becomes a member of the host site. Without one: nothing is sent. The next step shows only after
          // the project ACCEPTED the request: a refused or failed send stays here and says so (never a false "check your email").
          var meta = { kind: st.audience === 'business' ? 'business' : 'customer', medical_only: st.cls === 'medical_18_20' };
          if (st.audience === 'business' && st.unlocked && st.lic) { meta.license = st.lic.licenseNumber; meta.legal_name = st.lic.legalName; }
          send(f, err, em.value.trim(), meta, function () { go('theme'); }, pw.input.value);
        }
      },
      theme: function () {   // ALWAYS the last step; js/theme.js applies and keeps the choice
        head(S.themeTitle, idx('theme'));
        var T = win.FMW_THEME, cur = T && T.current ? T.current() : 'light';
        var f = form(done), fs = el('fieldset', 'theme-pick');
        f.appendChild(el('p', null, S.themeIntro));
        fs.appendChild(el('legend', null, S.themeLegend));
        [['light', S.themeLight], ['dark', S.themeDark]].forEach(function (x) {
          var r = input('radio', 'theme'); r.value = x[0]; r.checked = cur === x[0];
          r.addEventListener('change', function () { if (r.checked && T && T.set) T.set(x[0]); });
          var l = el('label', 'chip'); l.appendChild(r); l.appendChild(el('span', null, x[1])); fs.appendChild(l);
        });
        f.appendChild(fs);
        var bk = button(S.back, 'back', 'btn ghost'); bk.addEventListener('click', back);
        f.appendChild(actions(button(S.finish, 'finish', 'btn', 'submit'), bk));
        box.appendChild(f);
      },
      svcform: function () { if (SVCS()) SVCS().view(svcCtx()); else { st.audience = null; st.step = 'choose'; render(); } },   // Services: ONE form (js/services-signup.js)
      bizform: function () {   // business: ONE form (Leafly style): the 21+ confirmation, the license details and the contact email on one screen; the license is checked, THEN the sign-in link is sent
        var w = W();
        head(w.startTitle, idx('bizform'));
        var f = form(submit), err = errorLine();
        box.appendChild(el('p', 'muted', w.startIntro));
        var dob = input('date', 'dob', 'bday'); dob.setAttribute('max', fmt(todayParts())); dob.setAttribute('required', '');
        var name = input('text', 'legalName', 'organization'), num = input('text', 'licenseNumber', 'off');
        if (claimLic && !st.organizer) {   // claiming a specific listing: the number is fixed (the check and the claim use exactly this license)
          num.value = claimLic; num.readOnly = true; num.setAttribute('readonly', 'readonly'); num.setAttribute('data-locked', 'claim');
          box.appendChild(el('p', 'note-line', w.claimingNote(claimLic))).setAttribute('data-state', 'claiming-listing');
        }
        var type = select('licenseType', st.organizer ? [w.organizerType] : w.licenseTypes), state = select('licenseState', w.licenseStates);
        if (st.organizer) { type.value = w.organizerType; type.setAttribute('disabled', 'disabled'); }   // an organizer account is for the Event organizer license only: the type is fixed, not chosen
        var em = input('email', 'email', 'email');
        function section(title, fields) { var fs = el('fieldset', 'biz-sec'); fs.appendChild(el('legend', null, title)); fields.forEach(function (x) { fs.appendChild(x); }); f.appendChild(fs); }
        // same three groups, in the same order, as the big directories' "add a business" page: Contact, Business, License
        var bpw = PWU.field(doc, { name: 'password', label: S.pwNew, autocomplete: 'new-password', strength: true });
        section(w.secContact, [field(S.emailLabel, S.emailHintUp, em), bpw.wrap, field(S.dobLabel, w.eligRule, dob)]);
        section(w.secBusiness, [field(w.legalName, null, name), field(w.licenseType, null, type)]);
        section(w.secLicense, [field(w.licenseNumber, w.licenseNumberHint, num), field(w.licenseState, null, state)]);
        f.appendChild(err);
        var si = button(w.signIn, 'signin', 'btn ghost'); si.addEventListener('click', function () { st.mode = 'signin'; go('signin'); });
        f.appendChild(actions(button(w.verify, 'continue', 'btn', 'submit'), si, backLink()));
        var card = el('div', 'biz-form-card'); card.appendChild(f); box.appendChild(card);
        if (AUTH && typeof AUTH.licenseTicket === 'function' && !(AUTH.token && AUTH.token()) && !st.licTicket) AUTH.licenseTicket().then(function (t) { if (t) st.licTicket = t; }, function () {});
        function submit() {
          var ag = eligibility(dob.value, false, 'business');
          if (!ag.ok) {
            if (ag.reason === 'business-under-21') return stop('business-under-21', w.under21Title, w.under21Body);
            err.textContent = ag.reason === 'dob-missing' ? S.dobMissing : S.dobInvalid; err.setAttribute('data-reason', ag.reason); return;
          }
          st.cls = ag.cls;
          var bad = !name.value.trim() ? w.errLegalName : !licenseOk(num.value) ? w.errLicense : st.organizer && !ORGANIZER_LICENSE.test(num.value.trim()) ? w.errOrganizerLicense : !type.value ? w.errType : !state.value ? w.errState : !emailOk(em.value) ? S.emailBad : PWU.problem(bpw.input.value) ? S.pwShort : '';
          if (bad) { err.textContent = bad; return; }
          var d = { legalName: name.value.trim(), licenseNumber: num.value.trim().toUpperCase(), licenseType: st.organizer ? w.organizerType : type.value, state: state.value, category: '' };
          var btn = f.querySelector ? f.querySelector('[data-act="continue"]') : null;
          // a verified answer goes on to the email step (still NO prices: they need the confirmed email too, and come from the
          // server); flagged / not found = checked by hand; a network or server failure stays here and can be tried again;
          // anything else = pending
          var handle = function (r) {
            r = r || {};
            if (r.status === 'error') { if (btn) btn.disabled = false; err.textContent = w.checkFailed; err.setAttribute('data-reason', 'check-failed'); return; }
            if (r.status === 'verified') {
              st.unlocked = true; st.lic = { licenseNumber: d.licenseNumber, legalName: d.legalName };
              // the license checked out: NOW (and only now) the sign-in link goes to the email typed above
              var meta = { kind: 'business', medical_only: false, license: d.licenseNumber, legal_name: d.legalName };
              return send(f, err, em.value.trim(), meta, function () { go('theme'); }, bpw.input.value);
            }
            // an unknown number is NOT "checked by hand": the register has no such license, so say so and keep the form (nothing is sent, nothing is saved) so a typo can be fixed
            if (r.status === 'not_found') { if (btn) btn.disabled = false; err.textContent = w.errNotFound; err.setAttribute('data-reason', 'license-not-found'); return; }
            if (r.status === 'flagged') return ended('flagged', 'license-flagged', w.flaggedTitle, w.flaggedBody);
            ended('pending', 'verification-pending', w.pendingTitle, w.pendingBody);   // the stub: always
          };
          var run = function (payload) {
            var res;
            try { res = verify(payload); } catch (e) { return handle({ status: 'error' }); }
            if (res && typeof res.then === 'function') { err.textContent = ''; if (btn) btn.disabled = true; res.then(handle, function () { handle({ status: 'error' }); }); }
            else handle(res);
          };
          // anonymous check: the server wants a signed ticket that is a few seconds old. A person filling the form is past that;
          // a missing or expired ticket is a retryable error, never a "check by hand" screen.
          if (AUTH && typeof AUTH.licenseTicket === 'function' && !(AUTH.token && AUTH.token())) {
            var begin = function (t, refreshed) {
              if (!t || !t.value) { err.textContent = w.checkFailed; err.setAttribute('data-reason', 'check-failed'); return; }
              st.licTicket = t;
              var ts = Number(String(t.value).split('.')[0]), age = isFinite(ts) ? Math.floor(Date.now() / 1000) - ts : 0;
              if (age > 7200) { st.licTicket = null; if (refreshed) { err.textContent = w.checkFailed; err.setAttribute('data-reason', 'check-failed'); return; } return AUTH.licenseTicket().then(function (n) { begin(n, true); }, function () { err.textContent = w.checkFailed; err.setAttribute('data-reason', 'check-failed'); }); }
              var wait = Math.max(0, 3500 - (Date.now() - t.at));
              if (age < 3 && isFinite(ts)) wait = Math.max(wait, (ts + 4) * 1000 - Date.now());
              if (wait > 15000) { err.textContent = w.checkFailed; err.setAttribute('data-reason', 'check-failed'); return; }
              if (btn) btn.disabled = true;
              (root.setTimeout || setTimeout)(function () { run(Object.assign({}, d, { ticket: t.value })); }, wait);
            };
            if (st.licTicket) begin(st.licTicket, false);
            else AUTH.licenseTicket().then(function (t) { begin(t, false); }, function () { err.textContent = w.checkFailed; err.setAttribute('data-reason', 'check-failed'); });
          } else run(d);
        }
      },
      signin: function () {   // PASSWORD sign-in: email + password; the emailed link stays as the alternative
        var w = W();
        head(w.signInTitle, st.plain ? 0 : idx('signin'));   // the plain sign-in is ONE screen: no step count
        brandBlock();
        var f = form(submit), err = errorLine(), em = input('email', 'email', 'email');
        f.appendChild(field(S.emailLabel, null, em));
        var pw = PWU.field(doc, { name: 'password', label: S.pwLabel, autocomplete: 'current-password' }); f.appendChild(pw.wrap);
        f.appendChild(err);
        f.appendChild(actions(button(S.signInBtn, 'continue', 'btn', 'submit')));
        var fg = el('p', 'signin-links'), a1 = el('a', null, S.forgot), a2 = el('a', null, S.linkInstead);
        [[a1, 'forgot', 'forgot'], [a2, 'link-instead', 'linksignin']].forEach(function (x) { x[0].href = '#'; x[0].setAttribute('data-act', x[1]); x[0].addEventListener('click', function (ev) { if (ev && ev.preventDefault) ev.preventDefault(); go(x[2]); }); });
        fg.appendChild(a1); fg.appendChild(doc.createTextNode(' · ')); fg.appendChild(a2); f.appendChild(fg);
        box.appendChild(f);
        signupAlt();
        function submit() {
          if (!emailOk(em.value)) { err.textContent = S.emailBad; return; }
          if (!String(pw.input.value || '')) { err.textContent = S.pwBad; return; }
          if (!(AUTH && AUTH.signInWithPassword)) return done();   // no back end: nothing is sent (same as the link flow)
          var btn = f.querySelector ? f.querySelector('[data-act="continue"]') : null; if (btn) btn.disabled = true; err.textContent = '';
          var fail = function (m, why) { if (btn) btn.disabled = false; err.textContent = m; err.setAttribute('data-reason', why); }, res;
          try { res = AUTH.signInWithPassword(em.value.trim(), pw.input.value); } catch (e) { return fail(S.sendFailed, 'send-failed'); }
          Promise.resolve(res).then(function (r) {
            if (r && r.ok && r.session) { keepSession(r.session, r.session.access); pw.input.value = ''; signedInView(linkReturn('#access_token=' + encodeURIComponent(r.session.access)) || { ok: true, kind: 'customer', token: r.session.access }); return; }
            if (r && r.code === 'unconfirmed') return fail(S.unconfirmed, 'unconfirmed');
            if (r && r.code === 'invalid') return fail(S.badLogin, 'bad-login');
            fail(S.sendFailed, 'send-failed');
          }, function () { fail(S.sendFailed, 'send-failed'); });
        }
      },
      linksignin: function () {   // the existing passwordless flow, as the alternative
        var w = W();
        head(S.linkTitle, 0);
        brandBlock();
        var f = form(submit), err = errorLine(), em = input('email', 'email', 'email');
        f.appendChild(field(S.emailLabel, S.emailHint, em));
        f.appendChild(err);
        var bk = button(S.backToSignin, 'back', 'btn ghost'); bk.addEventListener('click', function () { go('signin'); });
        f.appendChild(actions(button(S.sendLink, 'continue', 'btn', 'submit'), bk));
        box.appendChild(f);
        function submit() {
          if (!emailOk(em.value)) { err.textContent = S.emailBad; return; }
          send(f, err, em.value.trim(), { kind: st.audience === 'business' ? 'business' : 'customer' }, done);
        }
      },
      forgot: function () {   // "Forgot password?": the project emails a recovery link back to this page
        head(S.forgotTitle, 0);
        brandBlock();
        var f = form(submit), err = errorLine(), em = input('email', 'email', 'email');
        f.appendChild(el('p', 'muted', S.forgotIntro)); f.appendChild(field(S.emailLabel, null, em)); f.appendChild(err);
        var bk = button(S.backToSignin, 'back', 'btn ghost'); bk.addEventListener('click', function () { go('signin'); });
        f.appendChild(actions(button(S.forgotSend, 'continue', 'btn', 'submit'), bk));
        box.appendChild(f);
        function submit() {
          if (!emailOk(em.value)) { err.textContent = S.emailBad; return; }
          if (!(AUTH && AUTH.requestPasswordReset)) return done();
          var btn = f.querySelector ? f.querySelector('[data-act="continue"]') : null; if (btn) btn.disabled = true; err.textContent = '';
          var fail = function () { if (btn) btn.disabled = false; err.textContent = S.sendFailed; err.setAttribute('data-reason', 'send-failed'); }, res;
          try { res = AUTH.requestPasswordReset(em.value.trim(), signInReturn(win.location, win.FMW_CONFIG, wanted)); } catch (e) { return fail(); }
          Promise.resolve(res).then(function (r) {
            if (!(r && r.ok)) return fail();
            st.step = 'forgot-sent'; clear(box); head(S.sentTitle, 0); box.setAttribute('data-step', 'forgot-sent');   // the same words whether or not the address has an account
            var s = el('div', 'state info'); s.setAttribute('role', 'status'); s.setAttribute('data-state', 'reset-sent'); s.appendChild(el('p', null, S.forgotSent)); s.appendChild(backLink()); box.appendChild(s); focusTitle();
          }, fail);
        }
      },
      reset: function () {   // the recovery link's landing (or a staff invite's): choose a password (the session's token is in memory only)
        head(st.invite ? S.inviteTitle : S.resetTitle, 0);
        brandBlock();
        var f = form(submit), err = errorLine(), pw = PWU.field(doc, { name: 'newpassword', label: S.pwNew, autocomplete: 'new-password', strength: true });
        if (st.invite) f.appendChild(el('p', 'muted', S.inviteIntro));
        f.appendChild(pw.wrap); f.appendChild(err); f.appendChild(actions(button(st.invite ? S.inviteSet : S.resetSet, 'continue', 'btn', 'submit')));
        box.appendChild(f);
        function submit() {
          if (PWU.problem(pw.input.value)) { err.textContent = S.pwShort; return; }
          var btn = f.querySelector ? f.querySelector('[data-act="continue"]') : null; if (btn) btn.disabled = true; err.textContent = '';
          var fail = function () { if (btn) btn.disabled = false; err.textContent = S.resetFail; err.setAttribute('data-reason', 'reset-failed'); }, res;
          try { res = AUTH.updatePassword(st.resetToken, pw.input.value); } catch (e) { return fail(); }
          Promise.resolve(res).then(function (r) {
            if (!(r && r.ok)) return fail();
            pw.input.value = ''; st.step = 'reset-done'; clear(box); head(st.invite ? S.inviteTitle : S.resetTitle, 0); box.setAttribute('data-step', 'reset-done');
            var s = el('div', 'state info'); s.setAttribute('role', 'status'); s.setAttribute('data-state', 'reset-done'); s.appendChild(el('p', null, st.invite ? S.inviteDone : S.resetDone));
            // an invited business goes straight to its dashboard (the link is also on screen); anyone else gets the account link
            var acct = el('a', 'btn', st.invite ? S.dashboardLink : S.accountLink); acct.href = st.invite ? 'account#business' : returnHref((win.location && win.location.search) || '', win.FMW_CONFIG); acct.setAttribute('data-act', st.invite ? 'to-dashboard' : 'to-account'); s.appendChild(acct); box.appendChild(s); focusTitle();
            if (st.invite && typeof acct.click === 'function') acct.click();
          }, fail);
        }
      }
    };
    function render() {
      clear(box);
      box.setAttribute('data-step', st.step);
      box.setAttribute('data-audience', st.audience || '');
      VIEWS[st.step]();
    }

    if (!accounts) {   // the switch is OFF: no sign-up UI at all
      head(S.offTitle, 0);
      var off = el('div', 'state info'); off.setAttribute('data-state', 'accounts-off');
      off.appendChild(el('p', null, S.offBody)); off.appendChild(backLink());
      box.setAttribute('data-step', 'off'); box.appendChild(off);
      return st;
    }
    if (ret) {   // back from the emailed link: drop the token / error from the URL, then say where the visitor stands
      // the session is KEPT across tab closes (js/session-store.js: persistent "fmw_session" with the refresh token), for account.html and the header.
      // Without the store or usable storage it falls back to the old per-tab token.
      var tok = ret.ok && AUTH && AUTH.token ? AUTH.token() : null, sess = ret.ok && AUTH && AUTH.session ? AUTH.session() : null;
      keepSession(sess, tok);
      try { if (win.history && win.history.replaceState) win.history.replaceState(null, '', cleanUrl()); } catch (e) { /* the hash stays; nothing else */ }
      if (ret.ok && (ret.type === 'recovery' || ret.type === 'invite') && AUTH && AUTH.updatePassword) {   // the recovery link or a staff invite: signed in, and asked for a (new) password (the token stays in memory)
        st.resetToken = tok; st.invite = ret.type === 'invite'; st.audience = 'customer'; st.plain = true; st.mode = 'signin'; st.step = 'reset'; render(); focusTitle(); return st;
      }
      if (ret.ok) { signedInView(ret); return st; }
      st.step = 'link-error'; clear(box); head(S.linkBadTitle, 0); box.setAttribute('data-step', 'link-error');
      var le = el('div', 'state error'); le.setAttribute('role', 'alert'); le.setAttribute('data-state', 'link-error');
      le.appendChild(el('p', null, S.linkBadBody));
      var again = button(S.linkAgain, 'again'); again.addEventListener('click', function () { st.mode = 'signin'; if (!st.audience) { st.audience = 'customer'; st.plain = true; } go('signin'); });
      le.appendChild(actions(again, backLink())); box.appendChild(le); focusTitle();
      return st;
    }
    if (business && (wanted || wantedOrg)) { st.audience = 'business'; st.preset = true; st.organizer = wantedOrg; }   // "List Your Business" opens the business path directly; no choose screen, so it starts at step 1
    if (business && wantedSvc && SVCS()) { st.audience = 'services'; st.preset = true; st.mode = 'signup'; }
    if (business && wantedCust && !wanted && !wantedOrg && !wantedSvc && !wantSignin) { st.audience = 'customer'; st.preset = true; }   // no choose screen: the customer path starts at Step 1
    if (wantSignin) { st.mode = 'signin'; if (!wanted && !wantedOrg) { st.audience = 'customer'; st.plain = true; } }   // a plain ?mode=signin is the branded sign-in page, not the account-type chooser
    if (st.preset && st.audience === 'business' && st.mode !== 'signin') st.mode = 'signup';
    st.step = st.audience ? (st.mode === 'signin' ? 'signin' : st.preset && st.audience === 'business' ? 'bizform' : st.preset && st.audience === 'services' ? 'svcform' : 'start') : 'choose';
    render();
    return st;
  }
  function fmt(t) { var p = function (n) { return (n < 10 ? '0' : '') + n; }; return t.y + '-' + p(t.m) + '-' + p(t.d); }

  var api = { ORGANIZER_LICENSE: ORGANIZER_LICENSE, signInReturn: signInReturn, returnHref: returnHref, linkReturn: linkReturn, eligibility: eligibility, asksMedical: asksMedical, steps: steps, emailOk: emailOk, licenseOk: licenseOk, phoneOk: phoneOk, parseDate: parseDate, ageOn: ageOn, todayParts: todayParts };
  if (typeof module !== 'undefined' && module.exports) module.exports = Object.assign({ app: app, verifyStub: verifyStub }, api);
  else {
    root.FMW_SIGNUP = api;   // the pure rules only: the page itself is never handed a verifier
    if (root.document && root.document.getElementById('signup')) app(root.document, root);
  }
})(typeof window !== 'undefined' ? window : globalThis);
