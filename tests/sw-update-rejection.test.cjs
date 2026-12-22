// Live sweep D17: registration.update() returns a promise that REJECTS (InvalidStateError) when the
// worker is mid-install. `try { r.update(); } catch(e){}` cannot see a rejection, so every such page
// load logged "Uncaught (in promise) InvalidStateError". Both copies of the loop must swallow it.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const ROOT = path.resolve(__dirname, '..');
const FILES = ['keepitil-shell.js', 'assets/js/keepitil-ai.js'];

function updateLoop(src) {
  const line = src.split('\n').find((l) => /rs\.forEach\(function\(r\)\{[^\n]*\.update\(\)/.test(l));
  assert.ok(line, 'the registrations update loop is present');
  return line.trim();
}

// A spy promise: records whether the loop attaches a rejection handler. (A real rejection would be
// reported by node:test itself as a failure, so the negative control could not observe it.)
function handledBy(stmt) {
  const spies = [];
  const mk = () => { const s = { handled: false, catch(fn) { if (typeof fn === 'function') s.handled = true; return s; },
    then(ok, bad) { if (typeof bad === 'function') s.handled = true; return s; } }; spies.push(s); return s; };
  const rs = [{ update: mk }, { update: () => undefined }, { update: mk }];
  vm.runInNewContext(stmt, { rs });
  return spies.map((s) => s.handled);
}

for (const f of FILES) {
  test(`${f}: a rejecting registration.update() is caught`, () => {
    const stmt = updateLoop(fs.readFileSync(path.join(ROOT, f), 'utf8'));
    assert.deepEqual(handledBy(stmt), [true, true]);
  });
}

test('negative control: the old loop attaches no rejection handler', () => {
  assert.deepEqual(handledBy('rs.forEach(function(r){ try{ r.update(); }catch(e){} });'), [false, false]);
});
