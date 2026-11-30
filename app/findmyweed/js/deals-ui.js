// FMW DEALS on the listing page (slice 3 of docs/FMW_DEALS_STRAIN_SPEC_DRAFT.md), BEHIND FMW_CONFIG.deals === true (nothing sets it: off today).
// Deals are advertising, so they are SHOWN only behind a one-tap "I am 21 or older" confirmation kept ON THIS DEVICE only (no account, one small flag). The card (and the gate) appears only when the business has at least one allowed deal:
// the rows are read first and nothing is drawn for none, or for a failed read, so a listing without deals shows no Deals card at all (2026-11-28).
// Deals come from an injected source (window.FMW_DEALS_SOURCE.loadDeals(license) -> Promise of rows); every row is re-checked with
// js/ad-rules.js before it is drawn, so a bad row is dropped, never shown. Each card shows the license number and the terms. No payments.
(function (root) {
  var KEY = 'fmw_21';
  var T = { title: 'Deals', gate: 'Deals are for adults 21 and older.', confirm: 'I am 21 or older', ends: 'Ends', license: 'License', terms: 'Terms' };
  function mount(doc, license, into, opts) {
    var win = (opts && opts.win) || root, CFG = win.FMW_CONFIG || {};
    if (CFG.deals !== true || !into) return null;
    var R = (opts && opts.R) || root.FMW_AD_RULES, src = win.FMW_DEALS_SOURCE || null;
    function el(tag, cls, text) { var e = doc.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; }
    if (!src || typeof src.loadDeals !== 'function' || !R) return null;   // no source: draw nothing (never an empty or "not open yet" card)
    function confirmed() { try { return !!(win.localStorage && win.localStorage.getItem(KEY) === '1'); } catch (e) { return false; } }
    function remember() { try { if (win.localStorage) win.localStorage.setItem(KEY, '1'); } catch (e) { /* no storage: asked again next visit */ } }
    // a row from the public RPC (the owner's own deal: a title, a short note, a kind) is held to the same ad copy rules as every deal, and BOGO / free kinds stay off until counsel confirms
    var PUBLIC_KINDS = ['daily', 'first', 'percent'];
    function publicOk(d) {
      var t = String(d.title || '').trim(), n = String(d.description || '').trim();
      return !!t && t.length <= 120 && n.length <= 500 && PUBLIC_KINDS.indexOf(d.kind) >= 0 && R.checkText(t).ok && R.checkText(n).ok && !(d.endsAt && new Date(d.endsAt).getTime() <= Date.now());
    }
    var sec = el('section', 'card deals'); sec.setAttribute('data-state', 'deals'); sec.appendChild(el('h2', null, T.title));
    var body = el('div'); sec.appendChild(body);
    sec.hidden = true; into.appendChild(sec);   // holds the card's place on the page; removed again when there is nothing to show
    function clear() { while (body.firstChild) body.removeChild(body.firstChild); }
    function gate() {
      clear(); sec.setAttribute('data-state', 'gate'); body.appendChild(el('p', null, T.gate));
      var b = el('button', 'btn', T.confirm); b.type = 'button'; b.setAttribute('data-act', 'confirm-21'); b.addEventListener('click', function () { remember(); draw(held); }); body.appendChild(b);
    }
    function allowed(rows) { return (Array.isArray(rows) ? rows : []).filter(function (d) { return d && d.license === license && d.status === 'published' && (d.src === 'public' ? publicOk(d) : R.validateDeal(d).ok); }); }
    function draw(ok) {
      clear(); sec.setAttribute('data-state', 'open');
      ok.forEach(function (d) {
        var c = el('div', 'deal-card');
        // a deal picture (the owner's card-shaped slot, as a storage path): drawn only when js/listing-overlay.js accepts the path as one of our public media paths
        var LST = win.FMW_LISTING || root.FMW_LISTING, pic = typeof d.image === 'string' && win.FMW_CONFIG && win.FMW_CONFIG.authProject && LST && LST.mediaUrl ? LST.mediaUrl(win.FMW_CONFIG.authProject.url, d.image) : '';
        if (pic) { var im = el('img', 'deal-pic'); im.src = pic; im.alt = ''; im.loading = 'lazy'; c.appendChild(im); }
        c.appendChild(el('h3', null, String(d.title).trim()));
        if (d.src === 'public') { if (d.description) c.appendChild(el('p', null, String(d.description).trim())); if (d.endsAt) c.appendChild(el('p', 'muted', T.ends + ' ' + String(d.endsAt).slice(0, 10))); }
        else {
          c.appendChild(el('p', 'deal-line', R.discountLine(d)));
          if (d.description) c.appendChild(el('p', null, String(d.description).trim()));
          c.appendChild(el('p', 'muted', T.terms + ': ' + String(d.termsText).trim())); c.appendChild(el('p', 'muted', T.ends + ' ' + String(d.endsAt).slice(0, 10)));
        }
        c.appendChild(el('p', 'mono', T.license + ' ' + d.license)); body.appendChild(c);
      });
    }
    var held = []; function none() { if (sec.parentNode && sec.parentNode.removeChild) sec.parentNode.removeChild(sec); else if (into.removeChild) into.removeChild(sec); return { state: 'none' }; }
    // read first; mount the card only for at least one allowed row. Zero rows or a failed read: nothing at all. The rows stay unseen until the 21+ tap.
    return Promise.resolve().then(function () { return src.loadDeals(license); }).then(function (rows) {
      held = allowed(rows); if (!held.length) return none();
      sec.hidden = false; if (confirmed()) draw(held); else gate(); return { state: 'open' };
    }, none);
  }
  var api = { KEY: KEY, T: T, mount: mount };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.FMW_DEALS = api;
})(this);
