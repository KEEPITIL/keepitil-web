// Live walk KIL-W20 (2026-12-07): /article/artist/groove-trooper/ at 390: the "KEEPITIL PRESENTS" kicker was lilac rgb(201,184,255) on its light
// pill rgb(242,238,251) (1.56:1), and the "Quotes are ..." footnote was #8b839e on the panel (2.55:1). Same on all 11 artist articles.
// Static checks always run; the real-Chrome check (opt-in, KIL_CHROME) reads the computed colours on two of the pages.
const test = require("node:test"), assert = require("node:assert/strict"), fs = require("node:fs"), path = require("node:path");
const { measure, SKIP } = require("./helpers/chrome-measure.cjs");
const ROOT = path.resolve(__dirname, "..");
const PAGES = fs.readdirSync(path.join(ROOT, "article", "artist")).map((d) => "article/artist/" + d + "/index.html").filter((f) => fs.existsSync(path.join(ROOT, f)) && fs.readFileSync(path.join(ROOT, f), "utf8").includes('class="kick"'));
const lin = (v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); };
const L = ([r, g, b]) => 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b);
const hex = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
const ratio = (a, b) => { const [x, y] = [L(a), L(b)].sort((p, q) => q - p); return (x + 0.05) / (y + 0.05); };
const PILL = hex("#f2eefb"), PANEL = [252, 250, 255].map((c, i) => 0.86 * c + 0.14 * [10, 10, 15][i]);   // .artpanel rgba(252,250,255,.86) over the page

test("all 11 artist articles: the kicker uses the brand purple and the footnote the panel ink; both >= 4.5:1 on what is behind them", () => {
  assert.equal(PAGES.length, 11);
  for (const f of PAGES) {
    const h = fs.readFileSync(path.join(ROOT, f), "utf8");
    assert.ok(h.includes(".artlead .kick{color:var(--blue2)}"), f);
    assert.ok(h.indexOf(".artlead .kick{color:var(--blue2)}") > h.indexOf("text-transform:uppercase;color:#c9b8ff;margin-bottom:12px}"), f + ": the fix comes after the lilac rule");
    assert.ok(h.includes(".artpanel .foot-note{color:#5a5372}"), f);
    assert.equal(h.match(/--card2:(#[0-9a-f]{6})/)[1], "#f2eefb", f); assert.equal(h.match(/--blue2:(#[0-9a-f]{6})/)[1], "#7c3aed", f);
  }
  assert.ok(ratio(hex("#7c3aed"), PILL) >= 4.5); assert.ok(ratio(hex("#5a5372"), PANEL) >= 4.5);
});

test("NEGATIVE CONTROL: the walk's numbers are reproduced (lilac on the pill 1.56:1, #8b839e on the panel 2.55:1)", () => {
  assert.equal(ratio([201, 184, 255], PILL).toFixed(2), "1.56");
  assert.equal(ratio(hex("#8b839e"), PANEL).toFixed(2), "2.55");
});

test("real Chrome 390: computed kicker and footnote colours on groove-trooper and djai pass 4.5:1", { skip: SKIP }, async () => {
  for (const p of ["/article/artist/groove-trooper/", "/article/artist/djai/"]) {
    const r = JSON.parse(await measure(p, 390, `JSON.stringify({ k: getComputedStyle(document.querySelector('.kick')).color, kb: getComputedStyle(document.querySelector('.kick')).backgroundColor, f: getComputedStyle(document.querySelector('.foot-note')).color })`, { height: 844, settleMs: 1500 }));
    const rgb = (s) => s.match(/\d+(\.\d+)?/g).slice(0, 3).map(Number);
    assert.ok(ratio(rgb(r.k), rgb(r.kb)) >= 4.5, p + " kicker " + JSON.stringify(r));
    assert.ok(ratio(rgb(r.f), PANEL) >= 4.5, p + " footnote " + JSON.stringify(r));
  }
});
