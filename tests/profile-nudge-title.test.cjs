'use strict';
// Profile page: the tab title follows the listing type (not always "Artist Profile"), and an owner with an unpublished listing gets a next-step nudge.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const src = fs.readFileSync(path.join(__dirname, '..', 'assets/js/pages/profile-main.js'), 'utf8');
const conn = fs.readFileSync(path.join(__dirname, '..', 'assets/js/pages/connect-roster.js'), 'utf8');
const chtml = fs.readFileSync(path.join(__dirname, '..', 'connect/index.html'), 'utf8');

test('title by listing type, generic "Profile" when unknown (never a wrong "Artist Profile")', () => {
  const line = src.match(/try\{var _tl=[^\n]*document\.title=[^\n]*\}catch\(e\)\{\}/)[0];
  const run = (P) => { const ctx = { PROFILE: P, document: { title: '' } }; vm.createContext(ctx); vm.runInContext(line, ctx); return ctx.document.title; };
  assert.strictEqual(run({ name: 'The Room', account_type: 'venue' }), 'The Room — Venue | KEEPITIL');
  assert.strictEqual(run({ name: 'Sound Co', entity_category: 'services' }), 'Sound Co — Services | KEEPITIL');
  assert.strictEqual(run({ name: 'DJ', account_type: 'artist' }), 'DJ — Artist | KEEPITIL');
  assert.strictEqual(run({ name: 'X' }), 'X — Profile | KEEPITIL');
});
test('Services badge exists in the category list', () => { assert.ok(/L=\{artist:'Artist',brand:'Brand',organizer:'Organizer',venue:'Venue',services:'Services'\}/.test(src)); });
test('owner nudge: shown only to the owner while draft/review; opens Edit Profile; not a delegated handler', () => {
  const body = src.match(/function pubNudge\(\)\{[\s\S]*?\n\}\nfunction updateOwnerUI/)[0].replace(/function updateOwnerUI$/, '');
  const mk = (st, can) => {
    const cta = { parentNode: { insertBefore: (el) => { cta.el = el; } }, nextSibling: null }; let opened = 0; const els = {};
    const doc = { querySelector: () => cta, getElementById: (id) => (id === 'pfPubNudge' ? cta.el || null : null), createElement: () => { const e = { style: {}, id: '', innerHTML: '', querySelector: () => ({ addEventListener: (_t, f) => { e.click = f; } }) }; return e; } };
    const ctx = { PROFILE: { status: st }, CAN_EDIT: () => can, document: doc, openEditProfile: () => { opened++; } }; vm.createContext(ctx); vm.runInContext(body + ';this.f=pubNudge', ctx); ctx.f();
    return { cta, ctx, get opened() { return opened; } };
  };
  let t = mk('review', true); assert.ok(t.cta.el && /not public yet/.test(t.cta.el.innerHTML)); t.cta.el.click(); assert.strictEqual(t.opened, 1);
  assert.ok(!mk('published', true).cta.el, 'published: no nudge'); assert.ok(!mk('review', false).cta.el, 'visitors never see it'); assert.ok(!mk('hidden', true).cta.el, 'staff-hidden: no nudge');
  assert.ok(!/data-click="[^"]*[Nn]udge/.test(src));
});
test('Connect: Services stat shows only when there is at least one Services listing', () => {
  assert.ok(/id="statSvc" style="display:none"/.test(chtml));
  assert.ok(/const showSvc=\(\)=>\{var n=cnt\('services'\)/.test(conn));
  assert.strictEqual((conn.match(/showSvc\(\);/g) || []).length, 3);
});
