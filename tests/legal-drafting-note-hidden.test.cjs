// Live walk KIL-W10 (2026-12-07): /privacy and /terms showed customers an internal drafting note ("have counsel confirm ...").
// The note moved into an HTML comment. The legal wording itself is NOT changed (counsel sign-off is the owner's): putting the
// visible <div class="note"> back must reproduce the shipped pages byte for byte (sha256 of the files before this change).
const test = require("node:test"), assert = require("node:assert/strict"), fs = require("node:fs"), path = require("node:path"), crypto = require("node:crypto");
const read = (f) => fs.readFileSync(path.join(__dirname, "..", f), "utf8"), sha = (s) => crypto.createHash("sha256").update(s).digest("hex");
const BEFORE = {
  "privacy.html": "9e724f5a3210240b49ffb2c8b0dfbe823146f72f90bed3e298dae9b637e270b6",
  "terms.html": "3e8cdd5ae358c982702a609480cc7d1bb61e4c60380e8b736d46da200b421a80",
};
const NOTE_RE = /<!-- Internal drafting note, kept out of the visible page \(live walk KIL-W10, 2026-12-07\)\. Wording unchanged:\n {5}(⚖️ [^\n]*?) -->/;
const visible = (h) => h.replace(/<!--[\s\S]*?-->/g, "").replace(/<(script|style)\b[\s\S]*?<\/\1>/g, "").replace(/<[^>]+>/g, " ");
const DRAFTING = /counsel|attorney|good-faith starting point/i;

test("KIL-W10: no drafting note in the visible text of /privacy or /terms", () => {
  for (const f of Object.keys(BEFORE)) {
    assert.doesNotMatch(visible(read(f)), DRAFTING, f);
    assert.doesNotMatch(read(f), /<div class="note">/, f);
  }
});

test("the legal text is unchanged: restoring the note's <div> gives the exact pre-change file", () => {
  for (const [f, before] of Object.entries(BEFORE)) {
    const h = read(f), m = h.match(NOTE_RE);
    assert.ok(m, f + " keeps the note as a comment");
    assert.equal(sha(h.replace(m[0], '<div class="note">' + m[1] + "</div>")), before, f);
  }
});

test("NEGATIVE CONTROL: the pre-change markup (the note as a visible div) is caught by the visibility check", () => {
  for (const f of Object.keys(BEFORE)) {
    const h = read(f), m = h.match(NOTE_RE);
    assert.match(visible(h.replace(m[0], '<div class="note">' + m[1] + "</div>")), DRAFTING, f);
  }
});
