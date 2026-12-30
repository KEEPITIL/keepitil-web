'use strict';
// App radio sheet follow-ups (12-29): PLAY must reach the radio's own widget once the sheet has mounted, and station art must resolve inside the packaged app.
// Root cause of "Play never starts in the app": radio-page.js built a SECOND SC.Widget on #kil-sc. When the bar had already mounted the frame (any touch does, the sheet's handle included) and its
// widget was READY, the second widget never received READY, so its isPaused/play commands were queued forever: button stuck on "Tuning in..." and taps ignored (busy).
const assert = require('node:assert/strict'), fs = require('node:fs'), path = require('node:path'), test = require('node:test');
const { JSDOM } = require('jsdom');
const ROOT = path.join(__dirname, '..');
const R = (f) => fs.readFileSync(path.join(ROOT, f), 'utf8');
const RADIO = fs.readFileSync(path.join(ROOT, 'assets/js/keepitil-radio.js'), 'latin1'), PAGE = R('assets/js/pages/radio-page.js'), SHEET = R('assets/js/pages/radio-sheet.js'), CREATE = R('create/index.html');
// the pre-fix page script, frozen as a fixture (CI checkouts have no origin/main to `git show` from)
const OLD_PAGE = R('tests/fixtures/radio-page.before-one-widget.js');

// A fake SoundCloud API that models the real rule: a widget object only receives READY if it was created BEFORE the iframe's READY fired; commands on a widget that never got READY are queued forever.
function world(pageSrc, { barWidgetReady = true } = {}) {
  const html = CREATE.replace(/<script[\s\S]*?<\/script>/g, '').replace(/<html /, '<html class="kil-native" ');
  const dom = new JSDOM(html, { runScripts: 'outside-only', pretendToBeVisual: true, url: 'https://keepitil.com/create/' });
  const w = dom.window; Object.defineProperty(w, 'innerHeight', { value: 800, configurable: true });
  const log = { plays: 0, pauses: 0, constructed: 0 }; let paused = true, frameReady = false; const bound = {};
  w.SC = { Widget: Object.assign(function () {
    log.constructed++; const late = frameReady, self = {};   // a widget made after READY never sees READY
    self.isPaused = (cb) => { if (!late) cb(paused); };       // late widget: queued forever
    self.play = () => { if (!late) { log.plays++; paused = false; (bound.play || []).forEach((f) => f()); } };
    self.pause = () => { if (!late) { log.pauses++; paused = true; (bound.pause || []).forEach((f) => f()); } };
    self.setVolume = () => {}; self.getCurrentSound = (cb) => cb({ title: 'T' }); self.bind = (ev, f) => { if (!late) (bound[ev] = bound[ev] || []).push(f); };
    return self; }, { Events: { PLAY: 'play', PAUSE: 'pause' } }) };
  const f = w.document.createElement('iframe'); f.id = 'kil-sc'; w.document.body.appendChild(f);
  // the radio bar's widget (what keepitil-radio.js owns): created before READY, then READY fires
  const barW = w.SC.Widget(f); log.constructed = 0; frameReady = barWidgetReady;
  const bar = w.document.createElement('div'); bar.id = 'kil-radio'; w.document.body.appendChild(bar);   // the bar the sheet adopts
  return { w, d: w.document, log, barW, bound };
}
const w2display = (d, el) => d.defaultView.getComputedStyle(el).display;
function boot(wd, pageSrc, withToggle) {
  const { w, barW } = wd; w.__bar = barW;
  w.eval(SHEET); if (!w.document.getElementById('kil-rsheet')) w.document.dispatchEvent(new w.Event('DOMContentLoaded'));
  if (withToggle) w.eval('(function(){ var widget=window.__bar, interacted=false; function getVol(){return 80;} ' + (RADIO.match(/window\.__kilRadioToggle = function\(force\)\{[\s\S]*?\n  \};\n/) || [''])[0] + ' })();');
  w.eval(pageSrc);
  barW.bind('play', () => w.document.dispatchEvent(new w.CustomEvent('kil-radio-play', { detail: { playing: true } })));
  barW.bind('pause', () => w.document.dispatchEvent(new w.CustomEvent('kil-radio-play', { detail: { playing: false } })));
}

test('FIX: after the sheet mounts and the bar widget is READY, the page\'s start path (radioPlay, hidden in the app, run by the speaker) reaches the radio widget (play), shows pause, and a second tap pauses; no second SC.Widget is built', () => {
  const wd = world(PAGE); boot(wd, PAGE, true); const { d, log } = wd, btn = d.getElementById('radioPlay');
  assert.equal(w2display(d, btn), 'none', 'the play button is not shown in the app');
  btn.click(); assert.equal(log.plays, 1, 'play reached the widget'); assert.equal(log.constructed, 0, 'no second widget'); assert.equal(btn.getAttribute('aria-pressed'), 'true');
  btn.click(); assert.equal(log.pauses, 1); assert.equal(btn.getAttribute('aria-pressed'), 'false');
});
test('NEGATIVE CONTROL: the previous radio-page.js (builds its own widget) never plays in the same situation, and stays stuck on "Tuning in..."', () => {
  const wd = world(OLD_PAGE); boot(wd, OLD_PAGE, false); const { d, log } = wd, btn = d.getElementById('radioPlay');
  btn.click(); btn.click(); btn.click();
  assert.equal(log.plays, 0, 'play never reached the widget'); assert.ok(log.constructed >= 1, 'it built its own widget'); assert.equal(d.getElementById('radioNow').textContent, 'Tuning in…');
});
test('FIX: __kilRadioToggle returns false with no widget (caller mounts the frame first) and force=play never pauses a playing radio', () => {
  const w = new JSDOM('<html></html>', { runScripts: 'outside-only' }).window; let paused = false, plays = 0, pauses = 0;
  w.__w = { isPaused: (cb) => cb(paused), play: () => { plays++; }, pause: () => { pauses++; }, setVolume() {} };
  const body = RADIO.match(/window\.__kilRadioToggle = function\(force\)\{[\s\S]*?\n  \};\n/)[0];
  w.eval('(function(){ var widget=null, interacted=false; function getVol(){return 80;} ' + body + ' window.__t1 = window.__kilRadioToggle(); widget = window.__w; window.__set = function(x){ widget = x; }; })();');
  assert.equal(w.__t1, false);
  w.eval('(function(){ var widget=window.__w, interacted=false; function getVol(){return 80;} ' + body + ' window.__kilRadioToggle("play"); window.__kilRadioToggle(); })();');
  assert.equal(plays, 1, 'force=play plays even though the radio is already playing'); assert.equal(pauses, 1, 'plain toggle pauses a playing radio');
});
test('FIX: the PLAY/PAUSE handlers broadcast kil-radio-play for the page button', () => {
  assert.match(RADIO, /Events\.PLAY,function\(\)\{playing=true;try\{document\.dispatchEvent\(new CustomEvent\('kil-radio-play',\{detail:\{playing:true\}\}\)\)/);
  assert.match(RADIO, /Events\.PAUSE,function\(\)\{playing=false;try\{document\.dispatchEvent\(new CustomEvent\('kil-radio-play',\{detail:\{playing:false\}\}\)\)/);
});
test('ART: in the app (html.kil-native) a site-path station image is made absolute; on the website the value is returned unchanged; tiles, track cards and thumbs all go through it', () => {
  const fn = RADIO.match(/function krAbs\(u\)\{[^\n]*\n/)[0];
  for (const [cls, want] of [[true, 'https://keepitil.com/assets/images/station-hiphop.jpg'], [false, '/assets/images/station-hiphop.jpg']]) {
    const w = new JSDOM('<html' + (cls ? ' class="kil-native"' : '') + '></html>', { runScripts: 'outside-only' }).window;
    assert.equal(w.eval('(function(){' + fn + ' return krAbs("/assets/images/station-hiphop.jpg"); })()'), want);
    assert.equal(w.eval('(function(){' + fn + ' return [krAbs("https://x.test/a.jpg"), krAbs(""), krAbs("/other/a.jpg")].join("|"); })()'), 'https://x.test/a.jpg||/other/a.jpg');
  }
  assert.match(RADIO, /String\(krAbs\(pl\.art\)\)/, 'station tiles'); assert.match(RADIO, /kr-tcart" src="'\+krAbs\(nx\.art\)/, 'next-station card'); assert.match(RADIO, /function krSetThumb\(img,u\)\{ u=krAbs\(u\);/, 'bar/track thumbs');
});

test('FIX: while the radio is still starting, the page status says "Tuning in…" (not the idle line), then "Now playing" when the play event arrives; a stopped start returns to the idle text', () => {
  const wd = world(PAGE); boot(wd, PAGE, true); const { w, d, barW } = wd, btn = d.getElementById('radioPlay'), now = d.getElementById('radioNow');
  barW.play = () => {};                                            // the widget accepted the command but has not started yet (loading)
  assert.equal(now.textContent, 'Tap anywhere to listen', 'the app never says press play'); assert.doesNotMatch(d.querySelector('#radioListen .rp-lead').textContent, /press play/i); btn.click(); assert.equal(now.textContent, 'Tuning in…');
  w.document.dispatchEvent(new w.CustomEvent('kil-radio-play', { detail: { playing: true } })); assert.match(now.textContent, /^Now playing/); assert.equal(btn.getAttribute('aria-pressed'), 'true');
  now.textContent = 'Tuning in…'; w.document.dispatchEvent(new w.CustomEvent('kil-radio-play', { detail: { playing: false } })); assert.equal(now.textContent, 'Tap anywhere to listen');
});
