'use strict';
// The profile edit form offers a Services category and saves profile_meta.entity_category (what the spotlight filters on).
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const src = fs.readFileSync(path.join(__dirname, '..', 'assets/js/pages/profile-main.js'), 'utf8');

function pick() {
  const cats = src.match(/var KIL_ENTITY_CATS=[^;]*;/)[0];
  const fn = src.match(/function pickEntityCategory\([\s\S]*?\n\}/)[0];
  const ctx = {}; vm.createContext(ctx); vm.runInContext(cats + fn + ';this.f=pickEntityCategory', ctx);
  return ctx.f;
}
test('Services is a category checkbox, an account type, and has its own detail box', () => {
  assert.ok(/class="epCat" value="services"[^>]*> Services/.test(src));
  assert.ok(/<option value="services">Services<\/option>/.test(src));
  assert.ok(/data-cat="services"/.test(src) && /id="epSvcType"/.test(src));
  assert.ok(/services:\{type:g\('epSvcType'\),area:g\('epSvcArea'\),link:g\('epSvcLink'\)\}/.test(src));
});
test('pickEntityCategory: account type wins, then first ticked listing category, then existing', () => {
  const f = pick();
  assert.strictEqual(f('organizer', ['venue'], 'artist'), 'organizer');
  assert.strictEqual(f('', ['services', 'venue'], null), 'services');
  assert.strictEqual(f('user', ['brand'], null), 'brand');
  assert.strictEqual(f('', [], 'artist'), 'artist');
  assert.strictEqual(f('', [], null), null);
  assert.strictEqual(f('bogus', ['nope'], undefined), null);
});
test('save writes entity_category only when known (an empty pick must not null an existing value)', () => {
  assert.ok(/if\(_ec\)\{ meta\.entity_category=_ec;/.test(src));
  assert.ok(!/entity_category:pickEntityCategory/.test(src));
});
test('existing account_type / entity_category are loaded and the account-type select is prefilled', () => {
  assert.ok(/PROFILE\.account_type=d\.account_type\|\|PROFILE\.account_type; PROFILE\.entity_category=d\.entity_category/.test(src));
  assert.ok(/getElementById\('epAcct'\); if\(_ac&&PROFILE\.account_type\) _ac\.value=PROFILE\.account_type/.test(src));
});
test('no review/publish status is written by the edit form', () => {
  const m = src.match(/var meta=\{[\s\S]*?updated_at:new Date\(\)\.toISOString\(\) \};/)[0];
  assert.ok(!/status\s*:/.test(m));
});
