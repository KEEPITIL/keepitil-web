'use strict';
// KEEPITIL admin Events + Articles panels (Joe 2026-12-22). kil-admin-content.js talks only to the admin RPCs of docs/proposed/ADMIN_EVENTS_ARTICLES.DRAFT.sql.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const { JSDOM } = require('jsdom');
const ROOT = path.join(__dirname, '..');
const C = require(path.join(ROOT, 'assets', 'js', 'kil-admin-content.js'));
const DASH = fs.readFileSync(path.join(ROOT, 'dashboard.html'), 'utf8');
const MISSING = { data: null, error: { code: 'PGRST202', message: 'Could not find the function public.admin_list_events' } };
const fake = (answers) => ({ calls: [], rpc(name, args) { this.calls.push([name, args]); const a = answers[name]; return Promise.resolve(typeof a === 'function' ? a(args) : (a || MISSING)); } });
const tick = () => new Promise((r) => setTimeout(r, 0));
const mk = () => { const doc = new JSDOM('<div id="b"></div>').window.document; return [doc, doc.getElementById('b')]; };
const E = { id: 7, slug: 'pub-night', title: 'Pub Night', venue: 'The Room', city: 'Long Beach', starts_at: '2031-01-02T04:00:00+00:00', status: 'published', source: 'organizer', sort_at: '2031-01-02T04:00:00+00:00' };
const EL = (rows, more) => ({ data: { ok: true, rows, has_more: !!more, counts: { all: rows.length, upcoming: rows.length, past: 0, review: 0, cancelled: 0 } }, error: null });
const AR = { id: 'u1', slug: 'live-story', title: 'Live Story', category: 'Music', status: 'published', featured: true, artist_name: 'DJ X', url: 'https://example.com/x', sort_at: '2026-12-01T00:00:00+00:00' };
const AL = (rows, more) => ({ data: { ok: true, rows, has_more: !!more, counts: { all: rows.length, published: 1, draft: 0, archived: 0, featured: 1 } }, error: null });
const ok = { data: { ok: true, status: 'cancelled' }, error: null };
const full = (o) => ({ data: { ok: true, row: o }, error: null });
const labels = (r) => [...r.querySelectorAll('.ac-acts .ac-btn')].map((b) => b.textContent);
const submit = (f) => f.dispatchEvent(new f.ownerDocument.defaultView.Event('submit', { cancelable: true }));
const ADMIN = { is_admin: { data: true, error: null } };

test('not an admin: team-only line; before the SQL: not switched on (both panels)', async () => {
  for (const kind of ['events', 'articles']) {
    let [doc, el] = mk(); let sb = fake({ is_admin: { data: false, error: null } });
    assert.equal(await C.mount(el, sb, doc, { kind }), 'not_admin'); assert.deepEqual(sb.calls.map((c) => c[0]), ['is_admin']);
    [doc, el] = mk(); sb = fake(ADMIN);
    assert.equal(await C.mount(el, sb, doc, { kind }), 'not_applied'); assert.match(el.textContent, /not switched on yet/);
  }
});

test('event rows: Edit + Cancel event; a cancelled one offers Reopen; never a delete; hostile text stays text; Open link is the event page only', async () => {
  const [doc, el] = mk();
  const bad = { id: 8, slug: 'x1', title: '<img src=x onerror=alert(1)>', status: 'cancelled', source: 'organizer', venue: '<b>v</b>' };
  const sb = fake(Object.assign({ admin_list_events: EL([E, bad]) }, ADMIN));
  assert.equal(await C.mount(el, sb, doc, { kind: 'events' }), 2);
  assert.equal(el.querySelectorAll('img, b').length, 0);
  const rows = el.querySelectorAll('.ac-row');
  assert.deepEqual(labels(rows[0]), ['Edit', 'Cancel event']); assert.deepEqual(labels(rows[1]), ['Edit', 'Reopen']);
  assert.equal(rows[0].querySelector('a.ac-link').getAttribute('href'), '/v31/event.html?e=pub-night');
  assert.ok(![...el.querySelectorAll('button')].some((b) => /delete|remove/i.test(b.textContent)));
});

test('Cancel asks (and says nobody is refunded); OK sends action cancel then reloads with Saved; Reopen sends reopen without asking', async () => {
  let [doc, el] = mk(); const asked = []; let n = 0;
  const sb = fake(Object.assign({ admin_list_events: EL([E]), admin_set_event_status: () => { n++; return ok; } }, ADMIN));
  await C.mount(el, sb, doc, { kind: 'events' }, (m) => { asked.push(m); return false; });
  [...el.querySelectorAll('.ac-acts .ac-btn')][1].click(); await tick(); assert.equal(n, 0); assert.match(asked[0], /NOT refunded/);
  [doc, el] = mk();
  const sb2 = fake(Object.assign({ admin_list_events: EL([E]), admin_set_event_status: ok }, ADMIN));
  await C.mount(el, sb2, doc, { kind: 'events' }, () => true);
  [...el.querySelectorAll('.ac-acts .ac-btn')][1].click(); await tick(); await tick(); await tick();
  assert.deepEqual(sb2.calls.find((c) => c[0] === 'admin_set_event_status')[1], { p_slug: 'pub-night', p_action: 'cancel', p_to: null, p_note: null });
  assert.equal(sb2.calls.filter((c) => c[0] === 'admin_list_events').length, 2); assert.match(el.querySelector('.ac-msg').textContent, /Saved/);
  [doc, el] = mk();
  const sb3 = fake(Object.assign({ admin_list_events: EL([Object.assign({}, E, { status: 'cancelled' })]), admin_set_event_status: ok }, ADMIN));
  await C.mount(el, sb3, doc, { kind: 'events' }, () => { throw new Error('reopen must not ask'); });
  [...el.querySelectorAll('.ac-acts .ac-btn')][1].click(); await tick(); await tick();
  assert.equal(sb3.calls.find((c) => c[0] === 'admin_set_event_status')[1].p_action, 'reopen');
});

test('a database refusal is shown as TEXT (never HTML), the row stays, nothing reloads; a demotion to review is reported with its reason', async () => {
  let [doc, el] = mk();
  const gate = 'event "pub-night" cannot be published without a cover image or video <b>x</b>';
  const sb = fake(Object.assign({ admin_list_events: EL([Object.assign({}, E, { status: 'cancelled' })]), admin_set_event_status: { data: { ok: false, error: gate, gate: true }, error: null } }, ADMIN));
  await C.mount(el, sb, doc, { kind: 'events' }); [...el.querySelectorAll('.ac-acts .ac-btn')][1].click(); await tick(); await tick();
  const m = el.querySelector('.ac-msg'); assert.ok(m.textContent.includes(gate)); assert.equal(m.querySelector('b'), null);
  assert.equal(sb.calls.filter((c) => c[0] === 'admin_list_events').length, 1); assert.match(el.querySelector('.ac-state').textContent, /cancelled/);
  [doc, el] = mk();
  const sb2 = fake(Object.assign({ admin_list_events: EL([Object.assign({}, E, { status: 'cancelled' })]), admin_set_event_status: { data: { ok: true, status: 'review', demoted: true, review_reason: 'date is in the past' }, error: null } }, ADMIN));
  await C.mount(el, sb2, doc, { kind: 'events' }); [...el.querySelectorAll('.ac-acts .ac-btn')][1].click(); await tick(); await tick(); await tick();
  assert.match(el.querySelector('.ac-msg').textContent, /now "review": date is in the past/);
});

test('DATA LOSS GUARD: the edit form loads the FULL event (real description, dates, flags) and saving one field sends only that field', async () => {
  const [doc, el] = mk();
  const row = { slug: 'pub-night', title: 'Pub Night', tagline: 'A long tagline', description: 'Line one\nLine "two" café', venue: 'The Room', city: 'Long Beach', starts_at: '2031-01-02T04:00:00+00:00', ends_at: null, cover_url: 'https://img.example/a.png',
    genres: 'house', age_policy: '21_plus', online_url: null, show_on_explore: true, featured: false };
  const sb = fake(Object.assign({ admin_list_events: EL([E]), admin_get_event: full(row), admin_edit_event: { data: { ok: true, status: 'published', demoted: false }, error: null } }, ADMIN));
  await C.mount(el, sb, doc, { kind: 'events' }); el.querySelector('.ac-acts .ac-btn').click(); await tick(); await tick();
  assert.deepEqual(sb.calls.find((c) => c[0] === 'admin_get_event')[1], { p_slug: 'pub-night' });
  const f = el.querySelector('.ac-edit'), vals = [...f.querySelectorAll('.ac-in')].map((i) => i.type === 'checkbox' ? i.checked : i.value);
  assert.ok(vals.includes('Line one\nLine "two" café') && vals.includes('21_plus') && vals.includes('2031-01-02T04:00:00+00:00') && vals.includes('https://img.example/a.png'), String(vals));
  submit(f); await tick(); assert.equal(sb.calls.filter((c) => c[0] === 'admin_edit_event').length, 0, 'no change sends nothing'); assert.equal(el.querySelector('.ac-edit'), null);
  el.querySelector('.ac-acts .ac-btn').click(); await tick(); await tick();
  const f2 = el.querySelector('.ac-edit'); const ins = [...f2.querySelectorAll('.ac-in')];
  ins[0].value = 'Pub Night 2'; ins[ins.length - 1].checked = true;      // title + featured
  submit(f2); await tick(); await tick();
  assert.deepEqual(sb.calls.find((c) => c[0] === 'admin_edit_event')[1].p_fields, { title: 'Pub Night 2', featured: true }, 'description, dates, cover untouched');
});

test('if the full row cannot be loaded there is NO form (never an empty one) and the reason shows', async () => {
  const [doc, el] = mk();
  const sb = fake(Object.assign({ admin_list_events: EL([E]), admin_get_event: { data: { ok: false, error: 'no such event' }, error: null } }, ADMIN));
  await C.mount(el, sb, doc, { kind: 'events' }); el.querySelector('.ac-acts .ac-btn').click(); await tick(); await tick();
  assert.equal(el.querySelector('.ac-edit'), null); assert.match(el.querySelector('.ac-msg').textContent, /no such event/);
});

test('article rows: Publish / Unpublish / Archive by state; tags edit sends an array only when changed; Open only for a safe link', async () => {
  let [doc, el] = mk();
  const draft = { id: 'u2', slug: 'd1', title: 'Draft', status: 'draft', url: 'javascript:alert(1)', sort_at: '2026-11-01T00:00:00+00:00' };
  const arch = { id: 'u3', slug: 'a1', title: 'Old', status: 'archived', sort_at: '2026-10-01T00:00:00+00:00' };
  const sb = fake(Object.assign({ admin_list_articles: AL([AR, draft, arch]) }, ADMIN));
  assert.equal(await C.mount(el, sb, doc, { kind: 'articles' }), 3);
  const rows = el.querySelectorAll('.ac-row');
  assert.deepEqual(labels(rows[0]), ['Edit', 'Unpublish', 'Archive']); assert.deepEqual(labels(rows[1]), ['Edit', 'Publish', 'Archive']); assert.deepEqual(labels(rows[2]), ['Edit', 'Publish']);
  assert.equal(rows[0].querySelector('a.ac-link').getAttribute('href'), 'https://example.com/x'); assert.equal(rows[1].querySelector('a.ac-link'), null, 'javascript: link never rendered');
  [doc, el] = mk();
  const sb2 = fake(Object.assign({ admin_list_articles: AL([AR]), admin_get_article: full({ slug: 'live-story', title: 'Live Story', excerpt: 'Real excerpt', tags: ['a', 'b'], category: 'Music', featured: true, url: 'https://example.com/x' }), admin_edit_article: ok }, ADMIN));
  await C.mount(el, sb2, doc, { kind: 'articles' }); el.querySelector('.ac-acts .ac-btn').click(); await tick(); await tick();
  const vals = [...el.querySelectorAll('.ac-edit .ac-in')].map((i) => i.type === 'checkbox' ? i.checked : i.value); assert.ok(vals.includes('Real excerpt') && vals.includes('a\nb'), String(vals));
  const f = el.querySelector('.ac-edit'); submit(f); await tick(); assert.equal(sb2.calls.filter((c) => c[0] === 'admin_edit_article').length, 0);
  el.querySelector('.ac-acts .ac-btn').click(); await tick(); await tick(); const f2 = el.querySelector('.ac-edit');
  [...f2.querySelectorAll('.ac-in')].find((i) => i.value === 'a\nb').value = 'a\nb\nc'; submit(f2); await tick(); await tick();
  assert.deepEqual(sb2.calls.find((c) => c[0] === 'admin_edit_article')[1].p_fields, { tags: ['a', 'b', 'c'] });
  [doc, el] = mk();
  const sb3 = fake(Object.assign({ admin_list_articles: AL([draft]), admin_set_article_status: ok }, ADMIN));
  await C.mount(el, sb3, doc, { kind: 'articles' }, () => true); [...el.querySelectorAll('.ac-acts .ac-btn')][1].click(); await tick(); await tick();
  assert.deepEqual(sb3.calls.find((c) => c[0] === 'admin_set_article_status')[1], { p_slug: 'd1', p_status: 'published', p_note: null });
});

test('paging: Older sends (sort_at, id) of the last row; Showing 51-51 of 51; Newer returns; tab switch resets', async () => {
  const [doc, el] = mk();
  const rows = (n, s0) => Array.from({ length: n }, (_, i) => Object.assign({}, E, { id: 100 + s0 + i, slug: 'e' + (s0 + i), title: 'E' + (s0 + i), sort_at: '2031-01-01T00:' + String(59 - (s0 + i) % 60).padStart(2, '0') + ':00+00:00' }));
  const sb = fake(Object.assign({ admin_list_events: (a) => ({ data: { ok: true, rows: a.p_before_at ? rows(1, 50) : rows(50, 0), has_more: !a.p_before_at, counts: { all: 51, upcoming: 51, past: 0, review: 0, cancelled: 0 } }, error: null }) }, ADMIN));
  await C.mount(el, sb, doc, { kind: 'events' });
  assert.match(el.querySelector('.ac-pg').textContent, /Showing 1-50 of 51 · page 1/);
  const btn = (t) => [...el.querySelectorAll('.ac-pager .ac-btn')].find((b) => b.textContent === t);
  btn('Older').click(); await tick(); await tick();
  const c2 = sb.calls.filter((c) => c[0] === 'admin_list_events')[1][1], last = rows(50, 0)[49];
  assert.deepEqual([c2.p_before_at, c2.p_before_id], [last.sort_at, last.id]);
  assert.match(el.querySelector('.ac-pg').textContent, /Showing 51-51 of 51 · page 2/); assert.equal(btn('Older').disabled, true);
  btn('Newer').click(); await tick(); await tick(); assert.equal(el.querySelectorAll('.ac-row').length, 50);
});

test('rapid tab switch: a stale reply never overwrites the latest; a row\'s buttons are disabled while its action is pending and a second click is ignored', async () => {
  let [doc, el] = mk(); let release; const slow = new Promise((r) => { release = r; });
  const sb = fake(Object.assign({ admin_list_events: (a) => (a.p_filter === 'past' ? slow : EL([Object.assign({}, E, { title: 'FRESH CANCELLED' })])) }, ADMIN));
  await C.mount(el, sb, doc, { kind: 'events' });
  [...el.querySelectorAll('.ac-tab')].find((b) => /^Past/.test(b.textContent)).click(); await tick();
  [...el.querySelectorAll('.ac-tab')].find((b) => /^Cancelled/.test(b.textContent)).click(); await tick(); await tick();
  release(EL([Object.assign({}, E, { title: 'STALE PAST' })])); await tick(); await tick();
  assert.match(el.textContent, /FRESH CANCELLED/); assert.doesNotMatch(el.textContent, /STALE PAST/);
  [doc, el] = mk(); let n = 0, rel2; const slow2 = new Promise((r) => { rel2 = r; });
  const sb2 = fake(Object.assign({ admin_list_events: EL([E]), admin_set_event_status: () => { n++; return slow2; } }, ADMIN));
  await C.mount(el, sb2, doc, { kind: 'events' }, () => true);
  const b = () => [...el.querySelectorAll('.ac-row .ac-acts .ac-btn')];
  b()[1].click(); await tick(); assert.ok(b().every((x) => x.disabled)); b()[0].click(); b()[1].click(); await tick(); assert.equal(n, 1);
  rel2(ok); await tick(); await tick(); await tick(); assert.ok(b().every((x) => !x.disabled));
});

test('dashboard wires both admin tabs for admins only', () => {
  assert.match(DASH, /\['events','Events'\],\['articles','Articles'\]/); assert.match(DASH, /ADMIN_PANELS=\{[^}]*events:1[^}]*articles:1/);
  assert.match(DASH, /id="tab-events"/); assert.match(DASH, /id="tab-articles"/); assert.match(DASH, /id="eventsAdminBox"/); assert.match(DASH, /id="articlesAdminBox"/);
  assert.match(DASH, /<script src="\/assets\/js\/kil-admin-content\.js\?v=h[0-9a-f]{8}"><\/script>/);
  assert.match(DASH, /g==='events'\) loadContentAdmin\('eventsAdminBox','events'\)/); assert.match(DASH, /g==='articles'\) loadContentAdmin\('articlesAdminBox','articles'\)/);
});

test('TAGS: an untouched tags box never re-sends (a tag with a comma survives an unrelated edit); a changed box sends one tag per line; negative control: the old comma split would have split it', async () => {
  const [doc, el] = mk();
  const row = { slug: 'live-story', title: 'Live Story', tags: ['rock, roll', 'a'], category: 'Music', featured: false };
  const sb = fake(Object.assign({ admin_list_articles: AL([AR]), admin_get_article: full(row), admin_edit_article: ok }, ADMIN));
  await C.mount(el, sb, doc, { kind: 'articles' }); el.querySelector('.ac-acts .ac-btn').click(); await tick(); await tick();
  let f = el.querySelector('.ac-edit'); const inputs = () => [...f.querySelectorAll('.ac-in')];
  assert.ok(inputs().some((i) => i.value === 'rock, roll\na'), 'rendered one per line, comma intact');
  inputs()[0].value = 'Live Story 2'; submit(f); await tick(); await tick();
  assert.deepEqual(sb.calls.find((c) => c[0] === 'admin_edit_article')[1].p_fields, { title: 'Live Story 2' }, 'tags NOT sent');
  assert.equal(['rock, roll', 'a'].join(', ').split(',').map((t) => t.trim()).length, 3, 'control: the old comma parse turns 2 tags into 3');
  el.querySelector('.ac-acts .ac-btn').click(); await tick(); await tick(); f = el.querySelector('.ac-edit');
  inputs().find((i) => i.value === 'rock, roll\na').value = 'rock, roll\na\n  new  \n'; submit(f); await tick(); await tick();
  assert.deepEqual(sb.calls.filter((c) => c[0] === 'admin_edit_article')[1][1].p_fields, { tags: ['rock, roll', 'a', 'new'] });
});

test('OFF-LIST SELECT: a stored value that is not on the list stays selected and is not sent; picking (none) is an explicit clear; picking a listed value changes it', async () => {
  const [doc, el] = mk();
  const row = { slug: 'pub-night', title: 'Pub Night', age_policy: '16_plus', show_on_explore: true, featured: false };
  const sb = fake(Object.assign({ admin_list_events: EL([E]), admin_get_event: full(row), admin_edit_event: { data: { ok: true, status: 'published' }, error: null } }, ADMIN));
  await C.mount(el, sb, doc, { kind: 'events' }); el.querySelector('.ac-acts .ac-btn').click(); await tick(); await tick();
  let f = el.querySelector('.ac-edit'); const sel = () => f.querySelector('select');
  assert.equal(sel().value, '16_plus'); assert.ok([...sel().options].some((o) => o.value === '16_plus' && /not on the list/.test(o.textContent)));
  [...f.querySelectorAll('.ac-in')][0].value = 'Pub Night 2'; submit(f); await tick(); await tick();
  assert.deepEqual(sb.calls.find((c) => c[0] === 'admin_edit_event')[1].p_fields, { title: 'Pub Night 2' }, 'age policy untouched (control: it used to be sent as null)');
  el.querySelector('.ac-acts .ac-btn').click(); await tick(); await tick(); f = el.querySelector('.ac-edit'); sel().value = ''; submit(f); await tick(); await tick();
  assert.deepEqual(sb.calls.filter((c) => c[0] === 'admin_edit_event')[1][1].p_fields, { age_policy: null }, 'explicit (none) clears');
  el.querySelector('.ac-acts .ac-btn').click(); await tick(); await tick(); f = el.querySelector('.ac-edit'); sel().value = '21_plus'; submit(f); await tick(); await tick();
  assert.deepEqual(sb.calls.filter((c) => c[0] === 'admin_edit_event')[2][1].p_fields, { age_policy: '21_plus' });
  const [d2, e2] = mk();   // an on-list value shows no extra option
  const sb2 = fake(Object.assign({ admin_list_events: EL([E]), admin_get_event: full(Object.assign({}, row, { age_policy: '21_plus' })) }, ADMIN));
  await C.mount(e2, sb2, d2, { kind: 'events' }); e2.querySelector('.ac-acts .ac-btn').click(); await tick(); await tick();
  assert.ok(![...e2.querySelector('select').options].some((o) => /not on the list/.test(o.textContent)));
});

test('SAVE IN FLIGHT: while a save is pending the form buttons are disabled and a second submit is ignored (events, articles); they come back after a refusal', async () => {
  for (const kind of ['events', 'articles']) {
    const [doc, el] = mk(); let n = 0, rel; const slow = new Promise((r) => { rel = r; });
    const name = kind === 'events' ? 'admin_edit_event' : 'admin_edit_article';
    const sb = fake(Object.assign(kind === 'events' ? { admin_list_events: EL([E]), admin_get_event: full({ slug: 'pub-night', title: 'T', show_on_explore: true, featured: false }) }
      : { admin_list_articles: AL([AR]), admin_get_article: full({ slug: 'live-story', title: 'T', tags: [], featured: false }) }, { [name]: () => { n++; return slow; } }, ADMIN));
    await C.mount(el, sb, doc, { kind }); el.querySelector('.ac-acts .ac-btn').click(); await tick(); await tick();
    const f = el.querySelector('.ac-edit'); [...f.querySelectorAll('.ac-in')][0].value = 'T2';
    submit(f); await tick(); assert.ok([...f.querySelectorAll('button')].every((b) => b.disabled), kind + ' buttons disabled'); submit(f); await tick(); assert.equal(n, 1, kind + ' one save only');
    rel({ data: { ok: false, error: 'refused' }, error: null }); await tick(); await tick(); await tick();
    assert.ok([...f.querySelectorAll('button')].every((b) => !b.disabled), kind + ' re-enabled after the refusal'); assert.match(el.querySelector('.ac-msg').textContent, /refused/);
  }
});

test('ROW RACE: while a row\'s form is saving its actions are off (a click is ignored), and while an action runs a save is ignored', async () => {
  const row = { slug: 'pub-night', title: 'Pub Night', venue: 'The Room', city: 'Long Beach', starts_at: '2031-01-02T04:00:00+00:00', featured: false };
  const gate = {}; const hold = (k) => new Promise((res) => { gate[k] = () => res({ data: { ok: true, status: 'published' }, error: null }); });
  /* A: save pending, then a Cancel click */
  let [doc, el] = mk();
  let sb = fake(Object.assign({ admin_list_events: EL([E]), admin_get_event: full(row), admin_edit_event: () => hold('edit'), admin_set_event_status: ok }, ADMIN));
  await C.mount(el, sb, doc, { kind: 'events' }, () => true); el.querySelector('.ac-acts .ac-btn').click(); await tick(); await tick();
  let f = el.querySelector('.ac-edit'); f.querySelectorAll('.ac-in')[0].value = 'Renamed'; submit(f); await tick();
  const cancelBtn = [...el.querySelectorAll('.ac-acts .ac-btn')][1];
  assert.equal(f.getAttribute('aria-busy'), 'true'); assert.equal(cancelBtn.disabled, true, 'the row action is off while the form saves');
  cancelBtn.click(); await tick(); assert.equal(sb.calls.filter((c) => c[0] === 'admin_set_event_status').length, 0, 'a click during a pending save is ignored');
  /* B: action pending, then a Save */
  [doc, el] = mk();
  sb = fake(Object.assign({ admin_list_events: EL([E]), admin_get_event: full(row), admin_edit_event: ok, admin_set_event_status: () => hold('act') }, ADMIN));
  await C.mount(el, sb, doc, { kind: 'events' }, () => true); el.querySelector('.ac-acts .ac-btn').click(); await tick(); await tick();
  f = el.querySelector('.ac-edit'); [...el.querySelectorAll('.ac-acts .ac-btn')][1].click(); await tick();
  f.querySelectorAll('.ac-in')[0].value = 'Renamed'; submit(f); await tick();
  assert.equal(sb.calls.filter((c) => c[0] === 'admin_edit_event').length, 0, 'a save during a pending row action is ignored');
  assert.ok([...f.querySelectorAll('button')].every((b) => b.disabled), 'the form buttons are off while the action runs');
});

test('CAS: a save sends the ORIGINAL values of the changed fields; a stale refusal shows what changed + Reload; FAILS CLOSED when the checked call cannot be made', async () => {
  const row = { slug: 'pub-night', title: 'Pub Night', venue: 'The Room', city: 'Long Beach', starts_at: '2031-01-02T04:00:00+00:00', featured: false, tags: null };
  let [doc, el] = mk();
  const stale = { data: { ok: false, error: 'changed since you opened it', stale: true, fields: ['title'] }, error: null };
  let sb = fake(Object.assign({ admin_list_events: EL([E]), admin_get_event: full(row), admin_edit_event: stale }, ADMIN));
  await C.mount(el, sb, doc, { kind: 'events' }); el.querySelector('.ac-acts .ac-btn').click(); await tick(); await tick();
  let f = el.querySelector('.ac-edit'); f.querySelectorAll('.ac-in')[0].value = 'Renamed'; [...f.querySelectorAll('.ac-in')].pop().checked = true; submit(f); await tick(); await tick();
  assert.deepEqual(sb.calls.find((c) => c[0] === 'admin_edit_event')[1], { p_slug: 'pub-night', p_fields: { title: 'Renamed', featured: true }, p_note: null, p_expected: { title: 'Pub Night', featured: false } });
  assert.match(el.querySelector('.ac-msg').textContent, /Not saved: title was changed by someone else/); const rl = el.querySelector('.ac-msg .ac-reload'); assert.ok(rl, 'Reload offered');
  const before = sb.calls.filter((c) => c[0] === 'admin_list_events').length; rl.click(); await tick(); await tick(); assert.equal(sb.calls.filter((c) => c[0] === 'admin_list_events').length, before + 1, 'Reload re-reads the list');
  assert.ok([...f.querySelectorAll('button')].every((b) => !b.disabled) || !f.isConnected, 'the form is usable again after a refusal');
  /* the database cannot take p_expected: NOTHING is saved unchecked (no retry without it) */
  [doc, el] = mk(); let n = 0;
  sb = fake(Object.assign({ admin_list_events: EL([E]), admin_get_event: full(row), admin_edit_event: (a) => { n++; return 'p_expected' in a ? { data: null, error: { code: 'PGRST202', message: 'Could not find the function public.admin_edit_event(p_expected, p_fields, p_note, p_slug) in the schema cache' } } : { data: { ok: true, status: 'published' }, error: null }; } }, ADMIN));
  await C.mount(el, sb, doc, { kind: 'events' }); el.querySelector('.ac-acts .ac-btn').click(); await tick(); await tick();
  f = el.querySelector('.ac-edit'); f.querySelectorAll('.ac-in')[0].value = 'Renamed'; submit(f); await tick(); await tick(); await tick();
  assert.equal(n, 1, 'one call only, never a second unchecked one'); assert.match(el.querySelector('.ac-msg').textContent, /Couldn't save safely, reload and try again/); assert.doesNotMatch(el.querySelector('.ac-msg').textContent, /Saved/);
  /* tags: the loaded array is what is expected */
  [doc, el] = mk();
  sb = fake(Object.assign({ admin_list_articles: AL([AR]), admin_get_article: full({ slug: 'live-story', title: 'Live Story', category: 'Music', tags: ['a', 'b'], featured: true }), admin_edit_article: ok }, ADMIN));
  await C.mount(el, sb, doc, { kind: 'articles' }); el.querySelector('.ac-acts .ac-btn').click(); await tick(); await tick();
  f = el.querySelector('.ac-edit'); const tg = [...f.querySelectorAll('textarea')].pop(); tg.value = 'a\nb\nc'; submit(f); await tick(); await tick();
  const a = sb.calls.find((c) => c[0] === 'admin_edit_article')[1]; assert.deepEqual([a.p_fields, a.p_expected], [{ tags: ['a', 'b', 'c'] }, { tags: ['a', 'b'] }]);
});

test('Connect: fails closed too, and the category edit says Artist shows publicly once they have an article', async () => {
  const row = { slug: 'nick-doe', display_name: 'Nick Doe', entity_category: 'artist', account_type: 'editorial_artist', status: 'published' };
  const { JSDOM } = require('jsdom'); const doc = new JSDOM('<div id="b"></div>').window.document, el = doc.getElementById('b'); let n = 0;
  const Cn = require(path.join(ROOT, 'assets', 'js', 'kil-admin-connect.js'));
  const sb = fake({ is_admin: ADMIN.is_admin, admin_list_profiles: { data: { ok: true, rows: [row], counts: { all: 1 } }, error: null }, admin_get_profile: full(row), admin_edit_profile: () => { n++; return { data: null, error: { code: 'PGRST202', message: 'Could not find the function' } }; } });
  await Cn.mount(el, sb, doc, { kind: 'profiles' }); el.querySelector('.ac-acts .ac-btn').click(); await tick(); await tick();
  const f = el.querySelector('.ac-edit'); assert.match(f.querySelector('.ac-hint').textContent, /Artist shows publicly once they have an article/);
  f.querySelectorAll('.ac-in')[0].value = 'X'; submit(f); await tick(); await tick();
  assert.equal(n, 1); assert.match(el.querySelector('.ac-msg').textContent, /Couldn't save safely/);
});
