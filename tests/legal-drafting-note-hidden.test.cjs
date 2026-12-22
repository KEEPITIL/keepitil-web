// Live walk KIL-W10 (2026-12-07): /privacy and /terms showed customers an internal drafting note ("have counsel confirm ...").
// The note moved into an HTML comment. The legal wording itself was NOT changed then (hashes refreshed 12-13 for the retired contests/artist-services edit) (counsel sign-off is the owner's): putting the
// visible <div class="note"> back must reproduce the shipped legal body byte for byte: sha256 of everything from the "Last updated" line to </main>
// in the files before this change (the <head>, e.g. the shell ?v= stamp, may change for other reasons).
const test = require("node:test"), assert = require("node:assert/strict"), fs = require("node:fs"), path = require("node:path"), crypto = require("node:crypto");
const read = (f) => fs.readFileSync(path.join(__dirname, "..", f), "utf8"), sha = (s) => crypto.createHash("sha256").update(s).digest("hex");
const BEFORE = {
  "privacy.html": "7f07a99b89352b852d7fa238be315d7a7280aeaa0fb3b9ab5449b542041a1cba",   // 12-20: Sharing discloses Cloudflare Web Analytics (cookieless, aggregate) + Google/Microsoft only if you accept; Last updated Dec 20 (KODE 12-20)
  "terms.html": "a38d18bcd8bce482f308581a8e638e99d110932f2435065c5255f92d675b4430",   // 12-21 (Joe 14:12 PT via Muse/KODE): the Find My Weed referral sentence + link removed from Terms §6, the cannabis prohibition sentence kept. Was 79fadbd1…79e8.
};
const NOTE_RE = /<!-- Internal drafting note, kept out of the visible page \(live walk KIL-W10, 2026-12-07\)\. Wording unchanged:\n {5}(⚖️ [^\n]*?) -->/;
const visible = (h) => h.replace(/<!--[\s\S]*?-->/g, "").replace(/<(script|style)\b[\s\S]*?<\/\1>/g, "").replace(/<[^>]+>/g, " ");
const legalBody = (h) => { const i = h.indexOf('<div class="upd">'); assert.ok(i > 0); return h.slice(i, h.indexOf("</main>", i)); };
const DRAFTING = /counsel|attorney|good-faith starting point/i;

test("KIL-W10: no drafting note in the visible text of /privacy or /terms", () => {
  for (const f of Object.keys(BEFORE)) {
    assert.doesNotMatch(visible(read(f)), DRAFTING, f);
    assert.doesNotMatch(read(f), /<div class="note">/, f);
  }
});

test("the legal text is unchanged: restoring the note's <div> gives the exact pre-change legal body", () => {
  for (const [f, before] of Object.entries(BEFORE)) {
    const h = read(f), m = h.match(NOTE_RE);
    assert.ok(m, f + " keeps the note as a comment");
    assert.equal(sha(legalBody(h.replace(m[0], '<div class="note">' + m[1] + "</div>"))), before, f);
  }
});

test("NEGATIVE CONTROL: the pre-change markup (the note as a visible div) is caught by the visibility check", () => {
  for (const f of Object.keys(BEFORE)) {
    const h = read(f), m = h.match(NOTE_RE);
    assert.match(visible(h.replace(m[0], '<div class="note">' + m[1] + "</div>")), DRAFTING, f);
  }
});
