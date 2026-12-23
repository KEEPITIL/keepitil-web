// node --test assets/js/brand-listing.test.mjs : brand listings (free article + paid control), flag LISTING_CONTROLS=false. Joe's rules 2026-12-13.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { JSDOM } from 'jsdom';
const R = (p) => readFileSync(new URL('../../' + p, import.meta.url), 'utf8');
const HTML = R('brand-listing.html'), MAIN = R('assets/js/pages/brand-listing-main.js'), ROSTER = R('assets/js/pages/connect-roster.js');
const O = createRequire(import.meta.url)('./venue-owner.js');

test('flag ships OFF; claim + owner panel only behind it; the free page needs neither', () => {
  assert.match(MAIN, /var LISTING_CONTROLS=false;/);
  assert.match(MAIN, /if\(LISTING_CONTROLS&&window\.KilVenueListing\)/); assert.match(MAIN, /if\(LISTING_CONTROLS&&window\.KilVenueOwner\)/);
  assert.match(MAIN, /kind:'brand'/g);
});
test('page: one h1, one main, noindex-safe not-found, scripts in order, no inline script besides ld+json', () => {
  const d = new JSDOM(HTML).window.document;
  assert.equal(d.querySelectorAll('main').length, 1); assert.ok(d.querySelector('h1'));
  assert.deepEqual([...d.querySelectorAll('script')].filter((s) => !s.src && s.type !== 'application/ld+json').length, 0);
  assert.ok(HTML.indexOf('venue-owner.js') < HTML.indexOf('brand-listing-main.js'));
  assert.doesNotMatch(MAIN + HTML.slice(HTML.indexOf('<main')), /cannabis|dispensar|marijuana/i);
});
const run = async (brand, { listFlag = false } = {}) => {
  const dom = new JSDOM(HTML, { url: 'https://keepitil.com/brand-listing?b=acme', runScripts: 'outside-only' });
  const w = dom.window; const calls = [];
  w.supabase = { createClient: () => ({ rpc: async (n, a) => { calls.push([n, a]); return { data: n === 'get_brand' ? (brand ? [brand] : []) : { ok: true } }; }, auth: { getSession: async () => ({ data: { session: null } }) } }) };
  w.KIL_NOT_FOUND = (o) => { w.__nf = o; };
  w.KilVenueListing = { openClaim: (b, c) => { w.__claim = [b.slug, c.kind]; } };
  w.eval(MAIN.replace('var LISTING_CONTROLS=false;', 'var LISTING_CONTROLS=' + listFlag + ';'));
  await new Promise((r) => setTimeout(r, 30)); return { w, d: w.document, calls };
};
test('renders a free listing with text only (hostile strings stay text), safe links only', async () => {
  const { d } = await run({ slug: 'acme', name: '<img src=x onerror=1>Acme', tagline: 't', city: 'Anaheim', about: 'a<b>b', categories: ['apparel'], cover_url: 'javascript:alert(1)', socials: { website: 'https://acme.example', instagram: 'acme' }, gallery: [{ url: 'https://ok.example/a.jpg' }, { url: 'javascript:1' }], contact_mode: 'hide' });
  assert.equal(d.getElementById('vName').textContent, '<img src=x onerror=1>Acme'); assert.equal(d.querySelectorAll('#vName img, #vAbout b').length, 0);
  assert.equal(d.querySelectorAll('#vCover img').length, 0, 'javascript: cover refused'); assert.equal(d.querySelectorAll('#vGallery img').length, 1);
  assert.deepEqual([...d.querySelectorAll('#vSocial a')].map((a) => a.href), ['https://acme.example/', 'https://instagram.com/acme']);
  assert.equal(d.getElementById('bContact'), null, 'hide mode: no contact section'); assert.equal(d.getElementById('vClaim').textContent, '', 'flag off: no claim link');
});
test('contact: email mode shows the form and submits to submit_brand_request; phone mode shows a call link only', async () => {
  const { d, calls } = await run({ slug: 'acme', name: 'Acme', contact_mode: 'email', socials: {} });
  d.getElementById('b_name').value = 'Ann'; d.getElementById('b_email').value = 'a@x.com'; d.getElementById('b_msg').value = 'hi'; d.querySelector('#bContactBox button').click(); await new Promise((r) => setTimeout(r, 20));
  assert.deepEqual(JSON.parse(JSON.stringify(calls.at(-1))), ['submit_brand_request', { p_slug: 'acme', p_name: 'Ann', p_email: 'a@x.com', p_phone: null, p_message: 'hi' }]);
  const p = await run({ slug: 'acme', name: 'Acme', contact_mode: 'phone', phone: '(714) 555-0100', socials: {} });
  assert.equal(p.d.querySelector('#bContactBox input'), null); assert.match(p.d.querySelector('#bContactBox a').href, /^tel:\+?7145550100$/);
});
test('missing or unknown brand: not-found state, no page body', async () => {
  const { w, d } = await run(null); assert.equal(w.__nf.what, 'brand'); assert.notEqual(d.getElementById('vBody').style.display, 'block');
});
test('flag on: claim link appears and opens the brand claim', async () => {
  const { w, d } = await run({ slug: 'acme', name: 'Acme', contact_mode: 'hide', socials: {} }, { listFlag: true });
  const a = d.querySelector('#vClaim a'); assert.ok(a); a.click(); assert.deepEqual(JSON.parse(JSON.stringify(w.__claim)), ['acme', 'brand']);
});
test('Connect Brands tab reads published brands from profile_meta (no list_brands RPC: the function is absent on prod)', () => {
  assert.doesNotMatch(ROSTER, /rpc\/list_brands/); assert.match(ROSTER, /account_type\.in\.\(brand,organizer,venue,services,editorial_brand,editorial_organizer,editorial_venue\)/); assert.match(ROSTER, /BRND\.map\(x=>Object\.assign\(\{\},x,\{kinds:\['brand'\]\}\)\)/);
});
test('owner panel: brand fields + brand RPCs, brand photo folder, categories parsed', async () => {
  assert.deepEqual(O.patchFrom({ categories: 'apparel, merch , ', city: ' LA ' }), { city: 'LA', categories: ['apparel', 'merch'] });
  assert.equal(O.publicUrl('https://x', 'acme', 'a.jpg', 'brand'), 'https://x/storage/v1/object/public/listing-photos/brand/acme/a.jpg');
  const d = new JSDOM('<div id="vBody"></div>').window.document, calls = [];
  const SB = { rpc: async (n, a) => { calls.push(n); return { data: n === 'listing_can_edit' ? true : n === 'my_brand_requests' ? [{ contact_name: 'Ann', message: 'hello there' }] : n === 'my_brand_private' ? [{ request_email: 'b@acme.example' }] : null }; }, auth: { getSession: async () => ({ data: { session: { access_token: 't' } } }) } };
  assert.equal(await O.mount({ slug: 'acme', tagline: 'T', categories: ['a'] }, { doc: d, SB, supaUrl: 'https://x', kind: 'brand' }), true); await new Promise((r) => setTimeout(r, 20));
  assert.ok(d.getElementById('op_categories')); assert.equal(d.getElementById('op_capacity_min'), null); assert.match(d.getElementById('ownerPanel').textContent, /hello there/);
  [...d.querySelectorAll('button')].find((b) => b.textContent === 'Save details').click(); await new Promise((r) => setTimeout(r, 10));
  assert.ok(calls.includes('set_my_brand') && !calls.includes('set_my_venue') && calls.includes('my_brand_private') && calls.includes('my_brand_requests'));
});
