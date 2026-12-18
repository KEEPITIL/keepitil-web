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
  assert.ok(/getElementById\('epAcct'\);\s*if\(_ac&&PROFILE\.account_type\)\{[^]*?_ac\.value=PROFILE\.account_type;/.test(src));
});
test('no review/publish status is written by the edit form', () => {
  const m = src.match(/var meta=\{[\s\S]*?updated_at:new Date\(\)\.toISOString\(\) \};/)[0];
  assert.ok(!/status\s*:/.test(m));
});

// ---- instant publish (Free listings, Joseph via Muse 2026-12-14): owner Publish / Unpublish in Edit Profile ----
function pubCtx(status, reply) {
  const body = src.match(/var PUB_OWNER_STATES=[\s\S]*?\nfunction toggleCat/)[0].replace(/function toggleCat$/, '');
  const els = { epPubState: { textContent: '' }, epPubBtn: { textContent: '', style: {}, disabled: false } };
  const calls = []; const toasts = [];
  const SB = { from: () => ({ update: (v) => ({ eq: () => ({ select: () => { calls.push(v); return Promise.resolve(reply(v)); } }) }) }) };
  const ctx = { pubNudge: () => {}, PROFILE: { status }, document: { getElementById: (id) => els[id] }, SB, PROFILE_SLUG: 's', CAN_EDIT: () => true, toast: (m) => toasts.push(m) };
  vm.createContext(ctx); vm.runInContext(body, ctx); return { ctx, els, calls, toasts };
}
test('Edit Profile has a Publish/Unpublish control wired to the delegated handler', () => {
  assert.ok(/id="epPubBtn" data-click="togglePublishListing"/.test(src));
  assert.ok(/KilActions\.allow\(\[[^\]]*"togglePublishListing"/.test(src));
});
test('draft/review shows Publish; published shows Unpublish; staff-hidden shows no button', () => {
  let t = pubCtx('review', () => ({})); t.ctx.pubRender(); assert.strictEqual(t.els.epPubBtn.textContent, 'Publish listing'); assert.notStrictEqual(t.els.epPubBtn.style.display, 'none');
  t = pubCtx('published', () => ({})); t.ctx.pubRender(); assert.strictEqual(t.els.epPubBtn.textContent, 'Unpublish listing');
  t = pubCtx('hidden', () => ({})); t.ctx.pubRender(); assert.strictEqual(t.els.epPubBtn.style.display, 'none'); assert.ok(/hidden by KEEPITIL staff/.test(t.els.epPubState.textContent));
  t = pubCtx('removed', () => ({})); t.ctx.pubRender(); assert.strictEqual(t.els.epPubBtn.style.display, 'none');
});
test('toggle publishes review -> published and unpublishes published -> draft; confirms the row came back changed', async () => {
  let t = pubCtx('review', (v) => ({ data: [{ status: v.status }] })); t.ctx.togglePublishListing(); await new Promise((r) => setImmediate(r));
  assert.strictEqual(JSON.stringify(t.calls), '[{"status":"published"}]'); assert.strictEqual(t.ctx.PROFILE.status, 'published');
  t = pubCtx('published', (v) => ({ data: [{ status: v.status }] })); t.ctx.togglePublishListing(); await new Promise((r) => setImmediate(r));
  assert.strictEqual(JSON.stringify(t.calls), '[{"status":"draft"}]'); assert.strictEqual(t.ctx.PROFILE.status, 'draft');
});
test('a staff-hidden listing cannot be re-published from the page, and a silently ignored change is reported', async () => {
  let t = pubCtx('hidden', (v) => ({ data: [{ status: v.status }] })); t.ctx.togglePublishListing(); await new Promise((r) => setImmediate(r));
  assert.strictEqual(t.calls.length, 0);
  t = pubCtx('review', () => ({ data: [{ status: 'review' }] })); t.ctx.togglePublishListing(); await new Promise((r) => setImmediate(r));
  assert.strictEqual(t.ctx.PROFILE.status, 'review'); assert.ok(t.toasts.some((m) => /Could not change/.test(m)));
});

// ---- the prod publish gate's check_violation text, in plain words (real messages from profile_meta_publish_gate) ----
test('gate "missing:" messages become plain words, never the generic toast', async () => {
  const gate = 'profile "x" cannot be published — missing: public name, account_type (never NULL), entity category, short description';
  const t = pubCtx('review', () => ({ error: { message: gate } }));
  t.ctx.togglePublishListing(); await new Promise((r) => setImmediate(r));
  const m = t.toasts.join('|');
  assert.ok(/add: a display name, an account type, a category, a short description/.test(m), m);
  assert.ok(!/Could not change/.test(m));
  assert.ok(!/entity category|account_type|NULL|check_violation|cannot be published/.test(m), 'no database wording');
  assert.ok(/Save changes, then publish/.test(t.els.epPubState.textContent));
  assert.strictEqual(t.ctx.PROFILE.status, 'review');
});
test('gate "needs at least 2 of" message is plain too; unknown errors fall back to the generic toast', async () => {
  const two = 'profile "x" cannot be published — needs at least 2 of: image, location, genre/industry, relationship, working link (has 1)';
  let t = pubCtx('review', () => ({ error: { message: two } })); t.ctx.togglePublishListing(); await new Promise((r) => setImmediate(r));
  assert.ok(/at least 2 of: a profile photo, a location, a category/.test(t.toasts.join('|')));
  t = pubCtx('review', () => ({ error: { message: 'network down' } })); t.ctx.togglePublishListing(); await new Promise((r) => setImmediate(r));
  assert.ok(/Could not change your listing visibility/.test(t.toasts.join('|')));
});
