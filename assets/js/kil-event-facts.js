/* KEEPITIL event facts: small pure helpers shared by the event page (assets/js/event-page.js) and the home-page event cards (index.html).
   Nothing here invents a fact. Each helper returns '' / null / [] when the row does not carry the thing, and the caller hides that part of the page.
   Muse's live check 2026-12-14 (EDM Train model): real flyer, start time, street address, lineup, price or FREE, honest ticket label.
   Fields read (all optional, all added by db/drafts/2026-12-14-event-facts.sql; until that is applied the rows simply lack them):
     street_address, price_min_cents, price_max_cents, price_currency, is_free, lineup (text[]).
   Run: node --test tests/kil-event-facts.test.cjs */
(function (root, factory) {
  var api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.KilEventFacts = api;
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  /* The generic art every artwork-less import got (features.cover_source = 'placeholder'). It is not a flyer. */
  function isPlaceholderImg(u) {
    return !u || /event-placeholder\.svg(\?|#|$)/i.test(String(u));
  }

  function money(cents, cur) {
    var n = Number(cents); if (!(n >= 0)) return '';
    var s = (n / 100).toFixed(2).replace(/\.00$/, '');
    var c = String(cur || 'usd').toLowerCase();
    return (c === 'usd' ? '$' : c.toUpperCase() + ' ') + s;
  }

  /* Price badge text from fields the row really has. '' when the row says nothing: the card then shows no price rather than a made-up one.
     Free wins only when the row says so (is_free, or a zero maximum). */
  function priceLabel(row) {
    if (!row) return '';
    var lo = row.price_min_cents, hi = row.price_max_cents;
    if (row.is_free === true || (hi != null && Number(hi) === 0 && (lo == null || Number(lo) === 0))) return 'FREE';
    if (lo != null && Number(lo) > 0) {
      var a = money(lo, row.price_currency);
      return (hi != null && Number(hi) > Number(lo)) ? 'From ' + a : a;
    }
    return '';
  }

  /* Hostname of the official seller (source_url), for an honest button: "Tickets on seatgeek.com". '' for our own events. */
  function sellerHost(row) {
    try { var u = new URL(row && row.source_url); if (u.protocol !== 'https:' && u.protocol !== 'http:') return ''; return u.hostname.replace(/^www\./, ''); } catch (e) { return ''; }
  }

  /* Ticket button text. free -> RSVP; outside seller -> named seller; otherwise the plain action. Never "BUY TICKETS" for a free or outside listing. */
  function ctaLabel(row) {
    var p = priceLabel(row);
    if (p === 'FREE') return 'RSVP free';
    var h = sellerHost(row);
    if (h) return 'Tickets on ' + h;
    return 'Buy tickets';
  }
  /* Short form for the card overlay, where there are two buttons side by side. */
  function ctaShort(row) {
    if (priceLabel(row) === 'FREE') return 'RSVP';
    return 'Tickets';
  }

  /* "7:30 PM" read from a seller listing address such as
     seatgeek.com/..../washington-district-of-columbia-capital-one-arena-2026-12-14-7-30-pm/concert/18621884 .
     Only used when starts_at carries no time of its own (midnight sharp = date only). Returns '' when the address has none. */
  function timeFromSourceUrl(sourceUrl) {
    var m = /-20\d\d-\d\d-\d\d-(\d{1,2})(?:-(\d{2}))?-(am|pm)(?:[\/?#-]|$)/i.exec(String(sourceUrl || ''));
    if (!m) return '';
    var h = +m[1]; if (h < 1 || h > 12) return '';
    return h + ':' + (m[2] || '00') + ' ' + m[3].toUpperCase();
  }

  /* SeatGeek has no time for the event ("time TBD"): it files it at 3:30 AM, and that placeholder is also the time in the listing address (.../2026-12-21-3-30-am/...). Such an event shows its DATE ONLY, never "3:30 AM". */
  function isTbdTime(sourceUrl, flag) {
    if (flag === true) return true;
    return /^https?:\/\/(?:www\.)?seatgeek\.com\/[^?#]*-20\d\d-\d\d-\d\d-3-30-am(?:[\/?#]|$)/i.test(String(sourceUrl || ''));
  }

  /* Start time in the event's zone, e.g. "7:30 PM EST". '' when the start has no time (midnight sharp in the event's zone: imports carry date only). */
  function timeLabel(iso, tz, sourceUrl, tbdFlag) {
    if (isTbdTime(sourceUrl, tbdFlag)) return '';
    try {
      var d = new Date(iso);
      if (iso && !isNaN(d.getTime())) {
        var f = new Intl.DateTimeFormat('en-US', { timeZone: tz || 'America/Los_Angeles', hour: 'numeric', minute: '2-digit', hour12: true, timeZoneName: 'short' }).formatToParts(d);
        var g = function (t) { for (var i = 0; i < f.length; i++) if (f[i].type === t) return f[i].value; return ''; };
        var h = g('hour'), m = g('minute'), ap = g('dayPeriod'), z = g('timeZoneName');
        if (!(h === '12' && m === '00' && /^AM$/i.test(ap))) return h + ':' + m + ' ' + ap.toUpperCase() + (z ? ' ' + z : '');
      }
    } catch (e) { /* fall through to the listing address */ }
    return timeFromSourceUrl(sourceUrl);
  }

  /* Street + city line. Only the street the row holds; never guessed from the venue name. */
  function addressLine(row) {
    if (!row) return '';
    var street = String(row.street_address || row.address || '').trim();
    if (!street) return '';
    var tail = [row.city, row.state].filter(Boolean).join(', ');
    return tail && street.toLowerCase().indexOf(String(row.city || '').toLowerCase()) < 0 ? street + ', ' + tail : street;
  }

  /* Billed names from a title like "iHeartRadio Jingle Ball - DC - with Jonas Brothers, Sombr, OneRepublic, and more".
     Only the explicit "with A, B, and more" / "feat. A, B" form. Returns [] when the title has no such list, so the Lineup section stays hidden. */
  function lineupFromTitle(title) {
    var t = String(title || '');
    var m = /\b(?:with|w\/|feat\.?|featuring|ft\.?)\s+(.+)$/i.exec(t);
    if (!m) return [];
    var tail = m[1].replace(/\s*,?\s*(?:and|&)\s+more\.?$/i, '').replace(/\s*(?:and|&)\s+more\.?$/i, '').replace(/[.\s]+$/, '');
    var parts = tail.split(/\s*,\s*|\s+(?:and|&)\s+/i).map(function (s) { return s.trim(); }).filter(function (s) { return s && s.length <= 60; });
    var seen = {}, out = [];
    parts.forEach(function (s) { var k = s.toLowerCase(); if (!seen[k]) { seen[k] = 1; out.push(s); } });
    return out.length >= 1 && out.length <= 12 ? out : [];
  }

  /* Names for the Lineup section: stored lineup (text[]) first, then the title list. */
  function lineupNames(row) {
    if (row && Array.isArray(row.lineup) && row.lineup.length) {
      return row.lineup.map(function (s) { return String(s || '').trim(); }).filter(Boolean).slice(0, 30);
    }
    return lineupFromTitle(row && row.title);
  }

  return { isPlaceholderImg: isPlaceholderImg, priceLabel: priceLabel, sellerHost: sellerHost, ctaLabel: ctaLabel, ctaShort: ctaShort,
           timeFromSourceUrl: timeFromSourceUrl, isTbdTime: isTbdTime, timeLabel: timeLabel, addressLine: addressLine, lineupFromTitle: lineupFromTitle, lineupNames: lineupNames };
});
