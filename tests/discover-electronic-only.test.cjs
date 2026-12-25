// Echo QA 12-25: the "EDM events" / "Raves this weekend" / directory lists showed every event in the city (Macy Gray, Cory Henry, comedy), parking records
// showed as concerts, and a search left the section saying "12 events". Genre tags were right; the lists ignored them.
// Run: node --test tests/discover-electronic-only.test.cjs
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const ROOT = process.env.DSR_ROOT || path.resolve(__dirname, "..");
const D = require(path.join(ROOT, "assets/js/kil-discover.js"));

const NOW = new Date("2026-12-25T18:00:00Z");
let n = 0;
const ev = (city, state, title, genres, over) => Object.assign({
  id: "e" + (++n), slug: "s" + n, title, venue: "Some Hall " + n, city, state, starts_at: "2027-01-" + String(10 + (n % 15)).padStart(2, "0") + "T05:00:00Z",
  tz: "America/Los_Angeles", genres, status: "published", show_on_explore: true
}, over || {});

// Shaped like the live rows read on 12-25 (tags are what the importer wrote).
const LA = [
  ev("Los Angeles", "CA", "Trivecta", "electronic"),
  ev("Los Angeles", "CA", "Warehouse Night", "electronic techno"),
  ev("Los Angeles", "CA", "Deep Sessions", "house"),
  ev("Los Angeles", "CA", "Macy Gray", "pop rnb rock soul", { venue: "Blue Note Los Angeles Parking" }),
  ev("Los Angeles", "CA", "Cory Henry & The Funk Apostles", "jazz rnb blues soul", { venue: "Blue Note Los Angeles Parking" }),
  ev("Los Angeles", "CA", "Macy Gray", "pop rnb rock soul"),
  ev("Los Angeles", "CA", "The Late Show", ""),
  ev("Los Angeles", "CA", "Hip Hop Night", "hip-hop rap"),
  ev("Los Angeles", "CA", "Rock Revival", "pop rock alternative hard rock"),
  ev("Los Angeles", "CA", "Blue Note Parking Pass", "electronic", { venue: "Blue Note Los Angeles" }),
  ev("Los Angeles", "CA", "Mystery Time Rave", "electronic", { starts_at: "2027-01-20T08:00:00Z" }) // 12:00 AM Pacific = unknown time
];
const OAK = [ev("Oakland", "CA", "Bass Church", "electronic dubstep"), ev("Oakland", "CA", "Indie Rock Night", "alternative"), ev("Oakland", "CA", "Jazz Brunch", "jazz blues")];
const SD = [ev("San Diego", "CA", "Beach Rave", "edm"), ev("San Diego", "CA", "The Loved Ones", "pop rock alternative punk"), ev("San Diego", "CA", "Comedy Cellar", "")];

const prep = (rows, city, state, genre) => D.prepare(rows, { now: NOW, tz: "America/Los_Angeles", city, state, genre: genre || "" });
const titles = (p) => [].concat(p.weekend, p.upcoming, p.later).map((e) => e.title);

test("EDM hub: only events tagged electronic are listed (LA, Oakland, San Diego)", () => {
  assert.deepEqual(titles(prep(LA, "los-angeles", "CA")).sort(), ["Deep Sessions", "Trivecta", "Warehouse Night"]);
  assert.deepEqual(titles(prep(OAK, "oakland", "CA")), ["Bass Church"]);
  assert.deepEqual(titles(prep(SD, "san-diego", "CA")), ["Beach Rave"]);
  assert.equal(D.isElectronic("pop rnb rock soul"), false); assert.equal(D.isElectronic("jazz rnb blues soul"), false);
  assert.equal(D.isElectronic("hard rock"), false, "negative control: 'hard rock' is not electronic");
  assert.equal(D.isElectronic(""), false, "a blank genre is not guessed");
  assert.equal(D.isElectronic("pop rock electronic"), true);
});

test("parking / add-on records and unknown-time (12:00 AM) records are hidden; a real venue is never rewritten", () => {
  const all = titles(prep(LA, "los-angeles", "CA"));
  assert.ok(!all.includes("Blue Note Parking Pass"), "parking product by title");
  assert.ok(!all.includes("Mystery Time Rave"), "12:00 AM local = unknown time");
  assert.equal(D.unlistable(ev("Los Angeles", "CA", "Macy Gray", "x", { venue: "Blue Note Los Angeles Parking" }), "America/Los_Angeles"), true);
  assert.equal(D.unlistable(ev("Los Angeles", "CA", "VIP Upgrade", "x"), "America/Los_Angeles"), true);
  assert.equal(D.unlistable(ev("Los Angeles", "CA", "Trivecta", "electronic", { venue: "Parkinson Hall" }), "America/Los_Angeles"), false, "negative control: 'Parkinson' is not 'parking'");
  assert.equal(D.unlistable(ev("Los Angeles", "CA", "Late Set", "house", { starts_at: "2027-01-20T09:30:00Z" }), "America/Los_Angeles"), false, "12:30 AM is a real late set");
});

test("the techno page keeps its own filter; weekend view uses the same electronic list", () => {
  assert.deepEqual(titles(prep(LA, "los-angeles", "CA", "techno")), ["Warehouse Night"]);
  const wk = D.prepare(LA, { now: new Date("2027-01-12T00:00:00Z"), tz: "America/Los_Angeles", city: "los-angeles", state: "CA", genre: "" });
  [].concat(wk.weekend, wk.upcoming, wk.later).forEach((e) => assert.ok(D.isElectronic(e.genres), e.title + " is on an EDM-labelled list"));
});

test("directory chips count what the city view lists (electronic, no parking)", () => {
  const list = D.cityList([].concat(LA, OAK, SD), "America/Los_Angeles", []);
  const by = Object.fromEntries(list.map((c) => [c.name, c.n]));
  assert.equal(by["Los Angeles"], 3); assert.equal(by["Oakland"], 1); assert.equal(by["San Diego"], 1);
  assert.match(D.CITY_COLUMNS, /genres/, "the chip query must read genres");
  [["Los Angeles", LA, "los-angeles"], ["Oakland", OAK, "oakland"], ["San Diego", SD, "san-diego"]].forEach(([name, rows, slug]) => {
    const p = prep(rows, slug, "CA"); assert.equal(by[name], [].concat(p.weekend, p.upcoming, p.later).length, name + " chip == cards");
  });
});

// A DOM-free stand-in for the rendered list, with the real section markup from renderLists().
function mountList(rows, slug) {
  const p = prep(rows, slug, "CA"); const html = D.renderLists({ weekend: p.weekend, upcoming: p.upcoming, later: p.later, tz: p.tz, view: "hub", cityName: slug });
  const secs = [...html.matchAll(/<section class="disc-sec">([\s\S]*?)<\/section>/g)].map((m) => {
    const cards = [...m[1].matchAll(/<(?:article|li|div)[^>]*class="disc-card"[\s\S]*?(?=<(?:article|li|div)[^>]*class="disc-card"|$)/g)].map((c) => ({ textContent: c[0].replace(/<[^>]+>/g, " "), hidden: false }));
    const total = Number((m[1].match(/data-total="(\d+)"/) || [0, 0])[1]);
    const sc = { textContent: (m[1].match(/class="disc-seccount"[^>]*>([^<]*)</) || [0, ""])[1], getAttribute: (k) => (k === "data-total" ? String(total) : null) };
    const sec = { hidden: false, cards, querySelector: (s) => (s === ".disc-seccount" ? sc : cards.some((c) => !c.hidden) ? {} : null), querySelectorAll: (s) => cards.filter((c) => !c.hidden) };
    return { sec, sc, cards, total };
  });
  const cards = secs.flatMap((s) => s.cards); const status = { textContent: "" };
  global.document = { getElementById: (id) => (id === "disc-q-status" ? status : null) };
  return { secs, rootEl: { querySelectorAll: (s) => (s === ".disc-card" ? cards : secs.map((x) => x.sec)) }, cards };
}

test("search narrows the cards AND the section total: '1 of N events', restored when cleared (LA, Oakland, San Diego)", () => {
  const many = (city, slug, extra) => { const rows = [ev(city, "CA", "Trivecta", "electronic"), ...Array.from({ length: 5 }, (_, i) => ev(city, "CA", "Night " + i, "house techno")), ...extra]; return [rows, slug]; };
  [many("Los Angeles", "los-angeles", []), many("Oakland", "oakland", []), many("San Diego", "san-diego", [])].forEach(([rows, slug]) => {
    const m = mountList(rows, slug); const total = m.cards.length; assert.equal(total, 6, slug + " list size");
    const shown = D.applySearch(m.rootEl, "trivecta");
    assert.equal(shown, 1); assert.equal(m.cards.filter((c) => !c.hidden).length, 1);
    const sec = m.secs.find((s) => s.cards.some((c) => !c.hidden));
    assert.equal(sec.sc.textContent, "1 of " + sec.total + " events", slug + " section count follows the search");
    D.applySearch(m.rootEl, "");
    assert.equal(sec.sc.textContent, sec.total + " events", slug + " restored after clearing");
    assert.equal(m.cards.filter((c) => !c.hidden).length, total);
  });
});

test("source: the section count carries data-total and the old text 'a search left it at 12' path is gone", () => {
  const js = fs.readFileSync(path.join(ROOT, "assets/js/kil-discover.js"), "utf8");
  assert.match(js, /data-total=/); assert.match(js, /' of ' \+ tot/);
});
