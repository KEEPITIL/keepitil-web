const test = require('node:test'), assert = require('node:assert'), fs = require('fs'), path = require('path');
const __A = require("./helpers/event-assembled.cjs").assemble;
const h = __A(fs.readFileSync(path.join(__dirname, '..', 'earn/index.html'), 'utf8'));
/* 2026-12-05 (Joe: "remove creater rewards"): the competitions rail these covers belonged to is gone from /earn,
   so there are no competition covers to load at all. What still has to hold: the eager background-image form never comes back. */
test('earn: no competition cover art is loaded, and the eager CSS-background form is not back (the 7 flyers, ~1.2 MB, were fetched eagerly while off screen)', () => {
  assert.doesNotMatch(h, /c\.cover_url/, 'the rewards rail and its covers are gone');
  assert.doesNotMatch(h, /background:#15131f url\(\\''\+esc\(cover\)/, 'the eager background-image form is gone');
  // control: the eager form is caught if it returns
  assert.match("background:#15131f url(\\''+esc(cover)", /background:#15131f url\(\\''\+esc\(cover\)/);
});
