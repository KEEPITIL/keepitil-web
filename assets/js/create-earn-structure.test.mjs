// node --test assets/js/create-earn-structure.test.mjs   (jsdom only)
//
// Joe 2026-11-22 ~12:30 PT: "KEEPITIL 1.0: event creation and management. Updated features and
// create and earn page fully restructured to make sense of what the brand is."
//
// CREATE = where you make something (an event listing, a competition entry, a post).
// EARN   = how you earn (partner programmes; the early-access section was removed 2026-11-25 and creator rewards 2026-12-05, owner order).
//          Since Joe's structure ruling 2026-12-07 EARN is the #earn section INSIDE /create/; /earn/ forwards there.
// Every door on either page must point at a file this repo actually serves.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { JSDOM, VirtualConsole } from 'jsdom';
import { createRequire as __cr } from 'node:module';
const __assemble = __cr(import.meta.url)('../../tests/helpers/event-assembled.cjs').assemble;

const ROOT = new URL('../../', import.meta.url);
const read = (p) => readFileSync(new URL(p, ROOT), 'utf8');
const CREATE = __assemble(read('create/index.html'));
const markup = (h) => h.replace(/<!--[\s\S]*?-->/g, '').replace(/<script\b[^>]*>[\s\S]*?<\/script>/g, '')
  .replace(/<style\b[^>]*>[\s\S]*?<\/style>/g, '');

/* Map a site path to the file GitHub Pages serves for it (clean URLs: /x -> x.html, /x/ -> x/index.html). */
export function servedFile(href) {
  const path = href.split(/[?#]/)[0];
  if (!path.startsWith('/')) return null;
  const rel = path.slice(1);
  const cands = rel === '' ? ['index.html']
    : rel.endsWith('/') ? [rel + 'index.html']
    : /\.\w+$/.test(rel) ? [rel] : [rel + '.html', rel + '/index.html'];
  return cands.find((c) => existsSync(new URL(c, ROOT))) || null;
}

export function sectionOf(html, id) {
  const m = new RegExp('<section id="' + id + '"[\\s\\S]*?</section>').exec(markup(html));
  return m ? m[0] : '';
}

export function hubProblems(html, wizard = read('create-event.html')) {
  const p = [];
  const hub = sectionOf(html, 'createHub');
  if (!hub) return ['no #createHub section'];
  if (markup(html).indexOf('id="createHub"') > markup(html).indexOf('id="vs-app"')) p.push('hub is not above the competitions');
  const hrefs = [...hub.matchAll(/<a [^>]*href="([^"]+)"/g)].map((m) => m[1]);
  for (const need of ['/submit-event', '/dashboard', '#vs-app', '/profile?create=feed']) {
    if (!hrefs.includes(need)) p.push('missing door ' + need);
  }
  for (const h of hrefs) if (!h.startsWith('#') && !servedFile(h)) p.push('dead link ' + h);
  /* /create-event was team-only until 2026-11-27 (rpc is_admin bounced members to /submit-event), so a public door to it was a loop.
     d5702cd4f opened it to any signed-in account, and Joe's finish plan (2026-12-05) puts the event wizard on Create. The rule now:
     the hub MUST have the wizard door, and the wizard must not bounce members (no is_admin gate). */
  if (!hrefs.includes('/create-event')) p.push('missing door /create-event');
  if (hrefs.includes('/create-event') && /is_admin/.test(wizard)) p.push('public door to team-only /create-event');
  return p;
}

export function earnProblems(html) {
  const p = [];
  const m = markup(html);
  const earn = sectionOf(html, 'earn');
  if (!earn) return ['no #earn section on /create/'];
  if (m.indexOf('<section id="earn"') < m.indexOf('<section id="createHub"')) p.push('#earn is above the Create hub');
  if (m.indexOf('<section id="earn"') > m.indexOf('id="vs-app"')) p.push('#earn is below the competitions');
  if (/<section id="create"/.test(m) || /id="earnGrid"/.test(m)) p.push('the removed creator rewards section is back');
  if (/<section id="early"/.test(m)) p.push('the removed early-access section is back');
  for (const [, h] of earn.matchAll(/<a [^>]*href="([^"]+)"/g)) {
    if (!h.startsWith('#') && !/^https?:/.test(h) && !servedFile(h)) p.push('dead link ' + h);
  }
  if (/href="\/early-access/.test(m)) p.push('a link to the removed /early-access.html is back');
  return p;
}

test('CREATE: one hub above the competitions with working doors (create, add, manage, compete, post)', () => {
  assert.deepEqual(hubProblems(CREATE), []);
});

test('EARN on CREATE: one #earn section between the hub and the competitions; no early-access or rewards section; no dead links', () => {
  assert.deepEqual(earnProblems(CREATE), []);
  // NEGATIVE CONTROLS: the checker catches the removed sections and their links coming back
  assert.ok(earnProblems(CREATE.replace('<section id="earn"', '<section id="early"><a href="/early-access.html">x</a></section>\n<section id="earn"')).some((x) => /early-access section is back/.test(x)));
  assert.ok(earnProblems(CREATE.replace('</main>', '<a href="/early-access.html">x</a></main>')).some((x) => /link to the removed/.test(x)));
});

test('EARN: the early-access section is gone from the page source (removed 2026-11-25, owner order)', () => {
  assert.doesNotMatch(markup(CREATE), /<section id="early"|id="earlyGrid"|id="earnEarlyAccess"/);
});

function hubDom(search) {
  const vc = new VirtualConsole();
  const body = /<main class="wrap">[\s\S]*?<\/main>/.exec(CREATE)[0];
  const dom = new JSDOM('<!doctype html><body>' + body + '</body>', {
    url: 'https://keepitil.com/create/' + search, runScripts: 'dangerously', virtualConsole: vc,
  });
  return dom;
}

test('CREATE hub hides on a competition view and comes back on the list (pushState aware)', () => {
  const dom = hubDom('');
  const hub = dom.window.document.getElementById('createHub');
  const earn = dom.window.document.getElementById('earn');
  assert.equal(hub.hidden, false, 'visible on /create/');
  assert.equal(earn.hidden, false, 'Earn visible on /create/');
  dom.window.history.pushState({}, '', '/create/?c=82');
  assert.equal(hub.hidden, true, 'hidden after vs-app pushes ?c=');
  assert.equal(earn.hidden, true, 'Earn hides with the hub on a competition view');
  dom.window.history.replaceState({}, '', '/create/');
  assert.equal(hub.hidden, false, 'visible again on the list');
  assert.equal(hubDom('?view=enter&c=5').window.document.getElementById('createHub').hidden, true, 'hidden on a direct entry link');
});

/* ── NEGATIVE CONTROLS: the checks above must fail on the old pages ── */
test('negative controls: old Create (no hub), a rewards section back and a missing #earn fail', () => {
  const oldCreate = CREATE.replace(/<section id="createHub"[\s\S]*?<\/section>/, '');
  assert.deepEqual(hubProblems(oldCreate), ['no #createHub section']);
  const gated = read('create-event.html').replace('<script', "<script>sb.rpc('is_admin')</script><script");
  assert.ok(hubProblems(CREATE, gated).includes('public door to team-only /create-event'));
  const noWizard = CREATE.replace(/href="\/create-event"/g, 'href="/submit-event"');
  assert.ok(hubProblems(noWizard).includes('missing door /create-event'));
  const dead = CREATE.replace('href="/artists"', 'href="/no-such-page"');
  assert.ok(hubProblems(dead).includes('dead link /no-such-page'));
  const oldEarn = CREATE.replace('<section id="earn"', '<section id="create"><div class="sh"><h2>CREATOR REWARDS</h2></div></section>\n<section id="earn"')
    .replace('href="/shop/"', 'href="/no-such-shop/"');
  const e = earnProblems(oldEarn);
  assert.ok(e.includes('the removed creator rewards section is back') && e.includes('dead link /no-such-shop/'), e.join('; '));
  assert.deepEqual(earnProblems(CREATE.replace(/<section id="earn"[\s\S]*?<\/section>/, '')), ['no #earn section on /create/']);
  assert.equal(servedFile('/submit-event'), 'submit-event.html');
  assert.equal(servedFile('/venues/'), 'venues/index.html');
  assert.equal(servedFile('/nope'), null);
});
