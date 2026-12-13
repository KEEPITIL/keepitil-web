// The iOS app's YouTube relay (yt-embed.html + assets/js/yt-relay.js, 2026-12-13). Runs the real script in a fake page.
// Run: node --test tests/yt-relay.test.cjs
const test = require("node:test"), assert = require("node:assert/strict"), fs = require("node:fs"), path = require("node:path"), vm = require("node:vm");
const ROOT = path.join(__dirname, "..");
const SRC = fs.readFileSync(path.join(ROOT, "assets/js/yt-relay.js"), "utf8");

function boot(search, ancestor) {
  const listeners = [], parentGot = [], childGot = [];
  const child = { postMessage: (d, o) => childGot.push([d, o]) };
  const parent = { postMessage: (d, o) => parentGot.push([d, o]) };
  const frames = [];
  const document = {
    createElement: () => { const f = { attrs: {}, setAttribute(k, v) { this.attrs[k] = v; }, contentWindow: child }; return f; },
    body: { appendChild: (f) => frames.push(f) },
  };
  const window = { addEventListener: (t, fn) => t === "message" && listeners.push(fn), parent };
  const location = { search, origin: "https://keepitil.com", ancestorOrigins: ancestor ? [ancestor] : [] };
  vm.runInNewContext(SRC, { window, document, location, URL, URLSearchParams, JSON });
  const send = (ev) => listeners.forEach((fn) => fn(ev));
  return { frames, parentGot, childGot, send, parent, child };
}

test("builds a youtube-nocookie player for a valid id, keeps only listed options, and points the API origin at the relay", () => {
  const r = boot("?v=dQw4w9WgXcQ&autoplay=1&mute=1&enablejsapi=1&origin=capacitor%3A%2F%2Flocalhost&loop=1&playlist=dQw4w9WgXcQ&evil=%3Cscript%3E", "capacitor://localhost");
  assert.equal(r.frames.length, 1);
  const u = new URL(r.frames[0].src);
  assert.equal(u.origin + u.pathname, "https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ");
  assert.equal(u.searchParams.get("origin"), "https://keepitil.com");
  assert.equal(u.searchParams.get("playsinline"), "1");
  assert.equal(u.searchParams.get("evil"), null);
  assert.equal(r.frames[0].attrs.referrerpolicy, "strict-origin-when-cross-origin");
  assert.deepEqual(JSON.parse(r.parentGot[0][0]), { event: "kilRelay", state: "up" });
  assert.equal(r.parentGot[0][1], "capacitor://localhost");
});

test("a malformed id builds nothing", () => {
  for (const q of ["", "?v=", "?v=abc", "?v=dQw4w9WgXcQ/../x", "?v=javascript:alert(1)"]) assert.equal(boot(q, "capacitor://localhost").frames.length, 0, q);
});

test("messages relay only between the allow-listed parent and the YouTube frame", () => {
  const r = boot("?v=dQw4w9WgXcQ&enablejsapi=1", "capacitor://localhost");
  r.send({ source: r.parent, origin: "capacitor://localhost", data: '{"event":"listening"}' });
  assert.deepEqual(r.childGot, [['{"event":"listening"}', "https://www.youtube-nocookie.com"]]);
  r.send({ source: r.child, origin: "https://www.youtube-nocookie.com", data: '{"event":"onReady"}' });
  assert.deepEqual(r.parentGot.at(-1), ['{"event":"onReady"}', "capacitor://localhost"]);
  const before = [r.childGot.length, r.parentGot.length];
  r.send({ source: r.parent, origin: "https://evil.example", data: "x" });       // wrong parent origin
  r.send({ source: {}, origin: "capacitor://localhost", data: "x" });            // not the parent window
  r.send({ source: r.child, origin: "https://evil.example", data: "x" });       // not YouTube
  assert.deepEqual([r.childGot.length, r.parentGot.length], before);
});

test("a parent that is not on the list gets no messages at all", () => {
  const r = boot("?v=dQw4w9WgXcQ&enablejsapi=1", "https://evil.example");
  assert.equal(r.frames.length, 1);
  assert.equal(r.parentGot.length, 0);
  r.send({ source: r.child, origin: "https://www.youtube-nocookie.com", data: "x" });
  assert.equal(r.parentGot.length, 0);
});

test("the relay page is noindex, loads only the relay script, and _headers lets only the app frame it", () => {
  const html = fs.readFileSync(path.join(ROOT, "yt-embed.html"), "utf8");
  assert.match(html, /<meta name="robots" content="noindex,nofollow">/);
  assert.deepEqual([...html.matchAll(/<script\b[^>]*>/g)].map((m) => m[0]), [html.match(/<script src="\/assets\/js\/yt-relay\.js(\?v=h[0-9a-f]{8})?">/)[0]]);
  const h = fs.readFileSync(path.join(ROOT, "_headers"), "utf8");
  assert.match(h, /\/yt-embed\.html\n  ! X-Frame-Options\n  ! Content-Security-Policy\n  Content-Security-Policy: frame-ancestors 'self' capacitor:\/\/localhost\n/);
  assert.match(fs.readFileSync(path.join(ROOT, "assets/js/pages/culture-mobile.js"), "utf8"), /\(youtube\(-nocookie\)\?\|keepitil\)\\\.com\$\//);
});
