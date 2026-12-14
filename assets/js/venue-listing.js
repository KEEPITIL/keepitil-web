/* KEEPITIL venue listing: booking routing, feature gates and the claim flow for /venue.
 * Loaded by venue.html next to venue-main.js. Everything here runs ONLY when venue-main.js has LISTING_CONTROLS=true; that flag stays false until the
 * listing DB change (side-session-notes venue-listing-DRAFT.sql) is applied. With the flag off none of these functions is called.
 *
 * Joe's rules (2026-12-13): the public listing is never gated on payment. Bookings go to the venue: request a quote by default; no email -> show the
 * phone; neither -> hide the form. Reviews and ask-the-venue stay OFF until the listing is claimed and verified. Claim = proof first (email at the venue's
 * own website domain, a code to the listed phone, or a token on the listed site), then Stripe web checkout, then control. No KEEPITIL payments for bookings.
 * No fee is stored here: the plan prices shown are Joe's ($10 / month, $100 / year) and the real amounts come from the Stripe prices.
 */
(function (root) {
  'use strict';

  /* ---------- pure rules (unit-tested) ---------- */
  function website(v) { var s = (v && v.socials) || {}; return typeof s.website === 'string' ? s.website : ''; }
  function domainOf(url) {
    return String(url || '').trim().toLowerCase().replace(/^[a-z]+:\/\/(www\.)?/, '').replace(/[\/:?#].*$/, '');
  }
  function digits(p) { return String(p || '').replace(/\D/g, ''); }
  /* how the page takes a request: 'form' (venue email on file) | 'phone' (phone only) | 'hidden' (neither). Unknown mode = hidden: never invent a route. */
  function bookingView(v) {
    var m = v && v.booking_mode;
    return m === 'email' ? 'form' : m === 'phone' ? 'phone' : 'hidden';
  }
  /* prices are shown only when the owner chose "rates"; the default is "request a quote" */
  function showRates(v) { return !!v && v.rate_mode === 'rates'; }
  function featuresFrom(f) { f = f || {}; return { reviews: f.reviews === true, ask: f.ask === true, plan: f.plan === 'paid' ? 'paid' : 'free', verified: f.verified === true }; }
  /* which proofs this listing can offer, from what it publishes. phoneCodes stays false until an SMS sender exists. */
  function claimMethods(v, opts) {
    var out = [];
    if (website(v)) { out.push('domain_email'); out.push('site_code'); }
    if (v && v.phone && opts && opts.phoneCodes) out.push('phone_code');
    return out;
  }
  function emailMatchesSite(email, v) {
    var d = domainOf(email.split('@')[1] || ''), w = domainOf(website(v));
    return !!d && !!w && d === w;
  }
  function checkoutUrlOk(u) { return typeof u === 'string' && /^https:\/\/checkout\.stripe\.com\//.test(u); }
  var PLANS = [['monthly', '$10 / month'], ['yearly', '$100 / year']];

  /* ---------- page wiring ---------- */
  function gone(el) { if (el && el.parentNode) el.parentNode.removeChild(el); }
  function hide(el) { if (el) el.style.display = 'none'; }

  function applyBooking(doc, v) {
    var view = bookingView(v);
    var quick = doc.querySelectorAll('#vQuick .q .val');
    if (view === 'form') return;
    var sec = doc.getElementById('bookSec');
    var cta = doc.querySelector('.v-cta .btn.prim');
    gone(doc.getElementById('sticky'));
    if (view === 'hidden') {
      gone(sec); gone(cta);
      if (quick[2]) quick[2].textContent = 'Contact the venue directly';
      return;
    }
    /* phone only: the form is replaced by the number, nothing is sent through KEEPITIL */
    if (sec) {
      var card = sec.querySelector('.card'); var h = sec.querySelector('h2');
      if (h) h.textContent = 'Request a quote';
      if (card) {
        card.textContent = '';
        var p = doc.createElement('p'); p.style.margin = '0 0 10px'; p.textContent = 'This venue takes quote requests by phone.'; card.appendChild(p);
        var a = doc.createElement('a'); a.className = 'btn prim'; a.href = 'tel:' + digits(v.phone).replace(/^(\d{10})$/, '+1$1'); a.textContent = 'Call ' + v.phone; card.appendChild(a);
      }
    }
    if (cta) { cta.textContent = 'Call for a quote'; cta.removeAttribute('data-click'); cta.addEventListener('click', function () { var s = doc.getElementById('bookSec'); if (s && s.scrollIntoView) s.scrollIntoView({ behavior: 'smooth' }); }); }
    if (quick[2]) quick[2].textContent = 'Call ' + v.phone;
  }

  function applyRates(doc, v) {
    if (showRates(v)) return;
    var prices = doc.querySelectorAll('#vRooms .price'); for (var i = 0; i < prices.length; i++) gone(prices[i]);
    var quick = doc.querySelectorAll('#vQuick .q .val'); if (quick[1]) quick[1].textContent = 'Request a quote';
    var rt = doc.getElementById('vRental'); if (rt && !showRates(v)) rt.textContent = '';
  }

  /* Reviews + ask are OFF first and switched on only when the server says the listing is paid, claimed and verified. */
  function sectionOf(el) { while (el && !(el.classList && el.classList.contains('sec'))) el = el.parentNode; return el; }
  function applyFeatures(doc, v, ctx) {
    var rev = sectionOf(doc.getElementById('vReviews')), ask = doc.getElementById('askSec'), askBtn = doc.querySelector('.v-cta .btn.neon');
    var off = [rev, ask, askBtn]; off.forEach(hide);
    if (!ctx || !ctx.SB) return Promise.resolve(featuresFrom(null));
    return Promise.resolve(ctx.SB.rpc('listing_features', { p_kind: 'venue', p_slug: v.slug })).then(function (r) {
      var f = featuresFrom(r && r.data);
      if (f.reviews && rev) rev.style.display = '';
      if (f.ask) { if (ask) ask.style.display = ''; if (askBtn) askBtn.style.display = ''; }
      return f;
    }).catch(function () { return featuresFrom(null); });
  }

  /* ---------- claim dialog ---------- */
  function el(doc, tag, props, kids) {
    var n = doc.createElement(tag); props = props || {};
    Object.keys(props).forEach(function (k) { if (k === 'text') n.textContent = props[k]; else if (k === 'class') n.className = props[k]; else n.setAttribute(k, props[k]); });
    (kids || []).forEach(function (c) { n.appendChild(c); });
    return n;
  }
  function openClaim(v, ctx) {
    var doc = ctx.doc || document, SB = ctx.SB, fnBase = ctx.fnBase, kind = ctx.kind === 'brand' ? 'brand' : 'venue';
    var old = doc.getElementById('claimDlg'); gone(old);
    var wrap = el(doc, 'div', { id: 'claimDlg', role: 'dialog', 'aria-modal': 'true', 'aria-label': 'Claim ' + v.name });
    wrap.style.cssText = 'position:fixed;inset:0;z-index:100000;background:rgba(0,0,0,.72);display:flex;align-items:center;justify-content:center;padding:16px';
    var box = el(doc, 'div', { class: 'card' }); box.style.cssText = 'max-width:460px;width:100%;max-height:90vh;overflow:auto';
    wrap.appendChild(box); doc.body.appendChild(wrap);
    function close() { gone(wrap); }
    function msg(t, bad) { var m = box.querySelector('.cmsg'); if (!m) { m = el(doc, 'div', { class: 'msg cmsg' }); box.appendChild(m); } m.className = 'msg cmsg ' + (bad ? 'err' : 'ok'); m.textContent = t || ''; }
    function head(t, sub) { box.textContent = ''; box.appendChild(el(doc, 'h2', { text: t })); if (sub) box.appendChild(el(doc, 'p', { class: 'mini', text: sub })); }
    function btn(t, fn, cls) { var b = el(doc, 'button', { type: 'button', class: cls || 'btn prim', text: t }); b.addEventListener('click', fn); return b; }
    function closeBtn() { return btn('Close', close, 'btn'); }
    function call(name, args) { return Promise.resolve(SB.rpc(name, args)).then(function (r) { if (r && r.error) throw r.error; return r && r.data; }); }
    function authedPost(path, body) {
      return SB.auth.getSession().then(function (s) {
        var tok = s && s.data && s.data.session && s.data.session.access_token; if (!tok) throw new Error('Sign in first.');
        return fetch(fnBase + path, { method: 'POST', headers: { 'content-type': 'application/json', authorization: 'Bearer ' + tok }, body: JSON.stringify(body) });
      }).then(function (r) { return r.json().then(function (j) { if (!r.ok) throw new Error((j && j.error) || 'Request failed'); return j; }); });
    }

    function stepPay(claimId) {
      head('Choose your plan', 'Proof done. A paid listing unlocks editing, photos, rates or quote, and where requests go. Your public page stays up either way.');
      PLANS.forEach(function (p) {
        box.appendChild(btn(p[1], function () {
          msg('Opening checkout…');
          authedPost('/listing-checkout', { claim_id: claimId, plan: p[0], kind: kind, slug: v.slug }).then(function (j) {
            if (!checkoutUrlOk(j && j.url)) throw new Error('Checkout is not available yet.');
            (ctx.go || function (u) { root.location.href = u; })(j.url);
          }).catch(function (e) { msg(e.message || 'Could not start checkout.', true); });
        }));
      });
      box.appendChild(closeBtn());
    }
    function stepCode(claimId, how) {
      head('Enter your code', how);
      var inp = el(doc, 'input', { type: 'text', inputmode: 'numeric', autocomplete: 'one-time-code', maxlength: '12', 'aria-label': 'Verification code' }); box.appendChild(inp);
      box.appendChild(btn('Verify', function () {
        call('confirm_listing_claim', { p_claim_id: claimId, p_code: inp.value }).then(function (r) {
          if (r && r.ok) return stepPay(claimId);
          var why = r && r.reason; msg(why === 'wrong_code' ? 'That code is not right (' + (r.attempts_left | 0) + ' tries left).' : why === 'expired' ? 'That code expired. Start again.' : why === 'locked' ? 'Too many tries. Start again later.' : 'Could not verify.', true);
        }).catch(function (e) { msg(e.message || 'Could not verify.', true); });
      }));
      box.appendChild(closeBtn());
    }
    function stepSite(r) {
      head('Add this to your website', 'Put the line below on your site (a text file at /keepitil-verify.txt, or an HTML comment on the home page), then press Check.');
      var code = el(doc, 'code', { text: r.site_token }); code.style.cssText = 'display:block;padding:10px;word-break:break-all'; box.appendChild(code);
      box.appendChild(el(doc, 'p', { class: 'mini', text: 'Site: ' + (r.site_url || website(v)) }));
      box.appendChild(btn('Check my site', function () {
        msg('Checking…'); authedPost('/verify-listing-site', { claim_id: r.claim_id }).then(function (j) {
          if (j && j.ok) return stepPay(r.claim_id); msg('We could not find the line yet. Give it a minute and try again.', true);
        }).catch(function (e) { msg(e.message || 'Could not check.', true); });
      }));
      box.appendChild(closeBtn());
    }
    function stepStart() {
      var methods = claimMethods(v, { phoneCodes: !!ctx.phoneCodes });
      head('Claim ' + v.name, 'Prove you run this venue first, then pick a plan. Nothing is charged until you reach checkout.');
      if (!methods.length) { box.appendChild(el(doc, 'p', { text: 'This listing has no website or phone to verify against. Email info@keepitil.com and we will verify you directly.' })); box.appendChild(closeBtn()); return; }
      var sel = el(doc, 'select', { 'aria-label': 'How to prove it' });
      var labels = { domain_email: 'Email at ' + domainOf(website(v)), site_code: 'Add a line to ' + domainOf(website(v)), phone_code: 'Text a code to ' + (v.phone || 'the listed phone') };
      methods.forEach(function (m) { sel.appendChild(el(doc, 'option', { value: m, text: labels[m] })); }); box.appendChild(sel);
      var target = el(doc, 'input', { type: 'email', placeholder: 'you@' + domainOf(website(v)), 'aria-label': 'Your email at the venue domain', autocomplete: 'email' }); box.appendChild(target);
      function sync() { target.style.display = sel.value === 'domain_email' ? '' : 'none'; } sel.addEventListener('change', sync); sync();
      box.appendChild(btn('Continue', function () {
        var m = sel.value, t = m === 'domain_email' ? target.value.trim() : m === 'phone_code' ? v.phone : null;
        if (m === 'domain_email' && !emailMatchesSite(t, v)) { msg('Use an email at ' + domainOf(website(v)) + '.', true); return; }
        call('start_listing_claim', { p_kind: kind, p_slug: v.slug, p_method: m, p_target: t }).then(function (r) {
          if (m === 'site_code') return stepSite(r);
          stepCode(r.claim_id, m === 'domain_email' ? 'We emailed a 6-digit code to ' + t + '.' : 'We texted a 6-digit code to the listed phone.');
        }).catch(function (e) { msg(e.message || 'Could not start the claim.', true); });
      }));
      box.appendChild(closeBtn());
    }
    SB.auth.getSession().then(function (s) {
      if (!(s && s.data && s.data.session)) { head('Sign in to claim', 'You need a KEEPITIL account first.'); var a = el(doc, 'a', { class: 'btn prim', href: '/apply?next=' + encodeURIComponent((root.location && root.location.pathname + root.location.search) || '/venue'), text: 'Sign in or create an account' }); box.appendChild(a); box.appendChild(closeBtn()); return; }
      stepStart();
    }).catch(function () { head('Could not start', 'Try again in a moment.'); box.appendChild(closeBtn()); });
    return wrap;
  }

  function apply(v, ctx) {
    var doc = ctx.doc || document;
    applyBooking(doc, v); applyRates(doc, v);
    return applyFeatures(doc, v, ctx);
  }

  var api = { website: website, domainOf: domainOf, bookingView: bookingView, showRates: showRates, featuresFrom: featuresFrom, claimMethods: claimMethods,
    emailMatchesSite: emailMatchesSite, checkoutUrlOk: checkoutUrlOk, PLANS: PLANS, apply: apply, openClaim: openClaim };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  root.KilVenueListing = api;
})(typeof window !== 'undefined' ? window : globalThis);
