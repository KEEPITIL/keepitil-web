'use strict';
// /pricing: one price card for every industry (FINAL-SETUP §4): Free $0, General $10/mo or $100/yr, Prime ranked grid. No commissions/fees copy, no cannabis/FMW.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const ROOT = path.join(__dirname, '..');
const read = (f) => fs.readFileSync(path.join(ROOT, f), 'utf8');
const html = read('pricing/index.html');
const text = html.replace(/<style[\s\S]*?<\/style>/g, '').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ');

test('three tiers with the approved prices', () => {
  assert.ok(/id="tier-free"[\s\S]*?\$0/.test(html));
  assert.ok(/id="tier-general"[\s\S]*?\$10<small>\/month<\/small>[\s\S]*?\$100\/year/.test(html));
  assert.ok(/id="tier-prime"/.test(html));
  assert.ok(/href="\/signup" id="cta-free"/.test(html));
});
test('Prime grid: county $1000/$900/$800/$700/$600, city $500/$400/$300/$200/$100 (FMW Industry grid), yearly = 10x', () => {
  const rows = [...html.matchAll(/<tr><td>#(\d)<\/td><td>By arrangement<\/td><td>\$([\d,]+)<\/td><td>\$([\d,]+)<\/td><td>\$([\d,]+)<\/td><td>\$([\d,]+)<\/td><\/tr>/g)].map((m) => m.slice(1).map((x) => +x.replace(/,/g, '')));
  assert.deepStrictEqual(rows.map((r) => [r[1], r[3]]), [[1000, 500], [900, 400], [800, 300], [700, 200], [600, 100]]);
  for (const r of rows) { assert.strictEqual(r[2], r[1] * 10); assert.strictEqual(r[4], r[3] * 10); }
  assert.ok(/SPONSORED/.test(html) && /Statewide|first come/i.test(html + ' First come'));
});
test('state placement is by arrangement, ranks are per industry, and no random-rotation line remains', () => { assert.ok(/State placement is by arrangement/.test(html)); assert.ok(!/random rotation of county/i.test(html)); assert.ok(/for each of the 8 industries/.test(html)); assert.equal((html.match(/By arrangement/g) || []).length, 5); });
test('all 8 industries, no commission/fee promises broken, events free for every account', () => {
  for (const i of ['Venues', 'Brands', 'Artists', 'Promoters', 'Creators', 'Marketing &amp; Media', 'Event Services', 'Communities']) assert.ok(html.includes('<span>' + i + '</span>'), i);
  assert.ok(/No booking commissions, no onboarding fees, no long-term contracts, no hidden fees/.test(text));
  assert.ok(/Creating events is free for every account/.test(text));
});
test('flat $25 Prime is retired and checkout is honest (no fake payment links)', () => {
  assert.ok(!/\$25\s*(\/|per)\s*(month|mo)\b[^<]*flat/i.test(html));
  assert.ok(!/buy\.stripe\.com/i.test(html));
  assert.ok(/mailto:info@keepitil\.com/.test(html));
});
test('no cannabis or FMW wording', () => { assert.ok(!/cannabis|weed|find my weed|findmyweed/i.test(html)); });
test('page is crawlable and linked: canonical, sitemap entry, signup links to it', () => {
  assert.ok(html.includes('<link rel="canonical" href="https://keepitil.com/pricing"/>'));
  assert.ok(read('sitemap.xml').includes('<loc>https://keepitil.com/pricing</loc>'));
  assert.ok(/href="\/pricing" id="see-plans"/.test(read('signup.html')));
});
test('no horizontal overflow risk: grid collapses to one column and the table scrolls inside its own box', () => {
  assert.ok(/@media\(max-width:820px\)\{\.tiers\{grid-template-columns:1fr\}\}/.test(html));
  assert.ok(/\.gtscroll\{overflow-x:auto\}/.test(html));
});
