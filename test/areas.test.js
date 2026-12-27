import test from 'node:test';
import assert from 'node:assert/strict';
import { findAreas, rankCorrelation, visitable } from '../scripts/areas.mjs';
import { cleanEvent, parseEvents, rankAreas, toCsv } from '../model.js';

test('sights and stays within walking distance form one area, half the score each', () => {
  const p = (name, lat, pull) => ({ name, town: 'T', lat, lon: 0, pull });
  const out = findAreas([p('Small', 0.001, 10), p('Big', 0, 70), p('Far', 0.05, 20)], [{ lat: 0, lon: 0, reviews: 40 }, { lat: 0.05, lon: 0, reviews: 60 }]);
  assert.deepEqual(out.map((a) => [a.name, a.sights, a.stays, a.share]), [['Big and Small', 80, 40, 60], ['Far', 20, 60, 40]]);
});
test('without stay data the sights carry the whole score', () => {
  const [a] = findAreas([{ name: 'A', town: 'T', lat: 0, lon: 0, pull: 5 }]);
  assert.deepEqual([a.share, a.stays], [100, null]);
});
test('things a visitor cannot walk into are left out', () => {
  assert.equal(visitable(['art museum']), true);
  assert.equal(visitable(['destroyed building or structure', 'palace']), false);
  assert.equal(visitable(['historical country']), false);
  assert.equal(visitable(['regulated market', 'stock exchange']), false);
  assert.equal(visitable(['university']), false);
  assert.equal(visitable(['Roman amphitheatre', 'historical civil building museum', 'stadium']), true); // Colosseum
  assert.equal(visitable(['event venue', 'urban park']), true); // Tuileries Garden
  assert.equal(visitable(['national museum', 'organization']), true);
});
test('rank correlation', () => {
  assert.equal(rankCorrelation([1, 2, 3], [10, 20, 90]), 1);
  assert.equal(rankCorrelation([1, 2, 3], [3, 2, 1]), -1);
});
test('an area with an event that day comes first', () => {
  const areas = [{ name: 'A', share: 60 }, { name: 'B', share: 5 }];
  assert.deepEqual(rankAreas(areas, { events: [] }).map((a) => a.name), ['A', 'B']);
  assert.deepEqual(rankAreas(areas, { events: [{ area: 'B', people: 500 }] }).map((a) => a.name), ['B', 'A']);
});
test('the area survives a CSV round trip and stays optional', () => {
  const { event } = cleanEvent({ start: '2027-05-01', name: 'Fair', people: '100', area: 'Plaka' });
  assert.deepEqual(parseEvents(toCsv([event])).events, [event]);
  assert.equal('area' in parseEvents('start,name,people\n2027-05-01,X,5').events[0], false);
});
