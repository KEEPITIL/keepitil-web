import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
// Joe 12-05 (built 12-12): competitions are retired from the visible site, so /create (the Radio page) and /radio no longer load vs-app.js.
test('/create and /radio do not load the competitions app', () => {
  for (const f of ['../create/index.html', '../radio/index.html']) {
    const s = readFileSync(new URL(f, import.meta.url), 'utf8');
    assert.ok(!/<script[^>]*vs-app\.js/.test(s), f + ' loads vs-app.js');
    assert.ok(!/id="vs-app"/.test(s), f + ' still has #vs-app');
  }
});
