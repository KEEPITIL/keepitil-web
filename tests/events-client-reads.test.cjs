// Inventory of every client read of public.events, kept honest. After 20261129090000_events_unlisted_link_only (DRAFT), the table returns only
// listed published events to a stranger. A read that LISTS events must filter show_on_explore itself (so it behaves the same before and after);
// a read of ONE known event must go through get_event_view / get_public_event; a read of the buyer's own event goes through the ticket-holder policy.
// A new direct read of the events table fails this test until someone classifies it here.
// Run: node --test tests/events-client-reads.test.cjs
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const ROOT = path.resolve(__dirname, "..");
const read = (f) => fs.readFileSync(path.join(ROOT, f), "utf8");
const F = "show_on_explore.is.null,show_on_explore.eq.true";

const LISTS = [   // lists: must carry the listing filter in the query itself
  ["index.html", /from\('events'\)\.select\('slug,title[^\n]*/],
  ["assets/js/event-page.js", /sb\.from\('events'\)\.select\('slug,title,cover_url,starts_at,tz'\)\s*\n\s*\.eq\('venue'[^\n]*/],
  ["assets/js/event-page.js", /sb\.from\('events'\)\.select\('slug,title,cover_url,starts_at,tz'\)\s*\n\s*\.eq\('city'[^\n]*/],
  ["assets/js/pages/connect-roster.js", /load\('events',U\+'\/rest\/v1\/events\?[^\n]*/],   // Connect Events category (member-created, published, listed)
];
test("every list read of events filters unlisted rows in the query", () => {
  for (const [file, re] of LISTS) { const m = read(file).match(re); assert.ok(m, file + " " + re); assert.ok(m[0].includes(F), file + ": " + m[0].slice(0, 90)); }
  const d = read("assets/js/kil-discover.js"); assert.ok(d.includes("EXPLORE_OR = '" + F + "'"));
  assert.ok(/EXPLORE_OR/.test(d.slice(d.indexOf("client.from('events').select(EVENT_COLUMNS)"))), "Explore applies it");
});

test("the sitemap and prerender list asks for show_on_explore and drops unlisted slugs", () => {
  const s = read("scripts/build-event-pages.mjs");
  assert.match(s, /select=slug,show_on_explore/); assert.match(s, /unlisted\.has/);
});

test("CHO open/find <title> filters unlisted events in its REST query", () => {
  const ai = read("assets/js/keepitil-ai.js");
  const m = ai.match(/choRest\('events\?[^\n]*/);
  assert.ok(m, "the CHO events query exists"); assert.ok(m[0].includes("or=(" + F + ")"), m[0].slice(0, 140));
});

test("event.html carries the current shell stamp (the generated pages follow it)", () => {
  assert.match(read("event.html"), /keepitil-shell\.js\?v=20261221b/);
});

test("the single-event read by id uses get_public_event, not the events table", () => {
  const ep = read("assets/js/event-page.js");
  assert.match(ep, /\.rpc\('get_public_event',\{p_id:\+_eid\}\)/);
  assert.doesNotMatch(ep, /from\('events'\)\.select\('slug'\)\.eq\('id'/);
});

test("no NEW direct read of the events table exists outside this inventory (NEGATIVE CONTROL: the scanner sees the known ones)", () => {
  const files = [];
  (function walk(dir) {
    for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
      if (e.name === "node_modules" || e.name === ".git" || e.name === "event" || e.name === "events" || e.name === "tests" || e.name === "supabase" || e.name === "app") continue;
      const p = path.join(dir, e.name);
      if (e.isDirectory()) walk(p); else if (/\.(js|html|mjs)$/.test(e.name) && !/\.test\./.test(e.name)) files.push(path.relative(ROOT, p));
    }
  })(ROOT);
  const found = [];
  for (const f of files) {
    const t = read(f);
    for (const m of t.matchAll(/from\(\s*['"`]events['"`]\s*\)|rest\/v1\/events\b|[,'"( ]events(?:!inner)?\([a-z_*,:!() ]*\)|choRest\(\s*['"`]events\?|['"`]events\?(?:select|status)/g)) {
      const around = t.slice(Math.max(0, m.index - 40), m.index + 60);
      if (/pointer-events|get_my_community_events/.test(around)) continue;
      found.push(f);
    }
  }
  const known = {
    "index.html": 1, "assets/js/event-page.js": 2, "assets/js/kil-discover.js": 2,   // lists, filtered
    "scripts/build-event-pages.mjs": 1,                                                // prerender slug list (listed events only; the sitemap also excludes unlisted)
    "assets/js/keepitil-ai.js": 1,                                                      // CHO "open/find <title>": REST events?... with the listed filter (tested below)
    "assets/js/pages/connect-roster.js": 1,                                            // Connect Events category: published + member-created, with the listed filter (LISTS above)
    "assets/js/pages/profile-ig.js": 1,                                                // My tickets: events(...) embed, covered by events_ticket_holder_read
  };
  const count = found.reduce((a, f) => ((a[f] = (a[f] || 0) + 1), a), {});
  assert.deepEqual(count, known);
});
