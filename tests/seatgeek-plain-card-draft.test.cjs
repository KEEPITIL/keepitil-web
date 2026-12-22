// 2026-12-21 Muse/Joe: SeatGeek events show the plain branded card. Pins the SQL DRAFT + rollback (never applied by this repo) and the code side.
// The exact apply-then-rollback restore runs for real in PGlite: tests/seatgeek-plain-card.pglite.test.mjs.
const test = require("node:test"), assert = require("node:assert/strict"), fs = require("node:fs"), path = require("node:path");
const read = (f) => fs.readFileSync(path.join(__dirname, "..", f), "utf8");
const sql = read("db/drafts/2026-12-21-seatgeek-plain-card.sql"), rb = read("db/drafts/2026-12-21-seatgeek-plain-card.rollback.sql");
const code = (s) => s.split("\n").filter((l) => !/^\s*--/.test(l)).join("\n");

test("draft: marked NOT APPLIED, no DDL, one guarded transaction that only touches SeatGeek performer art", () => {
  assert.match(sql, /DRAFT, NOT APPLIED/); assert.match(rb, /DRAFT, NOT APPLIED/);
  for (const s of [sql, rb]) assert.doesNotMatch(code(s), /\b(create|alter|drop|truncate)\s+(table|function|policy|index|trigger|schema)\b/i);
  const c = code(sql);
  assert.match(c, /begin;[\s\S]*update events[\s\S]*commit;/i);
  assert.match(c, /source = 'seatgeek'[\s\S]*like 'https:\/\/seatgeekimages\.com\/%'[\s\S]*cover_source' = 'performer'/);
  assert.match(c, /event-placeholder\.svg/); assert.match(c, /'cover_source', 'placeholder'/);
  assert.match(c, /if n <> :EXPECTED then raise exception/); assert.match(code(rb), /if n <> :EXPECTED then raise exception/);
});
test("draft: pre-state counts in the header; the old values are kept in the row and the rollback restores them exactly", () => {
  assert.match(sql, /1327/); assert.match(sql, /PRE-STATE COUNTS/); assert.match(sql, /POST-STATE/);
  assert.match(code(sql), /jsonb_build_object\('cover_prev', cover_url, 'cover_source_prev', features->>'cover_source'/);
  assert.match(code(rb), /cover_url = features->>'cover_prev'/);
  assert.match(code(rb), /features - 'cover_prev' - 'cover_source_prev'/);
  assert.match(code(rb), /where features \? 'cover_prev'/);
});
test("nothing in the site or the apps renders features.cover_prev / cover_source_prev or dumps a whole features object", () => {
  const walk = (d, out = []) => { for (const n of fs.readdirSync(path.join(__dirname, "..", d), { withFileTypes: true })) { if (["node_modules", ".git", "tests", "docs", "db", "event", "article"].includes(n.name)) continue; const p = path.join(d, n.name); if (n.isDirectory()) walk(p, out); else if (/\.(js|mjs|html)$/.test(n.name) && !/\.test\.mjs$/.test(n.name) && !/main(\.stamped)?\.dart\.js$/.test(n.name)) out.push(p); } return out; };
  for (const f of walk(".")) { const s = read(f); assert.doesNotMatch(s, /cover_prev|cover_source_prev/, f); assert.doesNotMatch(s, /JSON\.stringify\([\w.]*\.features\)/, f); }
  assert.doesNotMatch(read("scripts/build-event-pages.mjs"), /features/);
});
test("NEGATIVE CONTROL: DDL (a backup table) or an unguarded update would be caught", () => {
  assert.match("create table events_backup as select * from events;", /\b(create|alter|drop|truncate)\s+(table)\b/i);
  assert.doesNotMatch(code("begin; update events set cover_url = 'x'; commit;"), /if n <> :EXPECTED then raise exception/);
  assert.match("var x = JSON.stringify(row.features);", /JSON\.stringify\([\w.]*\.features\)/);
});
test("code side: pickImage is null, event.html has no seatgeekimages preconnect", () => {
  assert.match(read("supabase/functions/ingest-seatgeek/ingest.mjs"), /export function pickImage\(e\) \{\n  void e;\n  return null;\n\}/);
  assert.doesNotMatch(read("event.html"), /seatgeekimages/);
});
