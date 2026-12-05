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

// G16 (2026-12-05): the same two products were still sold on /artists (Stripe links) and promised on /shop (download FAQ + Downloads button).
const LINKS = /buy\.stripe\.com\/14A3cv74p3vs68t9W51440f|buy\.stripe\.com\/9B6eVd2O94zw68t9W51440h/;
const NAMED = /lyric[\s-]visual|rollout[\s-]kit|release-rollout-kit/i;
test('/artists no longer sells the Lyric Visual Pack or the Release Rollout Kit; the other artist cards stay', () => {
  const h = raw('artists.html');
  assert.doesNotMatch(h, NAMED); assert.ok(!LINKS.test(h), 'neither Stripe payment link remains');
  for (const plan of ['Release Graphics Pack', 'SoundCloud Audit']) assert.ok(h.includes(plan) || h.includes(plan.replace('Release ', '')), plan);
});
test('/shop has no download FAQ, no Downloads collection button, and its JSON-LD still parses', () => {
  const h = raw('shop/index.html');
  assert.doesNotMatch(h, NAMED); assert.doesNotMatch(h, /data-collection="downloads"|When do I get my download|and downloads/);
  assert.doesNotThrow(() => JSON.parse(h.match(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/)[1]));
});
test('offers.json and /about carry no digital product', () => {
  const o = JSON.parse(raw('assets/data/offers.json'));
  assert.deepEqual(o.offers.filter((x) => x.category === 'download' || NAMED.test(x.id + x.name)), []);
  assert.deepEqual(o.collections.filter((c) => c.id === 'downloads'), []);
  assert.doesNotMatch(raw('about.html'), /rollout kits|Services &amp; Downloads/);
});
test('NEGATIVE CONTROL: the old cards trip the guard', () => {
  assert.match('<article class="offer" data-offer="lyric-visual-pack">', DIGITAL);
  assert.match('<p class="kicker">Download</p><h2>Release Rollout Kit</h2>', DIGITAL);
  assert.match('content="KEEPITIL services and digital products for artists"', DIGITAL);
  assert.doesNotMatch('<article class="offer" data-offer="soundcloud-audit"><p class="kicker">Service</p>', DIGITAL);
  assert.match('<div class="plan">Lyric Visual Pack</div>', NAMED); assert.match('<p>The Release Rollout Kit download link is in your order email</p>', NAMED);
  assert.ok(LINKS.test('https://buy.stripe.com/9B6eVd2O94zw68t9W51440h'));
});

// 12-05 (after #584): the Terms of Service no longer list the removed packs or promise "digital packs".
test('terms.html no longer names the Lyric Visual Pack, the Release Rollout Kit, or digital packs; the remaining artist services stay listed', () => {
  const h = raw('terms.html');
  assert.doesNotMatch(h, NAMED); assert.doesNotMatch(h, /lyric visuals|rollout|digital packs/i);
  assert.match(h, /\(launch, strategy, graphics and audit packs, and monthly social media management\)/);
  assert.match(h, /graphics and written deliverables are delivered digitally/);
});
test('NEGATIVE CONTROL: the old terms sentence is caught by the same check', () => {
  const old = 'Artist services sold at keepitil.com/artists (launch, strategy, graphics, lyric visuals, audit and rollout-kit packs, and monthly social media management)';
  assert.match(old, /lyric visuals|rollout|digital packs/i);
});
