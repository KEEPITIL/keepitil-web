// KEEPITIL 2.0 T4: vibe tags and the remembered city (kil-vibes.js).
import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
const V = createRequire(import.meta.url)('./kil-vibes.js');
const EV = [{ slug: 'a', state: 'CA', county: 'LA', city: 'Pomona' }, { slug: 'b', state: 'NY', county: 'Kings', city: 'Brooklyn' }];
const mem = () => ({ m: {}, getItem(k) { return this.m[k] ?? null; }, setItem(k, v) { this.m[k] = v; } });
test('tags land on events by slug, unknown tags are dropped, only tags in use are offered', () => {
  const ev = EV.map((e) => ({ ...e }));
  assert.equal(V.apply(ev, [{ slug: 'a', vibe_tags: ['chill', 'nope'] }, { slug: 'zz', vibe_tags: ['outdoor'] }]), 1);
  assert.deepEqual(ev[0].vibes, ['chill']); assert.deepEqual(V.present(ev), [['chill', 'Chill']]);
  assert.equal(V.ok(ev[0], 'chill'), true); assert.equal(V.ok(ev[1], 'chill'), false); assert.equal(V.ok(ev[1], ''), true);
});
test('flag not switched on: Discover makes no tag read at all (no 400 before the SQL is applied)', async () => {
  let calls = 0; const sb = { from: () => { calls++; throw new Error('must not be called'); } };
  for (const flags of [undefined, {}, { discoverVibes: false }, { discoverVibes: 'true' }]) { globalThis.KIL_FLAGS = flags; assert.equal(await V.load(sb, EV.map((e) => ({ ...e })), () => {}), 0); }
  assert.equal(calls, 0); delete globalThis.KIL_FLAGS;
});
test('switched on, a failed read changes nothing', async () => {
  globalThis.KIL_FLAGS = { discoverVibes: true };
  const q = { select: () => q, eq: () => q, or: () => q, not: () => q, limit: () => Promise.resolve({ error: { message: 'no column' } }) };
  const ev = EV.map((e) => ({ ...e })); let called = false;
  assert.equal(await V.load({ from: () => q }, ev, () => { called = true; }), 0); assert.equal(called, false); assert.deepEqual(V.present(ev), []);
  delete globalThis.KIL_FLAGS;
});
test('the chosen city is remembered; a place with no events any more falls back to the default; "All areas" is remembered too', () => {
  const s = mem(); assert.equal(V.savedArea(EV, s), null);
  V.saveArea('CA', {}, { Pomona: true, Gone: false }, s); assert.deepEqual(V.savedArea(EV, s), { state: 'CA', county: {}, city: { Pomona: true } });
  assert.equal(V.savedArea([EV[1]], s), null);
  V.saveArea(null, {}, {}, s); assert.deepEqual(V.savedArea(EV, s), { state: null, county: {}, city: {} });
});
test('index.html: boot() is outside the events closure, so it must reach the client through window.kilEvxClient (a bare _sb there killed the whole Discover render)', async () => {
  const fs = await import('node:fs'); const html = fs.readFileSync(new URL('../../index.html', import.meta.url), 'utf8');
  const boot = html.split('\n').find((l) => l.startsWith('function boot(){'));
  assert.ok(boot.includes('window.KilVibes.load(window.kilEvxClient&&window.kilEvxClient(),EVENTS')); assert.doesNotMatch(boot, /[^.\w]_sb\b/);
  assert.match(html, /var _sb=null;\n  window\.kilEvxClient=function\(\)\{ return _sb; \};/);
});
