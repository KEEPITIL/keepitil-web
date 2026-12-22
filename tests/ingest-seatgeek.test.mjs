// ingest-seatgeek buildRow: SeatGeek's time_tbd is stored as features.time_tbd (the site shows the date only for it). Run: node --test tests/ingest-seatgeek.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { buildRow, pickImage, DEFAULT_PLACEHOLDER_COVER } from '../supabase/functions/ingest-seatgeek/ingest.mjs';

const ev = (extra) => Object.assign({ title: 'Night', venue: { name: 'Hall' }, datetime_utc: '2026-12-21T11:30:00', url: 'https://seatgeek.com/night-tickets/x-2026-12-21-3-30-am/concert/1' }, extra);
const NOW = '2026-12-21T00:00:00.000Z';

test('time_tbd true: features.time_tbd is true and the other features are kept', () => {
  const r = buildRow(ev({ time_tbd: true }), 'Los Angeles', null, NOW);
  assert.equal(r.features.time_tbd, true);
  assert.equal(r.features.cover_source, 'placeholder'); assert.equal(r.features.ingested_at, NOW);
});
test('time_tbd false: no time_tbd key (a real time is never flagged)', () => {
  const r = buildRow(ev({ time_tbd: false }), 'Los Angeles', null, NOW);
  assert.equal('time_tbd' in r.features, false);
});
test('time_tbd missing: no time_tbd key, row otherwise unchanged', () => {
  const r = buildRow(ev({}), 'Los Angeles', { url: 'https://seatgeekimages.com/a.jpg', source: 'performer' }, NOW);
  assert.equal('time_tbd' in r.features, false);
  assert.deepEqual(r.features, { cover_source: 'performer', ingested_at: NOW });
  assert.equal(r.status, 'published'); assert.equal(r.source, 'seatgeek');
});

// 2026-12-21 Muse/Joe: SeatGeek events never carry SeatGeek art; every one gets the plain branded placeholder card.
const withArt = ev({ performers: [{ images: { huge: 'https://seatgeekimages.com/performers-landscape/huge.jpg', large: 'https://seatgeekimages.com/l.jpg' }, image: 'https://seatgeekimages.com/i.jpg' }], venue: { name: 'Hall', image_url: 'https://seatgeekimages.com/venue.jpg' } });
test('pickImage ignores performer and venue art: always null', () => {
  assert.equal(pickImage(withArt), null);
  assert.equal(pickImage(ev({ performers: [{ image: 'https://seatgeekimages.com/i.jpg' }] })), null);
  assert.equal(pickImage(ev({ venue: { name: 'Hall', image_url: 'https://seatgeekimages.com/venue.jpg' } })), null);
  assert.equal(pickImage(null), null); assert.equal(pickImage({}), null);
});
test('an event that comes with SeatGeek art is written with the branded placeholder, never the SeatGeek image', () => {
  const r = buildRow(withArt, 'Los Angeles', pickImage(withArt), NOW);
  assert.equal(r.cover_url, DEFAULT_PLACEHOLDER_COVER); assert.equal(r.features.cover_source, 'placeholder');
  assert.doesNotMatch(JSON.stringify(r), /seatgeekimages/);
  assert.equal(r.status, 'published');
});
test('NEGATIVE CONTROL: the old picker (performer then venue) would have leaked the art, and the test catches it', () => {
  const old = (e) => { for (const p of e?.performers ?? []) { const u = p?.images?.huge || p?.images?.large || p?.images?.banner || p?.image; if (u && u.startsWith('http')) return { url: u, source: 'performer' }; } const v = e?.venue?.image_url; return v && v.startsWith('http') ? { url: v, source: 'venue' } : null; };
  assert.match(JSON.stringify(buildRow(withArt, 'Los Angeles', old(withArt), NOW)), /seatgeekimages/);
});
