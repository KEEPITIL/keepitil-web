// Opaque listing slugs (Joe 2026-11-28 via KODE/Grok): a listing can be opened as listing.html?id=<license id> OR listing.html?s=<slug>, both served directly by the same page (no redirect);
// the page's canonical tag names the slug URL, and new links built by the brands tab and the finder use the slug once the slug file exists. A slug is "l" + 10 base32 characters of
// SHA-256("fmw-listing-v1:" + the lower-case id): deterministic, no license number in the URL text, computed the same in node (tools/listing-slugs.js, tests) and in the browser (SubtleCrypto).
// data/listing-slugs.json maps slug -> id for the listings the directory shows, so a slug URL can be opened. The listing page also computes a slug for ANY id, to write its canonical.
(function (root) {
  'use strict';
  var B32 = 'abcdefghijklmnopqrstuvwxyz234567', PREFIX = 'fmw-listing-v1:', RE = /^l[a-z2-7]{10}$/;
  function norm(id) { return String(id == null ? '' : id).trim().toLowerCase(); }
  function fromDigest(bytes) {
    var bits = 0, val = 0, out = '';
    for (var i = 0; i < bytes.length && out.length < 10; i++) { val = (val << 8) | bytes[i]; bits += 8; while (bits >= 5 && out.length < 10) { out += B32.charAt((val >>> (bits - 5)) & 31); bits -= 5; } val &= (1 << bits) - 1; }
    return 'l' + out;
  }
  function slugSync(id) { return fromDigest(require('crypto').createHash('sha256').update(PREFIX + norm(id)).digest()); }   // node only
  function slugAsync(id) {
    if (typeof module !== 'undefined' && module.exports) return Promise.resolve(slugSync(id));
    var c = root.crypto && root.crypto.subtle, enc = root.TextEncoder;
    if (!c || !enc) return Promise.reject(new Error('no SubtleCrypto'));
    return c.digest('SHA-256', new enc().encode(PREFIX + norm(id))).then(function (b) { return fromDigest(new Uint8Array(b)); });
  }
  // slug -> the listing id from data/listing-slugs.json, or null (unknown slug, no file, no network): the listing page then shows its usual not-found page
  // Fallback (hotfix 2026-11-29: the slug file was missing from the Pages upload and every ?s= URL showed the error page): when the file is missing, fails, or has no entry, the id is found by hashing the ids
  // of the shown listings (data/listings-names.json + data/business-names.json, the same files the slug file is built from): ~6.8k SHA-256 digests, about a tenth of a second. Never an error page for a real slug.
  function fromNames(slug) {
    if (!root.fetch || !(root.crypto && root.crypto.subtle)) return Promise.resolve(null);
    var get = function (u) { return root.fetch(u, { cache: 'no-store' }).then(function (r) { return r && r.ok ? r.json() : null; }).catch(function () { return null; }); };
    return Promise.all([get('data/listings-names.json'), get('data/business-names.json')]).then(function (r) {
      var ids = []; [r[0], r[1]].forEach(function (m) { ((m && m.names) || []).forEach(function (row) { if (Array.isArray(row) && typeof row[0] === 'string' && /^[a-z0-9-]{3,60}$/.test(row[0])) ids.push(row[0]); }); });
      var at = 0;
      function next() {
        if (at >= ids.length) return null;
        var chunk = ids.slice(at, at + 500); at += 500;
        return Promise.all(chunk.map(function (id) { return slugAsync(id).then(function (s) { return s === slug ? id : null; }); })).then(function (hit) { var m = hit.filter(Boolean)[0]; return m || next(); });
      }
      return next();
    }).catch(function () { return null; });
  }
  function resolve(slug) {
    if (!RE.test(String(slug))) return Promise.resolve(null);
    if (!root.fetch) return Promise.resolve(null);
    return root.fetch('data/listing-slugs.json', { cache: 'no-store' }).then(function (r) { return r && r.ok ? r.json() : null; }).then(function (m) { var id = m && m.slugs && m.slugs[slug]; return typeof id === 'string' && /^[a-z0-9-]{3,60}$/.test(id) ? id : null; }).catch(function () { return null; })
      .then(function (id) { return id || fromNames(slug); });
  }
  // data/listing-slugs.json -> { id: slug } (only well-formed pairs; the id side is lower-case and plain)
  function invert(file) {
    var m = file && file.slugs, out = {}; if (!m || typeof m !== 'object') return out;
    Object.keys(m).forEach(function (s) { var id = m[s]; if (RE.test(s) && typeof id === 'string' && /^[a-z0-9-]{3,60}$/.test(id)) out[id] = s; });
    return out;
  }
  var api = { RE: RE, PREFIX: PREFIX, norm: norm, slugSync: typeof module !== 'undefined' && module.exports ? slugSync : undefined, slugAsync: slugAsync, resolve: resolve, invert: invert, fromDigest: fromDigest };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.FMW_LISTING_SLUG = api;
})(typeof window !== 'undefined' ? window : globalThis);
