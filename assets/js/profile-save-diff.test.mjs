/*
 * Profile save sends CHANGED columns only (assets/js/pages/profile-main.js: kilProfileDiff).
 * The helper block is sliced out of the real file and run in a node:vm context.
 */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import vm from 'node:vm';

const SRC = readFileSync(new URL('./pages/profile-main.js', import.meta.url), 'utf8');
const a = SRC.indexOf('var EP_SNAP=null;');
const b = SRC.indexOf('function saveEditProfile(){');
assert.ok(a > 0 && b > a, 'diff helpers not found');
const ctx = vm.createContext({ JSON, Object, Array, String });
vm.runInContext(SRC.slice(a, b), ctx);
const { kilProfileDiff, kilProfileSnapshot } = ctx;
const J = (v) => JSON.parse(JSON.stringify(v));

const PROFILE = {
  name: 'Nova', handle: 'nova', location: 'LA', bio: 'hi', tagline: null, pronouns: '', about: null,
  links: ['https://a.test', 'ftp://odd', 'https://b.test', 'https://c.test', 'https://d.test', 'https://e.test', 'https://f.test'],
  links_label: null, badges: null, account_type: 'editorial_artist', avatar: 'https://x/a.jpg', cover: '', cover_mobile: null,
  socials: { instagram: 'ig', soundcloud: '', tiktok: '', website: '', youtube: 'yt' }, highlights: null, entity_category: 'artist'
};
// what the untouched form would build
const untouched = () => ({
  display_name: 'Nova', handle: 'nova', location: 'LA', bio: 'hi', tagline: null, pronouns: '', about: null,
  links: ['https://a.test', 'https://b.test', 'https://c.test', 'https://d.test', 'https://e.test'], links_label: null,
  badges: ['Member'], account_type: 'editorial_artist', avatar_url: 'https://x/a.jpg', cover_url: '', cover_mobile_url: null,
  socials: { instagram: 'ig', soundcloud: '', tiktok: '', website: '' }, highlights: [], entity_category: 'artist'
});

test('an untouched save sends nothing', () => {
  assert.deepEqual(J(kilProfileDiff(untouched(), kilProfileSnapshot(PROFILE))), {});
});
test('a blank account type never overwrites the stored one', () => {
  const m = untouched(); m.account_type = null;
  assert.equal('account_type' in kilProfileDiff(m, kilProfileSnapshot(PROFILE)), false);
});
test('editing only the bio sends only the bio', () => {
  const m = untouched(); m.bio = 'new bio';
  assert.deepEqual(J(kilProfileDiff(m, kilProfileSnapshot(PROFILE))), { bio: 'new bio' });
});
test('editing one social keeps the members the form has no box for', () => {
  const m = untouched(); m.socials.tiktok = 'tt';
  const d = J(kilProfileDiff(m, kilProfileSnapshot(PROFILE)));
  assert.deepEqual(d, { socials: { instagram: 'ig', soundcloud: '', tiktok: 'tt', website: '', youtube: 'yt' } });
});
test('changing the account type to a real option is sent', () => {
  const m = untouched(); m.account_type = 'venue';
  assert.deepEqual(J(kilProfileDiff(m, kilProfileSnapshot(PROFILE))), { account_type: 'venue' });
});
test('removing a link is sent; badges changes are sent', () => {
  const m = untouched(); m.links = m.links.slice(0, 2); m.badges = ['Member', 'Staff'];
  const d = J(kilProfileDiff(m, kilProfileSnapshot(PROFILE)));
  assert.deepEqual(d, { links: ['https://a.test', 'https://b.test'], badges: ['Member', 'Staff'] });
});
test('null and empty text count as the same value', () => {
  const m = untouched(); m.tagline = ''; m.about = ''; m.pronouns = null;
  assert.deepEqual(J(kilProfileDiff(m, kilProfileSnapshot(PROFILE))), {});
});

test('a stored empty badges list is not rewritten on an untouched save (neither [] nor Member)', () => {
  const stored = { ...PROFILE, badges: [] };
  for (const built of [null, ['Member']]) {
    const m = untouched(); m.badges = built;
    assert.equal('badges' in kilProfileDiff(m, kilProfileSnapshot(stored)), false, J(built));
  }
});
test('a real badge change is still sent', () => {
  const m = untouched(); m.badges = ['Staff'];
  assert.deepEqual(J(kilProfileDiff(m, kilProfileSnapshot({ ...PROFILE, badges: [] }))), { badges: ['Staff'] });
});
