'use strict';
// organizer-fees.html + the buyer-side fee line. Fee model (Joe 2026-11-17 / 11-27): the BUYER pays 5% + $0.50 per order on top of the ticket price;
// the organizer receives the full ticket price. Split: Stripe 2.9% + 30c, KEEPITIL operational fee 2.1% + 20c. Every number below is recomputed
// from those rates; create-checkout v59 (keepitil.github.io) uses the same formula. A mutated formula must disagree with the page.
const test = require('node:test'), assert = require('node:assert/strict'), fs = require('fs'), path = require('path');
const raw = (f) => fs.readFileSync(path.join(__dirname, '..', f), 'utf8');
const rendered = (h) => h.replace(/<!--[\s\S]*?-->/g, ' ').replace(/<(script|style)[\s\S]*?<\/\1>/g, ' ').replace(/<[^>]+>/g, ' ').replace(/&cent;/g, '¢').replace(/&amp;/g, '&').replace(/&[lr]dquo;/g, '"').replace(/\s+/g, ' ');
const rnd = (x) => Math.floor(x + 0.5);
const svc = (bps, flat) => (c) => rnd(c * bps / 10000) + flat;
const usd = (c) => '$' + Math.floor(c / 100) + '.' + String(c % 100).padStart(2, '0');
const page = raw('organizer-fees.html');
const rows = (section) => { const s = page.split(section)[1] || ''; const tb = s.slice(s.indexOf('<tbody>'), s.indexOf('</tbody>')); return [...tb.matchAll(/<tr><td[^>]*>(\$[\d.]+)<\/td><td[^>]*>(\$[\d.]+)<\/td><td[^>]*>(\$[\d.]+)<\/td><td[^>]*>(\$[\d.]+)<\/td><td[^>]*>(\$[\d.]+)<\/td><\/tr>/g)].map((m) => m.slice(1)); };
// Stripe applies its rate to the FULL amount charged (ticket + service fee), so its share is computed on c + f; the operational fee is the remainder.
const expected = (fee, stripeBps) => [1000, 2500, 5000].map((c) => { const f = fee(c), st = rnd((c + f) * stripeBps / 10000) + 30; return [usd(c), usd(f), usd(st), usd(f - st), usd(c + f)]; });
const onTicketOnly = (fee, stripeBps) => [1000, 2500, 5000].map((c) => { const f = fee(c), st = rnd(c * stripeBps / 10000) + 30; return [usd(c), usd(f), usd(st), usd(f - st), usd(c + f)]; });

test('worked examples (domestic and international) are recomputed from 5% + $0.50 and Stripe 2.9% (+1.5% international) + 30c, for $10, $25, $50', () => {
  assert.deepEqual(rows('Worked examples: one ticket, domestic card'), expected(svc(500, 50), 290));
  assert.deepEqual(rows('Worked examples: one ticket, international card'), expected(svc(500, 50), 440));
  assert.deepEqual(rows('Worked examples: one ticket, domestic card').map((r) => r[0]), ['$10.00', '$25.00', '$50.00']);
});
test('NEGATIVE CONTROLS: the old organizer-paid 2.5% + $0.49/$0.99 model, a 2.5% buyer fee and a $0.99 flat all disagree with the tables', () => {
  for (const f of [(c) => rnd(c * 250 / 10000) + (c < 1000 ? 49 : 99), svc(250, 50), svc(500, 99)]) assert.notDeepEqual(rows('Worked examples: one ticket, domestic card'), expected(f, 290));
  // the earlier tables worked Stripe's share out on the ticket price only: a few cents low on every row
  assert.notDeepEqual(rows('Worked examples: one ticket, domestic card'), onTicketOnly(svc(500, 50), 290), 'Stripe on the ticket price alone');
  assert.notDeepEqual(rows('Worked examples: one ticket, international card'), onTicketOnly(svc(500, 50), 440));
});
test('page states the buyer-paid model, the two lines (Stripe processing fee / KEEPITIL operational fee), the totals and surcharges, and per-order', () => {
  const t = rendered(page);
  for (const m of [/the buyer pays your ticket price plus a service fee of 5% \+ \$0\.50 per order/i, /You receive the full ticket price you set/, /Stripe processing fee/, /KEEPITIL operational fee/, /2\.9% \+ 30¢/, /2\.1% \+ 20¢/, /5% \+ 50¢/, /\+1\.5%/, /No extra fees/, /once for each order , however many tickets are in it/, /does not add|extra international fee is not added/, /you pay no processing fee on ticket sales/, /7 to 14 days/, /daily rolling basis/]) assert.match(t, m);
  assert.doesNotMatch(t, /5% \+ \$0\.99/); assert.doesNotMatch(t, /You pay it/);
  assert.doesNotMatch(t, /(KEEPITIL|our) (platform|service|processing) fee/i, 'our share is only ever called the operational fee');
});
test('Stripe sources are cited with their URLs', () => {
  for (const u of ['stripe.com/pricing', 'docs.stripe.com/connect/destination-charges', 'docs.stripe.com/connect/identity-verification', 'docs.stripe.com/connect/payouts-connected-accounts', 'docs.stripe.com/payouts', 'docs.stripe.com/refunds', 'docs.stripe.com/disputes', 'stripe.com/legal/restricted-businesses']) assert.ok(page.includes('https://' + u), u);
});
const CANN = /KEEPITIL does not host or sell tickets to cannabis events\. Cannabis events and businesses belong on Find My Weed \(findmyweedapp\.com\)\./;
/* Joe 2026-12-21 14:12 PT (via Muse/KODE): the Find My Weed referral sentence and link are gone from the legal pages (terms, ticket-terms, organizer-fees); the prohibition sentence stays everywhere. the create and submit forms follow (Joe yes via KODE, same day). CANN stays only as the OLD wording the negative controls must catch. */
const PROHIB = /KEEPITIL does not host or sell tickets to cannabis events\./;
const REFERRAL = /Cannabis events and businesses belong on|Find My Weed|findmyweedapp/;
test('Stripe restrictions section: every category that can touch an event or ticket is summarized in plain words, with the live list as the source of truth and the "can change / every paid ticket" line', () => {
  const t = rendered(page);
  assert.match(page, /<h2 id="stripe-restrictions">/);
  for (const m of [/applies to every paid ticket/, /Stripe can change this list/, /live list is the source of truth/, /stripe\.com\/legal\/restricted-businesses/, /Prohibited: Stripe does not allow these at all/, /Restricted: Stripe allows these only after extra review/,
    /Cannabis \(marijuana\)/, /Illegal products and services/, /drug paraphernalia/, /Adult content and services/, /Gambling and prize games/, /raffles, lotteries, prize draws or prize tournaments/, /Weapons and dangerous materials/, /Counterfeit and unlicensed goods/, /Financial schemes and risky finance/, /pyramid schemes/, /Fundraising/, /Tobacco and CBD/, /Legal firearms and other weapons/, /Health/, /Money and stored value/, /sanctions/, /Alcohol is not on Stripe's US list/]) assert.match(t, m, String(m));
  assert.match(t, PROHIB); assert.doesNotMatch(t, REFERRAL); assert.doesNotMatch(page, /findmyweedapp/);
});
test('KEEPITIL rules from the code are listed', () => {
  const t = rendered(page);
  for (const m of [/at least \$1\.00/, /up to 20 tickets/, /cannot be bought once the event has started/, /cannot be deleted/, /pause ticket sales/, /at least 18/]) assert.match(t, m);
});
test('organizer-funded (Joe 2026-11-27): refunds, Stripe lost fee, lost-dispute amounts + $15/$15 dispute fees and Connect charges are deducted from the organizer payout, stated on the page, Ticket Terms and Terms; mechanics stay OPEN FOR GROK', () => {
  const t = rendered(page);
  for (const m of [/The organizer pays for refunds, disputes and Stripe's related charges, and KEEPITIL deducts them from the organizer's payout/, /\$15 when a dispute is received and \$15 if it is countered/, /Stripe Connect charges/, /\$2 per monthly active account and 0\.25% \+ 25¢ per payout/]) assert.match(t, m, String(m));
  const FUND = /paid by the organizer and are deducted from the organizer's payout/;
  assert.match(rendered(raw('ticket-terms.html')), FUND); assert.match(rendered(raw('terms.html')), FUND);
  assert.match(rendered(raw('create-event.html')), /Refunds, disputes and Stripe's related fees are deducted from your payout/);
  // 2026-12-03 live sweep D11: the OPEN FOR GROK notes moved out of the public page source into docs/organizer-fees-open-questions.md (not deployed).
  // The mechanics question must still be recorded there, and must not come back into the page.
  assert.match(raw('docs/organizer-fees-open-questions.md'), /OPEN FOR GROK \(mechanics/);
  assert.doesNotMatch(page, /OPEN FOR GROK/);
  assert.doesNotMatch(rendered(page), /You pay it|offset against/);
});
test('cannabis (Joe): the legal pages AND the create/submit forms keep the prohibition sentence and no longer refer to Find My Weed (no sentence, no link)', () => {
  const count = (h) => (rendered(h).match(/KEEPITIL does not host or sell tickets to cannabis events\./g) || []).length;
  for (const [f, n] of [['terms.html', 1], ['ticket-terms.html', 1], ['organizer-fees.html', 2], ['create-event.html', 2], ['submit-event.html', 1]]) { const h = raw(f); assert.equal(count(h), n, f + ' keeps the prohibition sentence'); assert.doesNotMatch(rendered(h), REFERRAL, f + ': no referral'); assert.doesNotMatch(h, /findmyweedapp/, f + ': no link'); }
  assert.match(raw('create-event.html'), /href="\/organizer-fees#stripe-restrictions"/, 'create-event links the Stripe restrictions section');
});
test('NEGATIVE CONTROLS: the old "contact us before publishing cannabis tickets" wording and a page without the sentence are caught', () => {
  assert.doesNotMatch('If your event involves cannabis in any way, contact info@keepitil.com before you publish paid tickets.', CANN);
  assert.doesNotMatch(rendered('<p>Cannabis events belong somewhere else.</p>'), CANN);
  assert.doesNotMatch(rendered(raw('refund.html')), CANN, 'a page that should not carry it does not');
  /* the absence check can fail: the old referral sentence put back is caught */
  for (const f of ['create-event.html', 'submit-event.html']) { const m = raw(f).replace('cannabis events.', 'cannabis events. Cannabis events and businesses belong on <a href="https://findmyweedapp.com" rel="noopener">Find My Weed</a>.'); assert.notEqual(m, raw(f), f + ' mutation applied'); assert.match(rendered(m), REFERRAL, f); assert.match(m, /findmyweedapp/, f); }
  const old = raw('terms.html').replace('cannabis events.</strong>', 'cannabis events. Cannabis events and businesses belong on <a href="https://findmyweedapp.com" rel="noopener">Find My Weed</a> (findmyweedapp.com).</strong>');
  assert.notEqual(old, raw('terms.html'), 'the mutation applied'); assert.match(rendered(old), REFERRAL); assert.match(old, /findmyweedapp/);
});
test('the old fee text is gone everywhere and the buyer-paid text is on create-event, Ticket Terms and the page; links to the page exist', () => {
  for (const f of ['create-event.html', 'ticket-terms.html', 'organizer-fees.html']) { assert.doesNotMatch(raw(f), /5% \+ \$0\.99|2\.5% \+ \$0\.49/, f); }
  assert.match(rendered(raw('create-event.html')), /Buyers pay a 5% \+ \$0\.50 service fee per order\. Organizers receive the full ticket price\. The fee is non-refundable\. Buyers see the fee before they pay/);
  assert.match(rendered(raw('ticket-terms.html')), /Buyers pay a 5% \+ \$0\.50 service fee per order\. Organizers receive the full ticket price\. The fee is non-refundable\. The service fee is added on top of the ticket price and shown before you pay \(Stripe processing 2\.9% \+ \$0\.30 and the KEEPITIL operational fee 2\.1% \+ \$0\.20\)\. There are no other surcharges\./);
  for (const f of ['create-event.html', 'ticket-terms.html', 'refund.html']) assert.match(raw(f), /href="\/organizer-fees"/, f);
  assert.match(raw('assets/js/kil-organizer.js'), /'\/organizer-fees'/);
  assert.match(raw('sitemap.xml'), /<loc>https:\/\/keepitil\.com\/organizer-fees<\/loc>/);
});
// ---- buyer side: the event page shows the same fee line before payment, computed with the same formula ----
const js = raw('assets/js/event-page.js');
const kilServiceFee = new Function(js.match(/function kilServiceFee\(sub\)\{[^\n]*\}/)[0] + '; return kilServiceFee;')();
test('event page fee line: 5% + $0.50 per ORDER (checkout formula), shown before payment', () => {
  assert.equal(kilServiceFee(1000), 100); assert.equal(kilServiceFee(2500), 175); assert.equal(kilServiceFee(5000), 300);
  assert.equal(kilServiceFee(2 * 2500), 300, 'flat $0.50 once per order'); assert.equal(kilServiceFee(0), 0); assert.equal(kilServiceFee(NaN), 0);
  assert.match(js, /fl\.textContent='Buyers pay a 5% \+ \$0\.50 service fee per order\. Organizers receive the full ticket price\. The fee is non-refundable\. You see the fee and the total here before you pay\.'/);
  assert.match(js, /var feeLine=kilFeeSummary\(sub\), taxEl=\$\('tf-tax'\); taxEl\.textContent=feeLine; taxEl\.hidden=!feeLine;/);
  assert.doesNotMatch(js, /fees included/, 'the old "fees included" claim is gone');
});
test('NEGATIVE CONTROL: the old per-ticket / 2.5% variants would not match the checkout formula examples', () => {
  const perTicket = (sub, n) => n * (rnd(sub / n * 500 / 10000) + 50);
  assert.notEqual(perTicket(5000, 2), kilServiceFee(5000));
  assert.notEqual(svc(250, 50)(1000), kilServiceFee(1000));
});

test('the support email is a plain mailto that Cloudflare must not rewrite (email_off), and Stripe is said to charge on the full amount', () => {
  const links = page.match(/<!--email_off--><a href="mailto:info@keepitil\.com">info@keepitil\.com<\/a><!--\/email_off-->/g) || [];
  assert.equal(links.length, 2, 'both addresses are wrapped');
  assert.ok(!/<a href="mailto:info@keepitil\.com">info@keepitil\.com<\/a>(?!<!--\/email_off-->)/.test(page), 'NEGATIVE CONTROL: no unwrapped copy left');
  assert.match(rendered(page), /on the full amount the buyer pays \(ticket price plus service fee\)/);
  assert.doesNotMatch(rendered(page), /worked out on the ticket price/);
});
