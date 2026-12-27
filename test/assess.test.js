import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { exposure, fill, percentile, preparedness, recommend, themes } from '../assess.js';

const act = (o) => ({ impact: 2, effort: 1, drives: [], ...o });
const mod = { themes: [{ id: 't' }, { id: 'u' }], questions: [{ id: 'a', theme: 't', action: act() }, { id: 'b', theme: 't', action: act({ drives: ['land'] }) }, { id: 'c', theme: 'u', action: act({ effort: 3 }) }] };
const ans = (o) => Object.fromEntries(Object.entries(o).map(([k, value]) => [k, { value }]));

test('percentile is the share of others below, ties count half', () => {
  assert.equal(percentile(3, [1, 2, 3]), 100); assert.equal(percentile(1, [1, 2, 3]), 0); assert.equal(percentile(2, [1, 2, 2, 3]), 50);
});
test('exposure averages what exists, and is absent without figures', () => {
  assert.equal(exposure({ land: { value: 1, pct: 80 }, season: { value: 1, pct: 40 } }).score, 60);
  assert.equal(exposure(undefined), null); assert.equal(exposure({}), null);
});
test("unknown answers widen the range and are never scored as zero", () => {
  const p = preparedness(mod.questions, ans({ a: 3, b: 3, c: 'dk' }));
  assert.deepEqual([p.score, p.low, p.high, p.known, p.answered], [100, 67, 100, 2, 3]);
  assert.equal(preparedness(mod.questions, ans({ a: 3 })).score, null);
  assert.equal(preparedness(mod.questions, {}).score, null);
  assert.equal(themes(mod, ans({ a: 0, b: 3 }))[0].score, 50); assert.equal(themes(mod, {})[0].score, null);
});
test('only weak or unknown answers lead to actions; exposure raises them, effort lowers them', () => {
  const exp = exposure({ land: { value: 1, pct: 90 } });
  const r = recommend(mod, ans({ a: 0, b: 0, c: 0 }), exp);
  assert.deepEqual(r.map((x) => x.id), ['b', 'a', 'c']); assert.equal(r[0].high.length, 1);
  assert.deepEqual(recommend(mod, ans({ a: 3, b: 'dk' })).map((x) => x.id), ['b']);
});
test('facts fill in, and a part without its fact is dropped', () => {
  assert.equal(fill('Start now[[ at {area}]].', { area: 'Port' }), 'Start now at Port.'); assert.equal(fill('Start now[[ at {area}]].', {}), 'Start now.');
});
const file = new URL('../data/private/pressure.json', import.meta.url);
test('the assessment content is complete', { skip: !existsSync(file) && 'private content is not in this copy' }, () => {
  const m = JSON.parse(readFileSync(file)); assert.equal(m.questions.length, 15);
  for (const q of m.questions) {
    assert.ok(m.themes.some((t) => t.id === q.theme)); assert.ok(q.action.drives.every((d) => d in m.measures), q.id);
    const [kind, id] = q.action.tool.split(':');
    assert.ok(kind === 'list' ? m.toolkit.some((t) => t.id === id && t.items) : m.toolkit.find((t) => t.id === kind).parts.some((p) => p.id === id), q.id);
    assert.doesNotMatch(fill(q.action.first, {}), /[{}[\]]|undefined| \./);
  }
});
