// Grok's signed-in run (2026-11-28): the form said "You're live" for an event that landed in review, the dashboard card said just "review", and a host could not tell why.
// /create-event, the dashboard and the done screen now say the same thing, from what the server stored (status + review_reason).
const test = require('node:test'), assert = require('node:assert/strict'), fs = require('node:fs'), path = require('node:path'), vm = require('node:vm');
const ROOT = path.join(__dirname, '..'), read = (f) => fs.readFileSync(path.join(ROOT, f), 'utf8');
const create = read('create-event.html'), dash = read('dashboard.html');
const fn = (src, name) => { const i = src.indexOf('function ' + name + '('); assert.ok(i >= 0, name + ' exists'); let d = 0, j = src.indexOf('{', i); for (let k = j; k < src.length; k++) { if (src[k] === '{') d++; else if (src[k] === '}' && --d === 0) return src.slice(i, k + 1); } };
const sandbox = {}; vm.createContext(sandbox); vm.runInContext(fn(create, 'doneCopy') + '\n' + fn(create, 'errText'), sandbox);
const copy = (...a) => sandbox.doneCopy(...a);

test('a published event says it is live; the held states never do', () => {
  const live = copy('published', null, false);
  assert.equal(live.h, "You're live"); assert.match(live.p, /published/); assert.equal(live.held, false);
  assert.equal(copy('published', null, true).h, 'Saved. Your event is live');
  for (const st of ['review', 'draft', 'something-new', null, undefined]) {
    const c = copy(st, 'missing venue', false);
    assert.doesNotMatch(c.h + ' ' + c.p, /You.re live|is published/, 'status ' + st);
    assert.equal(c.held, true, 'status ' + st);
  }
});
test('a review event says it is NOT public, why, and what to do', () => {
  const c = copy('review', 'missing venue', false);
  assert.equal(c.h, 'Saved, held for review');
  assert.match(c.p, /NOT public yet/); assert.match(c.p, /held for review: missing venue\./); assert.match(c.p, /Edit the event and save it again to re-check it\. If nothing is holding it, it goes live right then\./); assert.doesNotMatch(c.p, /by itself/);
  assert.match(copy('review', 'missing venue', true).h, /still held/);
  assert.match(copy('review', null, false).p, /It is held for review\./, 'no reason given: still honest');
});
test('an RPC message that already ends in a period no longer produces ".."', () => {
  const m = sandbox.errText(new Error('This event is not open for editing here. Email info@keepitil.com.'));
  const shown = 'Could not submit: ' + m + '. Make sure you are signed in, then try again.';
  assert.doesNotMatch(shown, /\.\./); assert.match(shown, /info@keepitil\.com\. Make sure/);
  assert.equal(sandbox.errText('plain'), 'plain'); assert.equal(sandbox.errText(null), '');
  assert.match('Could not submit: Email info@keepitil.com.' + '. Make', /\.\./, 'control: the old string had the double period');
});
test('the form records what each RPC returned and shows it on the done screen', () => {
  for (const rx of [/outStatus=du\.status/, /outStatus=res2\.status/, /res2\.in_review>0/, /outStatus=res\.status/, /showDone\(outStatus,outReason,!!EDIT_SLUG,\$\('show_on_explore'\)\.checked\)/]) assert.match(create, rx);
  assert.match(create, /id="doneH"/); assert.match(create, /id="doneP"/); assert.match(create, /id="doneDash"/);
});
test('venue is required to go live: labelled, and checked before anything is sent', () => {
  assert.match(create, /Add Venue Name \(required to go live\)/); assert.match(create, /aria-required="true"/);
  assert.ok(create.indexOf("if(!$('venue').value.trim())") > 0 && create.indexOf("if(!$('venue').value.trim())") < create.indexOf("rpcOr('kil_publish_own_event'"), 'checked before the RPC');
  assert.match(create, /Required:<\/b> an event name, a start date and time, a venue name, and a cover image or video/);
});
test('every place that promises "live" also says what holds an event back', () => {
  const held = /held for review/g;
  assert.ok((create.match(held) || []).length >= 4, 'gate, peek, hint and done screen all mention the hold');
  // documented later change (finish plan 2026-12-05, KEEPITIL review gate): the "goes live" sentences sit in <span data-lr-copy="...">, which swaps them for the
  // reviewed wording only once DRAFT SQL 20261205160000 is applied (tests/event-listing-review-ui.test.cjs). The text shown today is unchanged.
  const shown = create.replace(/<span data-lr-copy="[^"]*">([^<]*)<\/span>/g, '$1');
  assert.match(shown, /It goes live as soon as you submit it\. If a check fails \(no venue, a date in the past, a duplicate\) it is held for review/);
});
test('the dashboard card shows "In review" with the reason, not the raw word', () => {
  assert.match(dash, /var CARD_STATUS=\{ published:'Live', review:'In review'/);
  assert.match(dash, /esc\(CARD_STATUS\[st\]\|\|st\)/);
  assert.match(dash, /st==='review'\?'<div class="org-reason">Not public yet\. Held for review'\+\(d\.review_reason\?': '\+esc\(d\.review_reason\):''\)/);
  const html = new Function('esc', fn(dash, 'fmtDate').replace(/^function fmtDate/, 'function fmtDate') + '; var money=function(c){return "$"+(c||0)};' + dash.slice(dash.indexOf('var CARD_STATUS'), dash.indexOf('function card(d)')) + fn(dash, 'card') + '; return card;')((s) => String(s == null ? '' : s))
    ({ status: 'review', review_reason: 'missing venue', title: 'T', slug: 't', starts_at: null, event_id: 1 });
  assert.match(html, /In review/); assert.match(html, /Not public yet\. Held for review: missing venue\./); assert.match(html, /save it again to re-check it\. If nothing is holding it, it goes live right then\./); assert.doesNotMatch(html, /by itself/); assert.doesNotMatch(html, />review</);
  const live = new Function('esc', fn(dash, 'fmtDate') + '; var money=function(c){return "$"+(c||0)};' + dash.slice(dash.indexOf('var CARD_STATUS'), dash.indexOf('function card(d)')) + fn(dash, 'card') + '; return card;')((s) => String(s == null ? '' : s))({ status: 'published', title: 'T', slug: 't', event_id: 1 });
  assert.match(live, />Live</); assert.doesNotMatch(live, /Not public yet/);
});
