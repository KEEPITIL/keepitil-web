// ingest-seatgeek buildRow: SeatGeek's time_tbd is stored as features.time_tbd (the site shows the date only for it). Run: node --test tests/ingest-seatgeek.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { buildRow } from '../supabase/functions/ingest-seatgeek/ingest.mjs';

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
