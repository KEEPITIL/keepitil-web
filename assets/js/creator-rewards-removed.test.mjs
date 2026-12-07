// node --test assets/js/creator-rewards-removed.test.mjs   (no dependencies)
//
// Joe 2026-12-05 (to KODE): "on keepitil remove creater rewards and creator events".
// Copy and layout only: no SQL, no data deletes; competitions stay in the DB and on /create.
//
// /earn: no CREATOR REWARDS rail, no "Rewards open" counter, no Rewards chip, no creator-rewards
//        copy in the lead, meta/og/twitter descriptions, HOW YOU EARN or the Partners line.
// /create: no Creators · Entries · Events counter row under CREATE, and the competition card no
//        longer says winners earn rewards on EARN. The competition card itself stays.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire as __cr } from 'node:module';
const __assemble = __cr(import.meta.url)('../../tests/helpers/event-assembled.cjs').assemble;

const read = (p) => readFileSync(new URL('../../' + p, import.meta.url), 'utf8');
const EARN = __assemble(read('earn/index.html'));
const CREATE = __assemble(read('create/index.html'));
const EARN_JS = read('assets/js/pages/earn-main.js');
const VS_APP = read('vs-app.js');

/* What a visitor or a crawler can see: comments and <style> bodies removed (meta tags stay). */
const visible = (h) => h.replace(/<!--[\s\S]*?-->/g, '').replace(/<style\b[^>]*>[\s\S]*?<\/style>/g, '');
/* Code without its block comments, so a comment that records the removal cannot trip the check. */
const code = (js) => js.replace(/\/\*[\s\S]*?\*\//g, '');

const COPY = [
  /creator rewards?/i, /reward pool/i, /Rewards open/, /two ways to earn/i, /creator events?/i,
  /Winners earn rewards/i, /funds creator/i,
];

export function earnProblems(html, js) {
  const out = [];
  const v = visible(html).replace(/<script\b[^>]*>[\s\S]*?<\/script>/g, '');
  for (const re of COPY) if (re.test(v)) out.push('earn copy ' + re);
  if (/data-k="rewards"/.test(v)) out.push('Rewards chip');
  if (/<section id="create"/.test(v) || /id="earnGrid"/.test(v)) out.push('rewards rail');
  if (/id="eC"/.test(v)) out.push('Rewards open counter');
  if (/<h3>\s*REWARDS\s*<\/h3>/.test(v)) out.push('REWARDS info card');
  const j = code(js);
  if (/vs_competitions/.test(j)) out.push('earn script still reads competitions');
  if (/rewards\s*:\s*'create'|\['create',\s*'REWARDS'\]/.test(j)) out.push('earn script still wires the rewards section');
  // What stays: partners and games.
  if (!/<section id="earn"/.test(v)) out.push('partners section missing');
  if (!/<section id="games"/.test(v)) out.push('games section missing');
  return out;
}

export function createProblems(html, vsApp) {
  const out = [];
  const v = visible(html).replace(/<script\b[^>]*>[\s\S]*?<\/script>/g, '');
  for (const re of COPY) if (re.test(v)) out.push('create copy ' + re);
  if (/earn rewards on EARN/i.test(v)) out.push('competition card still points to rewards on EARN');
  const j = code(vsApp);
  if (/class="ce-stats"|id="ceA"|id="ceE"|id="ceV"/.test(j)) out.push('counter row under CREATE');
  if (/create_page_stats/.test(j)) out.push('counter row still fetched');
  if (/id="ceAL"|>Creators<|'Creators'/.test(j)) out.push('Creators label');
  // What stays: the "Enter a competition" door on the hub.
  if (!/<a class="ch-card" href="#vs-app"[^>]*><b>Enter a competition<\/b>/.test(v)) out.push('competition card missing');
  return out;
}

test('/earn: no creator rewards rail, counter, chip or copy; partners and games stay', () => {
  assert.deepEqual(earnProblems(EARN, EARN_JS), []);
});

test('/earn: lead, meta/og/twitter descriptions and HOW YOU EARN read as partner programmes only', () => {
  const descs = [...EARN.matchAll(/<meta\s+(?:name|property)="(?:og:|twitter:)?description"\s+content="([^"]*)"/g)].map((m) => m[1]);
  assert.ok(descs.length >= 3, 'description, og and twitter tags found: ' + descs.length);
  for (const d of descs) assert.match(d, /partner programmes/);
  assert.match(EARN, /<p class="earn-lead">Ways to earn with KEEPITIL: partner programmes\.<\/p>/);
  const hye = /<section id="howyouearn">[\s\S]*?<\/section>/.exec(visible(EARN))[0];
  assert.deepEqual([...hye.matchAll(/<h3>(\w+)<\/h3>/g)].map((m) => m[1]), ['PARTNERS']);
});

test('/create: no counter row under CREATE; competition card stays without the EARN rewards line', () => {
  assert.deepEqual(createProblems(CREATE, VS_APP), []);
  assert.match(VS_APP, /'<header class="ce-hero"><h1>CREATE<\/h1>'/);
  assert.match(CREATE, /src="\/vs-app\.js\?v=20261205a"/, 'cache-busting stamp bumped with the change');
});

/* ── NEGATIVE CONTROLS: the checkers fail on the shapes that were live before this change ── */
test('negative control: the pre-removal /earn and /create shapes are caught', () => {
  const oldEarn = '<meta name="description" content="EARN on KEEPITIL: partner programmes and creator rewards for competition winners."/>'
    + '<p class="earn-lead">Ways to earn with KEEPITIL: partner programmes and creator rewards.</p>'
    + '<div class="stat s"><b id="eC">0</b><span>Rewards open</span></div>'
    + '<div class="seg" id="radSeg"><button data-k="all" class="on">All</button><button data-k="partners">Partners</button><button data-k="rewards">Rewards</button></div>'
    + '<section id="howyouearn"><p class="hye-lead">Two ways to earn.</p><article class="hye"><h3>REWARDS</h3></article></section>'
    + '<section id="earn"><p class="sec-lead">Others support KEEPITIL, which funds creator rewards.</p></section>'
    + '<section id="create"><div class="sh"><h2>CREATOR REWARDS</h2></div><div class="grid g-cards" id="earnGrid"></div></section>'
    + '<section id="games"></section>';
  const oldJs = "var URL_='https://x/rest/v1/vs_competitions'; var SEC={partners:'earn',rewards:'create'};";
  const e = earnProblems(oldEarn, oldJs);
  for (const want of ['Rewards chip', 'rewards rail', 'Rewards open counter', 'REWARDS info card',
    'earn script still reads competitions', 'earn script still wires the rewards section']) {
    assert.ok(e.includes(want), want + ' in ' + e.join('; '));
  }
  assert.ok(e.some((x) => /creator rewards/.test(x)) && e.some((x) => /two ways/.test(x)), e.join('; '));
  // Removing partners or games is also caught (the checker is not satisfied by an empty page).
  assert.ok(earnProblems('<section id="games"></section>', '').includes('partners section missing'));

  const oldCreate = '<a class="ch-card" href="#vs-app" data-kt="create_hub_compete"><b>Enter a competition</b>'
    + '<span>Open calls for music, art and more. Winners earn rewards on EARN.</span></a>';
  const oldVs = "+ '<div class=\"ce-stats\">' + '<div class=\"ce-stat a\"><b id=\"ceA\">—</b><span id=\"ceAL\">Creators</span></div>'"
    + " ; SB.rpc('create_page_stats'); label('ceAL', n, 'Creator', 'Creators');";
  const c = createProblems(oldCreate, oldVs);
  for (const want of ['competition card still points to rewards on EARN', 'counter row under CREATE', 'counter row still fetched', 'Creators label']) {
    assert.ok(c.includes(want), want + ' in ' + c.join('; '));
  }
  assert.ok(createProblems('', '').includes('competition card missing'));
});
