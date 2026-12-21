// node --test assets/js/connect-search-accents.test.mjs
// Connect search folds case and accents on the query AND the haystack (name + city + genre), so "OSCARIN" finds OSCARÍN (it did not: only toLowerCase ran).
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

const JS = readFileSync(new URL('./pages/connect-roster.js', import.meta.url), 'utf8');
const m = JS.match(/function fold\(s\)\{[^\n]*\}/);
const fold = m ? vm.runInNewContext('(' + m[0].replace(/^function fold/, 'function') + ')') : null;
const hit = (q, name, city = '', genre = '') => fold(name + ' ' + city + ' ' + genre).includes(fold(q.trim()));

test('fold exists and render() uses it on both the query and the haystack', () => {
  assert.ok(fold, 'a fold() helper is defined');
  assert.match(JS, /const ql=fold\(q\.trim\(\)\);/);
  assert.match(JS, /const h=fold\(\(x\.name\|\|''\)\+' '\+\(x\.city\|\|''\)\+' '\+desc\(x\)\);/);
  assert.doesNotMatch(JS, /const ql=q\.trim\(\)\.toLowerCase\(\);/, 'the old lowercase-only query is gone');
});
test('OSCARIN, OSCARÍN, oscarín and Oscar all find OSCARÍN; accents fold in the city and genre too', () => {
  for (const q of ['OSCARIN', 'OSCARÍN', 'oscarín', 'Oscar', '  oscarin  ']) assert.equal(hit(q, 'OSCARÍN'), true, q);
  assert.equal(hit('cordoba', 'Someone', 'Córdoba'), true);
  assert.equal(hit('reggaeton', 'X', 'Y', 'Reggaetón'), true);
});
test('negative controls: an unrelated query and a different name do not match; the old lowercase-only match did NOT find OSCARIN', () => {
  assert.equal(hit('zzz', 'OSCARÍN'), false);
  assert.equal(hit('oscarin', 'Oscar Peterson'), false);
  assert.equal('OSCARÍN'.toLowerCase().includes('oscarin'), false, 'the bug: lowercase alone cannot match');
});
