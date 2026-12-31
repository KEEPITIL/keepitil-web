'use strict';
// Live sweep D4 (2026-12-03): the home events query had no lower bound and stopped at PostgREST's 1,000-row cap, so the home list
// was the 1,000 OLDEST published rows (5 days deep, 151 already started). The page now asks from 2 h ago and reads every page.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const test = require('node:test');

const HTML = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');
function slice(src) {
  const a = src.indexOf('    var EVX_PAGE='); if (a < 0) return null;
  const b = src.indexOf('    try{ q=evxAll(); }', a); return src.slice(a, b);
}
// A fake postgrest builder: records each call, answers .range(from,to) with rows from a table of `total` future events.
function fakeSb(total, failOnPage) {
  const calls = [];
  const sb = { from(t) { const c = { table: t, ops: [] }; calls.push(c); const b = {
    select(x) { c.ops.push(['select', x]); return b; }, eq(k, v) { c.ops.push(['eq', k, v]); return b; }, or(x) { c.ops.push(['or', x]); return b; },
    gte(k, v) { c.ops.push(['gte', k, v]); return b; }, order(k, o) { c.ops.push(['order', k, o.ascending]); return b; },
    range(f, t2) { c.ops.push(['range', f, t2]); const page = calls.length - 1;
      if (page === failOnPage) return Promise.resolve({ data: null, error: { message: 'boom' } });
      const n = Math.max(0, Math.min(t2, total - 1) - f + 1); return Promise.resolve({ data: Array.from({ length: n }, (_, i) => ({ slug: 'e' + (f + i) })), error: null }); },
  }; return b; } };
  return { sb, calls };
}
function run(src, total, failOnPage) {
  const { sb, calls } = fakeSb(total, failOnPage);
  const ctx = { _sb: sb, Date, Promise, out: null };
  vm.runInNewContext(slice(src) + '; out = evxAll();', ctx);
  return ctx.out.then((r) => ({ r, calls }));
}

test('asks only for events from 2 h ago, ordered by start then id', async () => {
  const before = Date.now();
  const { calls } = await run(HTML, 10);
  const ops = calls[0].ops, gte = ops.find((o) => o[0] === 'gte');
  assert.equal(gte[1], 'starts_at');
  const t = Date.parse(gte[2]); assert.ok(Math.abs(t - (before - 2 * 3600 * 1000)) < 5000, 'lower bound is now minus 2 h');
  assert.deepEqual(ops.filter((o) => o[0] === 'order').map((o) => o[1]), ['starts_at', 'id']);
  assert.deepEqual(ops.filter((o) => o[0] === 'eq'), [['eq', 'status', 'published'], ['eq', 'password_protected', false]], 'locked events never reach the home list');
});

test('reads past the 1,000-row cap: 2,345 future events come back whole, in three pages', async () => {
  const { r, calls } = await run(HTML, 2345);
  assert.equal(r.error, null); assert.equal(r.data.length, 2345); assert.equal(calls.length, 3);
  assert.deepEqual(calls.map((c) => c.ops.find((o) => o[0] === 'range').slice(1)), [[0, 999], [1000, 1999], [2000, 2999]]);
  assert.equal(new Set(r.data.map((x) => x.slug)).size, 2345, 'no row twice');
});

test('exactly one page and a hard stop: 1,000 rows ask once more; 10,000 rows stop at 6 pages', async () => {
  assert.equal((await run(HTML, 1000)).calls.length, 2);
  const big = await run(HTML, 10000); assert.equal(big.calls.length, 6); assert.equal(big.r.data.length, 6000);
});

test('an error on any page is passed on as an error (the page shows "failed", never a half list as if complete)', async () => {
  const { r } = await run(HTML, 2345, 1);
  assert.ok(r.error); assert.equal(r.error.message, 'boom');
});

test('NEGATIVE CONTROL: the old page had no lower bound and one capped request', () => {
  const old = HTML.replace(/    \/\* Live sweep D4[\s\S]*?    try\{ q=evxAll\(\); \}/, "    try{ q=_sb.from('events').select('x').order('starts_at',{ascending:true}); }");
  assert.equal(slice(old), null);
  assert.doesNotMatch(old, /\.gte\('starts_at'/);
});
