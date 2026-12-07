// /reset-password styled bare button, input, p and a elements page-wide (button{width:100%;padding:13px;text-transform:uppercase},
// input{width:100%}). Those rules also hit the shared radio bar the shell injects (#kil-radio): at 1366 its controls were pushed off-screen
// and LIVE overlapped "Loading…" on this page only (2026-12-03 live sweep D9). The page rules now apply inside the card only.
// jsdom has no layout, so this checks the cascade: radio-bar elements must not pick up the page's rules; the card keeps them.
// Run: node --test tests/reset-password-no-style-leak.test.cjs
const test = require("node:test"), assert = require("node:assert/strict"), fs = require("node:fs"), path = require("node:path");
const { JSDOM } = require("jsdom");
const ROOT = path.resolve(__dirname, "..");
const RADIO = '<div id="kil-radio"><div class="kr-ctrls"><button id="r-btn">Shuffle</button><input type="range" id="r-vol"/><p id="r-p">Loading…</p><a id="r-a" href="/earn/">EARN</a></div></div>';

function styles(html) {
  const dom = new JSDOM(html.replace("</body>", RADIO + "</body>"));   // no scripts run: the bar is added as the shell would add it
  const d = dom.window.document, cs = (id) => dom.window.getComputedStyle(d.getElementById(id));
  return { d, cs, card: (sel) => dom.window.getComputedStyle(d.querySelector(".card " + sel)) };
}

test("the radio bar's buttons, range input, text and links do not inherit reset-password's page rules", () => {
  const { cs } = styles(fs.readFileSync(path.join(ROOT, "reset-password.html"), "utf8"));
  assert.notEqual(cs("r-btn").width, "100%", "button width"); assert.notEqual(cs("r-btn").textTransform, "uppercase", "button text-transform");
  assert.notEqual(cs("r-vol").width, "100%", "range width");
  assert.notEqual(cs("r-p").marginBottom, "18px", "p margin");
  assert.notEqual(cs("r-a").fontSize, "0.82rem", "a font-size");
});

test("the card itself keeps its look", () => {
  const { card, d } = styles(fs.readFileSync(path.join(ROOT, "reset-password.html"), "utf8"));
  assert.equal(card("#save").width, "100%"); assert.equal(card("#save").textTransform, "uppercase");
  assert.equal(card("#pw").width, "100%"); assert.equal(card("#sub").marginBottom, "18px"); assert.equal(card(".row a").fontSize, "0.82rem");
  assert.ok(d.querySelector(".card #send"), "request form button is inside the card too");
});

test("control: the check catches the old page-wide rules", () => {
  const { cs } = styles('<html><head><style>button{width:100%;text-transform:uppercase}input{width:100%}p{margin:0 0 18px}a{font-size:.82rem}</style></head><body><div class="card"></div></body></html>');
  assert.equal(cs("r-btn").width, "100%"); assert.equal(cs("r-vol").width, "100%"); assert.equal(cs("r-p").marginBottom, "18px"); assert.equal(cs("r-a").fontSize, "0.82rem");
});
