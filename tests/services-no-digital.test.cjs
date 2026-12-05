'use strict';
// /services lists services only. The digital products (Lyric Visual Pack, Release Rollout Kit download) were removed on 2026-12-05
// after Muse flagged them on the live page 19 checks running. shop-hub.js only fills cards that exist, so offers.json cannot bring them back.
const test = require('node:test'), assert = require('node:assert/strict'), fs = require('fs'), path = require('path');
const raw = (f) => fs.readFileSync(path.join(__dirname, '..', f), 'utf8');
const DIGITAL = /lyric[\s-]visual|rollout|data-offer="[^"]*(kit|pack)"[^>]*>\s*<p class="kicker">Download|<p class="kicker">Download<\/p>|digital (products|items)/i;
const offers = (h) => (h.match(/data-offer="([^"]+)"/g) || []).map((m) => m.slice(12, -1));

test('/services has no digital-product card, buy link, or digital wording', () => {
  const h = raw('services/index.html');
  assert.doesNotMatch(h, DIGITAL);
  assert.ok(!/buy\.stripe\.com\/14A3cv74p3vs68t9W51440f|buy\.stripe\.com\/9B6eVd2O94zw68t9W51440h/.test(h), 'neither Stripe payment link remains');
  assert.deepEqual(offers(h), ['social-media-management-standard', 'social-media-management-premium', 'artist-launch-package', 'merch-store-build',
    'merch-store-management', 'brand-presence-pass', 'brand-presence-management', 'event-promo-package', 'release-strategy-session',
    'release-graphics-pack', 'soundcloud-audit']);
  assert.match(h, /release help from \$29\./, 'the "from" price matches the cheapest card left');
});

test('shop-hub.js only fills cards already on the page (it cannot add one back from offers.json)', () => {
  const js = raw('assets/js/shop-hub.js');
  assert.match(js, /var card = document\.querySelector\('\[data-offer="'\+o\.id\+'"\]'\);\s*if\(!card\) return;/);
  assert.doesNotMatch(js, /createElement\(['"]article/);
});

test('NEGATIVE CONTROL: the old cards trip the guard', () => {
  assert.match('<article class="offer" data-offer="lyric-visual-pack">', DIGITAL);
  assert.match('<p class="kicker">Download</p><h2>Release Rollout Kit</h2>', DIGITAL);
  assert.match('content="KEEPITIL services and digital products for artists"', DIGITAL);
  assert.doesNotMatch('<article class="offer" data-offer="soundcloud-audit"><p class="kicker">Service</p>', DIGITAL);
});
