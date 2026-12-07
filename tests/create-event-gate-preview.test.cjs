// Signed-out /create-event says what the form asks before it asks for a login. Plain wording: no prices, no verification claims.
// Run: node --test tests/create-event-gate-preview.test.cjs
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const ROOT = process.env.CG_ROOT || path.resolve(__dirname, "..");
const html = fs.readFileSync(path.join(ROOT, "create-event.html"), "utf8");
// the gate element only: from its opening tag to the real form (a nested div made a "first two closing divs" match run on into the form)
const gate = html.slice(html.indexOf('<div class="gate" id="gate"'), html.indexOf('<form id="form"'));

test("the gate lists what you will fill in and still has the login button with ?next=", () => {
  assert.match(gate, /id="gate-peek"/);
  for (const w of ["event name", "start date and time", "description", "cover image or video", "lineup", "ticket tiers"]) assert.ok(gate.includes(w), w);
  // only the name, the start and the venue name are required in the real form; everything else must sit under "Optional:" (negative control below)
  const req = gate.match(/<b>Required:<\/b>([^<]*)</)[1], opt = gate.slice(gate.indexOf("<b>Optional:</b>"));
  assert.doesNotMatch(req, /where|description|lineup|ticket/i);
  assert.match(req, /cover image or video/, "the cover is required (server rule trg_events_require_media)");
  for (const w of ["where it is", "a description"]) assert.ok(opt.includes(w), w + " is listed as optional");
  assert.match("<b>Required:</b> name, where it is<", /<b>Required:<\/b>[^<]*where/i, "control: the old wording put them under the basics");
  assert.match(gate, /<a class="btn primary" href="\/apply\?next=%2Fcreate-event">Log in to create your event<\/a>/);
  assert.match(gate, /It goes live as soon as you submit it\./);
  // live walk KIL-W11 (2026-12-07): the lede no longer repeats the panel; each sentence is said exactly once in the gate
  const shown = gate.replace(/<!--[\s\S]*?-->/g, "").replace(/<span data-lr-copy="[^"]*">([^<]*)<\/span>/g, "$1").replace(/<[^>]+>/g, " ");
  for (const s of ["goes live as soon as you submit it", "If a check fails (no venue, a date in the past, a duplicate) it is held for review", "edit it any time"]) assert.equal(shown.split(s).length - 1, 1, "said once: " + s);
  assert.match(gate, /<p>You'll need a KEEPITIL account\.<\/p>/);
  assert.doesNotMatch(gate, /Nothing publishes until the KEEPITIL team approves it/);
  assert.doesNotMatch(gate, /Members submit an event for review/);
  assert.doesNotMatch(gate, /Free members can list events/, "the old claim: non-admins are sent to /submit-event for review");
});
test("gate copy has no price, money or verification wording (negative control on a bad sample)", () => {
  assert.doesNotMatch(gate, /verif|\$\d|price|fee|payout/i);
  assert.match("Tickets are $10 verified", /verif|\$\d/i);
});
test("the peek lives only in the signed-out gate, not in the form", () => {
  assert.equal((html.match(/id="gate-peek"/g) || []).length, 1);
  assert.ok(html.indexOf('id="gate-peek"') < html.indexOf('<form id="form"'));
});
test("the gate is scoped exactly: it ends before the form (negative control: the old loose match ran on into the form)", () => {
  assert.ok(!gate.includes("<form") && !gate.includes("Starts *"), "no form text inside the gate");
  const loose = (html.match(/<div class="gate" id="gate"[\s\S]*?<\/div>\s*<\/div>/) || [""])[0];
  assert.ok(loose.includes("<form"), "the control: the old regex did reach the form");
});
test("NEGATIVE CONTROL (KIL-W11): the old lede repeated two sentences of the panel", () => {
  const old = gate.replace("<p>You'll need a KEEPITIL account.</p>", "<p>You'll need a KEEPITIL account. <span data-lr-copy=\"x\">Your event goes live as soon as you submit it.</span> You can edit it any time. If a check fails (no venue, a date in the past, a duplicate) it is held for review and we tell you why.</p>");
  const shown = old.replace(/<span data-lr-copy="[^"]*">([^<]*)<\/span>/g, "$1");
  assert.equal(shown.split("goes live as soon as you submit it").length - 1, 2);
  assert.equal(shown.split("If a check fails (no venue, a date in the past, a duplicate) it is held for review").length - 1, 2);
});
