'use strict';
// /signup carries the free-listing flyer (byte-identical original PNG, full frame) and tells an invited business it can create its listing there.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const ROOT = path.join(__dirname, '..');
const PNG = path.join(ROOT, 'assets', 'images', 'keepitil-add-free-listing-flyer-SIGNUP.png');
const html = fs.readFileSync(path.join(ROOT, 'signup.html'), 'utf8');

test('flyer is the original SIGNUP PNG, byte-identical (sha256 + size from Drive)', () => {
  const b = fs.readFileSync(PNG);
  assert.strictEqual(b.length, 73205);
  assert.strictEqual(crypto.createHash('sha256').update(b).digest('hex'), '98a8f72e7bd380072f3ecb16cb6268da74bc55d14911053a243da7d6afe3f783');
  assert.strictEqual(b.readUInt32BE(16), 1200);
  assert.strictEqual(b.readUInt32BE(20), 1500);
});
test('no WebP/crop copy and the older flyer is not shipped', () => {
  const files = require('child_process').execSync('git ls-files', { cwd: ROOT }).toString();
  assert.ok(!/keepitil-add-free-listing-flyer[^\n]*\.webp/i.test(files));
  assert.ok(!/keepitil-add-free-listing-flyer\.png/i.test(files));
});
test('/signup shows the flyer: original png, alt text, full frame, responsive', () => {
  const m = html.match(/<img id="signup-flyer"[^>]*>/);
  assert.ok(m, 'flyer img present');
  assert.ok(m[0].includes('src="/assets/images/keepitil-add-free-listing-flyer-SIGNUP.png"'));
  assert.ok(m[0].includes('alt="Add your free listing on KEEPITIL"'));
  assert.ok(!/<picture|\.webp|object-fit/i.test(m[0]));
  assert.ok(/\.ev-flyer img\{[^}]*width:100%;height:auto/.test(html), 'scales with width, keeps aspect');
  assert.ok(!/\.ev-flyer[^{]*\{[^}]*(overflow:hidden|object-fit)/.test(html), 'no crop');
  assert.ok(/\.ev-flyer\{[^}]*max-width:380px/.test(html), 'never wider than the card, so no overflow at 375px');
});
test('/signup tells an invited business it can create its free listing', () => {
  const m = html.match(/<p class="biz-note"[^>]*>([\s\S]*?)<\/p>/);
  assert.ok(m, 'business note present');
  assert.ok(/Invited as a business\?/.test(m[1]));
  assert.ok(/free listing/i.test(m[1]));
  assert.ok(/create events/i.test(m[1]));
});
test('no cannabis or FMW wording on the page', () => {
  assert.ok(!/cannabis|weed|find my weed|findmyweed/i.test(html.replace(/user_metadata[^\n]*/g, '')));
});
