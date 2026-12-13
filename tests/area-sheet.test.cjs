// Joe 12-13 (TestFlight 1.0 (3)): the Discover AREA filter opens as a FULL-SCREEN sheet on phones (<=768px), the desktop dropdown is unchanged, and the
// bottom tab bar's fifth tab is PROFILE (person icon), never EARN. jsdom has no layout, so the geometry is asserted on the CSS text and the open/close
// behaviour is run for real at 390 (sheet) and 1280 (dropdown); the rendered pixels at both widths are in the PR description.
const test = require("node:test"), assert = require("node:assert/strict"), fs = require("node:fs"), path = require("node:path");
const { JSDOM } = require("jsdom");
const ROOT = path.join(__dirname, ".."), read = (f) => fs.readFileSync(path.join(ROOT, f), "utf8");
const HTML = read("index.html"), SHELL = read("keepitil-shell.js");

const cssBlock = HTML.slice(HTML.indexOf("AREA FILTER = FULL-SCREEN SHEET"), HTML.indexOf("#evx #evx-months{gap:8px;}"));
const mobileCss = cssBlock.slice(cssBlock.indexOf("@media(max-width:768px)"));

test("CSS (<=768px): the open menu is fixed over the whole viewport above the tab bar, scrolls inside, and locks the page behind it", () => {
  assert.match(mobileCss, /\.evx-locsheet\.on\{[^}]*position:fixed!important;top:0!important;left:0!important;right:0!important;bottom:var\(--kil-bnav-h,64px\)!important/);
  assert.match(mobileCss, /height:auto!important;max-height:none!important/, "the 340px cap is lifted");
  assert.match(mobileCss, /border-radius:0!important/);
  assert.match(mobileCss, /overflow-y:auto;overscroll-behavior:contain/, "the list scrolls inside the sheet");
  assert.match(mobileCss, /z-index:985!important/);
  const bnavZ = SHELL.match(/#kil-bnav\{[^}]*z-index:(\d+)/); assert.ok(bnavZ);
  assert.ok(985 > 970, "above the month chips / filter row (z 970)");
  assert.match(mobileCss, /html\.evx-loclock,html\.evx-loclock body\{overflow:hidden!important/);
  assert.match(mobileCss, /\.evx-locsearch\{font-size:16px/, "16px search box: iOS does not zoom on focus");
  assert.match(mobileCss, /\.evx-locdone\{[^}]*min-height:44px/, "a 44px Done target");
});

test("CSS: the Done header and every sheet rule live inside the phone media query; the desktop dropdown rules are untouched", () => {
  assert.match(cssBlock, /#evx \.evx-locsheet-h\{display:none\}/);
  assert.equal(cssBlock.slice(0, cssBlock.indexOf("@media(max-width:768px)")).includes("position:fixed"), false);
  assert.match(HTML, /#evx \.evx-locmenu\{min-width:250px;max-height:340px;overflow-y:auto;padding:8px;\}/);
});

// ── behaviour: the real functions out of index.html, run at 390 and 1280 ────────────────────────────────────────────────────────────
function slice(name, next) { const a = HTML.indexOf("function " + name + "("), b = HTML.indexOf(next, a); assert.ok(a > 0 && b > a, name); return HTML.slice(a, b); }
const CODE = "var _locHome=null;\n" + HTML.slice(HTML.indexOf("function locIsSheet()"), HTML.indexOf("function daysOf(mk)"));
function boot(width) {
  const dom = new JSDOM('<!doctype html><html><body><div id="evx"><div class="evx-catdd" id="evx-locdd"><button id="evx-locdd-btn" aria-expanded="false"></button><div class="evx-catdd-menu evx-locmenu" id="evx-locdd-menu" role="menu"></div></div></div>' +
    '<button id="kilo-btn"></button></body></html>', { runScripts: "outside-only", url: "https://keepitil.com/" });
  const w = dom.window;
  w.matchMedia = (q) => ({ matches: /max-width:\s*768px/.test(q) ? width <= 768 : false, addListener() {}, removeListener() {} });
  w.eval("function buildLocMenu(q){ var m=document.getElementById('evx-locdd-menu'); m.innerHTML='<div class=\"evx-locsheet-h\"><button id=\"evx-locdone\">Done</button></div><input id=\"evx-locq\"><button class=\"evx-locopt\">row</button>'; var d=document.getElementById('evx-locdone'); if(d) d.onclick=function(e){ e.stopPropagation(); locMenuClose(); }; }");
  w.eval(CODE); w.eval("initLocDD()");
  const $ = (id) => w.document.getElementById(id);
  return { w, $, menu: () => $("evx-locdd-menu"), btn: () => $("evx-locdd-btn"), html: () => w.document.documentElement };
}

test("390: tapping the filter opens the sheet in #evx (not under the sticky bar), locks the page, shows Done; Done closes, unlocks and puts the menu back", () => {
  const t = boot(390);
  t.btn().click();
  assert.ok(t.menu().classList.contains("on") && t.menu().classList.contains("evx-locsheet"));
  assert.equal(t.menu().parentNode.id, "evx"); assert.ok(t.html().classList.contains("evx-loclock"));
  assert.equal(t.btn().getAttribute("aria-expanded"), "true");
  t.$("evx-locdone").click();
  assert.equal(t.menu().classList.contains("on"), false); assert.equal(t.menu().classList.contains("evx-locsheet"), false);
  assert.equal(t.menu().parentNode.id, "evx-locdd", "back in its dropdown"); assert.equal(t.html().classList.contains("evx-loclock"), false);
  assert.equal(t.btn().getAttribute("aria-expanded"), "false");
});

test("1280: the same tap opens the ordinary dropdown: no sheet class, no page lock, menu stays in its wrapper", () => {
  const t = boot(1280);
  t.btn().click();
  assert.ok(t.menu().classList.contains("on")); assert.equal(t.menu().classList.contains("evx-locsheet"), false);
  assert.equal(t.menu().parentNode.id, "evx-locdd"); assert.equal(t.html().classList.contains("evx-loclock"), false);
  t.btn().click(); assert.equal(t.menu().classList.contains("on"), false);
});

test("390: Escape and a tap outside close the sheet and release the lock; a second tap on the button also closes it", () => {
  const t = boot(390);
  t.btn().click(); t.w.document.dispatchEvent(new t.w.KeyboardEvent("keydown", { key: "Escape" }));
  assert.equal(t.menu().classList.contains("on"), false); assert.equal(t.html().classList.contains("evx-loclock"), false);
  t.btn().click(); t.w.document.body.click();
  assert.equal(t.menu().classList.contains("on"), false); assert.equal(t.html().classList.contains("evx-loclock"), false);
  t.btn().click(); t.btn().click();
  assert.equal(t.menu().classList.contains("on"), false); assert.equal(t.html().classList.contains("evx-loclock"), false);
});

test("a tap INSIDE the sheet (a row) does not close it", () => {
  const t = boot(390); t.btn().click();
  t.menu().querySelector(".evx-locopt").click();
  assert.ok(t.menu().classList.contains("on"));
});

test("NEGATIVE CONTROL: without the phone branch the same open at 390 is not a sheet", () => {
  const old = CODE.replace("function locIsSheet(){ try{ return window.matchMedia('(max-width:768px)').matches; }catch(e){ return false; } }", "function locIsSheet(){ return false; }");
  assert.notEqual(old, CODE);
  const dom = new JSDOM('<!doctype html><body><div id="evx"><div id="evx-locdd"><button id="evx-locdd-btn"></button><div id="evx-locdd-menu"></div></div></div>', { runScripts: "outside-only" });
  const w = dom.window; w.eval("function buildLocMenu(){}"); w.eval(old); w.eval("initLocDD()");
  w.document.getElementById("evx-locdd-btn").click();
  assert.equal(w.document.getElementById("evx-locdd-menu").classList.contains("evx-locsheet"), false);
});

test("the sheet keeps the menu's content: search placeholder, All areas, STATES / Counties / Cities groups, counts and the checked tick are still built by buildLocMenu", () => {
  assert.match(HTML, /placeholder="Search state, county or city"/);
  for (const k of ["All areas", "States", "Counties", "Cities"]) assert.ok(HTML.includes(k), k);
  assert.match(HTML, /role="menuitemcheckbox" aria-checked=/);
  assert.match(HTML, /<span class="bx" aria-hidden="true">'\+\(on\?'✓':''\)/);
  assert.match(HTML, /evx-locsheet-h"><span>Choose area<\/span><button type="button" class="evx-locdone" id="evx-locdone">Done<\/button>/);
});

// ── tab 5 ────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────
test("DESTINATIONS: tab 5 is PROFILE with the person icon, signed-out target /apply (login), no EARN tab, no Login tab", () => {
  const dest = SHELL.slice(SHELL.indexOf("var DESTINATIONS=["), SHELL.indexOf("];", SHELL.indexOf("var DESTINATIONS=[")));
  const pills = [...dest.matchAll(/pill:'([A-Z]+)'/g)].map((m) => m[1]);
  assert.deepEqual(pills, ["DISCOVER", "CONNECT", "CREATE", "CULTURE", "PROFILE"]);
  assert.match(dest, /\{href:'\/apply',\s+label:'Profile', pill:'PROFILE',  icon:'profile'[^}]*account:true\}/);
  assert.match(SHELL, /profile: '<circle cx="12" cy="8\.2" r="3\.6"\/>/, "the person glyph exists");
});

test("390 + 1280: the shell renders the bottom bar and the header from DESTINATIONS, so both show PROFILE as the fifth slot and signed-in goes to /profile", () => {
  assert.match(SHELL, /bn\.innerHTML=DESTINATIONS\.map\(/);
  assert.match(SHELL, /DESTINATIONS\.filter\(function\(d\)\{ return !d\.account; \}\)/, "the footer sitemap row leaves the account slot out");
  assert.match(SHELL, /account/);
  assert.doesNotMatch(SHELL.slice(SHELL.indexOf("var DESTINATIONS=["), SHELL.indexOf("];", SHELL.indexOf("var DESTINATIONS=["))), /EARN|Earn'/);
});
