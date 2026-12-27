import test from 'node:test';
import assert from 'node:assert/strict';
import { advice, airports, codeOf, countriesIn, outbreaks, rss, weather } from '../monitor/travel-rules.js';

// Made-up reports, for testing only.
const r = (source, rank, over = {}) => ({ code: 'AF', source, rank, says: '', url: 'https://example.com', time: 1, ...over });
test('two governments confirm travel advice, one does not', () => {
  assert.deepEqual(advice([r('A', 3), r('B', 3), r('C', 0)]).map((i) => [i.level, i.status]), [[3, 'confirmed']]);
  assert.deepEqual(advice([r('A', 3), r('B', 0)]).map((i) => [i.level, i.status]), [[2, 'single']]);
  assert.deepEqual(advice([r('A', 0), r('B', 0)]), []);
});
test('one government listing two parts of a territory counts once', () => {
  assert.equal(advice([r('A', 3), r('A', 2)])[0].status, 'single');
});
test('country names resolve, and similar names stay apart', () => {
  assert.deepEqual(['Burma', 'The Gambia', "Cote d'Ivoire", 'Türkiye', 'Democratic Republic of the Congo'].map(codeOf), ['MM', 'GM', 'CI', 'TR', 'CD']);
  assert.deepEqual([...countriesIn('Cases in Nigeria')], ['NG']);
  assert.deepEqual([...countriesIn('Democratic Republic of the Congo')], ['CD']);
});
const o = (source, title, over = {}) => ({ source, title, text: '', time: 2, url: 'https://example.com/x', ...over });
test('the same disease in the same country is one outbreak, elsewhere it is not', () => {
  assert.equal(outbreaks([o('WHO', 'Nipah - India'), o('US CDC', 'Nipah in India', { rank: 1 })])[0].status, 'confirmed');
  assert.equal(outbreaks([o('WHO', 'Yellow fever - Brazil'), o('US CDC', 'Yellow fever in Ghana')]).length, 2);
});
test('closures for private aircraft are ignored, ground stops are kept', () => {
  const out = airports('<Airport><ARPT>LAX</ARPT><Reason>AD AP CLSD TO NON SKED TRANSIENT GA ACFT</Reason></Airport><Airport><ARPT>ABC</ARPT><Reason>SNOW</Reason><Reopen>noon</Reopen></Airport><Program><ARPT>JFK</ARPT><Reason>thunderstorms</Reason><End_Time>5pm</End_Time></Program>', 1);
  assert.deepEqual([out.ignored, out.items.map((i) => [i.title.slice(0, 3), i.level])], [1, [['JFK', 2], ['ABC', 2]]]);
});
test('weather: only current orange and red warnings, grouped', () => {
  const now = Date.parse('2027-01-02T00:00Z');
  const e = (title, expires) => `<entry><cap:onset>2027-01-01T00:00:00Z</cap:onset><cap:expires>${expires}</cap:expires><cap:message_type>Alert</cap:message_type><cap:status>Actual</cap:status><title>${title}</title></entry>`;
  const xml = e('Orange Wind Warning issued for Greece - A', '2027-01-03T00:00:00Z') + e('Orange Wind Warning issued for Greece - B', '2027-01-03T00:00:00Z') + e('Yellow Rain Warning issued for Greece - A', '2027-01-03T00:00:00Z') + e('Red Rain Warning issued for Greece - A', '2027-01-01T12:00:00Z');
  const out = weather([{ slug: 'greece', xml }], now);
  assert.deepEqual(out.map((i) => [i.title, i.detail, i.level]), [['Greece: wind', 'Orange warning for 2 areas', 2]]);
});
test('feed text is cleaned', () => {
  assert.deepEqual(rss('<item><title>C&#244;te &amp; x</title><link>https://a.b/c</link><description><![CDATA[<p>Hi</p>]]></description><pubDate>Fri, 04 Dec 2026 17:36:21 +0100</pubDate></item>')[0], { title: 'Côte & x', url: 'https://a.b/c', text: 'Hi', time: Date.parse('2026-12-04T16:36:21Z') });
});
