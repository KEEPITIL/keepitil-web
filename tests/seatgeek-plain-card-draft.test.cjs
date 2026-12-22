// 2026-12-21 Muse/Joe: SeatGeek events show the plain branded card. Pins the SQL DRAFT (never applied by this repo) and the code side.
const test = require("node:test"), assert = require("node:assert/strict"), fs = require("node:fs"), path = require("node:path");
const read = (f) => fs.readFileSync(path.join(__dirname, "..", f), "utf8");
const sql = read("db/drafts/2026-12-21-seatgeek-plain-card.sql");
const code = (s) => s.split("\n").filter((l) => !/^\s*--/.test(l)).join("\n");

test("draft: marked NOT APPLIED, no DDL, one guarded transaction that only touches SeatGeek performer art", () => {
  assert.match(sql, /DRAFT, NOT APPLIED/);
  assert.doesNotMatch(code(sql), /\b(create|alter|drop|truncate)\s+(table|function|policy|index|trigger|schema)\b/i);
  const c = code(sql);
  assert.match(c, /begin;[\s\S]*update events[\s\S]*commit;/i);
  assert.match(c, /source = 'seatgeek'[\s\S]*like 'https:\/\/seatgeekimages\.com\/%'[\s\S]*cover_source' = 'performer'/);
  assert.match(c, /event-placeholder\.svg/); assert.match(c, /"placeholder"/);
  assert.match(c, /if n <> :EXPECTED then raise exception/);
});
test("draft: pre-state counts and an exact saved-copy rollback (old cover_url + old cover_source per id) are in the header", () => {
  assert.match(sql, /1327/); assert.match(sql, /PRE-STATE COUNTS/); assert.match(sql, /POST-STATE/);
  assert.match(sql, /string_agg\(format\('\(%s, %L, %L\)', id, cover_url, features->>'cover_source'\)/);
  assert.match(sql, /update events e set cover_url = v\.c, features = jsonb_set\(e\.features/);
  assert.match(sql, /where e\.id = v\.id/);
});
test("NEGATIVE CONTROL: DDL (a backup table) or an unguarded update would be caught", () => {
  assert.match("create table events_backup as select * from events;", /\b(create|alter|drop|truncate)\s+(table)\b/i);
  assert.doesNotMatch(code("begin; update events set cover_url = 'x'; commit;"), /if n <> :EXPECTED then raise exception/);
});
test("code side: pickImage is null, event.html has no seatgeekimages preconnect", () => {
  assert.match(read("supabase/functions/ingest-seatgeek/ingest.mjs"), /export function pickImage\(e\) \{\n  void e;\n  return null;\n\}/);
  assert.doesNotMatch(read("event.html"), /seatgeekimages/);
});
