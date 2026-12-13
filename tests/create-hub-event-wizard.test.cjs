'use strict';
// Joe's KEEPITIL Website Finish Plan (2026-12-05): "the Create page gains a flow where a signed-in user creates and manages their own events".
// Live on 12-05 the Create hub's main door ("Add your event") went to /submit-event, a listing-only form with no tickets, and nothing on the hub
// reached the ticketing wizard at /create-event. The hub now leads with "Create an event" (the wizard), keeps the listing form as "Add a listing",
// and keeps "Manage your events" (the dashboard).
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');

const ROOT = path.join(__dirname, '..');
const HUB = fs.readFileSync(path.join(ROOT, 'create', 'index.html'), 'utf8');
const WIZ = fs.readFileSync(path.join(ROOT, 'create-event.html'), 'utf8');

function doors(html) {
  const ul = html.match(/<section id="createHub"[\s\S]*?<ul class="ch-row">([\s\S]*?)<\/ul>/);
  if (!ul) return [];
  return [...ul[1].matchAll(/<li([^>]*)><a class="ch-card( pri)?" href="([^"]+)" data-kt="([^"]+)"><b>([^<]+)<\/b>/g)]
    .map((m) => ({ li: m[1], pri: !!m[2], href: m[3], kt: m[4], label: m[5] }));
}

test('the first, primary door is "Create an event" and goes to the ticketing wizard', () => {
  const d = doors(HUB);
  assert.equal(d[0].label, 'Create an event');
  assert.equal(d[0].href, '/create-event');
  assert.ok(d[0].pri, 'it is the primary (highlighted) card');
  assert.equal(d.filter((x) => x.pri).length, 1, 'exactly one primary card');
});

test('the listing form and the dashboard stay reachable from the hub; three doors (Radio page, competitions/feed/artists/venues doors removed 12-12), each with its own tracking name', () => {
  const d = doors(HUB);
  assert.equal(d.length, 3);
  assert.ok(d.some((x) => x.href === '/submit-event' && x.label === 'Add a listing'));
  assert.ok(d.some((x) => x.href === '/dashboard' && x.label === 'Manage your events'));
  assert.equal(new Set(d.map((x) => x.kt)).size, 3);
});

test('layout: the wizard door spans the desktop row so the other two keep the grid; phones stack the doors (Founder 12-13: the swipe row cut cards in half)', () => {
  const d = doors(HUB);
  assert.match(d[0].li, /class="ch-wide"/);
  assert.match(HUB, /#createHub \.ch-row>li\.ch-wide\{grid-column:1\/-1\}/);
  assert.match(HUB, /#createHub \.ch-row\{display:grid;grid-template-columns:repeat\(3,minmax\(0,1fr\)\)/);
  assert.match(HUB, /@media\(max-width:860px\)\{[\s\S]*?#createHub \.ch-row\{display:flex;flex-direction:column/);
  assert.doesNotMatch(HUB, /#createHub \.ch-row\{display:flex;overflow-x:auto/);
});

test('the wizard asks a signed-out visitor to log in only at the final step, and brings their work back (Founder 12-13)', () => {
  // a new event is built signed out: the gate is kept only for editing an existing event
  assert.match(WIZ, /if\(EDIT_SLUG\)\{ \$\('gate'\)\.style\.display='block'; return; \}\s*GUEST=true;/);
  // publish / save draft while signed out saves the form and goes to log in, coming back with ?resume=1
  assert.match(WIZ, /if\(GUEST\)\{[\s\S]{0,400}saveGuestDraft\(\);[\s\S]{0,400}location\.href='\/apply\?next='\+encodeURIComponent\('\/create-event\?resume=1'\)/);
  // ...and only after every field check has passed (the guest branch sits after the last validation)
  assert.ok(WIZ.indexOf('if(GUEST){') > WIZ.indexOf("This event is already published. Use Save changes."));
  // the restored draft is cleared once the event is really published
  assert.match(WIZ, /clearGuestDraft\(\);\n\s*\$\('form'\)\.style\.display='none'; \$\('done'\)\.style\.display='block';/);
  // the gate itself still exists for edit links, with its login link
  assert.match(WIZ, /href="\/apply\?next=%2Fcreate-event"/);
});

test('NEGATIVE CONTROL: the old wizard (gate for every signed-out visitor) fails the final-step check', () => {
  const old = WIZ.replace(/if\(EDIT_SLUG\)\{ \$\('gate'\)\.style\.display='block'; return; \}\s*GUEST=true;/, "$('gate').style.display='block'; return;");
  assert.doesNotMatch(old, /if\(EDIT_SLUG\)\{ \$\('gate'\)\.style\.display='block'; return; \}\s*GUEST=true;/);
});

test('NEGATIVE CONTROL: the pre-fix hub (primary door to /submit-event, no wizard door) fails', () => {
  const pre = HUB.replace(/      <li class="ch-wide">[^\n]*\n/, '')
    .replace('<li><a class="ch-card" href="/submit-event"', '<li><a class="ch-card pri" href="/submit-event"');
  assert.notEqual(pre, HUB);
  const d = doors(pre);
  assert.notEqual(d[0].href, '/create-event');
  assert.ok(!d.some((x) => x.href === '/create-event'));
});
