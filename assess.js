// Scoring for an assessment: exposure from open data, preparedness from the client's answers,
// and the recommendations that follow. Pure functions. The questions and actions are data, so
// another function (health check, marketing readiness) can use the same code.

// Share of the other values that are lower, 0 to 100. Ties count half.
export function percentile(v, all) {
  const below = all.filter((x) => x < v).length, same = all.filter((x) => x === v).length - 1;
  return all.length > 1 ? ((below + Math.max(0, same) / 2) / (all.length - 1)) * 100 : 50;
}
const mean = (l) => l.reduce((a, b) => a + b, 0) / l.length;

// Equal weight for each measure of pressure today. Season and growth are context: they shape the
// advice but not the score, so steady all-year demand can't hide crowding. No figures, no score.
export function exposure(area, context = {}) {
  const list = (o, scored) => Object.entries(o ?? {}).map(([id, p]) => ({ id, ...p, scored })), parts = list(area?.parts, true);
  return parts.length ? { score: Math.round(mean(parts.map((p) => p.pct))), parts: [...parts, ...list(context, false)], standout: parts.filter((p) => p.pct >= 90).sort((a, b) => b.pct - a.pct)[0] ?? null } : null;
}
export const band = (score) => (score >= 70 ? 2 : score >= 40 ? 1 : 0);

export const MAX = 3; // answers run from 0 (no) to 3 (in place). 'dk' is don't know.
const known = (a) => Number.isInteger(a) && a >= 0 && a <= MAX;

// Unanswered and "don't know" are left out of the score and shown as a range:
// low if they all turned out to be "no", high if they were all in place.
export function preparedness(questions, answers = {}, need = Math.ceil(questions.length * 2 / 3)) {
  const vals = questions.map((q) => answers[q.id]?.value), got = vals.filter(known), sum = got.reduce((a, b) => a + b, 0), top = questions.length * MAX, gaps = questions.length - got.length;
  return { known: got.length, answered: vals.filter((v) => known(v) || v === 'dk').length, total: questions.length, need: Math.max(0, need - got.length),
    score: got.length >= Math.max(1, need) ? Math.round(mean(got) / MAX * 100) : null, low: Math.round(sum / top * 100), high: Math.round((sum + gaps * MAX) / top * 100) };
}
export const themes = (mod, answers) => mod.themes.map((t) => ({ ...t, ...preparedness(mod.questions.filter((q) => q.theme === t.id), answers, 1) }));

// One action for each weak answer, best value first: the size of the gap, times impact, raised
// when open data shows the matching exposure is high, divided by effort. "Don't know" counts as half a gap.
export function recommend(mod, answers = {}, exp = null) {
  return mod.questions.map((q) => {
    const v = answers[q.id]?.value;
    if (v !== 'dk' && !(known(v) && v < MAX)) return null;
    const drivers = (exp?.parts ?? []).filter((p) => q.action.drives.includes(p.id));
    const gap = v === 'dk' ? 0.5 : (MAX - v) / MAX;
    const high = drivers.filter((p) => band(p.pct) === 2);
    return { ...q.action, id: q.id, theme: q.theme, value: v, high, rank: gap * q.action.impact * (1 + (drivers.length ? mean(drivers.map((p) => p.pct)) / 100 : 0.5)) / Math.sqrt(q.action.effort) };
  }).filter(Boolean).sort((a, b) => b.rank - a.rank);
}

// Fills {week}, {area} and so on. A part in [[double brackets]] is dropped when its fact is missing.
export function fill(text, facts) {
  const put = (s) => s.replace(/\{(\w+)\}/g, (_, k) => facts[k] ?? '');
  return put(text.replace(/\[\[(.*?)\]\]/g, (_, s) => ([...s.matchAll(/\{(\w+)\}/g)].every((m) => facts[m[1]]) ? s : ''))).replace(/ +/g, ' ').trim();
}
