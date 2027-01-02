import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = file => readFileSync(new URL('../../' + file, import.meta.url), 'utf8');
const home = read('index.html').replace(/<!--[\s\S]*?-->|<script\b[^>]*>[\s\S]*?<\/script>/gi, '');
const map = read('sitemap.xml');
const origin = 'https://keepitil.com';

function check(route, html, links, xml) {
  const url = origin + route;
  const locations = Array.from(xml.matchAll(/<loc>\s*([^<\s]+)\s*<\/loc>/g), m => m[1]);
  assert.equal(locations.filter(x => x === url).length, 1, 'one sitemap entry');
  for (const loc of locations) {
    assert.doesNotMatch(new URL(loc).pathname, /^\/(?:app\/(?:submit\/?)?|dashboard|create-event|settings|games\/13\/?)$/i);
  }
  const anchors = links.match(/<a\b[^>]*>[^<]+<\/a>/gi) || [];
  assert.ok(anchors.some(a => a.includes(' href="' + route + '"') && !/nofollow|hidden/i.test(a)), 'homepage link');
  const canonical = html.match(/<link\b[^>]*rel="canonical"[^>]*>/gi) || [];
  assert.equal(canonical.length, 1);
  assert.ok(canonical[0].includes('href="' + url + '"'), 'self canonical');
  assert.doesNotMatch(html, /<meta\b[^>]*(?:noindex|http-equiv="refresh")[^>]*>/i);
  assert.match(html, /<title>[^<]+<\/title>/i);
  assert.match(html, /<meta name="description" content="[^"]+"/i);
}

for (const route of ['/apps/', '/games/']) {
  const html = read(route.slice(1) + 'index.html');
  test('public hub ' + route, () => check(route, html, home, map));
  test('reject broken discovery for ' + route, () => {
    assert.throws(() => check(route, html, '', map), /homepage link/);
    assert.throws(() => check(route, html.replace(origin + route, origin + '/app/'), home, map), /self canonical/);
    assert.throws(() => check(route, '<meta name="robots" content="noindex">' + html, home, map));
    for (const path of [route, '/app/', '/dashboard', '/create-event']) {
      assert.throws(() => check(route, html, home, map + '<loc>' + origin + path + '</loc>'));
    }
  });
}
