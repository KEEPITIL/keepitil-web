import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire as __cr } from 'node:module';
const __assemble = __cr(import.meta.url)('../tests/helpers/event-assembled.cjs').assemble;
test('/create loads vs-app.js exactly once with a cache-bust newer than the 2026-09-12 one (the slug-link fix)', () => {
  const s = __assemble(readFileSync(new URL('../create/index.html', import.meta.url), 'utf8'));
  const stamps = s.match(/vs-app\.js\?v=([0-9a-z]+)/g) || [];
  assert.equal(stamps.length, 1, 'one versioned vs-app.js script');
  const v = stamps[0].split('=')[1]; assert.ok(/^h[0-9a-f]{8}$/.test(v) || v >= '20261109a', 'a content hash or a date stamp from 2026-11-09 on, got ' + v);
  assert.ok(!/vs-app\.js\?v=20260912a/.test(s));
});
