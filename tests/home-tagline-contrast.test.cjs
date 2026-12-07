// Live walk KIL-W19 (2026-12-07): at 1280 the home tagline "CREATE LOUD. LIVE LOUDER. KEEPITIL." was white at 50% opacity straight on the
// season backdrop, and the neon logo outline runs through it. It is now full opacity on a dark translucent backing.
// Static pins always run; the real-Chrome check (opt-in, KIL_CHROME) screenshots what is under the text (text hidden, backing kept) and
// takes the WORST pixel: the text must reach 4.5:1 against every pixel of its box.
const test = require("node:test"), assert = require("node:assert/strict"), fs = require("node:fs"), path = require("node:path");
const { measure, SKIP } = require("./helpers/chrome-measure.cjs");
const read = (f) => fs.readFileSync(path.join(__dirname, "..", f), "utf8");
const HOME = read("index.html");
const lin = (v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); };
const L = ([r, g, b]) => 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b);
const ratio = (a, b) => (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
const over = (fg, a, bg) => fg.map((c, i) => a * c + (1 - a) * bg[i]);

test("static: the tagline is full opacity on an rgba(10,10,15,.8) backing; even pure white behind the backing gives >= 4.5:1", () => {
  const tag = HOME.match(/<p class="hero-sub-static" style="([^"]*)">CREATE LOUD\. LIVE LOUDER\. KEEPITIL\.<\/p>/);
  assert.ok(tag);
  assert.match(tag[1], /opacity:1;/); assert.match(tag[1], /background:rgba\(10,10,15,\.8\)/);
  const worstBg = over([10, 10, 15], 0.8, [255, 255, 255]);
  assert.ok(ratio(L([240, 240, 240]), L(worstBg)) >= 4.5, String(ratio(L([240, 240, 240]), L(worstBg))));
  assert.ok(ratio(L(over([240, 240, 240], 0.5, [255, 255, 255])), 1) < 4.5, "control: 50% white over a bright line fails");
});

const lumJs = `const lin = (v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); }; const L = (r, g, b) => 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b);`;
async function worstContrast(overlays) {
  return JSON.parse(await measure("/", 1280, async ({ evaluate, screenshot }) => {
    const info = JSON.parse(await evaluate(`(() => { const p = document.querySelector('.hero-sub-static'); const r = p.getBoundingClientRect(); const cs = getComputedStyle(p);
      const fg = cs.color.match(/\\d+/g).slice(0, 3).map(Number), a = +cs.opacity;
      p.style.setProperty('color', 'transparent', 'important'); p.style.setProperty('text-shadow', 'none', 'important');
      return JSON.stringify({ clip: { x: r.x, y: r.y, width: r.width, height: r.height }, fg, a }); })()`));
    await new Promise((res) => setTimeout(res, 200));
    const png = await screenshot(info.clip);
    return evaluate(`new Promise((res) => { const im = new Image(); im.onload = () => { const c = document.createElement('canvas'); c.width = im.width; c.height = im.height;
      const x = c.getContext('2d'); x.drawImage(im, 0, 0); const d = x.getImageData(0, 0, c.width, c.height).data; ${lumJs}
      const fg = ${JSON.stringify(info.fg)}, a = ${info.a}; let worst = 99, bright = 0, n = 0;
      for (let i = 0; i < d.length; i += 4) { n++; const bg = [d[i], d[i + 1], d[i + 2]], t = fg.map((v, k) => a * v + (1 - a) * bg[k]);
        const lt = L(t[0], t[1], t[2]), lb = L(bg[0], bg[1], bg[2]); const r = (Math.max(lt, lb) + 0.05) / (Math.min(lt, lb) + 0.05); if (r < worst) worst = r; if (lb > 0.5) bright++; }
      res(JSON.stringify({ worst, brightShare: bright / n, a })); }; im.src = ${JSON.stringify(png)}; })`);
  }, { height: 800, settleMs: 3000, overlays }));
}

test("real Chrome 1280 /: the tagline is >= 4.5:1 against every pixel under it", { skip: SKIP }, async () => {
  const r = await worstContrast({});
  assert.ok(r.worst >= 4.5, JSON.stringify(r));
});

test("NEGATIVE CONTROL real Chrome 1280 /: the previous 50%-opacity tagline with no backing falls below 4.5:1 on the backdrop", { skip: SKIP }, async () => {
  const old = HOME.replace(/opacity:1;display:inline-block;background:rgba\(10,10,15,\.8\);padding:4px 14px;border-radius:10px;/, "opacity:.5;");
  assert.notEqual(old, HOME);
  const r = await worstContrast({ "/index.html": old });
  assert.ok(r.worst < 4.5, JSON.stringify(r));
});
