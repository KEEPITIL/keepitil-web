'use strict';
// Muse's 02:00 PT 2026-12-18 raw-HTML gaps (KODE): what a crawler reads BEFORE any JavaScript runs.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const { JSDOM } = require('jsdom');

const ROOT = path.join(__dirname, '..');
const rd = (f) => fs.readFileSync(path.join(ROOT, f), 'utf8');
const text = (html) => html.replace(/<script[\s\S]*?<\/script>/gi, ' ').replace(/<style[\s\S]*?<\/style>/gi, ' ').replace(/<!--[\s\S]*?-->/g, ' ').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ');

test('Connect: no "0 Services" in the served HTML (the Services stat is an empty hidden shell)', () => {
  const h = rd('connect/index.html');
  assert.match(h, /<div class="stat services" id="statSvc" style="display:none" hidden><\/div>/);
  assert.doesNotMatch(text(h.replace(/<button data-k="services">Services<\/button>/, '')), /\b0\s+Services\b/);
  assert.match(h, /<button data-k="services">Services<\/button>/, 'the Services filter tab stays (it lists real profiles when there are some)');
});

test('event page template: no "Private event", "password protected", "Tickets" or "Buy" words in the static HTML', () => {
  const t = text(rd('event.html'));
  assert.doesNotMatch(t, /Private event|password protected/i);
  assert.doesNotMatch(t, /\bTickets\b\s+(?:Buy|\d)/);
  assert.match(rd('event.html'), /<div class="tixhd" id="tix-hd"><\/div>/);
  assert.match(rd('event.html'), /<button class="tf-buy" id="tf-buy" type="button" disabled><\/button>/);
  assert.match(rd('assets/js/event-page.js'), /_th\.textContent='Tickets'.*_tb\.textContent='Buy'/s, 'the live script writes the words when it shows tiers');
});

test('password overlay: built by the script only when the event needs a password', async () => {
  const dom = new JSDOM('<!doctype html><div id="kil-pwgate"></div>', { url: 'https://keepitil.com/event.html?e=secret', runScripts: 'outside-only' });
  const w = dom.window;
  w.fetch = () => Promise.resolve({ json: () => Promise.resolve(true) });
  w.eval(rd('assets/js/event-password.js'));
  await new Promise((r) => setTimeout(r, 20));
  const g = w.document.getElementById('kil-pwgate');
  assert.equal(g.style.display, 'flex');
  assert.match(g.textContent, /Private event/); assert.match(g.textContent, /password protected/);
  assert.ok(w.document.getElementById('kil-pw') && w.document.getElementById('kil-pwgo') && w.document.getElementById('kil-pwerr'));
  const d2 = new JSDOM('<!doctype html><div id="kil-pwgate"></div>', { url: 'https://keepitil.com/event.html?e=open', runScripts: 'outside-only' });
  d2.window.fetch = () => Promise.resolve({ json: () => Promise.resolve(false) });
  d2.window.eval(rd('assets/js/event-password.js'));
  await new Promise((r) => setTimeout(r, 20));
  assert.equal(d2.window.document.getElementById('kil-pwgate').textContent, '');
});

test('prerendered event pages: an external/imported event says "No tickets listed"; an organizer event carries no ticket words; hydration removes the line', async () => {
  const mod = await import(path.join(ROOT, 'scripts', 'build-event-pages.mjs'));
  const tpl = rd('event.html');
  const base = { slug: 'show-a-20270101', title: 'Show A', starts_at: '2027-01-01T20:00:00Z', tz: 'America/Los_Angeles', venue: 'Club', city: 'Los Angeles', status: 'published' };
  const ext = mod.renderEventPage(tpl, Object.assign({}, base, { is_external: true }));
  assert.match(ext, /<p class="ev-notix" id="ev-notix">No tickets listed on KEEPITIL for this event\.<\/p>/);
  const own = mod.renderEventPage(tpl, Object.assign({}, base, { is_external: false }));
  assert.doesNotMatch(own, /ev-notix|No tickets listed/);
  assert.doesNotMatch(text(own), /Private event|\bBuy\b/);
  assert.match(rd('assets/js/event-page.js'), /getElementById|\$\('ev-notix'\)/);
  assert.match(rd('assets/js/event-page.js'), /\$\('ev-notix'\)/);
});

test('Discover Los Angeles: no "Loading published events" before JS; real links instead', () => {
  const h = rd('discover/los-angeles/index.html');
  assert.doesNotMatch(h, /Loading published events/);
  assert.match(h, /href="\/discover\/los-angeles\/this-weekend\/"/); assert.match(h, /href="\/discover\/los-angeles\/techno\/"/);
});

test('/this-weekend/ exists and sends people to Discover this weekend (refresh + canonical + visible link)', () => {
  const h = rd('this-weekend/index.html');
  assert.match(h, /<meta http-equiv="refresh" content="0; url=\/discover\/los-angeles\/this-weekend\/"\/>/);
  assert.match(h, /rel="canonical" href="https:\/\/keepitil\.com\/discover\/los-angeles\/this-weekend\/"/);
  assert.match(h, /<a href="\/discover\/los-angeles\/this-weekend\/">/);
  assert.ok(fs.existsSync(path.join(ROOT, 'discover', 'los-angeles', 'this-weekend', 'index.html')));
});

test('/create/ says creating events is free, the RSVP vs tickets split, and links /pricing/; no fee wording', () => {
  const t = text(rd('create/index.html'));
  assert.match(t, /Creating events is free/);
  assert.match(t, /RSVP only for a free guest list, or ticketed to sell tickets/);
  assert.match(rd('create/index.html'), /<a href="\/pricing\/">plans and pricing<\/a>/);
  // The one allowed fee word is the plain link to the Organizer fees page (KODE 12-18); no fee amounts or wording on /create/ itself.
  assert.match(rd('create/index.html'), /<a href="\/organizer-fees">Organizer fees<\/a>/);
  assert.doesNotMatch(t.replace(/Organizer fees/g, ''), /\bfees?\b|service charge|%\s*of/i);
});
