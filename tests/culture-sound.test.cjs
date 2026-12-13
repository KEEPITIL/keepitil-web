// Culture vertical feed sound (KODE 2026-12-13, Joe via Muse): clips start muted (browsers refuse sound before a tap), a visible "Tap for sound" pill
// unlocks it, the first interaction anywhere unlocks it for the session so every later clip plays with the volume on, and a mute toggle stays visible.
const test = require("node:test"), assert = require("node:assert/strict"), fs = require("node:fs"), path = require("node:path");
const { JSDOM } = require("jsdom");
const ROOT = path.join(__dirname, ".."), read = (f) => fs.readFileSync(path.join(ROOT, f), "utf8");
const MOBILE = read("assets/js/pages/culture-mobile.js"), SOUND = read("assets/js/pages/culture-sound.js"), HTML = read("culture/index.html");
const loaded = (w) => new Promise((r) => (w.document.readyState === "complete" ? r() : w.addEventListener("load", r)));
const CLIP = (id) => '<div class="fcard fbcard kil-vid"><div class="kil-vid-well"><video id="' + id + '" src="https://cdn.example.com/' + id + '.mp4" autoplay muted playsinline loop controls></video></div></div>';
const ARTICLE = '<div class="fcard fbcard" id="art"><h3>An article</h3></div>';

async function page(inner, opts) {
  opts = opts || {};
  const dom = new JSDOM('<!doctype html><html><body><section class="feedcol"><div id="community-feed">' + inner + "</div></section></body></html>",
    { runScripts: "outside-only", url: "https://keepitil.com/culture/", pretendToBeVisual: true });
  const w = dom.window; await loaded(w);
  const plays = [], IOS = [], MOS = [];
  const RealMO = w.MutationObserver; w.MutationObserver = class extends RealMO { constructor(cb) { super(cb); MOS.push(this); } };
  w.IntersectionObserver = class { constructor(cb) { this.cb = cb; this.els = []; IOS.push(this); } observe(e) { this.els.push(e); } unobserve() {} disconnect() {} };
  const P = w.HTMLMediaElement.prototype;
  Object.defineProperty(P, "paused", { configurable: true, get() { return this.__p !== false; } });
  P.play = function () { plays.push(this.id); this.__p = false; return Promise.resolve(); };
  P.pause = function () { this.__p = true; };
  w.matchMedia = () => ({ matches: !!opts.desktop, addListener() {}, removeListener() {}, addEventListener() {}, removeEventListener() {} });
  // a layout: the card at the middle of the screen is whichever the test says
  const col = w.document.querySelector(".feedcol");
  col.getBoundingClientRect = () => ({ top: 0, bottom: 700, left: 0, right: 390, width: 390, height: 700 });
  let mid = opts.mid || null;
  w.document.elementFromPoint = () => mid || w.document.querySelector("#community-feed > .fcard");
  w.eval(MOBILE); w.eval(SOUND);
  const done = () => { MOS.forEach((m) => m.disconnect()); w.close(); };
  return { w, plays, IOS, done, doc: w.document, setMid(el) { mid = el; }, v: (id) => w.document.getElementById(id), box: () => w.document.getElementById("culSound") };
}
const tick = (ms) => new Promise((r) => setTimeout(r, ms));

test("the controls: a 'Tap for sound' pill and a mute button, shown while a video card is in view", async () => {
  const t = await page(CLIP("a"), { mid: null });
  await tick(20);
  const box = t.box(); assert.ok(box, "the controls exist");
  const pill = box.querySelector(".cs-pill"), btn = box.querySelector(".cs-btn");
  assert.equal(pill.textContent, "Tap for sound"); assert.equal(pill.hidden, false);
  assert.equal(btn.getAttribute("aria-label"), "Turn sound on"); assert.equal(btn.getAttribute("aria-pressed"), "true");
  t.done();
});

test("the pill and the toggle are hidden when the card in view is not a video", async () => {
  const t = await page(CLIP("a") + ARTICLE);
  t.setMid(t.doc.getElementById("art"));
  t.w.dispatchEvent(new t.w.Event("resize")); await tick(150);
  assert.equal(t.box().hidden, true);
  t.setMid(t.v("a").closest(".fcard")); t.w.dispatchEvent(new t.w.Event("resize")); await tick(150);
  assert.equal(t.box().hidden, false, "it comes back on a video card");
  t.done();
});

test("a tap on the pill unlocks sound: the pill goes, the clip is unmuted and playing, the button becomes a mute toggle", async () => {
  const t = await page(CLIP("a"));
  await tick(20);
  const a = t.v("a"); assert.equal(a.muted, true);
  t.box().querySelector(".cs-pill").click();
  assert.equal(a.muted, false); assert.equal(t.box().querySelector(".cs-pill").hidden, true);
  assert.equal(t.box().querySelector(".cs-btn").getAttribute("aria-label"), "Mute videos");
  assert.equal(t.w.KIL_CULTURE_AUDIO.isArmed(), true);
  t.done();
});

test("after the unlock, a clip that mounts LATER plays with the volume on (the old code muted every new clip)", async () => {
  const t = await page(CLIP("a"));
  t.w.document.dispatchEvent(new t.w.Event("click", { bubbles: true }));       // the first interaction anywhere
  assert.equal(t.w.KIL_CULTURE_AUDIO.isArmed(), true);
  const feed = t.doc.getElementById("community-feed");
  feed.insertAdjacentHTML("beforeend", CLIP("b"));
  await tick(20);                                                                // the page's own MutationObserver -> kvClips()
  const b = t.v("b"); assert.equal(b.getAttribute("data-kvclip"), "1");
  assert.equal(b.muted, false, "the next clip has sound");
  t.done();
});

test("NEGATIVE CONTROL: with the old 'always muted' line a clip mounted after the unlock is silent", async () => {
  const old = MOBILE.replace("v.muted = !cultureUnmuted || !!window.KIL_CULTURE_AUDIO.userMuted;", "v.muted = true;");
  assert.notEqual(old, MOBILE);
  const dom = new JSDOM('<!doctype html><body><div id="community-feed">' + CLIP("a") + "</div>", { runScripts: "outside-only", url: "https://keepitil.com/culture/", pretendToBeVisual: true });
  const w = dom.window; await loaded(w);
  const MOS = []; const RealMO = w.MutationObserver; w.MutationObserver = class extends RealMO { constructor(cb) { super(cb); MOS.push(this); } };
  w.IntersectionObserver = class { observe() {} unobserve() {} disconnect() {} };
  w.HTMLMediaElement.prototype.play = function () { return Promise.resolve(); };
  w.matchMedia = () => ({ matches: false, addListener() {}, removeListener() {}, addEventListener() {}, removeEventListener() {} });
  w.eval(old);
  w.document.dispatchEvent(new w.Event("click", { bubbles: true }));
  w.document.getElementById("community-feed").insertAdjacentHTML("beforeend", CLIP("b")); await tick(20);
  assert.equal(w.document.getElementById("b").muted, true);
  MOS.forEach((m) => m.disconnect()); w.close();
});

test("the mute toggle silences the clip in view AND every later one; un-muting brings sound back", async () => {
  const t = await page(CLIP("a"));
  t.w.document.dispatchEvent(new t.w.Event("click", { bubbles: true }));
  await tick(20);
  const btn = t.box().querySelector(".cs-btn"), a = t.v("a");
  assert.equal(a.muted, false);
  btn.click();
  assert.equal(a.muted, true); assert.equal(t.w.KIL_CULTURE_AUDIO.userMuted, true);
  assert.equal(btn.getAttribute("aria-label"), "Unmute videos"); assert.equal(btn.getAttribute("aria-pressed"), "true");
  t.doc.getElementById("community-feed").insertAdjacentHTML("beforeend", CLIP("b")); await tick(20);
  assert.equal(t.v("b").muted, true, "a muted visitor stays muted on the next clip");
  btn.click();
  assert.equal(a.muted, false); assert.equal(t.v("b").muted, false); assert.equal(btn.getAttribute("aria-label"), "Mute videos");
  t.done();
});

test("the toggle pressed before any other tap also unlocks sound (it is a tap for sound too)", async () => {
  const t = await page(CLIP("a"));
  await tick(20);
  t.box().querySelector(".cs-btn").click();
  assert.equal(t.w.KIL_CULTURE_AUDIO.isArmed(), true); assert.equal(t.v("a").muted, false);
  t.done();
});

test("a YouTube card: mute sends the widget a mute command and un-mute sends unMute (the iframe is the one in view)", async () => {
  const dom = new JSDOM('<!doctype html><body><div id="community-feed"><div class="fcard kil-vid" data-embed="https://www.youtube.com/embed/abcdefghijk"><div class="kil-vid-well"><img alt=""><span class="kil-vid-play"></span></div></div></div>',
    { runScripts: "outside-only", url: "https://keepitil.com/culture/", pretendToBeVisual: true });
  const w = dom.window; await loaded(w);
  const IOS = [], MOS = []; w.IntersectionObserver = class { constructor(cb) { this.cb = cb; IOS.push(this); } observe() {} unobserve() {} disconnect() {} };
  const RealMO = w.MutationObserver; w.MutationObserver = class extends RealMO { constructor(cb) { super(cb); MOS.push(this); } };
  w.matchMedia = () => ({ matches: false, addListener() {}, removeListener() {}, addEventListener() {}, removeEventListener() {} });
  const sent = [];
  w.eval(MOBILE);
  await tick(20);
  const f = w.document.querySelector("iframe"); assert.ok(f, "the card in view got its player");
  Object.defineProperty(f, "contentWindow", { configurable: true, value: { postMessage: (m) => sent.push(JSON.parse(m).func) } });
  w.document.dispatchEvent(new w.Event("click", { bubbles: true }));
  assert.ok(sent.includes("unMute"), "the first tap unmutes the widget");
  sent.length = 0;
  w.KIL_CULTURE_AUDIO.setMuted(true);
  assert.deepEqual(sent, ["mute"]);
  sent.length = 0;
  w.KIL_CULTURE_AUDIO.setMuted(false);
  assert.ok(sent.includes("unMute") && sent.includes("setVolume"));
  MOS.forEach((m) => m.disconnect()); w.close();
});

test("the page loads the module after culture-mobile.js (stamped, deferred, external: no inline script) and carries its CSS", () => {
  assert.match(HTML, /<script src="\/assets\/js\/pages\/culture-sound\.js\?v=h[0-9a-f]{8}" defer><\/script>/);
  assert.ok(HTML.indexOf("culture-mobile.js") < HTML.indexOf("culture-sound.js"));
  assert.match(HTML, /id="cul-sound-css"/);
});

test("no cannabis wording and no secrets in the new module", () => {
  assert.doesNotMatch(SOUND, /cannabis|weed|marijuana|thc|dispensar/i);
  assert.doesNotMatch(SOUND, /sk_live|sk_test|eyJ[a-zA-Z0-9_-]{20,}/);
});
