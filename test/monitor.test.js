import test from 'node:test';
import assert from 'node:assert/strict';
import { mergeQuakes, outages, status, originOf, saysExploited, health, flaw } from '../monitor/rules.js';

// Made-up reports, for testing only.
const q = (source, origin, mag, over = {}) => ({ source, origin, mag, time: 1e12, lat: 10, lon: 20, place: 'Testland', url: 'https://example.com', ...over });

test('a repeated reading is not a second confirmation', () => {
  const [e] = mergeQuakes([q('USGS', 'USGS', 5.5), q('EMSC', originOf('NEIC'), 5.5), q('GDACS', originOf('NEIC'), 5.5)]);
  assert.equal(e.claims.length, 3);
  assert.equal(e.status, 'single');
});
test('two agencies confirm, and a large gap in size is flagged', () => {
  assert.equal(mergeQuakes([q('USGS', 'USGS', 5.5), q('GFZ', 'GFZ', 5.1)])[0].status, 'confirmed');
  assert.equal(mergeQuakes([q('USGS', 'USGS', 5.9), q('GFZ', 'GFZ', 5.1)])[0].status, 'differ');
});
test('EMSC confirms the quake but not its size', () => {
  assert.equal(mergeQuakes([q('USGS', 'USGS', 5.9), q('EMSC', 'EMSC', 5.1)])[0].status, 'confirmed');
});
test('separate earthquakes stay separate', () => {
  assert.equal(mergeQuakes([q('USGS', 'USGS', 5.5), q('GFZ', 'GFZ', 5.5, { time: 1e12 + 120e3 })]).length, 2);
  assert.equal(mergeQuakes([q('USGS', 'USGS', 5.5), q('GFZ', 'GFZ', 5.5, { lat: 14 })]).length, 2);
  assert.equal(mergeQuakes([q('USGS', 'USGS', 5.5), q('USGS', 'USGS', 5.2, { time: 1e12 + 30e3 })]).length, 2);
});
test('quake level follows the disaster alert', () => {
  assert.equal(mergeQuakes([q('USGS', 'USGS', 5.5), q('GDACS', 'USGS', 5.5, { alert: 'Orange' })])[0].level, 2);
  assert.equal(mergeQuakes([q('USGS', 'USGS', 7.2)])[0].level, 2);
});
test('mass simultaneous outages count as a measuring fault', () => {
  const now = 2e12, start = 2e9 - 7200;
  const row = (c, datasource = 'bgp', s = start) => ({ location: `country/${c}`, location_name: c, datasource, start: s, duration: 7200 });
  const mass = Array.from({ length: 12 }, (_, i) => row(`M${i}`));
  const r = outages([...mass, row('AA', 'bgp', start - 60), row('AA', 'merit-nt', start - 90), { ...row('BB', 'bgp', start - 5), duration: 300 }], now);
  assert.equal(r.faulty, 12);
  assert.deepEqual(r.items.map((i) => [i.title, i.level, i.status]), [['AA', 2, 'single']]);
});
test('attack wording', () => {
  assert.ok(saysExploited('as exploited in the wild in December 2026'));
  assert.ok(!saysExploited('There are no reports of it being exploited in the wild'));
  const kev = { cveID: 'CVE-1', vendorProject: 'A', product: 'B', dateAdded: '2026-12-01', shortDescription: '' };
  assert.equal(flaw(kev, { sourceIdentifier: 'x', descriptions: [{ lang: 'en', value: 'Bad.' }], metrics: {} }, 0.5).status, 'single');
  assert.equal(flaw(kev, { sourceIdentifier: 'x', descriptions: [{ lang: 'en', value: 'Exploited in the wild.' }], metrics: {} }).status, 'confirmed');
});
test('source health', () => {
  assert.equal(health({ error: 'x' }, 0), 'failed');
  assert.equal(health({ maxHours: 1, asOf: 0 }, 2 * 36e5), 'stale');
  assert.equal(health({ maxHours: 1, asOf: 0 }, 36e5), 'ok');
  assert.equal(status([{ origin: 'a' }]), 'single');
});
