// Event page layout for third-party listings (2026-12-13, Founder: "See how EDM train does it and do that way for 3rd party links").
// Run: node --test tests/event-third-party-layout.test.cjs
const test = require("node:test"), assert = require("node:assert/strict"), fs = require("node:fs"), path = require("node:path"), vm = require("node:vm");
const ROOT = path.join(__dirname, ".."), JS = fs.readFileSync(path.join(ROOT, "assets/js/event-page.js"), "utf8"), HTML = fs.readFileSync(path.join(ROOT, "event.html"), "utf8");
const fn = (name) => { const a = JS.indexOf("  function " + name + "("); assert.ok(a > 0, name); return JS.slice(a, JS.indexOf("\n  }\n", a) + 4); };

test("the ticket button names the seller; unknown hosts show the host, bad addresses give nothing", () => {
  const sellerName = vm.runInNewContext("(" + fn("sellerName").trim().replace(/^function sellerName/, "function") + ")", { window: { URL } });
  assert.equal(sellerName("https://seatgeek.com/la-posada-tickets/1"), "SeatGeek");
  assert.equal(sellerName("https://www.ticketmaster.com/x"), "Ticketmaster");
  assert.equal(sellerName("https://concerts.livenation.com/x"), "Live Nation");
  assert.equal(sellerName("https://tickets.example.org/x"), "tickets.example.org");
  assert.equal(sellerName("https://notseatgeek.com/x"), "notseatgeek.com", "a look-alike host is not the seller");
  assert.equal(sellerName("not a url"), "");
});

test("the CTA row is inside the info card and is shown when it has a button; a listing with no ?tix= uses its own seller page (http(s) only)", () => {
  const card = HTML.slice(HTML.indexOf('<div class="infocard">'), HTML.indexOf('<div class="tixcard"'));
  assert.match(card, /<div id="ev-ctas" style="display:none"><\/div>/);
  assert.equal((HTML.match(/id="ev-ctas"/g) || []).length, 1);
  assert.match(JS, /\$\('ev-ctas'\)\.innerHTML=c; \$\('ev-ctas'\)\.style\.display = c \? '' : 'none';/);
  assert.match(JS, /if\(ev\.is_external && \(!ev\.ticket \|\| ev\.ticket==='#'\) && x\.source_url\)\{ try\{ var _su=new window\.URL\(x\.source_url\); if\(_su\.protocol==='https:'\|\|_su\.protocol==='http:'\) ev\.ticket=_su\.href;/);
  assert.match(JS, /Tickets are sold by <b>'\+esc\(_sn\)\+'<\/b>\. KEEPITIL links to the official seller and does not sell or resell tickets/);
});

test("related events are compact date rows (no cover image), and an empty feed is hidden on third-party listings", () => {
  const evMini = fn("evMini");
  assert.match(evMini, /class="evrow evmini"/); assert.doesNotMatch(evMini, /cover_url|background-image/);
  assert.match(HTML, /#ev-venue-more,#ev-similar\{display:flex;flex-direction:column/);
  assert.match(JS, /if\(!rows\.length\)\{ if\(ev\.is_external===true\)\{ var _sf=\$\('sec-feed'\); if\(_sf\) _sf\.style\.display='none'; return; \}/);
});
