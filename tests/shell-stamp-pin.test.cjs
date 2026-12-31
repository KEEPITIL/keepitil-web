// keepitil-shell.js is served with cache-control max-age=14400 under a hand-written ?v= stamp. Change the file without changing the stamp and returning visitors keep the OLD shell for up to 4 h (the Install button did, 2026-11-29).
// So the file's content hash is pinned here next to its stamp. To change keepitil-shell.js: pick a NEW stamp, replace it on every page (git grep -l "keepitil-shell.js?v=" | xargs sed -i ...), bump the sw.js cache names, and APPEND the new [stamp, hash] below.
// Run: node --test tests/shell-stamp-pin.test.cjs
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { execSync } = require('node:child_process');
const ROOT = process.env.LD_ROOT || path.resolve(__dirname, '..');
const PINS = [   // append-only: [stamp, sha1 of keepitil-shell.js with LF line endings]
  ['20261129a', '7fee8c2fbd5d456359fab385ca2cff22297f003b'],
  ['20261203a', '282405c83c663adbc06b691241ac7362629668c2'],   // SW update() rejection caught (live sweep D17)
  ['20261205a', '826b916bd01854cb29286c565e16628d04d870b6'],   // footer Login -> Profile when signed in (G13)
  ['20261205b', '0fcf335dd5ce173cde1a4f389bc25b71f45fef4f'],   // flat chat button (no gradient/shadow/pulse) + desktop legal links 24px (checklist 10, 12)
  ['20261205c', '6e8bca9e6aa89c8cb05be56f085a78da14fa1ab5'],   // footer Install button tap target 24/34/44px (checklist 12, W12b)
  ['20261207a', '444d6566287f2b6ae3d07046e54ee9bd2f3c58ed'],   // live walk KIL-W15 (not-found pages: every robots meta noindex) + KIL-W21 (back-to-top steps off the footer)
  ['20261211a', '7535153297c947801c052533206697ef369e4d41'],   // nav: Profile is the 5th button, Earn in the footer, no Login in the top nav (Joe 12-11)
  ['20261213a', '41257590fb16a5fe68fb4453c14303f180430537'],   // Culture "Discuss in Community" CTA removed (Community is gone)
  ['20261214a', '3b8b73844cb8fe2381220eaa590a98386ded3c94'],   // heroes fit above the bottom nav in the app + AI chat route hidden (Founder 12-13, #616)
  ['20261218a', '4a5e3a6fe071bb94a975a9dec53805055b47b18a'],   // Support link in the footer legal row and profile menu (KODE 12-18)
  ['20261219a', '45dba473bff786df3193add071dd2a44ad16d03d'],   // radio script stamp bumped so the srcless-art fix reaches cached visitors (KODE 12-19)
  ['20261219b', 'e373e058afb5f4f7e9bfb0854aec6b69a7594968'],   // cookie consent gate: GA4/Clarity only after Accept, banner + footer Cookie settings (KODE 12-19, #169 redone)
  ['20261220a', '7e1556a9b03de843af0c71a0437173e45605d11b'],   // consent banner wording true: non-essential cookies and tracking wait for your choice (CF Web Analytics disclosed in privacy.html) (KODE 12-20)
  ['20261221a', 'bfeba1e59bb24865cdb46dec34a631a00610e86d'],   // bottom nav: icons 29px, labels 12px, empty band under the labels cut (bottom pad = max(inset-18,6), like FMW #1090) (Joe 12-20 via KODE)
  ['20261221b', '08f849eaad429f2f4e9f2b34c8ca52847a548e36'],   // nav logo box reserved (width/height + aspect-ratio 3/2): a late-loading logo PNG no longer pushes DISCOVER 66px right (Muse via KODE 12-21)
  ['20261230a', 'c43211c5fe6d171c8f896c3db6aa559a3f403b0d'],   // phone footer social icons + Install 44px (the 24px floor sat after the 44px phone rule); radio sheet reaches phone web (Joe via KODE 12-30, audit D5/D9)
  ['20261230b', '9b153a74ac626d1999408e21cce5fb9e8f2ab363'],   // the shell loads /assets/js/kil-app.js inside the KEEPITIL iOS app only (html.kil-app / KeepitilApp UA; keepitil-app #103, KODE 12-30)
  ['20261230c', '592ab50790250dcb1beb340667343ff4a835bb3f'],   // kil-app.js load fallback (one retry, then unhide; 8 s start timer) + kil-app.js stamp matches the shell (Duet #753 nits, KODE 12-30)
  ['20261230d', '752270b51919ef8bddead340cdd592fb540e9cce'],   // kil-app.js load fails CLOSED: page stays hidden, Couldn't-load screen + Try again (reload); late load recovers (Duet #756, KODE 12-30)
];
const hash = () => crypto.createHash('sha1').update(fs.readFileSync(path.join(ROOT, 'keepitil-shell.js'), 'utf8').replace(/\r\n/g, '\n')).digest('hex');

test('the last pin is the current keepitil-shell.js (changed the file? add a pin with a NEW stamp)', () => {
  assert.equal(hash(), PINS[PINS.length - 1][1], 'keepitil-shell.js changed: choose a new stamp, update every page, bump sw.js, append [stamp, hash] to PINS');
});
test('stamps in PINS are unique, so a changed file can never keep its old stamp', () => {
  const stamps = PINS.map((p) => p[0]);
  assert.equal(new Set(stamps).size, stamps.length);
});
test('every page that loads the shell uses the pinned stamp, and no other stamp survives', () => {
  const want = PINS[PINS.length - 1][0];
  const out = execSync('git grep -ho "keepitil-shell.js?v=[A-Za-z0-9]*" -- "*.html"', { cwd: ROOT, encoding: 'utf8' }).split('\n').filter(Boolean);
  assert.ok(out.length > 20, 'found the references (' + out.length + ')');
  assert.deepEqual([...new Set(out)], ['keepitil-shell.js?v=' + want]);
});
test('negative control: a changed file would not match the pin', () => {
  const h = hash();
  assert.notEqual(crypto.createHash('sha1').update('x' + fs.readFileSync(path.join(ROOT, 'keepitil-shell.js'), 'utf8')).digest('hex'), h);
});
test('the event generator emits the pinned stamp (it reads event.html, nothing hard-coded), so the next prerender push cannot write an old stamp back', async () => {
  const { renderEventPage } = await import(path.join(ROOT, 'scripts/build-event-pages.mjs'));
  const tpl = fs.readFileSync(path.join(ROOT, 'event.html'), 'utf8');
  const out = renderEventPage(tpl, { slug: 'sample-show-20270101', title: 'Sample Show', venue: 'The Venue', city: 'Long Beach', starts_at: '2027-01-02T04:00:00+00:00', tz: 'America/Los_Angeles' });
  const want = 'keepitil-shell.js?v=' + PINS[PINS.length - 1][0];
  assert.ok(out.includes(want), 'generated event page carries ' + want);
  const gen = fs.readFileSync(path.join(ROOT, 'scripts/build-event-pages.mjs'), 'utf8');
  assert.doesNotMatch(gen, /keepitil-shell\.js\?v=/, 'the generator hard-codes no stamp');
});
