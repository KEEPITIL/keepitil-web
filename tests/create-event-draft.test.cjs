// create-event.html draft flow: Save as draft sends status draft and skips the venue/cover checks; a draft is published through kil_publish_draft; a published event hides the draft button.
const test = require('node:test'); const assert = require('node:assert/strict'); const fs = require('node:fs'); const path = require('node:path');
const html = fs.readFileSync(path.join(__dirname, '..', 'create-event.html'), 'utf8');
test('draft button exists beside the submit button and sets DRAFT_MODE then submits the same form', () => {
  assert.match(html, /<button type="button" class="submit" id="draftBtn"[^>]*>Save as draft<\/button>/);
  assert.match(html, /_dbt\.addEventListener\('click',function\(\)\{ DRAFT_MODE=true;[^}]*requestSubmit/);
});
test('draft saves skip the venue and cover requirements only; title and links are still required', () => {
  assert.match(html, /if\(!asDraft\) if\(!\$\('venue'\)\.value\.trim\(\)\)/); assert.match(html, /if\(!asDraft\) if\(!hasCover\(\)\)/);
  assert.match(html, /if\(!title\)\{/); assert.match(html, /var _bl=firstBadLink\(\)/);
});
test('the event is sent with status draft only in draft mode; publishing a draft calls kil_publish_draft after the update', () => {
  assert.match(html, /status:asDraft\?'draft':'published'/);
  assert.match(html, /if\(!asDraft && EV_STATUS==='draft' && await same\('publishing the draft'\)\)\{ var rp=await supa\.rpc\('kil_publish_draft',\{ p_slug:EDIT_SLUG \}\)/);
});
test('series cannot be drafts; a published event cannot be re-saved as a draft; the draft button hides unless the event is a draft', () => {
  assert.match(html, /A series cannot be saved as a draft/); assert.match(html, /if\(asDraft && EDIT_SLUG && EV_STATUS!=='draft'\)/);
  assert.match(html, /if\(EV_STATUS!=='draft'\)\{ var _db=\$\('draftBtn'\)/);
  assert.match(html, /function submitLabel\(\)\{ return EDIT_SLUG\?\(EV_STATUS==='draft'\?'Publish event':'Save changes'\):'Create Event'; \}/);
});
test('the done screen already words a draft outcome', () => { assert.match(html, /if\(st==='draft'\) return \{ icon:'📝', h:'Saved as a draft'/); });
