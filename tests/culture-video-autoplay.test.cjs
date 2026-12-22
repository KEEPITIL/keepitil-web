// Muse acceptance sweep (2026-12-08 09:52): "Culture videos do NOT autoplay (featured player sits paused, muted)".
// Two things were true on the page:
//  1. An uploaded clip is a plain <video>. Its card is serialised to an HTML string and re-parsed by the feed, so the PROPERTIES the builder set
//     (muted, volume) were lost: the clip came up unmuted, paused, waiting for a tap, and nothing ever called play().
//  2. The featured YouTube Short did start muted, played its ~30 seconds, and then rested on YouTube's replay glyph: a finished player that reads
//     as one that never started.
// The fixes: autoplay + muted + playsinline as ATTRIBUTES on the clip (controls and loop stay), an explicit play() once it can play (with a catch,
// only while it is on screen and the tab is visible), and loop=1&playlist=<id> on a single-video embed.
const test = require("node:test"), assert = require("node:assert/strict"), fs = require("node:fs"), path = require("node:path");
const { JSDOM } = require("jsdom");
const ROOT = path.join(__dirname, ".."), read = (f) => fs.readFileSync(path.join(ROOT, f), "utf8");
const COMMUNITY = read("assets/js/pages/culture-community.js"), MOBILE = read("assets/js/pages/culture-mobile.js");

const loaded = (w) => new Promise((r) => (w.document.readyState === "complete" ? r() : w.addEventListener("load", r)));

// ── the card builder: what the serialised <video> looks like once the feed has re-parsed it ──────────────────────────────────────────────────
async function cardFacts(communitySrc) {
  const dom = new JSDOM(read("culture/index.html"), { runScripts: "outside-only", url: "https://keepitil.com/culture/", pretendToBeVisual: true });
  const w = dom.window;
  await loaded(w);
  w.eval(read("assets/js/vendor/purify.min.js")); w.eval(read("assets/js/kil-safe-html.js")); w.eval(communitySrc);
  const html = w.kvRenderCard({ pid: "p1", href: "/profile?slug=x", thumb: "/a.jpg", aspect: "1/1.02", fit: "contain", poster: "/p.jpg", title: "T", name: "N",
    creatorHref: "/profile?slug=x", meta: "", caption: "", cta: null, video: "https://cdn.example.com/clip.mp4" });
  const box = w.document.createElement("div"); box.innerHTML = html;      // the feed's own step: innerHTML on the serialised string
  const v = box.querySelector(".kil-vid-well > video");
  const facts = v && { autoplay: v.hasAttribute("autoplay"), muted: v.hasAttribute("muted"), playsinline: v.hasAttribute("playsinline"),
    controls: v.hasAttribute("controls"), loop: v.hasAttribute("loop"), src: v.getAttribute("src"), poster: v.getAttribute("poster") };
  w.close();
  return facts;
}

test("an uploaded clip is serialised with autoplay + muted + playsinline (and keeps its controls and loop)", async () => {
  assert.deepEqual(await cardFacts(COMMUNITY), { autoplay: true, muted: true, playsinline: true, controls: true, loop: true, src: "https://cdn.example.com/clip.mp4", poster: "/p.jpg" });
});

test("NEGATIVE CONTROL: without the new attributes the re-parsed clip is the old one (no autoplay, not muted), so the test above can fail", async () => {
  const old = COMMUNITY.replace("v.setAttribute('autoplay',''); v.setAttribute('muted',''); v.volume = 0.5;", "v.muted = !window.__kilSoundOK; v.volume = 0.5;");
  assert.notEqual(old, COMMUNITY);
  const f = await cardFacts(old);
  assert.equal(f.autoplay, false); assert.equal(f.muted, false);
  assert.equal(f.controls, true); assert.equal(f.playsinline, true);
});

// ── the page script: the explicit play(), the one-clip-in-view rule and the YouTube loop ──────────────────────────────────────────────────────
const FEED = (inner) => '<!doctype html><html><body><div id="community-feed">' + inner + "</div></body></html>";
const CLIP = (id) => '<div class="fcard fbcard"><div class="kil-vid-well"><video id="' + id + '" src="https://cdn.example.com/' + id + '.mp4" autoplay muted playsinline loop controls></video></div></div>';

async function page(inner, mobileSrc) {
  const dom = new JSDOM(FEED(inner), { runScripts: "outside-only", url: "https://keepitil.com/culture/", pretendToBeVisual: true });
  const w = dom.window;
  await loaded(w);
  const plays = [], pauses = [], IOS = [], MOS = [];
  const RealMO = w.MutationObserver; w.MutationObserver = class extends RealMO { constructor(cb) { super(cb); MOS.push(this); } };
  w.IntersectionObserver = class { constructor(cb, o) { this.cb = cb; this.o = o || {}; this.els = []; IOS.push(this); } observe(e) { this.els.push(e); } unobserve() {} disconnect() {} };
  const P = w.HTMLMediaElement.prototype;
  Object.defineProperty(P, "paused", { configurable: true, get() { return this.__p !== false; } });
  P.play = function () { plays.push(this.id); this.__p = false; return Promise.resolve(); };
  P.pause = function () { pauses.push(this.id); this.__p = true; };
  w.matchMedia = () => ({ matches: false, addListener() {}, removeListener() {}, addEventListener() {}, removeEventListener() {} });
  w.eval(mobileSrc || MOBILE);
  const io = (el) => IOS.find((o) => o.els.includes(el));
  const hide = (yes) => { Object.defineProperty(w.document, "hidden", { configurable: true, get: () => yes }); };
  const done = () => { MOS.forEach((m) => m.disconnect()); w.close(); };
  return { w, plays, pauses, IOS, io, hide, done, v: (id) => w.document.getElementById(id) };
}

test("an uploaded clip: marked, muted, observed; play() once it can play, only while on screen; paused when it leaves; again when it returns", async () => {
  const t = await page(CLIP("a"));
  const a = t.v("a");
  assert.equal(a.getAttribute("data-kvclip"), "1"); assert.equal(a.muted, true);
  assert.ok(t.io(a), "the clip is observed");
  a.dispatchEvent(new t.w.Event("canplay"));
  assert.deepEqual(t.plays, ["a"], "play() once it can play");
  t.io(a).cb([{ target: a, isIntersecting: false, intersectionRatio: 0 }]);
  assert.deepEqual(t.pauses, ["a"]); assert.equal(a.__kvView, false);
  a.dispatchEvent(new t.w.Event("canplay"));
  assert.deepEqual(t.plays, ["a"], "not played while it is off screen");
  t.io(a).cb([{ target: a, isIntersecting: true, intersectionRatio: 0.9 }]);
  assert.deepEqual(t.plays, ["a", "a"], "played again when it comes back");
  t.done();
});

// Whether the page attaches a handler to the promise a refused play() gives back (a browser refuses a play() it does not trust: NotAllowedError).
// A stand-in promise records the handler, so the control below needs no real unhandled rejection (node:test would fail the run on one).
async function refused(mobileSrc) {
  const t = await page(CLIP("a"), mobileSrc);
  let handled = false;
  const refusal = { then() { handled = true; return refusal; }, catch() { handled = true; return refusal; } };
  t.w.HTMLMediaElement.prototype.play = function () { t.plays.push(this.id); return refusal; };
  t.v("a").dispatchEvent(new t.w.Event("canplay"));
  t.done();
  return { plays: t.plays, handled };
}

test("a refused play() is caught, so a browser's refusal is silent and the controls still work", async () => {
  assert.deepEqual(await refused(), { plays: ["a"], handled: true });
});

test("NEGATIVE CONTROL: without the catch the refusal is left unhandled", async () => {
  const old = MOBILE.replace("try{ var p = v.play(); if(p && p.catch) p.catch(function(){}); }catch(e){}\n  }\n  var clipIO", "try{ v.play(); }catch(e){}\n  }\n  var clipIO");
  assert.notEqual(old, MOBILE);
  assert.deepEqual(await refused(old), { plays: ["a"], handled: false });
});

test("a page that loaded in a background tab plays the on-screen clip when the tab comes to the front", async () => {
  const t = await page(CLIP("a"));
  const a = t.v("a");
  t.hide(true);
  a.dispatchEvent(new t.w.Event("canplay"));
  assert.deepEqual(t.plays, [], "nothing plays while the tab is hidden");
  t.hide(false);
  t.w.document.dispatchEvent(new t.w.Event("visibilitychange"));
  assert.deepEqual(t.plays, ["a"]);
  t.done();
});

test("the first gesture unmutes every clip but only starts the one on screen (the old code started them all)", async () => {
  const t = await page(CLIP("a") + CLIP("b"));
  const a = t.v("a"), b = t.v("b");
  t.io(a).cb([{ target: a, isIntersecting: true, intersectionRatio: 1 }, { target: b, isIntersecting: false, intersectionRatio: 0 }]);
  t.plays.length = 0;
  t.w.document.dispatchEvent(new t.w.Event("click", { bubbles: true }));
  assert.deepEqual(t.plays, ["a"]);
  assert.equal(a.muted, false); assert.equal(b.muted, false);
  t.done();
});

test("NEGATIVE CONTROL: with the explicit play() and the scan hook removed, the clip is never played", async () => {
  const old = MOBILE.replace("function scan(){\n    kvClips();", "function scan(){");
  assert.notEqual(old, MOBILE);
  const t = await page(CLIP("a"), old);
  const a = t.v("a");
  a.dispatchEvent(new t.w.Event("canplay"));
  assert.deepEqual(t.plays, []); assert.equal(a.getAttribute("data-kvclip"), null);
  t.done();
});

// The YouTube card: the iframe is mounted by play(card); this reads the src it was given.
const EMBED = (u) => '<div class="fcard fbcard kil-vid" data-embed="' + u + '"><div class="kil-vid-well"><img alt=""><span class="kil-vid-play"></span></div></div>';
async function embedSrc(u, mobileSrc) {
  const t = await page(EMBED(u), mobileSrc);
  const f = t.w.document.querySelector("iframe");
  const src = f && f.getAttribute("src");
  t.done();
  return src;
}

test("a single-video embed mounts muted, inline, autoplaying AND looping, so the featured Short never rests on the replay glyph", async () => {
  const src = await embedSrc("https://www.youtube.com/embed/TEdl2qu1U5k");
  assert.match(src, /^https:\/\/www\.youtube-nocookie\.com\/embed\/TEdl2qu1U5k\?autoplay=1&mute=1&playsinline=1&/);
  assert.match(src, /&loop=1&playlist=TEdl2qu1U5k$/);
  assert.match(await embedSrc("https://www.youtube.com/embed/TEdl2qu1U5k?start=5"), /\?start=5&autoplay=1&mute=1&playsinline=1&.*&loop=1&playlist=TEdl2qu1U5k$/);
});

test("a playlist embed is left alone (loop=1 needs one video id), and the iframe keeps its autoplay permission", async () => {
  const src = await embedSrc("https://www.youtube.com/embed/videoseries?list=PLabc123");
  assert.match(src, /autoplay=1&mute=1&playsinline=1/); assert.doesNotMatch(src, /loop=1/);
  assert.doesNotMatch(await embedSrc("https://www.youtube.com/embed/TEdl2qu1U5k?list=PLabc123"), /loop=1/);
  const t = await page(EMBED("https://www.youtube.com/embed/TEdl2qu1U5k"));
  assert.equal(t.w.document.querySelector("iframe").getAttribute("allow"), "autoplay; encrypted-media; picture-in-picture");
  t.done();
});

test("NEGATIVE CONTROL: without the loop parameter the same embed has no loop (the old URL)", async () => {
  const old = MOBILE.replace("+ encodeURIComponent(location.origin) + loopQs;", "+ encodeURIComponent(location.origin);");
  assert.notEqual(old, MOBILE);
  const src = await embedSrc("https://www.youtube.com/embed/TEdl2qu1U5k", old);
  assert.doesNotMatch(src, /loop=1/); assert.match(src, /autoplay=1&mute=1&playsinline=1/);
});

test("the opt-out rule is untouched: a GPC visitor still gets no player until a tap", () => {
  assert.match(MOBILE, /if\(kilOptedOut\(\) && !card\.__kilTapped\)\{ armTap\(card\); return; \}/);
});
