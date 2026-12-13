'use strict';
// CREATE = RADIO · EVENT · CHAT (Founder 2026-12-13). /create and /radio serve the same page. A filter bar at the top picks
// the view: RADIO (default, full-screen player for the one site radio: stations, track controls, save tracks, create a
// playlist, Suno affiliate link), EVENT (the event creator; log in at the final step), CHAT (locked until signed in).
// The AI assistant is gone from the page and from the site (keepitil-ai.js no longer defines the chat widget).
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');

const ROOT = path.join(__dirname, '..');
const read = (f) => fs.readFileSync(path.join(ROOT, f), 'utf8');
const CREATE = read('create/index.html');
const RADIO = read('radio/index.html');
const JS = read('assets/js/pages/radio-page.js');
const AI = read('assets/js/keepitil-ai.js');

test('/radio serves the byte-identical page as /create (so /radio is not a 404)', () => {
  assert.equal(RADIO, CREATE);
  assert.match(RADIO, /<link rel="canonical" href="https:\/\/keepitil\.com\/create\/"\/>/);
});

test('a filter bar with RADIO, EVENT and CHAT tabs, RADIO selected by default', () => {
  const tabs = [...CREATE.matchAll(/<button type="button" class="ct-tab" role="tab" id="ct-tab-(\w+)" aria-controls="ct-(\w+)" aria-selected="(true|false)"/g)];
  assert.deepEqual(tabs.map((m) => m[1]), ['radio', 'event', 'chat']);
  assert.deepEqual(tabs.map((m) => m[3]), ['true', 'false', 'false']);
  assert.match(CREATE, /<div class="ct-bar" role="tablist"/);
  assert.match(CREATE, /\.ct-bar\{position:sticky;/, 'the bar stays at the top of the screen');
  assert.match(CREATE, /<section class="ct-panel" id="ct-radio" role="tabpanel"[^>]*>/);
  assert.match(CREATE, /<section class="ct-panel" id="ct-event" role="tabpanel"[^>]*hidden>/);
  assert.match(CREATE, /<section class="ct-panel" id="ct-chat" role="tabpanel"[^>]*hidden>/);
});

test('RADIO fills the screen and carries stations, track controls, save, playlists and the Suno affiliate link', () => {
  assert.match(CREATE, /\.cr-stage\{[^}]*min-height:calc\(var\(--kil-vh,100dvh\)/);
  for (const id of ['crPrevSt', 'crPrev', 'crMute', 'crNext', 'crNextSt', 'crSave', 'crStations', 'crSaved', 'radioPlaylistHost', 'crSuno']) assert.match(CREATE, new RegExp('id="' + id + '"'), id);
  assert.match(CREATE, /<a class="rp-btn" id="crSuno" href="https:\/\/suno\.com\/[^"]*" target="_blank" rel="noopener sponsored"/);
  assert.match(CREATE, /Affiliate link: KEEPITIL may earn a commission/);
});

test('the page script drives the ONE site radio through its public hooks and adds no endpoint', () => {
  for (const h of ['__kilRadioSelect', '__kilRadioSong', '__kilRadioPlaylists', 'kil-radio-state']) assert.ok(JS.includes(h), h);
  assert.match(JS, /KIL_PLAYLIST_SUBMIT\.mount/);
  assert.match(JS, /kil_saved_tracks_v1/, 'saved tracks are kept on this device');
  assert.doesNotMatch(JS, /fetch\(|XMLHttpRequest|functions\/v1|api\.anthropic|api\.openai|createElement\('iframe'\)/);
});

test('EVENT holds the event creator; CHAT is locked until signed in and its log-in link comes back to the chat tab', () => {
  assert.ok(CREATE.indexOf('id="ct-event"') < CREATE.indexOf('id="createHub"') && CREATE.indexOf('id="createHub"') < CREATE.indexOf('id="ct-chat"'));
  assert.match(CREATE, /id="ccLocked"/);
  assert.match(CREATE, /<div class="rp" id="ccOpen" hidden>/);
  assert.match(CREATE, /href="\/apply\?next=%2Fcreate%2F%3Ftab%3Dchat"/);
  assert.match(JS, /function signedIn\(\)[\s\S]*?sb-\.\*-auth-token/);
  assert.match(JS, /\$\('ccLocked'\)\.hidden = inn;/);
});

test('no AI assistant: no ask form on the page and no chat widget in keepitil-ai.js', () => {
  assert.doesNotMatch(CREATE, /radioAskForm|ASK KEEPITIL|keepitil-ai\.js/);
  assert.doesNotMatch(JS, /KIL_CHAT_OPEN/);
  assert.doesNotMatch(AI, /kilo-btn'|KIL_CHAT_OPEN\s*=|createElement\('button'\)/);
});

test('Creator Rewards and the old counter row are not on the page', () => {
  assert.doesNotMatch(CREATE, /creator rewards/i);
  assert.doesNotMatch(CREATE, /\d+ CREATORS?\s*·\s*\d+ ENTRIES/i);
});

test('NEGATIVE CONTROL: a page whose RADIO tab is not the default fails the tab check', () => {
  const pre = CREATE.replace('aria-controls="ct-radio" aria-selected="true"', 'aria-controls="ct-radio" aria-selected="false"');
  const tabs = [...pre.matchAll(/class="ct-tab" role="tab" id="ct-tab-(\w+)" aria-controls="ct-(\w+)" aria-selected="(true|false)"/g)];
  assert.notDeepEqual(tabs.map((m) => m[3]), ['true', 'false', 'false']);
});
