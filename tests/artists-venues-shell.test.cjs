// /artists (artists.html) and /venues/ (venues/index.html) rendered with no site chrome: no nav, footer or radio
// (Muse sweep 2026-12-08). They now load keepitil-shell.js like every other page, and their own element rules are
// scoped to their column (.pkg-wrap) so they cannot restyle the shell's nav and footer.
// node --test tests/artists-venues-shell.test.cjs
const test = require("node:test"), assert = require("node:assert/strict"), fs = require("node:fs"), path = require("node:path");
const read = (f) => fs.readFileSync(path.join(__dirname, "..", f), "utf8");
const PAGES = ["artists.html", "venues/index.html"];
const stamp = () => (read("index.html").match(/keepitil-shell\.js\?v=(\w+)/) || [])[1];

function shellProblems(html, want) {
  const out = [];
  const css = (html.match(/<style>([\s\S]*?)<\/style>/) || [, ""])[1];
  if (!new RegExp('<script src="/keepitil-shell\\.js\\?v=' + want + '" defer></script>').test(html)) out.push("no shell script at the current stamp");
  if (!/<link href="\/assets\/css\/nav-reserve\.css\?v=\w+" rel="stylesheet"\/>/.test(html)) out.push("no nav-reserve (first-paint nav space)");
  if (/<footer>/.test(html.replace(/<!--[\s\S]*?-->/g, ""))) out.push("page still ships its own footer");
  for (const m of css.matchAll(/(?:^|\})\s*(footer|header|section|ul|li|h1|h2)\b[^{]*\{/gm)) out.push("unscoped rule: " + m[1]);
  if (!/<main class="pkg-wrap">/.test(html)) out.push("column is not .pkg-wrap (the shell widens .wrap to 1360px)");
  return out;
}

for (const f of PAGES) {
  test(f + ": loads the site shell (nav, footer, radio) and keeps its own rules off the shell", () => {
    assert.deepEqual(shellProblems(read(f), stamp()), []);
  });
}

test("NEGATIVE CONTROL: the chromeless page shape is caught", () => {
  const old = '<style>\n.wrap{max-width:880px}\nh2{font-size:26px}\nfooter{text-align:center}\n</style></head><body><main class="wrap"><h2>x</h2>'
    + "<footer>KEEPITIL — a marketing company</footer></main></body>";
  const p = shellProblems(old, stamp());
  for (const want of ["no shell script at the current stamp", "no nav-reserve (first-paint nav space)", "page still ships its own footer", "unscoped rule: h2", "unscoped rule: footer"]) assert.ok(p.includes(want), want + " in " + p);
});
