'use strict';
// Run: node --test tests/filter-sheet-yt.test.cjs
// Joe 12-13 (TestFlight 1.0 (4)): (1) the Discover month / category / genre chip rows collapse into ONE Filter button that opens a full-screen sheet on phones (<=768px)
// with Month, Category, Genre, Area, Clear and Apply; >768px keeps the rows. (2) A Culture video plays inline in the iOS app (https player frame), never a link out.
// jsdom has no layout: geometry is asserted on the CSS text, behaviour is run for real at 390 and 1280.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { JSDOM } = require('jsdom');
const ROOT = path.join(__dirname, '..');
const read = (f) => fs.readFileSync(path.join(ROOT, f), 'utf8');
const HTML = read('index.html');
const css = HTML.slice(HTML.indexOf('FILTER = FULL-SCREEN SHEET ON PHONES'), HTML.indexOf('#evx .evx-locsheet-h{display:none}'));
const mobileCss = css.slice(css.indexOf('@media(max-width:768px)'));

test('CSS: the Filter button and sheet exist ONLY inside the phone media query; the chip rows are hidden there and kept above 768px', () => {
  assert.match(css, /#evx \.evx-fbar\{display:none\}/);
  assert.equal(css.slice(0, css.indexOf('@media(max-width:768px)')).includes('position:fixed'), false);
  assert.match(mobileCss, /#evx \.evx-fbar\{display:block/);
  assert.match(mobileCss, /#evx #evx-locrow,#evx #evx-genres,#evx #evx-subgenres,#evx #evx-xrow\{display:none!important\}/);
  assert.match(mobileCss, /\.evx-fsheet\.on\{[^}]*position:fixed;top:0;left:0;right:0;bottom:var\(--kil-bnav-h,64px\)/, 'full screen above the tab bar');
  assert.match(mobileCss, /z-index:984/, 'below the area sheet (985) so Area opens on top of it');
  assert.match(mobileCss, /\.evx-fchip\{min-height:44px/, '44px tap targets');
  assert.match(mobileCss, /html\.evx-fslock,html\.evx-fslock body\{overflow:hidden!important/);
});

function slice() { const a = HTML.indexOf('function fsIsPhone()'), b = HTML.indexOf('function daysOf(mk){'); assert.ok(a > 0 && b > a); return HTML.slice(a, b); }
function boot(width) {
  const dom = new JSDOM('<!doctype html><html><body><div id="evx"><div class="evx-nav"><div class="evx-fbar" id="evx-fbar"><button id="evx-fbtn" aria-expanded="false"></button><span id="evx-fsum"></span></div>' +
    '<span id="evx-locdd-lb">ALL</span></div></div></body></html>', { runScripts: 'outside-only', url: 'https://keepitil.com/' });
  const w = dom.window;
  w.matchMedia = (q) => ({ matches: /max-width:\s*768px/.test(q) ? width <= 768 : false, addListener() {}, removeListener() {} });
  w.eval(`
    var MON3=['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'], MONF=MON3;
    var EVENTS=[{date:'2026-12-20',ecat:'music',gcat:'house',state:'CA'},{date:'2027-01-10',ecat:'music',gcat:'techno',state:'CA'},{date:'2027-01-12',ecat:'sftu',gcat:'',state:'NY'}];
    var CATS=[['','ALL',[]],['music','MUSIC',[['house','HOUSE'],['techno','TECHNO'],['country','COUNTRY']]],['sftu','SFTU',[]]];
    var MONTHS=['2026-12','2027-01'], activeMonth='2026-12', activeCat='music', activeGenre='';
    var selState=null, selCounty={}, selCity={}, calls=[], areaOpened=0;
    function h(s){return String(s==null?'':s).replace(/&/g,'&amp;').replace(/</g,'&lt;');}
    function mLabel(mk){return MON3[(+mk.slice(5,7))-1];} function mFull(mk){return MONF[(+mk.slice(5,7))-1]+' '+mk.slice(0,4);}
    function locIsSheet(){ try{ return window.matchMedia('(max-width:768px)').matches; }catch(e){ return false; } }
    function locLabel(){ return selState?selState:'ALL'; }
    function inGenre(){return true;}
    function gotoMonth(m){activeMonth=m;calls.push('month:'+m);} function setCat(c){activeCat=c;activeGenre='';calls.push('cat:'+c);} function setGenre(g){activeGenre=g;calls.push('genre:'+g);}
    function locMenuOpen(){areaOpened++;}
    function showAllEvents(){ selState=null; selCounty={}; selCity={}; selWhen=''; selPrice=''; selVenue=''; activeCat=''; activeGenre=''; activeMonth=MONTHS[0]; buildMonths(); buildGenres(); }   /* the real one lives in index.html (tests/discover-followups.test.cjs) */
    var selWhen='', selPrice='', selVenue='', selVibe='', WHEN_OPTS=[['','Any date'],['weekend','This weekend']], PRICE_OPTS=[['','Any price'],['free','Free']];
    function optLabel(list,v){ for(var i=0;i<list.length;i++){ if(list[i][0]===v) return list[i][1]; } return ''; }
    function vibeOpts(){ return []; } function KF2(){ return null; } function venueScope(){ return []; } function priceKnown(){ return false; } function kilDefaultArea(){ return ''; } function buildExtras(){}
    function setWhen(k){selWhen=k;calls.push('when:'+k);} function setPrice(k){selPrice=k;} function setVenue(v){selVenue=v;}
    function buildMonths(){calls.push('buildMonths');} function buildGenres(){calls.push('buildGenres');} function buildMustSee(){} function buildRecent(){} function buildDays(){calls.push('buildDays');}
  `);
  w.eval(slice()); w.eval('initFilterSheet()');
  const $ = (id) => w.document.getElementById(id);
  return { w, $, sheet: () => $('evx-fsheet'), btn: () => $('evx-fbtn'), html: () => w.document.documentElement, calls: () => Array.from(w.eval('calls')) };
}

test('390: the Filter button opens a full-screen sheet with Month, Category, Genre and Area, locks the page; Apply closes and unlocks', () => {
  const t = boot(390);
  assert.equal(t.$('evx-fsum').textContent, 'Dec · MUSIC', 'the button summarises the active filter');
  t.btn().click();
  const s = t.sheet(); assert.ok(s && s.classList.contains('on'));
  assert.equal(s.parentNode.id, 'evx'); assert.ok(t.html().classList.contains('evx-fslock'));
  assert.equal(t.btn().getAttribute('aria-expanded'), 'true');
  const titles = [...s.querySelectorAll('.evx-fsec-t')].map((x) => x.textContent); assert.deepEqual(titles, ['Month', 'Category', 'Genre', 'When', 'Venue', 'Area']);
  assert.deepEqual([...s.querySelectorAll('[data-fm]')].map((b) => b.textContent), ['Dec 2026', 'Jan 2027']);
  assert.deepEqual([...s.querySelectorAll('[data-fc]')].map((b) => b.dataset.fc), ['', 'music', 'sftu']);
  assert.deepEqual([...s.querySelectorAll('[data-fg]')].map((b) => b.dataset.fg), ['', 'house', 'techno'], 'only genres that have events');
  assert.ok(s.querySelector('#evx-fclear') && s.querySelector('#evx-fapply'));
  t.$('evx-fapply').click();
  assert.equal(s.classList.contains('on'), false); assert.equal(t.html().classList.contains('evx-fslock'), false);
});

test('390: month / category / genre taps go through the same setters as the chip rows, the sheet and the button follow, Area opens the area sheet', () => {
  const t = boot(390); t.btn().click();
  t.sheet().querySelector('[data-fm="2027-01"]').click();
  t.sheet().querySelector('[data-fg="techno"]').click();
  assert.deepEqual(t.calls().slice(0, 2), ['month:2027-01', 'genre:techno']);
  assert.ok(t.sheet().querySelector('[data-fm="2027-01"]').classList.contains('active'));
  assert.ok(t.sheet().querySelector('[data-fg="techno"]').classList.contains('active'));
  assert.equal(t.$('evx-fsum').textContent, 'Jan · MUSIC · TECHNO');
  t.sheet().querySelector('[data-fc="sftu"]').click();
  assert.equal(t.w.eval('activeGenre'), '', 'switching category resets the genre');
  assert.equal(t.sheet().querySelector('[data-fg]'), null, 'a category with no genres shows no Genre section');
  t.$('evx-farea').click(); assert.equal(t.w.eval('areaOpened'), 1);
});

test('390: Clear (12-22: the show-all path) resets month, category, genre, area and extras so events always show; the area label change refreshes the sheet', async () => {
  const t = boot(390); t.btn().click();
  t.sheet().querySelector('[data-fm="2027-01"]').click(); t.sheet().querySelector('[data-fg="house"]').click();
  t.w.eval("selState='CA'; document.getElementById('evx-locdd-lb').textContent='CA';");
  await new Promise((r) => setTimeout(r, 10));
  assert.match(t.$('evx-fsum').textContent, /CA/);
  t.$('evx-fclear').click();
  assert.equal(t.w.eval('activeMonth'), '2026-12'); assert.equal(t.w.eval('activeCat'), ''); assert.equal(t.w.eval('activeGenre'), ''); assert.equal(t.w.eval('selState'), null);
  assert.equal(t.$('evx-fsum').textContent, 'Dec · ALL');
});

test('1280: the Filter button does nothing (the chip rows stay), so no sheet ever opens', () => {
  const t = boot(1280); t.btn().click();
  assert.equal(t.sheet(), null); assert.equal(t.html().classList.contains('evx-fslock'), false);
});

test('the Filter button is in the page, in the sticky nav, before the chip rows; boot wires it', () => {
  assert.match(HTML, /<div class="evx-nav kil-filter-shell">\s*(?:<!--[\s\S]*?-->\s*)?<div class="evx-fbar" id="evx-fbar"><button type="button" class="evx-fbtn" id="evx-fbtn"/);
  assert.match(HTML, /function boot\(\)\{fyLoad\(\);initLocDD\(\);initFilterSheet\(\);/);
});

// ── Culture video in the app ─────────────────────────────────────────────────────────────────────────────────────────────────────────
const CM = read('assets/js/pages/culture-mobile.js'), YJ = read('assets/js/yt-embed.js'), YH = read('yt-embed.html');

test('Culture in the app (capacitor:// page): a single-video player is framed from keepitil.com/yt-embed.html (inline), never swapped for a link; the web keeps the direct embed', () => {
  assert.match(CM, /if\(!\/\^https\?:\$\/\.test\(location\.protocol\) && kvId && kvId\[1\] !== 'videoseries'/);
  assert.match(CM, /f\.src = 'https:\/\/keepitil\.com\/yt-embed\.html\?v=' \+ kvId\[1\]/);
  assert.match(CM, /playsinline=1/);
  assert.match(CM, /\(www\\\.\)\?keepitil\\\.com\)\$\/\.test\(ev\.origin\)/, 'the relayed player messages from the frame are accepted');
});

test('yt-embed page: https player frame, playsinline=1, youtube-nocookie, referrer policy, noindex, relays messages both ways, no inline script', () => {
  assert.doesNotMatch(YH, /<script(?![^>]*\bsrc=)[^>]*>/, 'no executable inline script (CSP)');
  assert.match(YH, /noindex/);
  assert.match(YJ, /youtube-nocookie\.com\/embed\//); assert.match(YJ, /playsinline=1/); assert.match(YJ, /referrerpolicy/);
  assert.match(YJ, /\[A-Za-z0-9_-\]\{11\}/, 'only an 11-char id is accepted');
  const dom = new JSDOM('<!doctype html><body></body>', { runScripts: 'outside-only', url: 'https://keepitil.com/yt-embed.html?v=dQw4w9WgXcQ&autoplay=1&mute=1&loop=1' });
  const w = dom.window; w.eval(YJ);
  const f = w.document.querySelector('iframe'); assert.ok(f);
  assert.match(f.src, /^https:\/\/www\.youtube-nocookie\.com\/embed\/dQw4w9WgXcQ\?autoplay=1&mute=1&playsinline=1/);
  assert.match(f.src, /loop=1&playlist=dQw4w9WgXcQ/); assert.match(f.getAttribute('allow'), /autoplay/);
  const bad = new JSDOM('<!doctype html><body></body>', { runScripts: 'outside-only', url: 'https://keepitil.com/yt-embed.html?v=x' }); bad.window.eval(YJ);
  assert.equal(bad.window.document.querySelector('iframe'), null);
});
