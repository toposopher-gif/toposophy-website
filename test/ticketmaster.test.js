import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { tidy, AREAS } from '../scripts/ticketmaster.mjs';

// Made-up listings, for testing only.
const listing = (over = {}, start = {}, status = 'onsale') => ({
  name: 'Band - VIP package', url: 'https://example.com/1',
  dates: { start: { localDate: '2027-06-05', ...start }, status: { code: status } },
  classifications: [{ segment: { name: 'Music' } }],
  _embedded: { venues: [{ name: 'Arena' }], attractions: [{ name: 'Band' }] }, ...over,
});

test('repeat listings for one show are merged', () => {
  assert.deepEqual(tidy([listing(), listing({ name: 'Band' })]), [{ name: 'Band', date: '2027-06-05', venue: 'Arena', kind: 'Music', url: 'https://example.com/1' }]);
});

test('cancelled, undated and unsafe listings are dropped', () => {
  assert.deepEqual(tidy([listing({}, {}, 'cancelled'), listing({}, { localDate: undefined }), listing({}, { dateTBA: true }), listing({ url: 'javascript:alert(1)' })]), []);
});

test('every destination has a search area', async () => {
  const { destinations } = JSON.parse(await readFile(new URL('../data/planner.json', import.meta.url)));
  assert.deepEqual(destinations.map((d) => d.id).sort(), Object.keys(AREAS).sort());
});
