'use strict';
// Joe 12-05 (built 12-12, via KODE): /create BECOMES the Radio page and /radio serves the same page.
// On it people (a) create playlists, (b) ask the KEEPITIL assistant, (c) create events. Creator Rewards and the
// "1 CREATOR · 3 ENTRIES · 8 EVENTS" counter row are gone (Joe). No new endpoint and no new spend: the playlist form and the
// assistant already exist.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');

const ROOT = path.join(__dirname, '..');
const read = (f) => fs.readFileSync(path.join(ROOT, f), 'utf8');
const CREATE = read('create/index.html');
const RADIO = read('radio/index.html');
const JS = read('assets/js/pages/radio-page.js');

test('/radio serves the byte-identical page as /create (so /radio is not a 404)', () => {
  assert.equal(RADIO, CREATE);
  assert.match(RADIO, /<link rel="canonical" href="https:\/\/keepitil\.com\/create\/"\/>/);
});

test('the page carries the three jobs: playlists, ask KEEPITIL, create an event', () => {
  assert.match(CREATE, /id="radioPlaylistHost"/);
  assert.match(CREATE, /id="radioAskForm"/);
  assert.match(CREATE, /href="\/create-event"/);
  assert.match(CREATE, /<script src="\/assets\/js\/keepitil-playlist-submit\.js\?v=h[0-9a-f]{8}"><\/script>/);
  assert.match(CREATE, /<script src="\/assets\/js\/pages\/radio-page\.js\?v=h[0-9a-f]{8}"><\/script>/);
});

test('Creator Rewards and the old counter row are not on the page', () => {
  assert.doesNotMatch(CREATE, /creator rewards/i);
  assert.doesNotMatch(CREATE, /\d+ CREATORS?\s*·\s*\d+ ENTRIES/i);
});

test('the page script reuses the existing playlist form and assistant; it adds no endpoint', () => {
  assert.match(JS, /KIL_PLAYLIST_SUBMIT\.mount/);
  assert.match(JS, /KIL_CHAT_OPEN/);
  assert.doesNotMatch(JS, /fetch\(|XMLHttpRequest|functions\/v1|api\.anthropic|api\.openai/);
});

test('NEGATIVE CONTROL: a page without the ask form fails the check', () => {
  const pre = CREATE.replace('id="radioAskForm"', 'id="x"');
  assert.doesNotMatch(pre, /id="radioAskForm"/);
});
