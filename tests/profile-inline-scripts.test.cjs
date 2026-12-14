// CSP migration (inline <script> step 2): profile.html has NO executable inline script. The six blocks are external files at the same positions; the moved code is proven unchanged by hash.
const test = require("node:test"), assert = require("node:assert/strict"), fs = require("node:fs"), path = require("node:path"), vm = require("node:vm"), crypto = require("node:crypto");
const ROOT = path.join(__dirname, ".."), read = (f) => fs.readFileSync(path.join(ROOT, f), "utf8"), sha = (s) => crypto.createHash("sha256").update(s).digest("hex");
const executableInline = (html) => [...html.matchAll(/<script((?:\s[^>]*)?)>([\s\S]*?)<\/script>/g)].filter((m) => !/\ssrc=/.test(m[1]) && !/type="(application\/(ld\+)?json|importmap|speculationrules)"/.test(m[1]));
// [name, file, sha256 of the block text exactly as it was inline in profile.html on main (between <script> and </script>, outer newlines trimmed)]
const BLOCKS = [
 [
  "/assets/js/kil-theme-init.js",
  "assets/js/kil-theme-init.js",
  "5c5c3c18d65667dce28f83e5fdcf5299851ee0869a6fed25fceb94c0eeb6a855"
 ],
 [
  "labels",
  "assets/js/pages/profile-labels.js",
  "99a172b98fe00fe029e5361df21f96bb898034b2f689b5ffcb57f0dae1502a5b"
 ],
 [
  "gate",
  "assets/js/pages/profile-gate.js",
  "4951dc30c03b6ee42c1e7503bf9ac9a48dbdd7ac32983807e3821bff33a85f06"
 ],
 [
  "main",
  "assets/js/pages/profile-main.js",
  "b9e764853922bdc19b4692aa7528f3f636278347b2cf47cd36d1e5df1ac01e1f"
 ],
 [
  "links",
  "assets/js/pages/profile-links.js",
  "8a309f37465eaa3bdaf2402453aaf9a43322eb561c0d66efab6fdfd27ecc26c9"
 ],
 [
  "ig",
  "assets/js/pages/profile-ig.js",
  "fe2aa588de938951861e4087ab4b70b3f81e0391ba12fb171587ff3001c1928a"
 ]
];

test("control: the detector finds an executable inline block and ignores src / JSON blocks", () => {
  assert.equal(executableInline("<script>x()</script>").length, 1);
  assert.equal(executableInline('<script src="/a.js"></script><script type="application/json">1</script>').length, 0);
});
test("profile.html: no executable inline script; the six scripts are referenced once each, stamped, in the original order", () => {
  const h = read("profile.html");
  assert.deepEqual(executableInline(h).map((m) => m[2].slice(0, 40)), []);
  const order = [...h.matchAll(/<script src="\/(assets\/js\/[\w\/-]+\.js)\?v=h[0-9a-f]{8}"><\/script>/g)].map((m) => m[1]);
  const mine = BLOCKS.map((b) => b[1]);
  assert.deepEqual(order.filter((f) => mine.includes(f)), mine);
  assert.ok(h.indexOf("/assets/js/kil-actions.js") < h.indexOf("profile-main.js"), "the delegated-actions script still loads before the page script that registers its allow-list");
});
test("every moved script is byte-identical to the inline block it replaced (sha256 of main's block)", () => {
  for (const [name, file, hash] of BLOCKS) {
    let t = read(file).replace(/^\/\*[\s\S]*?\*\/\n/, "").replace(/^\n+|\n+$/g, "");
    if (name === "main") {
      // documented later change (live walk KIL-W02, 2026-12-07): evPostPast() and three edits in eventCardHtml mark a past event post "Past" with no ticket
      // button. Each [new, old] pair is put back so the rest is still proven byte-identical.
      const W02 = [["/* live walk KIL-W02 (2026-12-07): an event post whose event is over says Past and has no ticket button. Same rule as the event page's evEnded():\n   the end time, else start + 2 h; a date-only value (no time) counts as over 36 h after its midnight UTC, so it is never \"past\" during its own day in the US. */\nfunction evPostPast(e,now){ var raw=e&&(e.starts_at||e.date); if(!raw) return false; var s=new Date(raw); if(isNaN(s)) return false; var t=now||new Date();\n  if(/^\\d{4}-\\d{2}-\\d{2}$/.test(String(raw))) return t.getTime()>s.getTime()+36*3600*1000;\n  var en=e.ends_at?new Date(e.ends_at):null; if(!en||isNaN(en)||en<=s) en=new Date(s.getTime()+2*3600*1000); return en<=t; }\n", ""], [" var past=evPostPast(e);\n  return '<div class=\"pf-card fbcard evpost'+(past?' ev-past':'')+'\"", "\n  return '<div class=\"pf-card fbcard evpost\""], ["+(past?'<b style=\"color:#fff\">Past</b>'+(when?' · ':''):'')+(when?esc(when):'')", "+(when?esc(when):'')"], ["    +(past?'<div style=\"padding:8px 15px 4px\"><div style=\"text-align:center;border:1px solid var(--line,rgba(255,255,255,.14));color:var(--muted,#9aa0b0);font-weight:700;padding:10px;border-radius:10px\">This event has ended</div></div>'\n      :'<div style=\"padding:8px 15px 4px\"><a href=\"'+esc(url)+'\"'+tgt+' style=\"display:block;text-align:center;background:var(--brand,#00b4ff);color:#04121b;font-weight:800;letter-spacing:.05em;padding:11px;border-radius:10px;text-decoration:none\">🎟 '+(ext?'Get Tickets ↗':'Get Tickets')+'</a></div>')", "    +'<div style=\"padding:8px 15px 4px\"><a href=\"'+esc(url)+'\"'+tgt+' style=\"display:block;text-align:center;background:var(--brand,#00b4ff);color:#04121b;font-weight:800;letter-spacing:.05em;padding:11px;border-radius:10px;text-decoration:none\">🎟 '+(ext?'Get Tickets ↗':'Get Tickets')+'</a></div>'"]];
      for (const [n, o] of W02) { assert.equal(t.split(n).length, 2, "KIL-W02 edit is where it was documented: " + n.slice(0, 60)); t = t.replace(n, o); }
      // documented later change (2026-12-14): profile_meta.book_email is private, so the page lists columns (no select('*')) and a save never blanks it.
      const W03 = [["/* Every profile_meta column EXCEPT book_email (private: column-level SELECT, db/drafts/2026-12-14-profile-meta-book-email-private.sql). Never select('*') here. */\nvar PM_PUBLIC_COLS='slug,display_name,handle,location,bio,tagline,pronouns,avatar_url,cover_url,socials,highlights,updated_at,about,links,account_type,links_label,badges,status,cover_mobile_url,last_reviewed_at,sources,entity_category';\nfunction loadProfileMeta(){", "function loadProfileMeta(){", 1], ["select(PM_PUBLIC_COLS)", "select('*')", 1], ["(PROFILE.pronouns||null)), \n", "(PROFILE.pronouns||null)), book_email:(document.getElementById('epBook')?g('epBook'):(PROFILE.book_email||null)),\n", 1], ["        /* book_email is private (no column privilege for visitors OR owners): it is never in the profile_meta payload; an edited field goes through set_my_profile_contact below. */\n        var _bk=document.getElementById('epBook')?g('epBook'):undefined;\n", "", 1], ["          if(_bk!==undefined&&_bk!==(PROFILE.book_email||'')){ SB.rpc('set_my_profile_contact',{p_slug:PROFILE_SLUG,p_book_email:_bk}).then(function(c){ if(c&&c.error) toast('Profile saved. Contact email not saved: '+(c.error.message||'')); else PROFILE.book_email=_bk; }); }\n", "", 1], ["pronouns:meta.pronouns,avatar:meta.avatar_url", "pronouns:meta.pronouns,book_email:meta.book_email,avatar:meta.avatar_url", 2], ["PROFILE.cover_mobile=d.cover_mobile_url||PROFILE.cover_mobile;\n", "PROFILE.cover_mobile=d.cover_mobile_url||PROFILE.cover_mobile; PROFILE.book_email=d.book_email||PROFILE.book_email;\n", 1]];
      for (const [n, o, k] of W03) { assert.equal(t.split(n).length, k + 1, "book_email-private edit is where it was documented: " + n.slice(0, 50)); t = t.split(n).join(o); }
    }
    assert.equal(sha(t), hash, name + " (" + file + ")");
  }
});
test("every moved script parses and cannot close its own <script> tag", () => {
  for (const [, file] of BLOCKS) { const s = read(file); assert.doesNotThrow(() => new vm.Script(s), file); assert.equal(/<\/script/i.test(s), false, file); }
});
test("control: a changed byte is caught by the hash check", () => {
  const [, file, hash] = BLOCKS[2]; const t = read(file).replace(/^\/\*[\s\S]*?\*\/\n/, "").replace(/^\n+|\n+$/g, "");
  assert.notEqual(sha(t + " "), hash);
});
