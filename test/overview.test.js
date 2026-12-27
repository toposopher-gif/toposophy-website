import test from 'node:test';
import assert from 'node:assert/strict';
import { ahead, alertsFor, holidaysAhead, marketAlerts, serious } from '../overview.js';
import { placeEvents, rankAreas } from '../model.js';
import { adviceByCountry, countriesIn } from '../monitor/travel-rules.js';

const athens = { lat: 37.97, lon: 23.72 };
test('local alerts are those tagged with the country or within 300 km', () => {
  const items = [{ id: 'a', cc: ['GR'], level: 1, time: 1 }, { id: 'b', cc: ['TR'], level: 2, time: 1, lat: 38.4, lon: 26 }, { id: 'c', cc: ['TR'], level: 3, time: 1, lat: 39, lon: 40 }, { id: 'd', level: 3, time: 1 }, { id: 'e', cc: ['GR'], level: 3, time: 1, ended: 2 }];
  assert.deepEqual(alertsFor(items, 'GR', athens).map((i) => i.id), ['b', 'a']);
  assert.deepEqual(serious(alertsFor(items, 'GR')).length, 0);
});
test('visitor markets with a serious alert, biggest first, without the home country', () => {
  const m = [{ code: 'GR', share: 0.5 }, { code: 'DE', share: 0.1 }, { code: 'GB', share: 0.2 }, { code: 'FR', share: 0.1 }];
  const items = ['GR', 'DE', 'GB'].map((c) => ({ cc: [c], level: 2, time: 1 }));
  assert.deepEqual(marketAlerts(items, m, 'GR').map((x) => x.code), ['GB', 'DE']);
});
test('the coming weeks start today, or when the forecast year starts', () => {
  const days = ['2027-01-01', '2027-01-02', '2027-01-03'].map((date) => ({ date }));
  assert.equal(ahead(days, '2026-12-27', 2)[0].date, '2027-01-01');
  assert.equal(ahead(days, '2027-01-03')[0].date, '2027-01-03');
  assert.deepEqual(ahead(days, '2028-01-01'), []);
});
test('school holidays that touch the window, by weight', () => {
  const hol = { DE: { school: [{ start: '2027-02-01', end: '2027-02-05', share: 0.1 }] }, FR: { school: [{ start: '2027-02-06', end: '2027-02-20', share: 1 }] } };
  assert.deepEqual(holidaysAhead([{ code: 'DE', share: 0.5 }, { code: 'FR', share: 0.1 }, { code: 'PL', share: 1 }], hol, '2027-02-03', '2027-02-10').map((m) => m.code), ['FR', 'DE']);
});

const areas = [{ name: 'Old town', town: 'T', lat: 0, lon: 0, share: 60 }, { name: 'Port', town: 'T', lat: 0, lon: 0.02, share: 20 }];
const venues = { square: { name: 'Square', lat: 0, lon: 0.021 }, fair: { name: 'Fair', lat: 0.03, lon: 0 }, airport: { name: 'Airport hall', lat: 0.2, lon: 0 } };
const ev = (name, at, more) => ({ name, at, start: '2027-05-01', end: '2027-05-02', ...more });
const day = (events = []) => ({ date: '2027-05-01', events });
test('a venue joins the nearest area, stands alone, or is too far for the map', () => {
  const { events, spots } = placeEvents([ev('Run', ['square']), ev('Expo', ['fair']), ev('Arms', ['airport']), ev('Party')], venues, areas);
  assert.deepEqual(events.map((e) => e.areas), [['Port'], ['Fair'], ['Airport hall'], []]);
  assert.deepEqual(spots.map((s) => [s.name, s.far]), [['Fair', 0], ['Airport hall', 22]]);
});
test('big events move their place up, small ones do not', () => {
  const order = (list, own) => { const p = placeEvents(list, venues, areas); return rankAreas(areas, day(own), p.events, p.spots).map((a) => a.name); };
  assert.deepEqual(order([ev('Run', ['square'], { mass: true })]), ['Port', 'Old town']);
  assert.deepEqual(order([ev('Talk', ['square'])]), ['Old town', 'Port']);
  assert.deepEqual(order([ev('Expo', ['fair'], { known: { people: 50000 } })]), ['Fair', 'Old town', 'Port']);
  assert.deepEqual(order([ev('Meeting', ['fair'])]), ['Old town', 'Port', 'Fair']);
  assert.deepEqual(order([ev('Talk', ['square'])], [{ name: 'Talk', people: 500 }]), ['Port', 'Old town']);
  assert.deepEqual(order([ev('Run', ['square'], { mass: true, start: '2027-05-02' })]), ['Old town', 'Port']);
});
test('country names inside longer names are not counted', () => {
  assert.deepEqual([...countriesIn('Port Moresby, Papua New Guinea')], ['PG']);
  assert.deepEqual([...countriesIn('Carlsbad, New Mexico')], []);
});
test('advice lists every government once, warnings or not', () => {
  const r = adviceByCountry([{ code: 'GR', source: 'UK', rank: 0, says: 'None' }, { code: 'PS', source: 'US', rank: 3, says: 'x' }, { code: 'PS', source: 'US', rank: 2, says: 'y' }]);
  assert.equal(r.GR.length, 1); assert.deepEqual(r.PS.map((x) => x.rank), [2]);
});
