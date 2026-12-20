'use strict';
// 2026-12-20, Joe approved: Nick Doe + OSCARIN artist features. Handles only (no email/phone), real heroes, in the sitemap.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const ROOT = path.join(__dirname, '..');
const read = (p) => fs.readFileSync(path.join(ROOT, p), 'utf8');
const jpegSize = (p) => { const b = fs.readFileSync(path.join(ROOT, p)); let i = 2; while (i < b.length) { if (b[i] !== 0xff) { i++; continue; } const m = b[i + 1]; if (m >= 0xc0 && m <= 0xc3) return [b.readUInt16BE(i + 7), b.readUInt16BE(i + 5)]; i += 2 + b.readUInt16BE(i + 2); } return null; };

for (const [slug, h1] of [['nickdoe', 'Nick Doe — From Midnight Parties in My Garage'], ['oscarin', 'OSCARÍN — From the Sand to the Skyline']]) {
  test(`${slug}: page exists with its title, canonical, sources, and the two hero files`, () => {
    const h = read(`article/artist/${slug}/index.html`);
    assert.match(h, new RegExp('<h1>' + h1.replace(/[()]/g, '\\$&') + '</h1>'));
    assert.match(h, new RegExp(`rel="canonical" href="https://keepitil.com/article/artist/${slug}/"`));
    assert.match(h, new RegExp(`/assets/images/artbg-${slug}\\.jpg`));
    assert.match(h, new RegExp(`/assets/images/artbg-${slug}-m\\.jpg`));
    assert.ok((h.match(/<li>/g) || []).length >= 6, 'sources and details render');
    assert.match(read('sitemap.xml'), new RegExp(`<loc>https://keepitil.com/article/artist/${slug}/</loc>`));
  });
  test(`${slug}: handles only. No email address (except KEEPITIL's own info@) and no phone number or tel: link anywhere`, () => {
    const h = read(`article/artist/${slug}/index.html`);
    const mails = (h.match(/[A-Za-z0-9._%+-]+@[A-Za-z0-9-]+\.[A-Za-z]{2,}/g) || []).filter((m) => m !== 'info@keepitil.com');
    assert.deepEqual(mails, [], 'no personal email');
    assert.doesNotMatch(h, /tel:|\(\d{3}\)\s?\d{3}-\d{4}|\b\d{3}[-.]\d{3}[-.]\d{4}\b/);
  });
  test(`${slug}: heroes are native-resolution photos (no upscale): desktop landscape crop + portrait phone file`, () => {
    const [dw, dh] = jpegSize(`assets/images/artbg-${slug}.jpg`), [mw, mh] = jpegSize(`assets/images/artbg-${slug}-m.jpg`);
    assert.ok(dw > dh && dw >= 1200, 'desktop hero landscape and sharp');
    assert.ok(mh > mw && mw >= 1200, 'phone hero portrait and sharp');
  });
}

test('oscarin only: the deck over the white jersey is pure white with a dark halo; the other new page keeps the template deck', () => {
  const o = read('article/artist/oscarin/index.html'), n = read('article/artist/nickdoe/index.html');
  assert.match(o, /\.artlead \.deck\{color:#fff;font-weight:500;text-shadow:0 0 2px rgba\(0,0,0,\.95\)/);
  assert.doesNotMatch(n, /\.artlead \.deck\{color:#fff/);
  assert.doesNotMatch(o, /artlead::(before|after)/, 'no landing scrim (template rule)');
});
