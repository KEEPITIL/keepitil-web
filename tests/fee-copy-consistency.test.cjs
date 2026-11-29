'use strict';
// FEE COPY CONSISTENCY (Joe GO 2026-11-29, pairs with keepitil.github.io create-checkout v60):
//   "Buyers pay a 5% + $0.50 service fee per order. Organizers receive the full ticket price. The fee is non-refundable."
// 1. that exact sentence is on create-event, Ticket Terms, Refund Policy, Organizer fees, the support FAQ and the event-page fee line;
// 2. NO tracked page or script states any other fee rate (every "N% + $X" / "N% + X¢" on the site is checked against an allow-list);
// 3. the old models and the dropped extras (+1% manual, +2% international / currency) appear nowhere.
// Negative controls feed the detectors the old strings: each detector must catch them.
const test = require('node:test'), assert = require('node:assert/strict'), fs = require('fs'), path = require('path'), { execFileSync } = require('child_process');
const ROOT = path.join(__dirname, '..');
const raw = (f) => fs.readFileSync(path.join(ROOT, f), 'utf8');
const rendered = (h) => h.replace(/<!--[\s\S]*?-->/g, ' ').replace(/<(script|style)[\s\S]*?<\/\1>/g, ' ').replace(/<[^>]+>/g, ' ')
  .replace(/&cent;/g, '¢').replace(/&amp;/g, '&').replace(/&nbsp;/g, ' ').replace(/&[lr]dquo;/g, '"').replace(/&rsquo;/g, "'").replace(/\s+/g, ' ');
const SENT = 'Buyers pay a 5% + $0.50 service fee per order. Organizers receive the full ticket price. The fee is non-refundable.';

// every tracked page/script a visitor can load (tests, tooling and vendored code excluded)
const FILES = execFileSync('git', ['ls-files', '*.html', '*.js', '*.mjs'], { cwd: ROOT, encoding: 'utf8' }).split('\n')
  .filter((f) => f && !/(^|\/)(node_modules|tests?|scripts|tools)\//.test(f) && !/\.test\.(c|m)?js$/.test(f));

// "N% + $X", "N% plus $X", "N% + X¢" (money only: CSS calc(100% + 6px) is not a fee)
const RATE = /(\d+(?:\.\d+)?)\s?%\s?(?:\+|plus)\s?(\$\d+(?:\.\d+)?|\d+\s?(?:¢|&cent;))/gi;
const norm = (m) => m.replace(/&cent;/g, '¢').replace(/\s+/g, '').replace(/plus/i, '+');
// the buyer fee everywhere; its documented split (Stripe 2.9% + 30¢, KEEPITIL 2.1% + 20¢) and Stripe's Connect payout price only where explained
const ALLOWED = { '5%+$0.50': null, '5%+50¢': ['organizer-fees.html'], '2.9%+30¢': ['organizer-fees.html'], '2.9%+$0.30': ['ticket-terms.html'],
  '2.1%+20¢': ['organizer-fees.html'], '2.1%+$0.20': ['ticket-terms.html'], '0.25%+25¢': ['organizer-fees.html'] };
function rateViolations(file, text) {
  const out = [];
  for (const m of text.matchAll(RATE)) { const k = norm(m[0]); const ok = k in ALLOWED && (ALLOWED[k] === null || ALLOWED[k].includes(file)); if (!ok) out.push(file + ': ' + m[0]); }
  return out;
}
const BANNED = [
  [/\+\s?1\s?%[^<\n]{0,40}manual|manual[^<\n]{0,60}\+\s?1\s?%/i, '+1% manual extra'],
  [/\+\s?2\s?%[^<\n]{0,40}(intl|international|currency|conversion)|(intl|international|currency|conversion)[^<\n]{0,60}\+\s?2\s?%/i, '+2% international/currency extra'],
  [/plus 2% when/i, 'v59 currency wording'],
  [/5\s?%\s?\+\s?\$0\.99|2\.5\s?%\s?\+\s?\$0\.49|\$0\.49\s?\/\s?\$0\.99/i, 'old organizer-paid model'],
  [/service fee[^<\n]{0,40}per ticket/i, 'fee per ticket (it is per order)'],
  [/(organizer|you)[^<\n]{0,30}(pays?|absorbs?) the (service|ticket) fee/i, 'organizer-paid wording'],
  [/\bper[- ]ticket\b/i, '"per ticket" (Grok: the fee is per order; the phrase is banned)'],
  [/deducted from the sale/i, '"deducted from the sale" (organizers receive the full ticket price)'],
];
// editorial about OTHER platforms' pricing, not KEEPITIL's fee (reviewed 2026-11-29): exempt from the "per ticket" rule only
const PER_TICKET_EXEMPT = new Set(['article/underground-money-stack/index.html']); // "Flat per-ticket pricing has become standard" (Posh)
const bannedHits = (file, text) => BANNED.filter(([re, why]) => re.test(text) && !(PER_TICKET_EXEMPT.has(file) && /per ticket/.test(why))).map(([, why]) => file + ': ' + why);

test('the exact sentence is on every fee surface: create-event, Ticket Terms, Refund Policy, Organizer fees, support FAQ, event-page fee line', () => {
  for (const f of ['create-event.html', 'ticket-terms.html', 'refund.html', 'organizer-fees.html', 'support/index.html']) assert.ok(rendered(raw(f)).includes(SENT), f);
  assert.ok(raw('create-event.html').includes("You can sell tickets. " + SENT), 'create-event payouts-connected panel');
  assert.ok(raw('assets/js/event-page.js').includes("fl.textContent='" + SENT), 'event/checkout page fee line');
  assert.match(raw('support/index.html'), /<summary>What fee do I pay on KEEPITIL event tickets\?<\/summary>/);
});

test('no tracked page or script states any other fee rate', () => {
  assert.ok(FILES.length > 500, 'the scan really covers the site (' + FILES.length + ' files)');
  const bad = FILES.flatMap((f) => rateViolations(f, raw(f)));
  assert.deepEqual(bad, []);
});

test('the dropped extras and the old models appear nowhere', () => {
  const bad = FILES.flatMap((f) => bannedHits(f, raw(f)));
  assert.deepEqual(bad, []);
});

test('the event-page fee math is the checkout formula (5% half-up + 50c, once per order): $1, $10, $50, multi-ticket', () => {
  const js = raw('assets/js/event-page.js');
  const fee = new Function(js.match(/function kilServiceFee\(sub\)\{[^\n]*\}/)[0] + '; return kilServiceFee;')();
  assert.equal(fee(100), 55); assert.equal(fee(1000), 100); assert.equal(fee(5000), 300);
  assert.equal(fee(3 * 1000), 200); assert.equal(fee(2 * 2500 + 3 * 1000), 450); assert.equal(fee(1230), 112);
});

test('order summary (Grok 2026-11-29): empty/free orders show NO fee line; a failed fee calculation shows nothing, never a made-up fee', () => {
  const js = raw('assets/js/event-page.js');
  const mk = (svc) => new Function('kilServiceFee', js.match(/function kilFeeSummary\(sub\)\{[^\n]*\}/)[0] + '; return kilFeeSummary;')(svc);
  const real = new Function(js.match(/function kilServiceFee\(sub\)\{[^\n]*\}/)[0] + '; return kilServiceFee;')();
  const sum = mk(real);
  assert.equal(sum(0), ''); assert.equal(sum(-100), ''); assert.equal(sum(NaN), ''); assert.equal(sum(undefined), '');
  assert.equal(sum(1000), 'Service fee $1.00 · Total $11.00');
  assert.equal(sum(100), 'Service fee $0.55 · Total $1.55');
  assert.equal(sum(8000), 'Service fee $4.50 · Total $84.50');
  assert.equal(mk(() => { throw new Error('boom'); })(1000), '', 'fee function throws: no line');
  assert.equal(mk(() => NaN)(1000), '', 'fee is NaN: no line');
  assert.equal(mk(() => 0)(1000), '', 'fee is below the $0.50 floor: no line');
  assert.match(js, /taxEl\.hidden=!feeLine;/, 'the element is hidden when there is no line');
  assert.match(raw('event.html'), /<span class="tf-tax" id="tf-tax" hidden><\/span>/, 'no placeholder text before the script runs');
  assert.doesNotMatch(raw('event.html'), /Tax \$0\.00/);
  assert.doesNotMatch(js, /'Service fee 5% \+ \$0\.50 per order'/, 'an empty order no longer shows a fee label');
});

test('NEGATIVE CONTROLS: each detector catches the old strings', () => {
  const samples = [
    'Buyers pay 5% + $0.50 per order (+1% for manual entry, +2% for international cards).',
    'plus 2% when the tickets are priced in a currency other than US dollars',
    'KEEPITIL keeps 5% + $0.99 from the organizer.',
    'a fee of 2.5% + $0.49 per ticket',
    'A service fee of $0.50 per ticket is added.',
    'The organizer pays the service fee.',
    'The $0.50 is charged once per order, not per ticket.',
    'The fee is deducted from the sale.',
  ];
  for (const s of samples) assert.ok(bannedHits('x.html', s).length > 0, s);
  assert.deepEqual(rateViolations('x.html', 'Buyers pay a 3% + $0.30 fee'), ['x.html: 3% + $0.30']);
  assert.deepEqual(rateViolations('x.html', 'service fee 7% plus $0.50'), ['x.html: 7% plus $0.50']);
  assert.deepEqual(rateViolations('create-event.html', 'Stripe takes 2.9% + 30&cent;'), ['create-event.html: 2.9% + 30&cent;'], 'split numbers only where explained');
  assert.ok(bannedHits('organizer-fees.html', 'once per order, not per ticket').length > 0, 'the exemption is per file, not global');
  assert.deepEqual(rateViolations('x.css', 'width:calc(100% + 6px)'), [], 'CSS is not a fee');
  assert.ok(!rendered('<p>Buyers pay a 5% + $0.50 service fee per order.</p>').includes(SENT), 'a partial sentence does not pass');
});
