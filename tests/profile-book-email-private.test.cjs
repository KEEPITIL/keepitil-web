// book_email is private: the page never selects '*' from profile_meta, never lists book_email, and a save never blanks it.
// Run: node --test tests/profile-book-email-private.test.cjs
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const read = (p) => fs.readFileSync(path.join(__dirname, "..", p), "utf8");
const main = read("assets/js/pages/profile-main.js");
const sql = read("db/drafts/2026-12-14-profile-meta-book-email-private.sql");
test("profile-main reads profile_meta by an explicit column list without book_email", () => {
  const m = /var PM_PUBLIC_COLS='([^']+)'/.exec(main);
  assert.ok(m, "column list present");
  const cols = m[1].split(",");
  assert.ok(!cols.includes("book_email"));
  for (const c of ["slug", "display_name", "avatar_url", "cover_url", "socials", "links", "about", "status", "account_type"]) assert.ok(cols.includes(c), c);
  assert.match(main, /from\('profile_meta'\)\.select\(PM_PUBLIC_COLS\)/);
});
test("no page script selects * from profile_meta", () => {
  for (const f of fs.readdirSync(path.join(__dirname, "../assets/js/pages")).filter((n) => n.endsWith(".js")))
    assert.doesNotMatch(read("assets/js/pages/" + f), /profile_meta'\)\.select\('\*'\)|profile_meta\?select=\*/, f);
});
test("the profile_meta save payload never contains book_email; an edited field goes through set_my_profile_contact", () => {
  const i = main.indexOf("var meta={ slug:PROFILE_SLUG"), j = main.indexOf("SB.from('profile_meta').upsert(meta)");
  assert.ok(i > 0 && j > i);
  assert.doesNotMatch(main.slice(i, j), /meta\.book_email|book_email\s*:/, "no book_email key is ever set on the upsert payload");
  assert.match(main, /SB\.rpc\('set_my_profile_contact',\{p_slug:PROFILE_SLUG,p_book_email:_bk\}\)/);
  assert.doesNotMatch(main, /PROFILE\.book_email=d\.book_email/, "no read of the revoked column");
});
test("draft SQL: column-level select, owner-only RPC, rollback exists, nothing applied here", () => {
  assert.match(sql, /DRAFT — NOT APPLIED/);
  assert.match(sql, /column_name <> 'book_email'/);
  assert.match(sql, /revoke select on public\.profile_meta from anon, authenticated/);
  assert.match(sql, /grant execute on function public\.my_profile_book_email\(text\) to authenticated/);
  assert.ok(fs.existsSync(path.join(__dirname, "../db/drafts/2026-12-14-profile-meta-book-email-private.rollback.sql")));
  assert.equal(fs.existsSync(path.join(__dirname, "../db/migrations")) && fs.readdirSync(path.join(__dirname, "../db/migrations")).some((f) => /book-email/.test(f)), false);
});
