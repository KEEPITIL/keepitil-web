// node --test assets/js/venue-owner.test.mjs : owner panel for paid venue listings (flag LISTING_CONTROLS stays false). Joe's rules 2026-12-13.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { JSDOM } from 'jsdom';
const O = createRequire(import.meta.url)('./venue-owner.js');
const read = (p) => readFileSync(new URL('../../' + p, import.meta.url), 'utf8');
const MAIN = read('assets/js/pages/venue-main.js'), MOD = read('assets/js/venue-owner.js'), HTML = read('venue.html');

test('wiring: flag off -> legacy RPCs; flag on -> gated _v2 RPCs; owner panel only after the listing module', () => {
  assert.match(MAIN, /var LISTING_CONTROLS=false;/);
  assert.match(MAIN, /LISTING_CONTROLS\?'ask_venue_v2':'ask_venue'/); assert.match(MAIN, /LISTING_CONTROLS\?'submit_venue_review_v2':'submit_venue_review'/);
  assert.match(MAIN, /if\(LISTING_CONTROLS&&window\.KilVenueListing\) KilVenueListing\.apply\([\s\S]*KilVenueOwner\.mount\(/);
  assert.ok(HTML.indexOf('venue-owner.js') > 0 && HTML.indexOf('venue-owner.js') < HTML.indexOf('venue-main.js'));
});
test('photos: 1500px longest side, size and type limits', () => {
  assert.equal(O.photoOk(1500, 900, 1e6, 'image/jpeg'), ''); assert.equal(O.photoOk(900, 1500, 1e6, 'image/png'), '', 'portrait counts by the longest side');
  assert.match(O.photoOk(1499, 1000, 1e6, 'image/jpeg'), /1500 px/); assert.match(O.photoOk(0, 0, 1, 'image/jpeg'), /could not read/);
  assert.match(O.photoOk(3000, 2000, 13e6, 'image/jpeg'), /12 MB/); assert.match(O.photoOk(3000, 2000, 1e6, 'image/gif'), /JPG, PNG or WebP/);
  assert.equal(O.publicUrl('https://x.supabase.co', 'hall', 'a.jpg'), 'https://x.supabase.co/storage/v1/object/public/listing-photos/venue/hall/a.jpg');
  assert.match(O.safeName('My Photo.JPEG'), /^[a-z0-9]+\.jpg$/); assert.match(O.safeName('../../x'), /^[a-z0-9]+\.jpg$/, 'the name is never taken from the file');
});
test('upload errors: storage answers an RLS denial as HTTP 400 with statusCode "403" (real stack, 12-13): that is "not allowed", not a generic failure', () => {
  const rls = '{"statusCode":"403","error":"Unauthorized","message":"new row violates row-level security policy","code":"AccessDenied"}';
  assert.match(O.uploadFailure(400, rls), /not allowed/);
  assert.match(O.uploadFailure(403, ''), /not allowed/); assert.match(O.uploadFailure(401, '{}'), /not allowed/);
  assert.match(O.uploadFailure(400, '{"message":"new row violates row-level security policy"}'), /not allowed/, 'message alone is enough');
  assert.match(O.uploadFailure(413, ''), /too large/);
  assert.match(O.uploadFailure(400, '{"statusCode":"415","message":"mime type text/plain is not supported"}'), /JPG, PNG or WebP/);
  assert.match(O.uploadFailure(400, 'not json'), /failed/); assert.match(O.uploadFailure(500, ''), /failed/);
  assert.doesNotMatch(O.uploadFailure(400, '{"statusCode":"400","message":"Invalid"}'), /not allowed/, 'a plain 400 is not a permission error');
  assert.match(MOD, /r\.text\(\)\.then\(function \(t\) \{ throw new Error\(uploadFailure\(r\.status, t\)\)/, 'the handler reads the body before choosing the message');
});
test('patch: only whitelisted keys, trimmed, whole numbers, no slug/status/owner/gallery', () => {
  const p = O.patchFrom({ tagline: ' Hi ', capacity_min: '10', capacity_max: 'abc', rate_mode: 'rates', status: 'draft', slug: 'x', owner_handle: 'me', gallery: [] });
  assert.deepEqual(p, { tagline: 'Hi', capacity_min: 10, rate_mode: 'rates' });
  assert.equal(O.patchFrom({ rate_mode: 'free' }).rate_mode, undefined);
});
test('routing: email wins, phone next, neither hides the form (and the text says so)', () => {
  assert.match(O.whatHappens(O.routingFrom({ request_email: 'A@B.com' })), /emailed to a@b\.com/);
  assert.match(O.whatHappens(O.routingFrom({ request_phone: '7145550100' })), /call/); assert.match(O.whatHappens(O.routingFrom({})), /hidden/);
  assert.notEqual(O.routingOk(O.routingFrom({ request_email: 'nope' })), ''); assert.equal(O.routingOk(O.routingFrom({ request_email: '' })), '');
});
const page = () => new JSDOM('<div id="vBody"></div>', { url: 'https://keepitil.com/venue?v=hall' }).window.document;
const sbWith = (can, session = true) => ({ rpc: async (n) => ({ data: n === 'listing_can_edit' ? can : n === 'my_listing_requests' ? [{ contact_name: 'Ann', contact_email: 'a@x.com', event_type: 'Party' }] : n === 'my_venue_private' ? [{ request_email: 'b@hall.com', request_phone: '' }] : null }),
  auth: { getSession: async () => ({ data: { session: session ? { access_token: 't' } : null } }) } });
test('panel: not shown signed out, not for non-owners or lapsed owners; shown (with inbox + routing) for a paid owner', async () => {
  for (const [can, sess] of [[false, true], [true, false], [null, true]]) { const d = page(); assert.equal(await O.mount({ slug: 'hall' }, { doc: d, SB: sbWith(can, sess) }), false); assert.equal(d.getElementById('ownerPanel'), null); }
  const d = page(); assert.equal(await O.mount({ slug: 'hall', tagline: 'T', rate_mode: 'quote' }, { doc: d, SB: sbWith(true), supaUrl: 'https://x' }), true);
  await new Promise((r) => setTimeout(r, 20));
  const t = d.getElementById('ownerPanel').textContent; assert.match(t, /Manage this listing/); assert.match(t, /Ann/); assert.equal(d.getElementById('op_request_email').value, 'b@hall.com');
});
test('panel saves through the RPCs with whitelisted data only', async () => {
  const d = page(), calls = []; const SB = sbWith(true); const orig = SB.rpc; SB.rpc = async (n, a) => { calls.push([n, a]); return orig(n, a); };
  await O.mount({ slug: 'hall', tagline: 'T' }, { doc: d, SB, supaUrl: 'https://x' }); await new Promise((r) => setTimeout(r, 20));
  d.getElementById('op_tagline').value = ' New '; [...d.querySelectorAll('button')].find((b) => b.textContent === 'Save details').click(); await new Promise((r) => setTimeout(r, 10));
  const c = calls.find((x) => x[0] === 'set_my_venue'); assert.deepEqual(Object.keys(c[1]).sort(), ['p_patch', 'p_slug']); assert.equal(c[1].p_patch.tagline, 'New');
  d.getElementById('op_request_email').value = 'bad'; [...d.querySelectorAll('button')].find((b) => b.textContent === 'Save routing').click(); await new Promise((r) => setTimeout(r, 10));
  assert.equal(calls.filter((x) => x[0] === 'set_my_venue_private').length, 0, 'a bad email never reaches the server'); assert.match(d.querySelector('#ownerPanel .msg').textContent, /does not look right/);
});
test('module hygiene: no innerHTML, no cannabis wording, no fee, uploads only to our bucket path', () => {
  assert.doesNotMatch(MOD, /\.innerHTML\s*=|cannabis|dispensar|weed/i); assert.doesNotMatch(MOD, /\$\d/);
  assert.match(MOD, /\/storage\/v1\/object\/listing-photos\/' \+ R\.folder/); assert.match(MOD, /folder: 'venue'/);
});
