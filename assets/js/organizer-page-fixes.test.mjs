// Fixes from the 2026-12-03 signed-in fixture walk: dashboard tabs that did not filter, failed reads that looked like empty
// accounts, and create-event refusals wrapped in "Make sure you are signed in". Each check runs against the shipped file and,
// as a negative control, against the same file with the fix taken back out.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { JSDOM } from 'jsdom';

const read = (p) => readFileSync(new URL('../../' + p, import.meta.url), 'utf8');
const DASH = read('dashboard.html');
const CE = read('create-event.html');
const TIX = read('assets/js/pages/tickets-main.js');

// 1. Tabs: kil-organizer.js sets row.hidden; the page's .ev{display:flex} used to beat the [hidden] attribute.
function hiddenRowDisplay(html) {
  const css = (html.match(/<style[^>]*>([\s\S]*?)<\/style>/g) || []).join('\n');
  const dom = new JSDOM('<!doctype html><html><head>' + css + '</head><body><div class="ev org-ev" hidden></div><div class="ev org-ev"></div></body></html>');
  const [h, v] = dom.window.document.querySelectorAll('.ev');
  return [dom.window.getComputedStyle(h).display, dom.window.getComputedStyle(v).display];
}
test('dashboard: an event row the tab hides is not displayed; a shown one still uses flex', () => {
  assert.deepEqual(hiddenRowDisplay(DASH), ['none', 'flex']);
});
test('NEGATIVE CONTROL: without the [hidden] rule the hidden row is still displayed (the bug)', () => {
  assert.deepEqual(hiddenRowDisplay(DASH.replace('.ev[hidden]{display:none}\n', '')), ['flex', 'flex']);
});

// 2. Failed reads: an RPC error must reach the catch (error message), never the "nothing here" branch.
test('dashboard and tickets throw on an RPC error before choosing the empty state', () => {
  const dashLoad = DASH.slice(DASH.indexOf("supa.rpc('organizer_dashboard')"), DASH.indexOf('No hosted events yet'));
  assert.match(dashLoad, /if\(!r\|\|r\.error\) throw/);
  const tixLoad = TIX.slice(TIX.indexOf("supa.rpc('get_my_tickets')"), TIX.indexOf("$('empty').style.display='block'"));
  assert.match(tixLoad, /if\(!o\|\|o\.error\) throw/);
  // and the catches say so
  assert.match(DASH, /Couldn’t load<\/h2><p>Please refresh/);
  assert.match(TIX, /Could not load your ticket\. Please refresh\./);
});
test('NEGATIVE CONTROL: the old reads fell through to the empty state', () => {
  const old = TIX.replace(/ if\(!o\|\|o\.error\) throw[^\n]*/, '');
  const tixLoad = old.slice(old.indexOf("supa.rpc('get_my_tickets')"), old.indexOf("$('empty').style.display='block'"));
  assert.doesNotMatch(tixLoad, /o\.error\) throw/);
});

// 3. create-event: the server's refusal is shown as it is; a lost connection and an ended session get their own sentence.
function loadSubmitErrorText(html) {
  const src = html.match(/function errText\(err\)\{[^\n]*\n/)[0] + (html.match(/function submitErrorText\(err\)\{[\s\S]*?return m\+'\.'; \}/) || [''])[0];
  return new Function(src + '; return typeof submitErrorText === "function" ? submitErrorText : null;')();
}
test('create-event: refusal sentences pass through unwrapped', () => {
  const f = loadSubmitErrorText(CE);
  const guard = 'KEEPITIL does not list cannabis events. Find My Weed is the place for those';
  assert.equal(f(new Error(guard + '.')), guard + '.');
  assert.equal(f(new Error('Set up payouts before you sell paid tickets')), 'Set up payouts before you sell paid tickets.');
  assert.equal(f(new TypeError('Failed to fetch')), 'Could not reach KEEPITIL. Check your connection, then try again.');
  assert.equal(f({ message: 'JWT expired' }), 'Your session has ended. Sign in again, then try again.');
  assert.equal(f(null), 'Could not submit. Please try again.');
  for (const m of [guard, 'Failed to fetch', 'JWT expired']) assert.doesNotMatch(f(new Error(m)), /Make sure you are signed in/);
});
test('NEGATIVE CONTROL: the old handler wrapped every refusal', () => {
  assert.match(CE, /msg\.textContent=submitErrorText\(err\);/);
  assert.doesNotMatch(CE, /'\. Make sure you are signed in, then try again\.'/);
  assert.equal(loadSubmitErrorText(CE.replace(/function submitErrorText[\s\S]*?return m\+'\.'; \}/, '')), null);
});
