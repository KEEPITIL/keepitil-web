// Event facts helpers (assets/js/kil-event-facts.js): nothing invented, hidden when empty. Run: node --test tests/kil-event-facts.test.cjs
const test = require("node:test");
const assert = require("node:assert/strict");
const F = require("../assets/js/kil-event-facts.js");

test("placeholder art is not a real flyer", () => {
  assert.equal(F.isPlaceholderImg("https://keepitil.com/assets/images/event-placeholder.svg"), true);
  assert.equal(F.isPlaceholderImg(""), true);
  assert.equal(F.isPlaceholderImg("https://cdn.example.com/flyer.jpg"), false);
});
test("price: FREE only when the row says so, a figure only when it has one, else nothing", () => {
  assert.equal(F.priceLabel({ is_free: true }), "FREE");
  assert.equal(F.priceLabel({ price_min_cents: 0, price_max_cents: 0 }), "FREE");
  assert.equal(F.priceLabel({ price_min_cents: 4500, price_max_cents: 4500 }), "$45");
  assert.equal(F.priceLabel({ price_min_cents: 4550, price_max_cents: 9000 }), "From $45.50");
  assert.equal(F.priceLabel({}), "", "no data = no price");
  assert.equal(F.priceLabel(null), "");
});
test("ticket button: RSVP for free, named seller for outside listings, never BUY TICKETS on an outside link", () => {
  assert.equal(F.ctaLabel({ is_free: true }), "RSVP free");
  assert.equal(F.ctaLabel({ source_url: "https://www.seatgeek.com/x/1" }), "Tickets on seatgeek.com");
  assert.equal(F.ctaLabel({}), "Buy tickets");
  assert.equal(F.ctaShort({ is_free: true }), "RSVP");
  assert.equal(F.ctaShort({ source_url: "https://seatgeek.com/x" }), "Tickets");
});
test("time: from the start in the event zone; Jingle Ball DC is 7:30 PM ET", () => {
  assert.match(F.timeLabel("2026-12-15T00:30:00+00:00", "America/New_York"), /^7:30 PM E[SD]?T$/);
  assert.equal(F.timeLabel("2026-12-15T05:00:00+00:00", "America/New_York", ""), "", "midnight sharp = date only, no time claimed");
});
test("time TBD: a SeatGeek event filed at 3:30 AM shows the DATE ONLY (no 3:30 AM from the start, none from the listing address); a real time and a non-SeatGeek 3:30 AM are untouched", () => {
  const tbd = "https://seatgeek.com/immaginarium-tickets/sacramento-california-cal-expo-race-track-2026-12-21-3-30-am/concert/19005508";
  assert.equal(F.isTbdTime(tbd), true);
  assert.equal(F.timeLabel("2026-12-21T11:30:00+00:00", "America/Los_Angeles", tbd), "", "the start would read 3:30 AM PST: hidden");
  assert.equal(F.timeLabel("2026-12-21T05:00:00+00:00", "America/Los_Angeles", tbd), "", "midnight start + 3-30-am address: no time claimed either");
  assert.equal(F.timeLabel("2026-12-21T11:30:00+00:00", "America/Los_Angeles", "", true), "", "importer flag features.time_tbd");
  assert.equal(F.isTbdTime("https://seatgeek.com/x-tickets/y-2026-12-21-6-30-pm/concert/1"), false);
  assert.equal(F.timeLabel("2026-12-22T02:30:00+00:00", "America/Los_Angeles", "https://seatgeek.com/x-tickets/y-2026-12-21-6-30-pm/concert/1"), "6:30 PM PST", "negative control: a real SeatGeek time is shown");
  assert.match(F.timeLabel("2026-12-21T11:30:00+00:00", "America/Los_Angeles", "https://example.com/show-2026-12-21-3-30-am/1"), /^3:30 AM PST$/, "only SeatGeek's placeholder is treated as TBD");
});
test("time: falls back to the seller listing address when the start has no time", () => {
  const u = "https://seatgeek.com/iheartradio-jingle-ball-tickets/washington-district-of-columbia-capital-one-arena-2026-12-14-7-30-pm/concert/18621884";
  assert.equal(F.timeFromSourceUrl(u), "7:30 PM");
  assert.equal(F.timeLabel("2026-12-15T05:00:00+00:00", "America/New_York", u), "7:30 PM");
  assert.equal(F.timeFromSourceUrl("https://seatgeek.com/x/concert/1"), "");
  assert.equal(F.timeFromSourceUrl("https://seatgeek.com/a-2026-12-14-7-pm/concert/1"), "7:00 PM");
});
test("address: only the street the row holds", () => {
  assert.equal(F.addressLine({ venue: "Capital One Arena", city: "Washington", state: "DC" }), "");
  assert.equal(F.addressLine({ street_address: "601 F St NW", city: "Washington", state: "DC" }), "601 F St NW, Washington, DC");
  assert.equal(F.addressLine({ street_address: "601 F St NW, Washington, DC 20004", city: "Washington", state: "DC" }), "601 F St NW, Washington, DC 20004");
});
test("lineup: parsed from the explicit 'with A, B, and more' title form, empty otherwise", () => {
  assert.deepEqual(F.lineupFromTitle("iHeartRadio Jingle Ball - DC - with Jonas Brothers, Sombr, OneRepublic, and more"), ["Jonas Brothers", "Sombr", "OneRepublic"]);
  assert.deepEqual(F.lineupFromTitle("Night Shift feat. Dusty & Dave Rempis"), ["Dusty", "Dave Rempis"]);
  assert.deepEqual(F.lineupFromTitle("Samara Joy"), []);
  assert.deepEqual(F.lineupFromTitle(""), []);
  assert.deepEqual(F.lineupFromTitle("Tour with"), []);
});
test("lineup: stored names win over the title", () => {
  assert.deepEqual(F.lineupNames({ lineup: ["A", " B "], title: "X with C" }), ["A", "B"]);
  assert.deepEqual(F.lineupNames({ title: "X with C, D" }), ["C", "D"]);
  assert.deepEqual(F.lineupNames({ title: "Plain" }), []);
});

test("event-page.js loads the helper with the helper file's current content stamp (bump it when the helper changes)", () => {
  const fs = require("node:fs"), path = require("node:path"), crypto = require("node:crypto");
  const root = path.resolve(__dirname, "..");
  const hash = crypto.createHash("sha1").update(fs.readFileSync(path.join(root, "assets/js/kil-event-facts.js"), "utf8").replace(/\r\n/g, "\n")).digest("hex").slice(0, 8);
  const page = fs.readFileSync(path.join(root, "assets/js/event-page.js"), "utf8");
  assert.ok(page.includes("/assets/js/kil-event-facts.js?v=h" + hash), "stamp for kil-event-facts.js should be h" + hash);
});
test("home page loads the helper and its cards use honest labels (no BUY TICKETS on every card)", () => {
  const fs = require("node:fs"), path = require("node:path");
  const home = fs.readFileSync(path.join(__dirname, "..", "index.html"), "utf8");
  assert.match(home, /<script src="\/assets\/js\/kil-event-facts\.js\?v=h[0-9a-f]{8}"><\/script>/);
  assert.doesNotMatch(home, /🎟 Buy Tickets<\/a>/);
  assert.match(home, /evx-flyer:hover \.evx-foot[^{]*\{visibility:hidden/, "hover overlay replaces the foot row instead of covering the title");
  assert.doesNotMatch(home, /\.evx-actions\{[^}]*linear-gradient\(0deg,rgba\(0,0,0,\.95\)/, "the full-card black overlay is gone");
});
