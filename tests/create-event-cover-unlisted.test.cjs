// K1: the cover is required and says so, with the error at the field before submit.
// K2: an UNLISTED event (show_on_explore = false) is link-only: no public list, calendar, related-event row or sitemap may show it,
//     and the success copy says where it really shows.
// Run: node --test tests/create-event-cover-unlisted.test.cjs
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const ROOT = path.resolve(__dirname, "..");
const read = (f) => fs.readFileSync(path.join(ROOT, f), "utf8");
const page = read("create-event.html");

function extract(src, name) {
  const start = src.indexOf("function " + name + "(");
  assert.ok(start > 0, name + " not found");
  let depth = 0;
  for (let i = src.indexOf("{", start); i < src.length; i++) {
    if (src[i] === "{") depth++;
    else if (src[i] === "}" && --depth === 0) return src.slice(start, i + 1);
  }
  throw new Error("unbalanced");
}

test("K1 the cover is labelled required, with help and an alert region at the field", () => {
  assert.match(page, /<h4 id="coverH">Cover image or video \(required\)<\/h4>/);
  assert.match(page, /id="coverHelp"[^>]*>Required:/);
  assert.match(page, /id="coverErr" role="alert"/);
  assert.doesNotMatch(page, /<b>Optional:<\/b>[^<]*cover/);
});

test("K1 submit stops BEFORE any server call when there is no cover or video, and shows the error at the field", () => {
  const i = page.indexOf("if(!hasCover())");
  assert.ok(i > 0, "the check exists");
  assert.ok(i < page.indexOf("rpcOr('kil_publish_own_event'"), "it runs before the publish RPC");
  assert.ok(i < page.indexOf("var b=$('submitBtn'); b.disabled=true"), "it runs before the button locks");
  assert.match(page.slice(i, i + 500), /showCoverErr\(/);
});

test("K1 hasCover matches the server rule: a cover link or a YouTube link counts, blank does not (NEGATIVE CONTROL)", () => {
  const els = { cover_url: { value: "" }, youtube_url: { value: "" } };
  const ctx = { $: (id) => els[id] };
  vm.createContext(ctx);
  vm.runInContext(extract(page, "hasCover"), ctx);
  assert.equal(ctx.hasCover(), false);
  els.cover_url.value = "   ";
  assert.equal(ctx.hasCover(), false);
  els.cover_url.value = "https://x.test/a.jpg";
  assert.equal(ctx.hasCover(), true);
  els.cover_url.value = ""; els.youtube_url.value = "https://youtu.be/abc";
  assert.equal(ctx.hasCover(), true);
});

test("K2 success copy: listed says Explore/Scene/homepage; unlisted says link-only and NOT in them", () => {
  const ctx = {};
  vm.createContext(ctx);
  vm.runInContext(extract(page, "doneCopy"), ctx);
  const listed = ctx.doneCopy("published", "", false, true).p;
  const dflt = ctx.doneCopy("published", "", false).p;
  const hidden = ctx.doneCopy("published", "", false, false).p;
  assert.match(listed, /in Explore and the Scene/);
  assert.equal(listed, dflt);
  assert.match(hidden, /unlisted/);
  assert.match(hidden, /only people who have its link/i);
  assert.doesNotMatch(hidden, /shows on your page, in Explore/);
  assert.match(page, /showDone\(outStatus,outReason,!!EDIT_SLUG,\$\('show_on_explore'\)\.checked\)/);
});

test("K2 every public event list filters out unlisted events (NEGATIVE CONTROL: the filter is what makes the difference)", () => {
  const f = "show_on_explore.is.null,show_on_explore.eq.true";
  assert.ok(read("index.html").includes(".eq('status','published').or('" + f + "')"), "homepage calendar");
  const ep = read("assets/js/event-page.js");
  assert.ok(ep.includes(".eq('venue',row.venue).eq('status','published').or('" + f + "')"), "more at this venue");
  assert.ok(ep.includes(".eq('city',row.city).eq('status','published').or('" + f + "')"), "more like this");
  assert.ok(read("assets/js/kil-discover.js").includes("EXPLORE_OR = '" + f + "'"), "Explore / Scene");
  // control: the old unfiltered query shape is gone
  assert.doesNotMatch(read("index.html"), /\.eq\('status','published'\)\.order\('starts_at'/);
});

test("K2 the events sitemap never lists an unlisted event", async () => {
  const { buildEventsSitemap } = await import(path.join(ROOT, "scripts/build-event-pages.mjs"));
  const future = "2099-01-01T00:00:00Z";
  const xml = buildEventsSitemap([
    { slug: "open-one", starts_at: future },
    { slug: "secret-one", starts_at: future, show_on_explore: false },
    { slug: "open-two", starts_at: future, show_on_explore: true },
  ], new Date("2026-11-29T00:00:00Z"));
  assert.match(xml, /\/event\/open-one\//);
  assert.match(xml, /\/event\/open-two\//);
  assert.doesNotMatch(xml, /secret-one/);
  const src = read("scripts/build-event-pages.mjs");
  assert.match(src, /select=slug,show_on_explore/);
  assert.match(src, /buildEventsSitemap\(rows\.filter\(\(r\) => !unlisted\.has\(r\.slug\)\)/);
});

test("K2 CHO 'open / find <title>' never returns an unlisted event (executes the real choOpenNamed against a fake PostgREST that applies the or= filter)", async () => {
  const src = read("assets/js/keepitil-ai.js");
  const start = src.indexOf("function choOpenNamed(t)");
  assert.ok(start > 0);
  let depth = 0, end = -1;
  for (let i = src.indexOf("{", start); i < src.length; i++) { if (src[i] === "{") depth++; else if (src[i] === "}" && --depth === 0) { end = i + 1; break; } }
  const fnSrc = src.slice(start, end);
  const rows = [
    { slug: "secret-night", title: "Secret Night", status: "published", show_on_explore: false },
    { slug: "open-night", title: "Open Night", status: "published", show_on_explore: true },
    { slug: "old-night", title: "Old Night", status: "published", show_on_explore: null },
    { slug: "draft-night", title: "Draft Night", status: "draft", show_on_explore: true },
  ];
  const calls = [];
  // a tiny PostgREST: status=eq.x, title=ilike.*x*, or=(show_on_explore.is.null,show_on_explore.eq.true), limit
  const rest = (p) => {
    calls.push(p);
    const [table, q] = p.split("?"); const qs = new URLSearchParams(q);
    if (table !== "events") return Promise.resolve([]);
    let out = rows.filter((r) => r.status === qs.get("status").replace(/^eq\./, ""));
    const t = decodeURIComponent(qs.get("title").replace(/^ilike\./, "")).replace(/\*/g, "").toLowerCase();
    out = out.filter((r) => r.title.toLowerCase().includes(t));
    const or = qs.get("or");
    if (or === "(show_on_explore.is.null,show_on_explore.eq.true)") out = out.filter((r) => r.show_on_explore === null || r.show_on_explore === true);
    else if (or) throw new Error("unexpected or filter " + or);
    return Promise.resolve(out.slice(0, Number(qs.get("limit") || 1)));
  };
  const make = (restFn) => {
    const went = [];
    const ctx = { choRest: restFn, choGo: (href, label) => { went.push([href, label]); return { href, label }; }, Promise, encodeURIComponent, decodeURIComponent };
    vm.createContext(ctx);
    vm.runInContext(fnSrc, ctx);
    return { go: (t) => ctx.choOpenNamed(t).then(() => went.slice()), went };
  };
  const c = make(rest);
  assert.deepEqual(await c.go("find event secret night"), [], "an unlisted title is never returned");
  assert.deepEqual(await make(rest).go("find event open night"), [["/event?e=open-night", "Open Night"]]);
  assert.deepEqual(await make(rest).go("find event old night"), [["/event?e=old-night", "Old Night"]], "a null flag counts as listed");
  assert.deepEqual(await make(rest).go("find event draft night"), []);
  assert.ok(calls.some((p) => /^events\?/.test(p) && p.includes("show_on_explore.eq.true")));
  // NEGATIVE CONTROL: the old query (no or=) WOULD have returned it, so the fake backend can tell the difference
  const oldRest = (p) => rest(p.replace("&or=(show_on_explore.is.null,show_on_explore.eq.true)", ""));
  assert.deepEqual(await make(oldRest).go("find event secret night"), [["/event?e=secret-night", "Secret Night"]]);
});

test("K2 no REST-style read of events?... lists events without the listed filter (whole repo scan)", () => {
  const skip = new Set(["node_modules", ".git", "event", "events", "tests", "supabase", "app"]);
  const files = [];
  (function walk(dir) {
    for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
      if (skip.has(e.name)) continue;
      const p = path.join(dir, e.name);
      if (e.isDirectory()) walk(p); else if (/\.(js|html|mjs)$/.test(e.name) && !/\.test\./.test(e.name)) files.push(path.relative(ROOT, p));
    }
  })(ROOT);
  const bare = [];
  for (const f of files) {
    for (const m of read(f).matchAll(/(?:['"`/]|rest\/v1\/)events\?(?:select|status)[^'"`\n]*/g)) {
      if (!m[0].includes("show_on_explore")) bare.push(f + ": " + m[0].slice(0, 80));
    }
  }
  // the prerender asks for the flag as a column and drops unlisted slugs itself (tested above)
  assert.deepEqual(bare.filter((b) => !b.startsWith("scripts/build-event-pages.mjs")), []);
});
