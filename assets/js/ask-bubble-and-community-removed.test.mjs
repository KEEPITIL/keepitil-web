// node --test assets/js/ask-bubble-and-community-removed.test.mjs
// Owner orders 2026-12-13 (Joe via Muse via KODE):
//  1) the floating "Ask KEEPITIL" chat bubble (#kilo-btn + #kilo-badge) is gone from every page
//     (it is also what the app webview showed). The Ask KEEPITIL card on Create is NOT touched.
//  2) Connect: Community is removed completely (tab, counter, pane, module, sitemap/seed references),
//     and a tab with 0 entries is hidden so no tab ever shows an empty "No matches".
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { JSDOM } from 'jsdom';

const root = new URL('../../', import.meta.url);
const read = (p) => readFileSync(new URL(p, root), 'utf8');
const AI = read('assets/js/keepitil-ai.js');
const ROSTER = read('assets/js/pages/connect-roster.js');
const HTML = read('connect/index.html');

/* ---------- 1. the Ask bubble ---------- */
test('keepitil-ai.js mounts the panel only: the floating button is never appended to the page', () => {
  assert.doesNotMatch(AI, /document\.body\.appendChild\(btn\)/);
  assert.match(AI, /document\.body\.appendChild\(panel\)/);
  assert.match(AI, /var btn\s*=\s*null;/);
  assert.match(AI, /var badge = null;/);
});

test('behavioural: running the assistant script leaves NO #kilo-btn / #kilo-badge, but the panel is mounted and KIL_CHAT_OPEN is NOT defined while the chat is hidden (Support falls back to mailto)', async () => {
  const dom = new JSDOM('<!doctype html><html><head></head><body><main></main></body></html>', { runScripts: 'outside-only', url: 'https://keepitil.com/', pretendToBeVisual: true });
  const w = dom.window;
  const calls = [];
  w.fetch = (u) => { calls.push(String(u)); return new Promise(() => {}); };
  w.matchMedia = w.matchMedia || (() => ({ matches: false, addEventListener() {}, removeEventListener() {} }));
  w.eval(AI);
  await new Promise((r) => setTimeout(r, 50));
  const d = w.document;
  assert.equal(d.getElementById('kilo-btn'), null, 'no floating bubble');
  assert.equal(d.getElementById('kilo-badge'), null, 'no badge');
  assert.ok(d.getElementById('kilo-panel'), 'panel is still mounted (code kept)');
  assert.equal(typeof w.KIL_CHAT_OPEN, 'undefined', 'Duet #679: no way to open or ask while the chat is hidden');
  const input = d.querySelector('#kilo-panel input'); const send = [...d.querySelectorAll('#kilo-panel button')].find((b) => /send/i.test(b.getAttribute('aria-label') || b.textContent || ''));
  if (input) { input.value = 'hello'; input.dispatchEvent(new w.KeyboardEvent('keydown', { key: 'Enter' })); }
  if (send) send.click();
  await new Promise((r) => setTimeout(r, 50));
  assert.equal(calls.filter((u) => /ask-echo|ask_crew|nexus-relay|agent-tool-invoke/.test(u)).length, 0, 'typing or sending reaches no assistant endpoint');
});

test('NEGATIVE CONTROL: the old code path (append the button) would be caught by the check above', () => {
  const mutated = AI.replace('document.body.appendChild(panel);', 'document.body.appendChild(btn);document.body.appendChild(panel);');
  assert.match(mutated, /document\.body\.appendChild\(btn\)/);
});

/* ---------- 2. Connect: Community removed ---------- */
test('Connect page: no Community tab, counter, pane, script or styles', () => {
  assert.doesNotMatch(HTML, /data-k="community"/);
  assert.doesNotMatch(HTML, /id="cO"/);
  assert.doesNotMatch(HTML, /commPane|commGate|comm-on|\.comm-|connect-main\.js/);
  assert.doesNotMatch(HTML, /<span>Community<\/span>/);
  assert.ok(!existsSync(new URL('assets/js/pages/connect-main.js', root)), 'the Community module is deleted');
  for (const k of ['artist', 'brand', 'venue']) assert.match(HTML, new RegExp('<button data-k="' + k + '">'), k + ' tab kept');
});

test('roster: no community kind, count or deep link; ?kind=community falls back to Artists', () => {
  assert.doesNotMatch(ROSTER, /community|__commActivate|__commSetQuery/i);
  assert.doesNotMatch(ROSTER, /\bcO\b/);
  const dom = new JSDOM(HTML.replace(/<script[\s\S]*?<\/script>/g, ''), { runScripts: 'outside-only', url: 'https://keepitil.com/connect/?kind=community' });
  const w = dom.window; w.fetch = () => new Promise(() => {});
  w.eval(ROSTER);
  assert.equal(w.document.body.dataset.kind, 'artist');
});

function boot(url = 'https://keepitil.com/connect/') {
  const dom = new JSDOM(HTML.replace(/<script[\s\S]*?<\/script>/g, ''), { runScripts: 'outside-only', url });
  const w = dom.window; w.fetch = () => new Promise(() => {});
  w.eval(ROSTER + '\n;window.__t={get DATA(){return DATA},set DATA(v){DATA=v},render:render,cnt:cnt};');
  return w;
}
const visibleTabs = (w) => [...w.document.getElementById('seg').children].filter((b) => b.style.display !== 'none').map((b) => b.dataset.k);

test('a tab with 0 entries is hidden; the grid never shows "No matches" on a default view', () => {
  const w = boot();
  const t = w.__t;
  for (const b of w.document.getElementById('seg').children) {
    const k = b.dataset.k;
    assert.equal(b.style.display === 'none', k !== 'artist' && t.cnt(k) === 0, k + ' is hidden exactly when it has 0 entries (Artists always has the pinned Get Featured card)');
  }
  assert.ok(visibleTabs(w).includes('artist'));
  assert.ok(!visibleTabs(w).includes('venue'), 'no seeded venues: Venues stays hidden until a venue row exists');
  assert.doesNotMatch(w.document.getElementById('grid').innerHTML, /No matches/);
});

test('rows arriving later bring the tab back, and a deep link to it is honoured once it has entries', () => {
  const w = boot('https://keepitil.com/connect/?kind=venue');
  assert.equal(w.document.body.dataset.kind, 'artist', 'no venues yet: shows the first tab that has entries');
  w.__t.DATA = w.__t.DATA.concat([{ name: 'Room A', city: 'LB', kinds: ['venue'], blog: '/venue?v=room-a' }]);
  w.__t.render();
  assert.ok(visibleTabs(w).includes('venue'));
  assert.equal(w.document.body.dataset.kind, 'venue', 'the requested tab returns when its rows load');
  assert.match(w.document.getElementById('grid').innerHTML, /Room A/);
});

test('once a visitor picks a tab, later data does not yank them away; emptying the tab hides it and moves them on', () => {
  const w = boot();
  w.__t.DATA = w.__t.DATA.concat([{ name: 'Room A', city: 'LB', kinds: ['venue'], blog: '/venue?v=room-a' }]);
  w.__t.render();
  w.document.querySelector('#seg button[data-k=venue]').click();
  assert.equal(w.document.body.dataset.kind, 'venue');
  w.__t.DATA = w.__t.DATA.filter((x) => !x.kinds.includes('venue'));
  w.__t.render();
  assert.ok(!visibleTabs(w).includes('venue'));
  assert.notEqual(w.document.body.dataset.kind, 'venue');
});

test('sitemaps carry no Community deep link', () => {
  for (const f of ['sitemap.xml', 'sitemap-events.xml']) { if (existsSync(new URL(f, root))) { const x = read(f); assert.doesNotMatch(x, /kind=community|\/connect\/?\?c=/, f); } }
});

/* ---------- 3. leftover Community links (Culture CTA, Create strip) ---------- */
test('no Culture "Discuss in Community" CTA in the shell and no "Communities for this CREATE" strip in vs-app.js', () => {
  const shell = read('keepitil-shell.js'), vs = read('vs-app.js');
  assert.doesNotMatch(shell, /Discuss in Community|community_culture_links|kil-culture-comm/);
  assert.doesNotMatch(vs, /Communities for this CREATE|community_for_competition|cd-comm|\/connect\/\?c=/);
  assert.match(shell, /SPONSORED \/ AFFILIATE SYSTEM/, 'the neighbouring block is intact');
});
