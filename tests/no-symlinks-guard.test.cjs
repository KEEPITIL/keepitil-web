// No tracked path may be a symlink or be named node_modules (Duet on #749: a committed node_modules symlink leaked a
// home path, can break the Pages build and shadows npm ci). Scans the git index, so it also catches files staged but not committed.
// Run: node --test tests/no-symlinks-guard.test.cjs
const test = require('node:test');
const assert = require('node:assert/strict');
const { execFileSync } = require('node:child_process');
const path = require('node:path');
const fs = require('node:fs');

const ROOT = path.resolve(__dirname, '..');
const entries = execFileSync('git', ['ls-files', '-s', '-z'], { cwd: ROOT, maxBuffer: 64 * 1024 * 1024 }).toString('utf8').split('\0').filter(Boolean)
  .map((l) => { const tab = l.indexOf('\t'); return { mode: l.slice(0, 6), file: l.slice(tab + 1) }; });

test('the index is readable and not empty', () => { assert.ok(entries.length > 100); });
test('no tracked path is a symlink (git mode 120000)', () => {
  assert.deepEqual(entries.filter((e) => e.mode === '120000').map((e) => e.file), []);
});
test('no tracked path is named node_modules, or sits inside one', () => {
  assert.deepEqual(entries.filter((e) => e.file.split('/').includes('node_modules')).map((e) => e.file), []);
});
test('.gitignore ignores node_modules as a file or symlink too (no trailing slash)', () => {
  const lines = fs.readFileSync(path.join(ROOT, '.gitignore'), 'utf8').split(/\r?\n/).map((s) => s.trim());
  assert.ok(lines.includes('node_modules') || lines.includes('/node_modules'), 'a bare node_modules line');
});
