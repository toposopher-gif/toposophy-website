import { $, download, el, plural, store } from './dom.js';
import { band, exposure, fill, preparedness, recommend, themes } from './assess.js';

// An assessment view: questions, results with actions, and the toolkit. The module's content is
// data, so another function can reuse this. The shell calls init once, then show for each place.
let mod, bench, place = null, tab = '', all = false, lastPlace = '', changed = () => {};
const EXPOSURE = ['Lower', 'Moderate', 'High'], READY = ['Early stage', 'Partly ready', 'Well prepared'];
const STATUS = ['To do', 'In progress', 'Done'];
const key = (p) => `do:check:${mod.id}:${p}`;
const load = (p) => ({ answers: {}, plan: {}, ticks: {}, history: [], ...store.get(key(p), {}) });
const save = (s) => { store.set(key(place.id), s); changed(); };
const btn = (text, onclick, className = '') => Object.assign(el('button', { type: 'button', textContent: text, className }), { onclick });
const answerText = (v) => (v === 'dk' ? "Don't know" : mod.scale[v]);
const niceDate = (s) => new Intl.DateTimeFormat('en-GB', { timeZone: 'UTC', day: 'numeric', month: 'short', year: 'numeric' }).format(Date.parse(s));

export function init(m, b, onChange) { mod = m; bench = b; changed = onChange; }
export const ready = () => !!mod;

// The scores and open actions for one place. Also used by the overview.
export function result(id) {
  const s = load(id), b = bench?.destinations[id], area = b?.areas.find((a) => a.id === s.area) ?? b?.areas[0], exp = area ? { ...exposure(area, b.context), area } : null, prep = preparedness(mod.questions, s.answers);
  return { exp, prep, actions: recommend(mod, s.answers, exp).map((a) => ({ ...a, status: s.plan[a.id]?.status ?? 0, who: s.plan[a.id]?.owner ?? '' })) };
}
function reading({ exp, prep }) {
  if (prep.score === null) return `Answer ${plural(prep.need, 'more question')} to get a preparedness score. "Don't know" doesn't count towards it.`;
  const p = band(prep.score), e = exp && band(exp.score);
  if (!exp) return `${READY[p]}. There is no open-data comparison for this place, so only your answers are scored.`;
  return [
    ['Pressure is lower than in most EU tourist areas, so there is time to build the basics.', 'Pressure is building and few measures are in place. Start with the quick actions.', 'High pressure with few measures in place. This is the most urgent combination.'],
    ['Lower pressure and a reasonable start. Close the weakest gaps.', 'Pressure and preparation are roughly in step. Close the weakest gaps before peak season.', 'High pressure and only part of the response in place. Finish what has been started.'],
    ['Well prepared for the pressure you have. Keep the plan up to date.', 'Well prepared. Check the plan works on a busy day.', 'High pressure, but well prepared. Test the plan and report results.'],
  ][p][e];
}

const meter = (name, score, label, note, range) => {
  const track = el('div', { className: 'track' }); if (range) { const r = el('i', { className: 'range' }); r.style.left = `${range[0]}%`; r.style.width = `${range[1] - range[0]}%`; track.append(r); }
  if (score !== null) { const i = el('b'); i.style.left = `${score}%`; track.append(i); }
  return el('div', { className: 'meter' }, el('h3', { textContent: name }), el('p', { className: 'big' }, score === null ? '–' : String(score), el('small', { textContent: score === null ? ' not enough answers' : ` of 100. ${label}` })), track, el('p', { className: 'muted', textContent: note }));
};
export function meters(r) {
  const { exp, prep } = r;
  return el('div', { className: 'meters' },
    exp ? meter('Exposure', exp.score, EXPOSURE[band(exp.score)], `${exp.area.name}. From open data: higher means more pressure than in other EU tourist areas.`) : null,
    meter('Preparedness', prep.score, READY[band(prep.score ?? 0)], prep.known === prep.total ? 'From your answers. Higher is better.' : `From ${prep.known} of ${prep.total} answers. The shaded range, ${prep.low} to ${prep.high}, is where the rest could take it.`, prep.known === prep.total ? null : [prep.low, prep.high]));
}

function questions(root, s) {
  const progress = el('p', { className: 'muted', role: 'status' }), next = btn('See results and actions', () => { tab = 'results'; draw(true); }, 'main');
  const count = () => { const p = preparedness(mod.questions, s.answers); progress.textContent = `${p.answered} of ${p.total} answered. Saved in this browser only.`; };
  root.append(el('p', { textContent: `Answer for ${place.name}. It's best done with the people who run busy days, and takes about 15 minutes.` }));
  for (const t of mod.themes) {
    root.append(el('h2', { textContent: t.name }));
    for (const q of mod.questions.filter((x) => x.theme === t.id)) {
      const f = el('fieldset', { className: 'ask' }, el('legend', { textContent: q.text }), el('p', { className: 'muted', textContent: `In place means: ${q.yes}` }));
      const opts = el('div', { className: 'opts' });
      for (const v of [...mod.scale.keys(), 'dk']) {
        const i = el('input', { type: 'radio', name: `q-${q.id}`, checked: s.answers[q.id]?.value === v });
        i.onchange = () => { s.answers[q.id] = { ...s.answers[q.id], value: v }; save(s); count(); };
        opts.append(el('label', {}, i, el('span', { textContent: answerText(v) })));
      }
      const note = el('input', { type: 'text', maxLength: 300, value: s.answers[q.id]?.note ?? '', placeholder: 'For example, a document or a contact' });
      note.onchange = () => { s.answers[q.id] = { ...s.answers[q.id], note: note.value.trim() }; save(s); };
      f.append(opts, el('details', { open: !!note.value }, el('summary', { textContent: 'Add evidence' }), el('label', {}, 'Evidence or note', note)));
      root.append(f);
    }
  }
  count(); root.append(progress, next);
}

function actionItem(a, i, s) {
  const st = el('select', {}, ...STATUS.map((t, v) => el('option', { value: v, textContent: t }))); st.value = a.status;
  st.onchange = () => { s.plan[a.id] = { ...s.plan[a.id], status: +st.value }; save(s); };
  const who = el('input', { type: 'text', maxLength: 80, value: a.who, placeholder: a.owner });
  who.onchange = () => { s.plan[a.id] = { ...s.plan[a.id], owner: who.value.trim() }; save(s); };
  const because = `You answered "${answerText(a.value)}"${a.high.length ? `, and ${a.high.map((p) => mod.measures[p.id].high).join(' and ')}` : ''}.`;
  return el('li', {}, el('h3', { textContent: `${i + 1}. ${a.title}` }), el('p', { textContent: `${because} ${a.why}` }), el('p', {}, el('strong', { textContent: 'First step: ' }), fill(a.first, place.facts)),
    el('div', { className: 'do' }, el('span', { textContent: a.when }), el('label', {}, 'Status ', st), el('label', {}, 'Owner ', who), btn(`Open ${toolName(a.tool)}`, () => openTool(a.tool), 'plain')));
}
const toolName = (ref) => { const t = mod.toolkit.find((x) => x.id === ref.split(':')[ref.startsWith('list:') ? 1 : 0]); return `${t.kind.toLowerCase()}: ${t.name}`; };
function openTool(ref) { tab = 'toolkit'; draw(); const n = $(`tool-${ref.replace(':', '-')}`); n.scrollIntoView(); n.focus({ preventScroll: true }); }

// Destinations with several local areas let the person choose theirs. The strongest comes first.
function areaPicker(s) {
  const list = bench.destinations[place.id].areas;
  if (list.length < 2) return el('p', {}, el('strong', { textContent: 'Area: ' }), list[0].name);
  const pick = el('select', { id: 'localarea' }, ...list.map((a) => el('option', { value: a.id, textContent: `${a.name}: ${exposure(a).score}` }))); pick.value = result(place.id).exp.area.id;
  pick.onchange = () => { s.area = pick.value; save(s); draw(); $('localarea').focus(); };
  return el('p', {}, el('label', { htmlFor: 'localarea', textContent: 'Your local area ' }), pick);
}

function results(root, s) {
  const r = result(place.id), { exp, prep, actions } = r, open = actions.filter((a) => a.status < 2), done = actions.length - open.length;
  root.append(meters(r), el('p', { className: 'reading', textContent: reading(r) }));
  if (exp) {
    root.append(el('h2', { textContent: 'Where the exposure score comes from' }), el('p', { className: 'muted', textContent: `Eurostat figures for ${bench.year}, compared with the ${bench.peers} EU areas that have at least 1 million nights a year. The score is the average of the first three positions, equally weighted. Day visitors are not counted, and one street or square can be far busier than the area as a whole.${mod.caveats[place.id] ? ` ${mod.caveats[place.id]}` : ''}` }),
      areaPicker(s), exp.standout ? el('p', {}, el('strong', { textContent: 'Stands out: ' }), `${mod.measures[exp.standout.id].name.toLowerCase()}, higher than in ${exp.standout.pct === 100 ? 'nearly all' : `${exp.standout.pct}% of`} tourist areas.`) : null,
      el('div', { className: 'scroll' }, el('table', {}, el('thead', {}, el('tr', {}, ...['Measure', 'Value', 'Higher than'].map((t) => el('th', { textContent: t })))), el('tbody', {}, ...exp.parts.map((p) => el('tr', {}, el('td', { textContent: mod.measures[p.id].name }), el('td', { textContent: value(p) }), el('td', { textContent: `${p.pct === 100 ? 'Nearly all' : `${p.pct}% of`} ${p.scored ? 'tourist areas' : 'EU regions. Not in the score'}` }))),
        ...(exp.parts.length < Object.keys(mod.measures).length ? [el('tr', {}, el('td', { colSpan: 3, textContent: `Not available here: ${Object.keys(mod.measures).filter((k) => !exp.parts.some((p) => p.id === k)).map((k) => mod.measures[k].name.toLowerCase()).join(', ')}.` }))] : [])))));
  }
  root.append(el('h2', { textContent: 'Preparedness by theme' }), el('div', { className: 'bars' }, ...themes(mod, s.answers).map((t) => { const i = el('i'); i.style.width = `${t.score ?? 0}%`; return el('div', {}, el('span', { textContent: t.name }), el('div', { className: 'track' }, i), el('b', { textContent: t.score === null ? 'Not known' : `${t.score}${t.known < t.total ? ` (${t.known} of ${t.total})` : ''}` })); })));
  root.append(el('h2', { textContent: 'Recommended actions' }));
  if (!actions.length) root.append(el('p', { textContent: prep.answered ? 'No gaps in the questions you answered.' : 'Answer the questions to get recommendations.' }));
  else {
    root.append(el('p', { className: 'muted', textContent: `Ordered by size of the gap, likely impact, effort and how high the related exposure is.${done ? ` ${plural(done, 'action')} done.` : ''} Mark something done, then update your answer so the score changes.` }));
    const list = all ? actions : open.slice(0, 5);
    root.append(el('ol', { className: 'actions' }, ...list.map((a, i) => actionItem(a, i, s))));
    const row = el('div', { className: 'choices' });
    if (actions.length > 5 || done) row.append(btn(all ? 'Show the top five' : `Show all ${actions.length} actions`, () => { all = !all; draw(); }));
    row.append(btn('Download the action plan', () => saveFile(`${place.id}-action-plan.csv`, planCsv(result(place.id).actions), 'text/csv')));
    root.append(row);
  }
  root.append(el('h2', { textContent: 'Track progress' }), el('p', { className: 'muted', textContent: 'Save the result now, then repeat the assessment in six months to see what changed.' }));
  if (s.history.length) root.append(el('div', { className: 'scroll' }, el('table', {}, el('thead', {}, el('tr', {}, ...['Saved', 'Exposure', 'Preparedness', 'Answers'].map((t) => el('th', { textContent: t })))), el('tbody', {}, ...s.history.map((h) => el('tr', {}, ...[niceDate(h.date), h.exposure === null ? '–' : `${h.exposure}${h.method === 2 ? '' : ' (old method)'}`, h.score, `${h.known} of ${mod.questions.length}`].map((t) => el('td', { textContent: t }))))))));
  const b = btn('Save this result', () => { const date = new Date().toISOString().slice(0, 10); s.history = [...s.history.filter((h) => h.date !== date), { date, method: 2, exposure: exp?.score ?? null, score: prep.score, known: prep.known }]; save(s); draw(); say('Saved in this browser.'); });
  b.disabled = prep.score === null; root.append(b);
}
const value = (p) => (p.id === 'people' || p.id === 'homes' ? p.value.toFixed(1) : p.id === 'land' ? Math.round(p.value).toLocaleString('en-GB') : `${p.id === 'growth' && p.value > 0 ? '+' : ''}${Math.round(p.value * 100)}%`);
function planCsv(actions) {
  const q = (t) => `"${String(t).replace(/^[=+\-@]/, "'$&").replaceAll('"', '""')}"`;
  return '\ufeff' + [['Priority', 'Action', 'Why', 'First step', 'Timescale', 'Owner', 'Status', 'Tool'], ...actions.map((a, i) => [i + 1, a.title, a.why, fill(a.first, place.facts), a.when, a.who || `${a.owner} (suggested)`, STATUS[a.status], toolName(a.tool)])].map((r) => r.map(q).join(',')).join('\r\n');
}

function toolkit(root, s) {
  const f = (t) => fill(t, place.facts);
  if (place.facts.week) root.append(el('p', { className: 'reading', textContent: `Dates and places below come from the forecast for ${place.name}: peak week ${place.facts.week}, busiest area ${place.facts.area}.` }));
  for (const t of mod.toolkit) {
    const id = t.items ? `tool-list-${t.id}` : `tool-${t.id}`, left = el('p', { className: 'muted', role: 'status' });
    root.append(el('h2', { id, tabIndex: -1, textContent: `${t.kind}: ${t.name}` }), el('p', { textContent: f(t.intro) }));
    for (const p of t.parts ?? []) root.append(el('h3', { id: `tool-${t.id}-${p.id}`, tabIndex: -1, textContent: p.title }), el('ul', { className: 'steps' }, ...p.steps.map((x) => el('li', { textContent: f(x) }))));
    if (t.items) {
      const count = () => { left.textContent = `${Object.values(s.ticks[t.id] ?? {}).filter(Boolean).length} of ${t.items.length} done`; };
      root.append(left, el('ul', { className: 'ticks' }, ...t.items.map((x, i) => { const c = el('input', { type: 'checkbox', checked: !!s.ticks[t.id]?.[i] }); c.onchange = () => { s.ticks[t.id] = { ...s.ticks[t.id], [i]: c.checked }; save(s); count(); }; return el('li', {}, el('label', {}, c, el('span', { textContent: x }))); }))); count();
    }
    const row = el('div', { className: 'choices' }, btn(`Download this ${t.kind.toLowerCase()}`, () => saveFile(`${t.name.toLowerCase().replaceAll(' ', '-')}.html`, page(t, s, f), 'text/html')));
    if (t.items) row.append(btn('Clear ticks', () => { delete s.ticks[t.id]; save(s); draw(); openTool(`list:${t.id}`); }));
    root.append(row);
  }
}
// A plain page that prints well and opens in a browser or Word.
function page(t, s, f) {
  const e = (x) => String(x).replace(/[&<>"]/g, (c) => `&#${c.charCodeAt(0)};`), li = (l) => `<ul>${l.map((x) => `<li>${e(x)}</li>`).join('')}</ul>`;
  return `<!doctype html><html lang="en"><meta charset="utf-8"><title>${e(t.name)}</title><style>body{font:16px/1.5 sans-serif;max-width:700px;margin:40px auto;padding:0 20px}li{margin:6px 0}</style><h1>${e(t.name)}</h1><p>${e(place.name)}. ${e(f(t.intro))}</p>${t.items ? li(t.items.map((x, i) => `${s.ticks[t.id]?.[i] ? '☑' : '☐'} ${x}`)) : t.parts.map((p) => `<h2>${e(p.title)}</h2>${li(p.steps.map(f))}`).join('')}</html>`;
}
const say = (t) => { $('checkmsg').textContent = t; };
async function saveFile(name, text, type) { say(await download(name, text, type) ? '' : 'The file was not saved.'); }

function draw(top = false) {
  const s = load(place.id), body = el('div', { className: 'checkbody' });
  const tabs = el('div', { className: 'choices steps3', role: 'group' }, ...[['questions', 'Assessment'], ['results', 'Results and actions'], ['toolkit', 'Toolkit']].map(([k, t]) => { const b = btn(t, () => { tab = k; draw(true); }); b.setAttribute('aria-pressed', tab === k); return b; }));
  tabs.setAttribute('aria-label', 'Parts of the check');
  ({ questions, results, toolkit })[tab](body, s);
  $('v-pressure').replaceChildren(tabs, body, el('p', { id: 'checkmsg', role: 'status' }), el('p', { className: 'muted method', textContent: mod.status }));
  if (top) { scrollTo(0, 0); $('headline').focus({ preventScroll: true }); }
}
// p: { id, name, area, facts }
export function show(p, open) {
  place = p;
  if (lastPlace !== p.id) { all = false; tab = ''; lastPlace = p.id; }
  if (open) tab = open;
  tab ||= preparedness(mod.questions, load(p.id).answers).score === null ? 'questions' : 'results';
  draw();
  return { title: `${mod.name}: ${p.name}`, sub: 'How much pressure there is, how ready you are for it, and what to do first.' };
}
