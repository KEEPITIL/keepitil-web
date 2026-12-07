/* KEEPITIL attendee view (host-only). Reads kil_event_guestlist(p_slug); manual check-in through kil_event_set_checkin(p_slug, p_order_id, p_in).
   Pure helpers (filterGuests, stats, toCsv) are exported on KilGuestList for tests. All guest text is rendered with textContent, never as HTML. */
(function (root) {
  'use strict';
  function csvCell(v) { v = String(v == null ? '' : v); if (/^[=+\-@\t\r]/.test(v)) v = "'" + v; return /[",\n\r]/.test(v) ? '"' + v.replace(/"/g, '""') + '"' : v; }
  function filterGuests(list, q, flt) {
    q = String(q || '').trim().toLowerCase();
    return (list || []).filter(function (g) {
      var inn = !!g.checked_in_at;
      if (flt === 'in' && !inn) return false;
      if (flt === 'out' && inn) return false;
      if (!q) return true;
      return (String(g.name || '') + ' ' + String(g.email || '') + ' ' + String(g.tier || '')).toLowerCase().indexOf(q) >= 0;
    });
  }
  /* guests counts PEOPLE (qty), checked in counts people on checked-in orders */
  function stats(list) {
    var t = 0, i = 0; (list || []).forEach(function (g) { var q = Math.max(1, Number(g.qty) || 1); t += q; if (g.checked_in_at) i += q; });
    return { guests: t, checkedIn: i, left: t - i };
  }
  function toCsv(list) {
    var rows = [['name', 'email', 'ticket', 'quantity', 'type', 'checked_in_at']];
    (list || []).forEach(function (g) { rows.push([g.name, g.email, g.tier, g.qty, g.kind, g.checked_in_at || '']); });
    return rows.map(function (r) { return r.map(csvCell).join(','); }).join('\n') + '\n';
  }
  function boot(deps) {
    var win = deps.win, doc = win.document, $ = function (id) { return doc.getElementById(id); };
    var slug = (new win.URLSearchParams(win.location.search).get('e') || '').trim();
    var client = deps.client || win.supabase.createClient(deps.url, deps.key);
    var guests = [], status = $('status');
    function say(t, err) { status.textContent = t; status.className = err ? 'err' : ''; status.hidden = !t; }
    if (!/^[a-z0-9][a-z0-9-]{0,200}$/.test(slug)) { say('Open this page from your event (missing event).', true); return; }
    $('sub').textContent = slug; $('door').setAttribute('href', '/door.html');
    function render() {
      var s = stats(guests); $('n-guests').textContent = s.guests; $('n-in').textContent = s.checkedIn; $('n-left').textContent = s.left;
      var shown = filterGuests(guests, $('q').value, $('flt').value), ul = $('list'); ul.textContent = '';
      shown.forEach(function (g) {
        var li = doc.createElement('li'); li.className = 'g';
        var who = doc.createElement('div'); who.className = 'who';
        var nm = doc.createElement('div'); nm.className = 'nm'; nm.textContent = g.name || g.email || 'Guest'; who.appendChild(nm);
        var meta = doc.createElement('div'); meta.className = 'meta'; meta.textContent = [g.email, g.tier + (g.qty > 1 ? ' × ' + g.qty : '')].filter(Boolean).join(' · '); who.appendChild(meta);
        if (g.checked_in_at) { var c = doc.createElement('div'); c.className = 'chk'; c.textContent = 'Checked in ' + new Date(g.checked_in_at).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' }); who.appendChild(c); }
        li.appendChild(who);
        if (g.kind === 'order') {
          var b = doc.createElement('button'); b.type = 'button'; b.className = 'btn' + (g.checked_in_at ? ' ghost' : ' on'); b.textContent = g.checked_in_at ? 'Undo check-in' : 'Check in';
          b.setAttribute('aria-label', (g.checked_in_at ? 'Undo check-in for ' : 'Check in ') + (g.name || g.email || 'guest'));
          b.addEventListener('click', function () { toggle(g, b); }); li.appendChild(b);
          if (refundsOn && !g.checked_in_at) li.appendChild(refundControl(g));
        }
        ul.appendChild(li);
      });
      $('none').hidden = shown.length > 0;
    }
    /* REFUNDS: OFF unless the page passes refunds:true AND the server function is switched on (it is not: it moves real money, Joe decides). Two clicks: Refund, then Confirm. The ticket amount only; the service fee is not refunded. */
    var refundsOn = deps.refunds === true;
    function refundControl(g) {
      var wrap = doc.createElement('span'); wrap.className = 'refund';
      var b = doc.createElement('button'); b.type = 'button'; b.className = 'btn ghost'; b.textContent = 'Refund'; b.setAttribute('aria-label', 'Refund ' + (g.name || g.email || 'this order'));
      b.addEventListener('click', function () {
        wrap.textContent = '';
        var q = doc.createElement('span'); q.className = 'meta'; q.textContent = 'Refund this order? The ticket price goes back to the buyer; the service fee is not refunded. This cannot be undone. ';
        var yes = doc.createElement('button'); yes.type = 'button'; yes.className = 'btn on'; yes.textContent = 'Confirm refund';
        var no = doc.createElement('button'); no.type = 'button'; no.className = 'btn ghost'; no.textContent = 'Cancel';
        no.addEventListener('click', function () { wrap.replaceWith(refundControl(g)); });
        yes.addEventListener('click', function () { doRefund(g, yes, no, wrap); });
        wrap.appendChild(q); wrap.appendChild(yes); wrap.appendChild(no);
      });
      wrap.appendChild(b); return wrap;
    }
    async function doRefund(g, yes, no, wrap) {
      yes.disabled = true; no.disabled = true;
      try {
        var s = await client.auth.getSession(); var tok = s && s.data && s.data.session && s.data.session.access_token;
        if (!tok) { say('Sign in again to refund an order.', true); yes.disabled = false; no.disabled = false; return; }
        var f = deps.fetch || win.fetch.bind(win);
        var resp = await f((deps.refundUrl || (deps.url + '/functions/v1/organizer-refund')), { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + tok }, body: JSON.stringify({ order_id: g.id, confirm: true }) });
        var j = await resp.json().catch(function () { return {}; });
        if (!resp.ok || !j || j.ok !== true) { say((j && j.message) || 'The refund was not sent. Nothing was charged back. Try again or email info@keepitil.com.', true); yes.disabled = false; no.disabled = false; return; }
        wrap.textContent = 'Refund sent. This order shows as refunded when Stripe confirms.'; say('');
      } catch (e) { say('The refund was not sent. Check your connection and try again.', true); yes.disabled = false; no.disabled = false; }
    }
    async function toggle(g, b) {
      b.disabled = true;
      var r = await client.rpc('kil_event_set_checkin', { p_slug: slug, p_order_id: g.id, p_in: !g.checked_in_at });
      var d = (r && r.data) || {};
      if (r.error || d.error) { say((d && d.message) || 'Could not update this guest. Check your connection and try again.', true); b.disabled = false; return; }
      g.checked_in_at = d.checked_in_at || null; say(''); render();
    }
    async function load() {
      say('Loading your attendees…');
      var s = await client.auth.getSession();
      if (!s || !s.data || !s.data.session) { say('Sign in with your organizer account to see your attendees.', true); status.appendChild(doc.createTextNode(' ')); var a = doc.createElement('a'); a.href = '/apply?next=' + encodeURIComponent('/guests.html?e=' + slug); a.textContent = 'Sign in'; status.appendChild(a); return; }
      var r = await client.rpc('kil_event_guestlist', { p_slug: slug }); var d = (r && r.data) || {};
      if (r.error || d.error) { say((d && d.message) || 'Could not load your attendees. Check your connection and try again.', true); return; }
      guests = Array.isArray(d.guests) ? d.guests : []; say(''); $('body').hidden = false; render();
      /* Sub-heading: the event's name, not its slug (fixture walk 2026-12-03). The slug stays if the name cannot be read. */
      Promise.resolve(client.rpc('get_public_event', { p_slug: slug })).then(function (er) {
        var row = er && !er.error && Array.isArray(er.data) ? er.data[0] : null;
        if (row && typeof row.title === 'string' && row.title.trim()) $('sub').textContent = row.title.trim();
      }).catch(function () {});
    }
    $('q').addEventListener('input', render); $('flt').addEventListener('change', render); $('reload').addEventListener('click', load);
    $('csv').addEventListener('click', function () {
      var u = win.URL.createObjectURL(new win.Blob([toCsv(guests)], { type: 'text/csv;charset=utf-8' })); var a = doc.createElement('a'); a.href = u; a.download = slug + '-guest-list.csv'; doc.body.appendChild(a); a.click(); a.remove(); setTimeout(function () { win.URL.revokeObjectURL(u); }, 1000);
    });
    return load();
  }
  root.KilGuestList = { boot: boot, filterGuests: filterGuests, stats: stats, toCsv: toCsv, csvCell: csvCell };
  if (typeof module !== 'undefined' && module.exports) module.exports = root.KilGuestList;
})(typeof window !== 'undefined' ? window : globalThis);
