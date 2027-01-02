/* KEEPITIL one-tap RSVP (event page). ONE tap says "I'm going": the confirmation shows at once and nothing else is required. An email (reminder) and an account are optional afterwards.
   DATA: one row in public.event_registrations per tap (event_slug, event_id, answers {rsvp:true, source:'one_tap', device:<random per-browser id>}; buyer_email and buyer_name stay empty because every
   column is nullable and the anon INSERT policy already allows it). It never blocks the UI: the confirmation does not wait for the insert, a failed insert is retried once on the next
   visit, and a device that already tapped sees "going" with no second insert. COUNTING: after the SQL in keepitil.github.io #129, get_event_social ("N going") counts distinct people: an
   email once, a bare tap once per device, and a tap that later adds an email (same device id) as ONE person. Until #129 is applied the number still counts emails only, so the page
   also bumps the badge by one locally after your own tap (a server value that arrives later is shown as server + 1 for that tap).
   "UPCOMING": the button is shown until max(starts_at + 3 h, ends_at), so a multi-day event keeps it.
   SIGNED IN: when the person has a session the row also carries buyer_email (their confirmed account email) and buyer_name, so the host's attendee list shows who is coming and the member's own
   data download finds the RSVP (it matches on the confirmed email). Signed out stays a bare tap. A line under the confirmation says the host sees the name and email.
   EVENT PAGE EXTRAS (KilEventExtras, same file because it is already on every event page): the start time + zone, the RSVP-only ticket card, and the save heart. Hooked from event-page.js by three guarded calls.
   COPY: every user-facing string is in COPY below so Muse's copy replaces it without touching logic (the strings now in it are Muse's approved copy, 2026-11-25). */
(function (root) {
  'use strict';
  var COPY = {   /* Muse's approved strings (Grok 2026-11-25 5:08); change copy ONLY here */
    tap: "I'm going",
    noDevice: "RSVP isn't available in this browser. Try another browser to RSVP.",   /* KODE 12-30 (Duet #755); new string, Muse to approve */
    done: "You're in - see you there.",
    doneSub: '',                      /* no upsell and no extra line under the confirmation */
    count: function (n) { return n + ' going'; },
    emailLabel: 'Email me a reminder',
    emailPlaceholder: 'you@email.com',
    emailBtn: 'Remind me',
    emailOk: 'Reminder set.',
    emailBad: 'Please enter a valid email.',
    emailFail: "Couldn't save that just now. Try again.",
    nameLabel: 'First name',
    namePlaceholder: 'First name',
    phoneLabel: 'Phone (instead of email)',
    phonePlaceholder: 'or phone number',
    showName: 'Show my first name to other guests',
    contactBad: 'Add an email or a phone number.',
    phoneBad: 'Please enter a valid phone number.',
    nameNeeded: 'Add your first name to show it.',
    names: function (list, total) { var shown = list.slice(0, 5), more = Math.max(0, (total || 0) - shown.length); return shown.join(', ') + (more ? ' and ' + more + ' more' : '') + ' going'; },
    hostSees: 'The host sees what you add here. Only your first name is ever shown to other guests, and only if you tick the box.',
    shared: 'The host sees your name and email.',   /* shown under the button when signed in, and kept after the tap. Plain wording on purpose: these are the account's details, never labelled "verified" */
    save: '',                         /* the account link is OFF: Muse's list has none (set a label here to bring it back) */
    saveHref: '/join'
  };

  var TAP_FAIL = 'Your RSVP was not saved. Please try again.';
  var KEY = 'kil_rsvp_v1:';
  var DEVKEY = 'kil_rsvp_device_v1';
  var memDevice = null;

  function validEmail(s) { return /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(String(s || '').trim()) && String(s).length <= 254; }

  /* A phone is 7 to 15 digits with the usual separators; the database refuses anything else too (kil_rsvp_guard). */
  function validPhone(s) { s = String(s || '').trim(); return /^[0-9+()\-. ]{7,24}$/.test(s) && (s.replace(/[^0-9]/g, '').length >= 7) && (s.replace(/[^0-9]/g, '').length <= 15); }
  /* First name only: the first word, letters and . ' - only, 24 characters at most; '' when it is not a plausible name (so nothing odd is ever shown to other guests). */
  function firstName(s) { var w = String(s || '').trim().split(/\s+/)[0] || ''; w = w.slice(0, 24); return /^[A-Za-z\u00C0-\u024F][A-Za-z\u00C0-\u024F'.\-]*$/.test(w) ? w : ''; }

  function safeStore(opt) {
    if (opt) return opt;
    try { var t = root.localStorage; t.setItem('__kil_t', '1'); t.removeItem('__kil_t'); return t; } catch (e) { return null; }
  }
  function read(store, slug) { try { var v = store && store.getItem(KEY + slug); return v ? JSON.parse(v) : null; } catch (e) { return null; } }
  function write(store, slug, obj) { try { if (store) store.setItem(KEY + slug, JSON.stringify(obj)); } catch (e) { /* private mode: the page still confirms */ } }

  /* A random id kept on the device (never derived from the person): both rows of one person (the tap and the optional email follow-up) carry it, so get_event_social can count that person ONCE. */
  /* Only a cryptographic source (Duet #755): the id is the only proof that an RSVP row is this browser's, so it must not be guessable.
     randomUUID, else getRandomValues; with neither, null, and the page offers no RSVP (never a guessable id). */
  function randomId(c) {
    try { if (c && typeof c.randomUUID === 'function') return c.randomUUID(); } catch (e) { /* fall through */ }
    try {
      if (c && typeof c.getRandomValues === 'function') {
        var b = c.getRandomValues(new Uint8Array(16)), h = '';
        for (var i = 0; i < b.length; i++) h += ('0' + b[i].toString(16)).slice(-2);
        return h;
      }
    } catch (e) { /* fall through */ }
    return null;
  }
  function deviceId(store, c) {
    var id = null;
    try { id = store && store.getItem(DEVKEY); } catch (e) { id = null; }
    if (id && /^[a-z0-9-]{8,64}$/.test(id)) return id;
    if (memDevice && !store) return memDevice;
    id = randomId(arguments.length > 1 ? c : root.crypto);
    if (!id) return null;
    try { if (store) store.setItem(DEVKEY, id); } catch (e) { /* private mode: this page view keeps one id in memory */ }
    memDevice = id;
    return id;
  }

  function buildRecord(ev, extra) {
    var rec = { event_slug: String(ev.slug), answers: Object.assign({ rsvp: true, source: 'one_tap' }, extra && extra.answers || {}) };
    if (extra && extra.device) rec.answers.device = String(extra.device);
    if (ev.id) rec.event_id = ev.id;
    if (extra && extra.email) rec.buyer_email = String(extra.email).trim();
    if (extra && extra.name) rec.buyer_name = String(extra.name).trim().slice(0, 120);
    return rec;
  }

  function isPast(ev, now) {
    var start = ev && ev.startsAt ? new Date(ev.startsAt).getTime() : NaN;
    var end = ev && ev.endsAt ? new Date(ev.endsAt).getTime() : NaN;
    if (isNaN(start) && isNaN(end)) return false;                       /* no usable date: never hide on a guess */
    var cutoff = Math.max(isNaN(start) ? -Infinity : start + 3 * 60 * 60 * 1000, isNaN(end) ? -Infinity : end);
    return now.getTime() > cutoff;
  }

  /* Who is tapping, if anyone is signed in: the account email and a display name (profile metadata, else the part of the email before the @). Resolves null for a visitor, and never rejects. */
  function identity(sb) {
    try {
      if (!sb || !sb.auth || typeof sb.auth.getSession !== 'function') return Promise.resolve(null);
      return Promise.resolve(sb.auth.getSession()).then(function (r) {
        var u = r && r.data && r.data.session && r.data.session.user; if (!u || !u.email) return null;
        var m = u.user_metadata || {}, nm = String(m.full_name || m.name || m.display_name || '').trim() || String(u.email).split('@')[0];
        return { email: String(u.email), name: nm };
      }, function () { return null; });
    } catch (e) { return Promise.resolve(null); }
  }
  /* The write goes through the kil_rsvp RPC: the server finds the event from the slug, refuses a private, password-protected, unpublished or
     cancelled event, checks the fields, drops a honeypot hit, and updates this person's row instead of adding a second one.
     A client with no rpc (an old embed) falls back to the direct insert, which the server's guard trigger holds to the same rules. */
  function rpcArgs(rec, hp) {
    var a = rec.answers || {};
    return { p_slug: rec.event_slug, p_device: a.device || null, p_name: rec.buyer_name || null, p_email: rec.buyer_email || null, p_phone: a.phone || null,
             p_show_name: a.show_name === 'true' ? true : (a.show_name === 'false' ? false : null), p_source: a.source || 'one_tap', p_hp: hp || null };
  }
  /* a request that never answers counts as failed after 15 s, so the button comes back */
  function timed(p) {
    return new Promise(function (ok, no) {
      var t = setTimeout(function () { no(new Error('timeout')); }, root.KIL_RSVP_TIMEOUT || 15000);
      Promise.resolve(p).then(function (v) { clearTimeout(t); ok(v); }, function (e) { clearTimeout(t); no(e); });
    });
  }
  function failText(why) {
    var w = String(why || '');
    if (/event_closed/.test(w)) return 'This event is not open for RSVPs anymore.';
    if (/rate_limited|rate limit|too many/i.test(w)) return 'Too many tries just now. Wait a few minutes and try again.';
    return TAP_FAIL;
  }
  /* true only when the server affirms the save; `out.why` keeps the reason it gave */
  function send(sb, rec, hp, out) {
    function no(x) { if (out) out.why = (x && ((x.error && (x.error.message || x.error)) || (x.data && x.data.error) || x.message)) || ''; return false; }
    try {
      if (sb && typeof sb.rpc === 'function') {
        return timed(sb.rpc('kil_rsvp', rpcArgs(rec, hp))).then(function (r) { return r && !r.error && r.data && r.data.ok === true ? true : no(r); }, no);
      }
      if (hp) return Promise.resolve(true);                                   /* no server to tell: looks done, sends nothing */
      return timed(sb.from('event_registrations').insert(rec)).then(function (r) { return r && r.error === null ? true : no(r); }, no);
    } catch (e) { return Promise.resolve(no(e)); }
  }
  /* One hit for the event page, and a conversion after a saved RSVP. No-op unless the client exposes rpc (the tests' fake does not). */
  function recordTraffic(sb, slug, kind) {
    try {
      if (!sb || typeof sb.rpc !== 'function' || !/^[a-z0-9][a-z0-9-]{0,200}$/.test(String(slug || ''))) return;
      var params = null;
      try { params = new URLSearchParams((root.location && root.location.search) || ''); } catch (e) { params = null; }
      var pick = function (k) { return params ? String(params.get(k) || '').replace(/[\u0000-\u001f]/g, '').slice(0, 80) : ''; };
      var knd = kind || (pick('utm_source') || pick('utm_campaign') || pick('utm_content') ? 'click' : 'view');
      Promise.resolve(sb.rpc('kil_record_event_hit', {
        p_slug: String(slug), p_kind: knd, p_utm_source: pick('utm_source'), p_utm_medium: pick('utm_medium'),
        p_utm_campaign: pick('utm_campaign'), p_utm_content: pick('utm_content')
      })).catch(function () {});
    } catch (e) {}
  }

  function el(doc, tag, cls, text) { var n = doc.createElement(tag); if (cls) n.className = cls; if (text != null) n.textContent = text; return n; }

  /* CAP, WAITLIST AND "STILL COMING?" (KEEPITIL 2.0 T4). The server decides: kil_rsvp_state. Until its migration is applied the call errors and nothing here shows.
     OFF until window.KIL_FLAGS.rsvpWaitlist===true (switch on after the SQL is applied), so no call is made before that. Its own box after the RSVP one, so a form someone is typing in is never rebuilt. */
  function waitlist(host, o) {
    var sb = o.sb, ev = o.ev, doc = host.ownerDocument, device = o.device, store = o.store;
    if (!(root.KIL_FLAGS && root.KIL_FLAGS.rsvpWaitlist === true) || typeof sb.rpc !== 'function' || !host.parentNode) return Promise.resolve();
    var old = host.parentNode.querySelector('.rsvp-wait'); if (old) old.parentNode.removeChild(old);
    var box = el(doc, 'div', 'rsvp-wait'); box.style.cssText = 'margin:12px 0 0;display:none'; box.setAttribute('role', 'status');
    host.parentNode.insertBefore(box, host.nextSibling);
    function call(name, args) { return Promise.resolve(sb.rpc(name, Object.assign({ p_slug: String(ev.slug), p_device: device }, args))).then(function (r) { return (r && !r.error && r.data && !r.data.error) ? r.data : null; }, function () { return null; }); }
    function btn(label, run) { var b = el(doc, 'button', 'rsvp-go', label); b.type = 'button'; b.style.cssText = 'min-height:44px;margin:8px 8px 0 0'; b.addEventListener('click', function () { b.disabled = true; run(b); }); return b; }
    function paint(st, note) {
      box.textContent = ''; box.style.display = 'none';
      if (!st) return;
      if (st.full && !st.going) host.style.display = 'none'; else host.style.display = '';
      if (note) box.appendChild(el(doc, 'p', 'rsvp-ok', note));
      if (st.ask) {
        box.appendChild(el(doc, 'strong', '', 'Still coming?'));
        var row = el(doc, 'div');
        row.appendChild(btn('Yes', function () { call('kil_rsvp_still_coming', { p_coming: true }).then(function (r) { if (r) { st.ask = false; paint(st, 'Great, see you there.'); } else paint(st, "Couldn't save that. Try again."); }); }));
        row.appendChild(btn("No, I can't", function () { call('kil_rsvp_still_coming', { p_coming: false }).then(function (r) {
          if (!r) return paint(st, "Couldn't save that. Try again.");
          write(store, ev.slug, { going: 0, sent: 0, email: 0 }); box.textContent = ''; host.style.display = 'none';
          box.appendChild(el(doc, 'p', 'rsvp-ok', 'Thanks. Your spot is free for someone else.')); box.style.display = '';
        }); }));
        box.appendChild(row);
      } else if (st.waitlisted) {
        box.appendChild(el(doc, 'p', 'rsvp-ok', "You're on the waitlist. If a spot opens, you're on the list: check back here."));
        box.appendChild(btn('Leave the waitlist', function () { call('kil_rsvp_still_coming', { p_coming: false }).then(function (r) { if (r) { st.waitlisted = false; paint(st); } }); }));
      } else if (st.full && !st.going) {
        box.appendChild(el(doc, 'strong', '', 'This event is full.'));
        var f = doc.createElement('form'); f.className = 'rsvp-mail'; f.noValidate = true;
        var inp = doc.createElement('input'); inp.type = 'email'; inp.placeholder = 'you@email.com'; inp.maxLength = 254; inp.setAttribute('aria-label', 'Email for the waitlist');
        var ph = doc.createElement('input'); ph.type = 'tel'; ph.placeholder = 'or phone'; ph.maxLength = 24; ph.setAttribute('aria-label', 'Phone for the waitlist');
        var hp = doc.createElement('input'); hp.type = 'text'; hp.name = 'website'; hp.tabIndex = -1; hp.autocomplete = 'off'; hp.setAttribute('aria-hidden', 'true'); hp.style.cssText = 'position:absolute;left:-9999px;width:1px;height:1px;opacity:0';
        var go = el(doc, 'button', 'rsvp-go', 'Join the waitlist'); go.type = 'submit';
        var err = el(doc, 'div', 'rsvp-err'); err.setAttribute('role', 'alert');
        f.appendChild(inp); f.appendChild(ph); f.appendChild(hp); f.appendChild(go); f.appendChild(el(doc, 'p', 'rsvp-priv', 'The host sees how many are waiting, and your details once you get a spot.')); f.appendChild(err);
        f.addEventListener('submit', function (e) {
          e.preventDefault(); var v = inp.value.trim(), pv = ph.value.trim(); err.textContent = '';
          if ((v && !validEmail(v)) || (pv && !validPhone(pv)) || (!v && !pv)) { err.textContent = 'Add a valid email or phone.'; return; }
          go.disabled = true;
          call('kil_waitlist_join', { p_email: v || null, p_phone: pv || null, p_hp: hp.value || null }).then(function (r) { if (r) { st.waitlisted = true; paint(st); } else { go.disabled = false; err.textContent = "Couldn't add you. Try again."; } });
        });
        box.appendChild(f);
      }
      if (box.firstChild) box.style.display = '';
    }
    return call('kil_rsvp_state', {}).then(function (st) {
      if (st && st.full && !st.going && (read(store, ev.slug) || {}).going) { write(store, ev.slug, { going: 0, sent: 0, email: 0 }); if (o.onFull) o.onFull(); }   /* the tap lost the last spot */
      if (st && st.going && !(read(store, ev.slug) || {}).going) { write(store, ev.slug, { going: 1, sent: 1, email: 1 }); if (o.onGoing) o.onGoing(); }   /* a spot opened while they were on the waitlist */
      paint(st);
    });
  }

  /* INVITE LINKS (KEEPITIL 2.0 T6). OFF until window.KIL_FLAGS.referrals===true. A friend opens /event?e=slug&r=<code>; after their own RSVP the server records it.
     The reward (guest-list spot or comp) is the host's to give: no money anywhere. The server refuses the sharer's own browser, email and phone. */
  var REWARD = { guest_list: 'a guest-list spot', comp: 'a comp ticket' };
  function referral(host, o) {
    var sb = o.sb, ev = o.ev, doc = host.ownerDocument, device = o.device;
    if (!(root.KIL_FLAGS && root.KIL_FLAGS.referrals === true) || typeof sb.rpc !== 'function' || !host.parentNode) return Promise.resolve();
    var RKEY = 'kil_ref_v1:' + ev.slug, code = '';
    var m = /[?&]r=([a-z0-9]{12})(?![a-z0-9])/.exec(String(o.search != null ? o.search : (root.location && root.location.search) || ''));
    try { if (m) o.store.setItem(RKEY, m[1]); code = (o.store && o.store.getItem(RKEY)) || ''; } catch (e) { code = m ? m[1] : ''; }
    var going = !!(read(o.store, ev.slug) || {}).going;
    function call(name, args) { return Promise.resolve(sb.rpc(name, Object.assign({ p_slug: String(ev.slug), p_device: device }, args))).then(function (r) { return r && !r.error ? r.data : null; }, function () { return null; }); }
    var first = going && code ? call('kil_ref_claim', { p_code: code }) : Promise.resolve();
    return first.then(function () { return going ? call('kil_ref_mine', {}) : null; }).then(function (d) {
      var old = host.parentNode.querySelector('.rsvp-ref'); if (old) old.parentNode.removeChild(old);
      if (!d || !d.ok || !REWARD[d.kind]) return;
      var box = el(doc, 'div', 'rsvp-ref'); box.style.cssText = 'margin:12px 0 0';
      box.appendChild(el(doc, 'strong', '', 'Bring ' + d.need + (d.need === 1 ? ' friend' : ' friends') + ', get ' + REWARD[d.kind] + '.'));
      box.appendChild(el(doc, 'p', 'rsvp-ok', d.count >= d.need ? 'You did it: ' + d.count + ' joined. The host gives the reward.' : d.count + ' of ' + d.need + ' joined with your link. They count once they add an email or phone.'));
      var link = 'https://keepitil.com/event?e=' + encodeURIComponent(ev.slug) + '&r=' + d.code;
      var a = el(doc, 'a', 'rsvp-ref-link', link); a.href = link; a.style.cssText = 'display:block;overflow-wrap:anywhere'; box.appendChild(a);
      var b = el(doc, 'button', 'rsvp-go', 'Copy link'); b.type = 'button'; b.style.cssText = 'min-height:44px;margin-top:8px';
      b.addEventListener('click', function () { try { root.navigator.clipboard.writeText(link).then(function () { b.textContent = 'Copied'; }, function () {}); } catch (e) {} });
      box.appendChild(b);
      host.parentNode.insertBefore(box, host.nextSibling);
    });
  }

  function mount(host, opts) {
    opts = opts || {};
    var ev = opts.ev, sb = opts.sb, doc = host && host.ownerDocument;
    if (!host || !doc || !ev || !ev.slug || !sb) return null;
    var now = opts.now || new Date();
    if (isPast(ev, now)) { host.style.display = 'none'; return null; }
    var copy = Object.assign({}, COPY, opts.copy || {});
    var going = opts.going || null;                      /* the "N going" badge element, if the page has one */
    var store = safeStore(opts.store);
    var saved = read(store, ev.slug);
    var device = deviceId(store, opts.crypto !== undefined ? opts.crypto : root.crypto);
    if (!device) { host.textContent = ''; host.appendChild(el(doc, 'p', 'rsvp-ok', copy.noDevice)); host.style.display = ''; return null; }   /* no safe id: no RSVP */
    var who = identity(sb);   /* one session lookup per mount: the note under the button and the row sent on the tap use the same answer */
    var state = { going: !!(saved && saved.going && saved.sent), busy: false, failed: false, sent: !!(saved && saved.sent), email: !!(saved && saved.email), shared: !!(saved && saved.shared) };
    var names = [], ownName = '';   /* first names of guests who ticked "show my name" (public RPC), plus this visitor's own once they tick it; kept in memory only, never written to storage */
    function namesLine() {
      if (!names.length && !ownName) return null;
      var list = names.slice(); if (ownName && !list.some(function (n) { return n.toLowerCase() === ownName.toLowerCase(); })) list.unshift(ownName);
      var n = going ? parseInt(going.getAttribute('data-n'), 10) : NaN;
      return el(doc, 'p', 'rsvp-names', copy.names(list, isNaN(n) ? list.length : Math.max(n, list.length)));
    }

    function render() {
      host.textContent = '';
      host.style.display = '';
      if (!state.going) {
        var b = el(doc, 'button', 'rsvp-tap', copy.tap); b.type = 'button'; b.setAttribute('aria-pressed', 'false');
        if (ev.title) b.setAttribute('aria-label', copy.tap + ' to ' + ev.title);   /* starts with the visible words; names the event now that the button can sit above its title */
        b.addEventListener('click', tap);
        if (state.busy) { b.disabled = true; b.setAttribute('aria-busy', 'true'); }
        host.appendChild(b);
        if (state.failed) { var bad = el(doc, 'p', 'rsvp-err', failText(state.why)); bad.setAttribute('role', 'alert'); host.appendChild(bad); }
        /* signed in: say BEFORE the tap that the host will see the name and email (the account's own; the host list never calls them verified: a signed-out visitor can type any address) */
        if (copy.shared) {
          var pre = el(doc, 'p', 'rsvp-ok rsvp-pre', ''); host.appendChild(pre);
          who.then(function (id) { if (id && !state.going) pre.textContent = copy.shared; });
        }
        var nl0 = namesLine(); if (nl0) host.appendChild(nl0);
        return;
      }
      var done = el(doc, 'div', 'rsvp-done'); done.setAttribute('role', 'status');
      done.appendChild(el(doc, 'strong', '', copy.done)); if (copy.doneSub) done.appendChild(el(doc, 'span', 'rsvp-sub', copy.doneSub));
      host.appendChild(done);
      if (state.shared && copy.shared) { host.appendChild(el(doc, 'p', 'rsvp-ok', copy.shared)); }
      if (state.email) { host.appendChild(el(doc, 'p', 'rsvp-ok', copy.emailOk)); }
      else {
        var f = doc.createElement('form'); f.className = 'rsvp-mail'; f.noValidate = true;
        var nm = doc.createElement('input'); nm.type = 'text'; nm.id = 'rsvp-name'; nm.autocomplete = 'given-name'; nm.placeholder = copy.namePlaceholder; nm.maxLength = 40; nm.setAttribute('aria-label', copy.nameLabel);
        var lab = el(doc, 'label', '', copy.emailLabel); lab.setAttribute('for', 'rsvp-email');
        var inp = doc.createElement('input'); inp.type = 'email'; inp.id = 'rsvp-email'; inp.autocomplete = 'email'; inp.placeholder = copy.emailPlaceholder; inp.maxLength = 254;
        var ph = doc.createElement('input'); ph.type = 'tel'; ph.id = 'rsvp-phone'; ph.autocomplete = 'tel'; ph.placeholder = copy.phonePlaceholder; ph.maxLength = 24; ph.setAttribute('aria-label', copy.phoneLabel);
        var showL = el(doc, 'label', 'rsvp-show'); var show = doc.createElement('input'); show.type = 'checkbox'; show.id = 'rsvp-show'; showL.appendChild(show); showL.appendChild(doc.createTextNode(' ' + copy.showName));
        /* honeypot: a field no person sees or tabs to; a bot that fills every input trips it, and nothing is sent */
        var hp = doc.createElement('input'); hp.type = 'text'; hp.name = 'website'; hp.className = 'rsvp-hp'; hp.tabIndex = -1; hp.autocomplete = 'off'; hp.setAttribute('aria-hidden', 'true'); hp.style.cssText = 'position:absolute;left:-9999px;width:1px;height:1px;opacity:0';
        var go = el(doc, 'button', 'rsvp-go', copy.emailBtn); go.type = 'submit';
        var priv = el(doc, 'p', 'rsvp-priv', copy.hostSees);
        var err = el(doc, 'div', 'rsvp-err'); err.setAttribute('role', 'alert');
        f.appendChild(lab); f.appendChild(nm); f.appendChild(inp); f.appendChild(ph); f.appendChild(showL); f.appendChild(hp); f.appendChild(go); f.appendChild(priv); f.appendChild(err);
        f.addEventListener('submit', function (e) {
          e.preventDefault(); err.textContent = '';
          var v = inp.value.trim(), pv = ph.value.trim(), fname = firstName(nm.value), wantShow = !!show.checked;
          if (v && !validEmail(v)) { err.textContent = copy.emailBad; return; }
          if (!v && !pv) { err.textContent = copy.contactBad; return; }
          if (pv && !validPhone(pv)) { err.textContent = copy.phoneBad; return; }
          if (wantShow && !fname) { err.textContent = copy.nameNeeded; return; }
          go.disabled = true;
          var extra = { device: device, answers: { source: (fname || pv || wantShow) ? 'link_rsvp' : 'one_tap_followup' } };
          if (v) extra.email = v;
          if (fname) { extra.name = fname; extra.answers.show_name = wantShow ? 'true' : 'false'; }
          if (pv) extra.answers.phone = pv;
          /* honeypot: a bot that fills every input sends it with the form; the SERVER drops the row (kil_rsvp p_hp), and the page looks done either way */
          var out = {};
          send(sb, buildRecord(ev, extra), hp.value, out).then(function (okk) { if (okk && !hp.value) recordTraffic(sb, ev.slug, 'conversion');
            if (okk) { state.email = true; if (fname && wantShow) ownName = fname; write(store, ev.slug, { going: 1, sent: state.sent ? 1 : 0, email: 1 }); render(); invite(); }
            else { go.disabled = false; err.textContent = failText(out.why) === TAP_FAIL ? copy.emailFail : failText(out.why); }
          });
        });
        host.appendChild(f);
      }
      if (copy.save) { var a = el(doc, 'a', 'rsvp-save', copy.save); a.href = copy.saveHref; host.appendChild(a); }
      var nl1 = namesLine(); if (nl1) host.appendChild(nl1);
    }

    /* the badge: show 'N going' (copy.count) and remember N so the local bump and a late server value agree */
    function bump() {
      if (!going) return;
      var n = parseInt(going.getAttribute('data-n'), 10); if (isNaN(n)) n = 0;
      going.setAttribute('data-bumped', '1'); going.setAttribute('data-n', String(n + 1));
      going.textContent = copy.count(n + 1); going.style.display = 'inline-flex';
    }

    /* nothing says "going" until the server has answered that the RSVP is saved */
    function tap() {
      if (state.going || state.busy) return;           /* idempotent: a second tap never sends a second row */
      state.busy = true; state.failed = false; render();
      if (typeof opts.track === 'function') { try { opts.track('rsvp_tap', ev.slug); } catch (e) { /* analytics never blocks */ } }
      sendTap(false);
    }
    function sendTap(quiet) {
      state.busy = true;
      who.then(function (id) {
        var out = {};
        return send(sb, buildRecord(ev, { device: device, email: id && id.email, name: id && id.name }), null, out).then(function (okk) { state.why = out.why; return { ok: okk, id: id }; });
      }).then(function (o) { state.busy = false; if (!o.ok) { state.failed = !quiet; render(); recheck(); } if (o.ok) { var first = !state.going; state.going = true; state.failed = false; if (first && !quiet) bump(); if (first) render(); write(store, ev.slug, { going: 1, sent: 1, email: state.email ? 1 : 0 }); invite(); state.sent = true; if (o.id) { state.shared = true; write(store, ev.slug, { going: 1, sent: 1, email: state.email ? 1 : 0, shared: 1 }); render(); } else { write(store, ev.slug, { going: 1, sent: 1, email: state.email ? 1 : 0 }); } recordTraffic(sb, ev.slug, 'conversion'); } });
    }

    /* PHONES (<= 700 px): the flyer is taller than the first screen, so the button and the badge sit in one row right under the back button, above the flyer and the fixed bottom nav.
       Wider screens keep them in the info card. Re-placed when the width crosses the breakpoint (rotation). */
    var mq = root.matchMedia ? root.matchMedia('(max-width: 700px)') : null, anchor = host.nextElementSibling, home = host.parentNode, rowEl = null;
    function place() {
      var body = host.closest ? host.closest('.tp-body') || (rowEl && rowEl.nextElementSibling) : null;
      if (mq && mq.matches) {
        if (!body || !body.parentNode) return;
        if (!rowEl) { rowEl = el(doc, 'div', 'rsvp-row'); }
        if (rowEl.parentNode !== body.parentNode || rowEl.nextElementSibling !== body) body.parentNode.insertBefore(rowEl, body);
        rowEl.appendChild(host); if (going) rowEl.appendChild(going);
      } else if (rowEl && rowEl.parentNode) {
        if (going) home.insertBefore(going, anchor); home.insertBefore(host, anchor);
        rowEl.parentNode.removeChild(rowEl);
      }
    }
    place();
    if (mq && mq.addEventListener) mq.addEventListener('change', place);

    render();
    function recheck() { return waitlist(host, { sb: sb, ev: ev, device: device, store: store, onGoing: function () { state.going = state.sent = state.email = true; render(); }, onFull: function () { state.going = state.sent = state.email = false; render(); host.style.display = 'none'; } }); }
    try {
      if (typeof sb.rpc === 'function') Promise.resolve(sb.rpc('get_event_going_names', { p_slug: String(ev.slug) })).then(function (r) {
        var d = r && r.data; if (!Array.isArray(d)) return;
        names = d.map(firstName).filter(Boolean).slice(0, 12);
        if (names.length) { var old = host.querySelector('.rsvp-names'); if (old) old.parentNode.removeChild(old); var nl = namesLine(); if (nl) host.appendChild(nl); }   /* in place: never rebuilds a form someone is typing in */
      }, function () {});
    } catch (e) { /* the names line is a nicety: never blocks the button */ }
    recordTraffic(sb, ev.slug);
    recheck();
    function invite() { return referral(host, { sb: sb, ev: ev, device: device, store: store }); }
    invite();
    if (saved && saved.going && !state.sent) { sendTap(true); }       /* a tap whose insert failed last time: one quiet retry */
    return { state: state, tap: tap };
  }


  /* ───────────────────────── EVENT PAGE EXTRAS (hooked from event-page.js) ─────────────────────────
     Grok's signed-in run (2026-11-28): the page showed only the date; an RSVP-only event still showed "Service fee 5% + $0.50" and a BUY button; there was no way to save an event. */
  var ZONE_FALLBACK = 'America/Los_Angeles';
  /* "9:00 PM PST" in the EVENT's zone (never the viewer's). '' when the start has no usable time: midnight sharp in the event's zone means "the date only" (imports carry no time), so no time is claimed. */
  function timeLabel(iso, tz) {
    try {
      var d = new Date(iso); if (!iso || isNaN(d.getTime())) return '';
      var f = new Intl.DateTimeFormat('en-US', { timeZone: tz || ZONE_FALLBACK, hour: 'numeric', minute: '2-digit', hour12: true, timeZoneName: 'short' }).formatToParts(d);
      var g = function (t) { for (var i = 0; i < f.length; i++) if (f[i].type === t) return f[i].value; return ''; };
      var h = g('hour'), m = g('minute'), ap = g('dayPeriod'), z = g('timeZoneName');
      if (/^12$/.test(h) && m === '00' && /^AM$/i.test(ap)) return '';
      return h + ':' + m + ' ' + ap.toUpperCase() + (z ? ' ' + z : '');
    } catch (e) { return ''; }
  }
  function extrasTime(ev, doc) {
    doc = doc || root.document; var el = doc && doc.getElementById('ev-date'); if (!el || !ev || !ev.startsAt) return;
    if (/^https?:\/\/(?:www\.)?seatgeek\.com\/[^?#]*-20\d\d-\d\d-\d\d-3-30-am(?:[\/?#]|$)/i.test(String(ev.sourceUrl || ''))) return;   /* SeatGeek time TBD: date only */
    var t = timeLabel(ev.startsAt, ev.tz); if (!t) return;
    var base = String(el.textContent || '').replace(/\s·\s.*$/, ''); if (!base) return;
    el.textContent = base + ' · ' + t;
  }
  /* An event whose tiers are all free is an RSVP, not a sale: no fee, no total, no "Buy". With no registration questions the one-tap "I'm going" button IS the RSVP, so the empty ticket card goes away;
     with questions the card stays (it is how they are asked) and its button says RSVP. */
  function extrasTiers(ev, parts) {
    if (!parts || parts.anyPaid) return 'paid';
    var sec = parts.sec, foot = parts.foot, buy = parts.buy, doc = (sec && sec.ownerDocument) || root.document;
    var hasQs = !!(ev && Array.isArray(ev.reg) && ev.reg.length), rsvpOn = !!(doc && doc.querySelector && doc.querySelector('#ev-rsvp .rsvp-tap, #ev-rsvp .rsvp-done'));
    if (!hasQs && rsvpOn && !(ev && ev.cancelled)) { if (sec) sec.style.display = 'none'; return 'hidden'; }
    ['tf-sub', 'tf-tax'].forEach(function (id) { var n = doc.getElementById(id); if (n) n.style.display = 'none'; });
    if (buy) { buy.textContent = 'RSVP'; buy.setAttribute('aria-label', 'RSVP'); }
    if (foot) foot.setAttribute('data-rsvp-only', '1');
    return 'rsvp';
  }
  /* The save heart. Signed in: saved_events (RLS: your own rows only) so it shows in the member's data and the Saved tab. Signed out: the click goes to sign in and comes straight back. */
  function extrasHeart(sb, ev, doc) {
    doc = doc || root.document;
    if (!sb || !ev || !ev.slug || !doc || doc.getElementById('ev-save')) return null;
    var anchor = doc.getElementById('ev-going') || doc.getElementById('ev-rsvp'); if (!anchor || !anchor.parentNode) return null;
    var b = doc.createElement('button'); b.type = 'button'; b.id = 'ev-save'; b.className = 'ev-save';
    b.style.cssText = 'display:inline-flex;align-items:center;gap:7px;margin:12px 0 0 8px;min-height:44px;padding:8px 16px;border-radius:999px;border:1px solid rgba(255,255,255,.3);background:transparent;color:inherit;font:inherit;font-weight:700;cursor:pointer';
    var live = doc.createElement('span'); live.className = 'ev-save-note'; live.setAttribute('role', 'status'); live.style.cssText = 'font-size:.78rem;margin-left:8px;opacity:.85';
    var saved = false, busy = false, uid = null;
    function paint() { b.textContent = saved ? '♥ Saved' : '♡ Save'; b.setAttribute('aria-pressed', saved ? 'true' : 'false'); b.setAttribute('aria-label', (saved ? 'Saved: ' : 'Save: ') + (ev.title || 'this event')); b.style.borderColor = saved ? 'var(--green,#22e39b)' : 'rgba(255,255,255,.3)'; b.style.color = saved ? 'var(--green,#22e39b)' : 'inherit'; }
    paint();
    anchor.parentNode.insertBefore(b, anchor.nextSibling); b.parentNode.insertBefore(live, b.nextSibling);
    var table = function () { return sb.from('saved_events'); };
    try {
      Promise.resolve(sb.auth.getSession()).then(function (r) {
        var u = r && r.data && r.data.session && r.data.session.user; if (!u) return; uid = u.id;
        return Promise.resolve(table().select('event_slug').eq('user_id', uid).eq('event_slug', ev.slug).limit(1)).then(function (q) { if (q && !q.error && q.data && q.data.length) { saved = true; paint(); } });
      }).catch(function () {});
    } catch (e) {}
    b.addEventListener('click', function () {
      if (busy) return;
      if (!uid) { var loc = root.location; try { loc.href = '/apply?next=' + encodeURIComponent(loc.pathname + loc.search); } catch (e) {} return; }
      busy = true; live.textContent = ''; var was = saved; saved = !was; paint();
      var op = was ? table().delete().eq('user_id', uid).eq('event_slug', ev.slug) : table().insert({ user_id: uid, event_slug: ev.slug, event_title: String(ev.title || '').slice(0, 200) });
      Promise.resolve(op).then(function (r) { if (r && r.error) throw r.error; live.textContent = saved ? 'Saved to your profile.' : 'Removed from your saved events.'; }).catch(function () { saved = was; paint(); live.textContent = "Couldn't save that just now. Try again."; }).then(function () { busy = false; });
    });
    return b;
  }
  /* PAID CHECKOUT. create-checkout works out who is buying from the caller's OWN session token. The public (anon) key is not a person: the function answers it with 401 "Create a free KEEPITIL account",
     which is what every signed-in buyer got while the page sent that key. So the token sent here is always the member's access token, read fresh at the click (supabase-js renews an expired one).
     No session, or an anonymous one (no email, so the ticket could never be found again under My tickets), means "log in first" and nothing is sent. The page is only ever sent on to Stripe's own
     https checkout host. Resolves to exactly one of {url} | {needsAccount:true} | {error:'the function's message, or empty'}; it never rejects. */
  function stripeCheckoutUrl(u) { try { var p = new URL(u); return p.protocol === 'https:' && (p.hostname === 'checkout.stripe.com' || /\.stripe\.com$/.test(p.hostname)); } catch (e) { return false; } }
  function extrasCheckout(o) {
    o = o || {};
    var f = o.fetch || (typeof root.fetch === 'function' ? root.fetch.bind(root) : null);
    var items = Array.isArray(o.items) ? o.items : [];
    if (!o.sb || !o.sb.auth || !f || !o.url || !o.key || !items.length) return Promise.resolve({ error: '' });
    return Promise.resolve().then(function () { return o.sb.auth.getSession(); }).then(function (sr) {
      var s = sr && sr.data ? sr.data.session : null, tok = s && s.access_token;
      if (!tok || typeof tok !== 'string' || tok === o.key || (s.user && s.user.is_anonymous)) return { needsAccount: true };
      return Promise.resolve(f(String(o.url).replace(/\/+$/, '') + '/functions/v1/create-checkout', { method: 'POST', headers: { 'Content-Type': 'application/json', apikey: o.key, Authorization: 'Bearer ' + tok }, body: JSON.stringify({ items: items, return_base: 'v31' }) }))
        .then(function (r) { return Promise.resolve().then(function () { return r.json(); }).then(function (d) { return { status: r.status, d: d }; }, function () { return { status: r.status, d: null }; }); })
        .then(function (x) {
          var d = (x.d && typeof x.d === 'object') ? x.d : {};
          if (typeof d.url === 'string' && stripeCheckoutUrl(d.url)) return { url: d.url };
          if (x.status === 401 || d.needs_account === true) return { needsAccount: true };
          if (x.status === 500) return { error: '' };   /* an unexpected server fault's text is not for the buyer (503 'sales are paused' is, and passes through) */
          return { error: (typeof d.error === 'string') ? d.error.slice(0, 200) : '' };
        });
    }).catch(function () { return { error: '' }; });
  }
  var extras = { timeLabel: timeLabel, time: extrasTime, tiers: extrasTiers, heart: extrasHeart, checkout: extrasCheckout };
  root.KilEventExtras = extras;

  var api = { referral: referral, waitlist: waitlist, extras: extras, identity: identity, COPY: COPY, KEY: KEY, DEVKEY: DEVKEY, deviceId: deviceId, validEmail: validEmail, validPhone: validPhone, firstName: firstName, buildRecord: buildRecord, isPast: isPast, mount: mount };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.KilRsvp = api;
})(typeof window !== 'undefined' ? window : globalThis);
