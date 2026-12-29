import { $, download, el, plural, store, svg } from './dom.js';
import { band, exposure, fill, preparedness, recommend, themes } from './assess.js';

// An assessment view: questions one at a time, results with actions, and the toolkit. The module's
// content is data, so another function can reuse this. The shell calls init once, then show for each place.
let mod, bench, place = null, tab = '', at = null, all = false, tool = '', lastPlace = '', changed = () => {};
export const EXPOSURE = ['Lower', 'Moderate', 'High'], READY = ['Early stage', 'Partly ready', 'Well prepared'];
export { band, fill as text };
const STATUS = ['To do', 'In progress', 'Done'];
const HINT = ['Nothing yet', 'Agreed, but not started', 'Started, or only in some places', 'Done and in use'];
const key = (p) => `do:check:${mod.id}:${p}`;
const load = (p) => ({ answers: {}, plan: {}, ticks: {}, history: [], ...store.get(key(p), {}) });
const save = (s) => store.set(key(place.id), s);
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


// ---------- Questions, one at a time
const answered = (s, q) => s.answers[q.id]?.value !== undefined;
const nextOpen = (s, from = -1) => { const l = mod.questions, i = l.findIndex((q, k) => k > from && !answered(s, q)); return i >= 0 ? i : l.findIndex((q) => !answered(s, q)); };
function options(q, s, done) {
  const box = el('div', { className: 'opts', role: 'group' }); box.setAttribute('aria-label', q.text);
  box.append(...[...mod.scale.keys(), 'dk'].map((v) => {
    const b = el('button', { type: 'button' }, el('b', { textContent: answerText(v) }), el('small', { textContent: HINT[v] ?? 'Counts as something to find out' }));
    b.setAttribute('aria-pressed', s.answers[q.id]?.value === v);
    b.onclick = () => { s.answers[q.id] = { ...s.answers[q.id], value: v }; save(s); done(); };
    return b;
  }));
  return box;
}
// One question for the overview. Answering it opens the check at the next one.
export function firstQuestion(p, done) {
  place = p; const s = load(p.id), i = Math.max(0, nextOpen(s)), q = mod.questions[i];
  return el('div', { className: 'card' }, el('p', { className: 'muted', textContent: `Question ${i + 1} of ${mod.questions.length}` }), el('h3', { textContent: q.text }), el('p', { className: 'muted', textContent: `In place means: ${q.yes}` }), options(q, s, () => { at = null; done(); }));
}
function questions(root, s) {
  const l = mod.questions; if (at === null) at = Math.max(0, nextOpen(s));
  const q = l[at], p = preparedness(l, s.answers), go = (i) => { at = i; draw(); $('question').focus(); };
  const forward = () => { const open = nextOpen(s, at); if (open < 0 || (at === l.length - 1 && open < 0)) { tab = 'results'; draw(true); } else go(open); };
  const bar = el('div', { className: 'track' }, el('i')); bar.firstChild.style.width = `${p.answered / l.length * 100}%`;
  const side = el('ol', { className: 'themes' }, ...mod.themes.map((t) => {
    const mine = l.filter((x) => x.theme === t.id), n = mine.filter((x) => answered(s, x)).length, b = el('button', { type: 'button' }, el('b', { textContent: t.name }), el('small', { textContent: n === mine.length ? 'Complete' : `${n} of ${mine.length} answered` }));
    b.setAttribute('aria-current', q.theme === t.id ? 'step' : 'false'); b.onclick = () => go(l.indexOf(mine.find((x) => !answered(s, x)) ?? mine[0])); return el('li', {}, b);
  }));
  const note = el('input', { id: 'evidence', type: 'text', maxLength: 300, value: s.answers[q.id]?.note ?? '', placeholder: 'A document, a figure or a contact' });
  note.onchange = () => { s.answers[q.id] = { ...s.answers[q.id], note: note.value.trim() }; save(s); };
  const row = el('div', { className: 'choices' }); if (at) row.append(btn('Back', () => go(at - 1))); if (at < l.length - 1) row.append(btn(answered(s, q) ? 'Next' : 'Skip for now', () => go(at + 1))); if (p.answered) row.append(btn('See results', () => { tab = 'results'; draw(true); }, p.need ? '' : 'main'));
  root.append(el('div', { className: 'quiz' }, el('div', {}, el('p', {}, el('b', { textContent: `${p.answered} of ${l.length} answered` })), bar, side, el('p', { className: 'muted', textContent: 'Best done with the people who run busy days. Answers are saved in this browser only.' })),
    el('div', { className: 'card' }, el('p', { className: 'muted', textContent: `Question ${at + 1} of ${l.length}` }), el('h2', { id: 'question', tabIndex: -1, textContent: q.text }), el('p', { textContent: `In place means: ${q.yes}` }), options(q, s, forward), el('details', { open: !!note.value }, el('summary', { textContent: 'Add evidence (optional)' }), el('label', { className: 'sr', htmlFor: 'evidence', textContent: 'Evidence' }), note), row)));
}

// ---------- Results
// Exposure across, readiness up. The shaded box is what unknown answers could still change.
function matrix({ exp, prep }) {
  const X = (v) => 46 + v * 3.3, Y = (v) => 344 - v * 3.3, t = (x, y, text, more) => svg('text', { x, y, ...more }, text), x = X(exp.score);
  const g = svg('svg', { class: 'matrix', viewBox: '0 0 392 380', role: 'img', 'aria-label': `Exposure ${exp.score}, readiness ${prep.score ?? 'not known'}, each out of 100.` },
    svg('rect', { class: 'q0', x: X(0), y: Y(100), width: 165, height: 165 }), svg('rect', { class: 'q1', x: X(50), y: Y(100), width: 165, height: 165 }), svg('rect', { class: 'q0', x: X(0), y: Y(50), width: 165, height: 165 }), svg('rect', { class: 'q2', x: X(50), y: Y(50), width: 165, height: 165 }),
    t(X(2), Y(93), 'Keep it up'), t(X(98), Y(93), 'Managed', { 'text-anchor': 'end' }), t(X(2), Y(3), 'Build the basics'), t(X(98), Y(3), 'Act first', { 'text-anchor': 'end' }),
    t(X(50), 372, 'Exposure to pressure →', { 'text-anchor': 'middle', class: 'ax' }), t(0, 0, 'Readiness →', { 'text-anchor': 'middle', class: 'ax', transform: `translate(26 ${Y(50)}) rotate(-90)` }));
  if (prep.known < prep.total) g.append(svg('rect', { class: 'maybe', x: x - 9, y: Y(prep.high), width: 18, height: Math.max(4, Y(prep.low) - Y(prep.high)), rx: 9 }));
  if (prep.score !== null) g.append(svg('circle', { cx: x, cy: Y(prep.score), r: 11 }));
  return g;
}
const big = (name, score, label, note) => el('div', { className: 'big' }, el('p', { textContent: name }), el('b', { textContent: score ?? '?' }), el('span', {}, el('strong', { textContent: label }), el('small', { textContent: note })));

function actionItem(a, i, s) {
  const st = el('select', { id: `st-${a.id}` }, ...STATUS.map((t, v) => el('option', { value: v, textContent: t }))); st.value = a.status;
  st.onchange = () => { s.plan[a.id] = { ...s.plan[a.id], status: +st.value }; save(s); pill.textContent = STATUS[+st.value]; pill.className = `pill p${st.value}`; };
  const who = el('input', { id: `who-${a.id}`, type: 'text', maxLength: 80, value: a.who, placeholder: a.owner }), pill = el('span', { className: `pill p${a.status}`, textContent: STATUS[a.status] });
  who.onchange = () => { s.plan[a.id] = { ...s.plan[a.id], owner: who.value.trim() }; save(s); };
  const because = `You answered "${answerText(a.value)}"${a.high.length ? `, and ${a.high.map((p) => mod.measures[p.id].high).join(' and ')}` : ''}.`;
  return el('li', {}, el('details', { open: i === 0 }, el('summary', {}, el('b', { className: 'num', textContent: i + 1 }), el('span', {}, el('b', { textContent: a.title }), el('small', { textContent: a.when })), pill),
    el('div', { className: 'inside' }, el('p', { textContent: a.why }), el('p', {}, el('strong', { textContent: 'First step: ' }), fill(a.first, place.facts)), el('p', { className: 'muted', textContent: because }),
      el('div', { className: 'do' }, el('label', {}, 'Status', st), el('label', {}, 'Owner', who), btn(`Open the ${toolName(a.tool)}`, () => openTool(a.tool))))));
}
const toolOf = (ref) => mod.toolkit.find((x) => x.id === ref.split(':')[ref.startsWith('list:') ? 1 : 0]);
const toolName = (ref) => `${toolOf(ref).name.toLowerCase()}${toolOf(ref).items ? ' checklist' : ''}`;
function openTool(ref) { tab = 'toolkit'; tool = toolOf(ref).id; draw(); const n = $(`tool-${ref.replace(':', '-')}`); n.scrollIntoView(); n.focus({ preventScroll: true }); }

// Destinations with several local areas let the person choose theirs. The strongest comes first.
function areaPicker(s) {
  const list = bench.destinations[place.id].areas;
  if (list.length < 2) return el('p', {}, el('strong', { textContent: 'Area: ' }), list[0].name);
  const pick = el('select', { id: 'localarea' }, ...list.map((a) => el('option', { value: a.id, textContent: `${a.name}: ${exposure(a).score}` }))); pick.value = result(place.id).exp.area.id;
  pick.onchange = () => { s.area = pick.value; save(s); draw(); $('localarea').focus(); };
  return el('p', {}, el('label', { htmlFor: 'localarea', textContent: 'Your local area ' }), pick);
}
const bars = (rows) => el('ul', { className: 'bars' }, ...rows.map(([name, v, say, soft]) => { const i = el('i', { className: soft ? 'soft' : '' }); i.style.width = `${v}%`; return el('li', {}, el('span', { textContent: name }), el('div', { className: 'track' }, i), el('b', { textContent: say })); }));

function results(root, s) {
  const r = result(place.id), { exp, prep, actions } = r, open = actions.filter((a) => a.status < 2), done = actions.length - open.length;
  root.append(el('div', { className: exp ? 'standing' : 'standing solo' }, exp ? matrix(r) : null, el('div', {}, el('h2', { textContent: reading(r) }), el('div', { className: 'bigs' },
    exp ? big('Exposure to pressure', exp.score, EXPOSURE[band(exp.score)], `${exp.area.name}, compared with ${bench.peers} EU tourist areas`) : null,
    big('Readiness', prep.score, prep.score === null ? 'Not enough answers yet' : READY[band(prep.score)], prep.known === prep.total ? 'From your 15 answers' : `From ${prep.known} of ${prep.total} answers. It could be anywhere from ${prep.low} to ${prep.high} once the rest are known.`)),
    exp ? areaPicker(s) : null, prep.known < prep.total ? btn('Continue the questions', () => { tab = 'questions'; at = null; draw(true); }, prep.score === null ? 'main' : '') : null)));
  if (actions.length) {
    const list = all ? actions : open.slice(0, 5), row = el('div', { className: 'choices' });
    if (actions.length > 5 || done) row.append(btn(all ? 'Show the top five' : `Show all ${actions.length} actions`, () => { all = !all; draw(); }));
    row.append(btn('Download the action plan', () => saveFile(`${place.id}-action-plan.csv`, planCsv(result(place.id).actions), 'text/csv')));
    root.append(el('h2', { textContent: 'Your action plan' }), el('p', { className: 'muted', textContent: `Ranked by size of the gap, likely impact, effort and related exposure.${done ? ` ${plural(done, 'action')} done.` : ''} When something is done, update your answer so the score changes.` }), el('ol', { className: 'actions' }, ...list.map((a, i) => actionItem(a, i, s))), row);
  } else if (prep.answered) root.append(el('p', { className: 'reading', textContent: 'No gaps in the questions you answered.' }));
  root.append(el('div', { className: 'two' },
    el('section', {}, el('h2', { textContent: 'Readiness by theme' }), bars(themes(mod, s.answers).map((t) => [t.name, t.score ?? 0, t.score === null ? 'Not known' : `${t.score}${t.known < t.total ? ` (${t.known} of ${t.total})` : ''}`]))),
    exp ? el('section', {}, el('h2', { textContent: 'What drives your exposure' }), exp.standout ? el('p', {}, el('strong', { textContent: 'Stands out: ' }), `${mod.measures[exp.standout.id].name.toLowerCase()}, higher than in ${exp.standout.pct === 100 ? 'nearly all' : `${exp.standout.pct}% of`} tourist areas.`) : null,
      bars(exp.parts.map((p) => [`${mod.measures[p.id].name}: ${value(p)}`, p.pct, `${p.pct}${p.scored ? '' : ' *'}`, !p.scored])),
      el('details', {}, el('summary', { textContent: 'How this is worked out' }), el('p', { className: 'muted', textContent: `Each bar shows the share of areas that score lower. Eurostat, ${bench.year}. The score is the average of the first three, compared with the ${bench.peers} EU areas that have at least 1 million nights a year. Bars marked * compare whole regions and are not in the score. Day visitors are not counted, and one street or square can be far busier than the area as a whole.${mod.caveats[place.id] ? ` ${mod.caveats[place.id]}` : ''}` }))) : null));
  const b = btn('Save this result', () => { const date = new Date().toISOString().slice(0, 10); s.history = [...s.history.filter((h) => h.date !== date), { date, method: 2, exposure: exp?.score ?? null, score: prep.score, known: prep.known }]; save(s); draw(); say('Saved in this browser.'); });
  b.disabled = prep.score === null;
  root.append(el('h2', { textContent: 'Track progress' }), el('p', { className: 'muted', textContent: 'Save today’s result, then repeat the check in six months.' }), s.history.length ? el('div', { className: 'scroll' }, el('table', {}, el('thead', {}, el('tr', {}, ...['Saved', 'Exposure', 'Readiness', 'Answers'].map((t) => el('th', { textContent: t })))), el('tbody', {}, ...s.history.map((h) => el('tr', {}, ...[niceDate(h.date), h.exposure === null ? '–' : `${h.exposure}${h.method === 2 ? '' : ' (old method)'}`, h.score, `${h.known} of ${mod.questions.length}`].map((t) => el('td', { textContent: t }))))))) : '', b);
}
const value = (p) => (p.id === 'people' || p.id === 'homes' ? p.value.toFixed(1) : p.id === 'land' ? Math.round(p.value).toLocaleString('en-GB') : `${p.id === 'growth' && p.value > 0 ? '+' : ''}${Math.round(p.value * 100)}%`);
function planCsv(actions) {
  const q = (t) => `"${String(t).replace(/^[=+\-@]/, "'$&").replaceAll('"', '""')}"`;
  return '\ufeff' + [['Priority', 'Action', 'Why', 'First step', 'Timescale', 'Owner', 'Status', 'Tool'], ...actions.map((a, i) => [i + 1, a.title, a.why, fill(a.first, place.facts), a.when, a.who || `${a.owner} (suggested)`, STATUS[a.status], toolName(a.tool)])].map((r) => r.map(q).join(',')).join('\r\n');
}


// ---------- Toolkit, one tool at a time
function toolkit(root, s) {
  const f = (t) => fill(t, place.facts), t = mod.toolkit.find((x) => x.id === tool) ?? mod.toolkit[0], id = t.items ? `tool-list-${t.id}` : `tool-${t.id}`;
  root.append(el('div', { className: 'shelf' }, ...mod.toolkit.map((x) => {
    const n = x.items && Object.values(s.ticks[x.id] ?? {}).filter(Boolean).length, b = el('button', { type: 'button' }, el('small', { textContent: x.kind }), el('b', { textContent: x.name }), el('small', { textContent: x.items ? `${n} of ${x.items.length} done` : `${x.parts.length} chapters` }));
    b.setAttribute('aria-pressed', x === t); b.onclick = () => { tool = x.id; draw(); $(x.items ? `tool-list-${x.id}` : `tool-${x.id}`).focus({ preventScroll: true }); }; return b;
  })));
  const row = el('div', { className: 'choices' }, btn(`Download this ${t.kind.toLowerCase()}`, () => saveFile(`${t.name.toLowerCase().replaceAll(' ', '-')}.html`, page(t, s, f), 'text/html')));
  if (t.items) row.append(btn('Clear ticks', () => { delete s.ticks[t.id]; save(s); draw(); }));
  const doc = el('article', {}, el('div', { className: 'headrow' }, el('div', { className: 'head' }, el('h2', { id, tabIndex: -1, textContent: t.name }), el('p', { textContent: f(t.intro) })), row));
  if (t.parts) doc.append(el('ol', { className: 'chapters' }, ...t.parts.map((p, i) => el('li', {}, el('b', { className: 'num', textContent: i + 1 }), el('div', {}, el('h3', { id: `tool-${t.id}-${p.id}`, tabIndex: -1, textContent: p.title.replace(/^\d+\. /, '') }), el('ul', {}, ...p.steps.map((x) => el('li', { textContent: f(x) }))))))));
  else {
    const bar = el('div', { className: 'track' }, el('i')), left = el('p', { role: 'status' }), count = () => { const n = Object.values(s.ticks[t.id] ?? {}).filter(Boolean).length; left.textContent = `${n} of ${t.items.length} done`; bar.firstChild.style.width = `${n / t.items.length * 100}%`; };
    doc.append(left, bar, el('ul', { className: 'ticks' }, ...t.items.map((x, i) => { const c = el('input', { id: `tick-${t.id}-${i}`, type: 'checkbox', checked: !!s.ticks[t.id]?.[i] }); c.onchange = () => { s.ticks[t.id] = { ...s.ticks[t.id], [i]: c.checked }; save(s); count(); }; return el('li', {}, el('label', {}, c, el('span', { textContent: x }))); }))); count();
  }
  root.append(doc);
}
// A plain page that prints well and opens in a browser or Word.
function page(t, s, f) {
  const e = (x) => String(x).replace(/[&<>"]/g, (c) => `&#${c.charCodeAt(0)};`), li = (l) => `<ul>${l.map((x) => `<li>${e(x)}</li>`).join('')}</ul>`;
  return `<!doctype html><html lang="en"><meta charset="utf-8"><title>${e(t.name)}</title><style>body{font:16px/1.5 Roboto,Arial,sans-serif;color:#000;max-width:700px;margin:40px auto;padding:0 20px}svg{width:170px;display:block;margin-bottom:40px}h1,h2{font-weight:500;line-height:1.2}h2{border-top:1px solid #000;padding-top:14px;margin-top:32px}li{margin:6px 0}</style>${document.querySelector('.brand svg')?.outerHTML ?? ''}<h1>${e(t.name)}</h1><p>${e(place.name)}. ${e(f(t.intro))}</p>${t.items ? li(t.items.map((x, i) => `${s.ticks[t.id]?.[i] ? '☑' : '☐'} ${x}`)) : t.parts.map((p) => `<h2>${e(p.title)}</h2>${li(p.steps.map(f))}`).join('')}</html>`;
}
const say = (t) => { $('checkmsg').textContent = t; };
async function saveFile(name, text, type) { say(await download(name, text, type) ? '' : 'The file was not saved.'); }

const head = () => ({ title: { questions: `How ready is ${place.name}?`, results: `Where ${place.name} stands`, toolkit: 'Your toolkit' }[tab], sub: { questions: 'Visitor pressure check. Answer honestly: "don’t know" is a useful answer too.', results: 'Visitor pressure check: your scores, and what to do first.', toolkit: place.facts.week ? `Filled in for ${place.name}: peak week ${place.facts.week}, busiest area ${place.facts.area}.` : `A playbook and checklists for ${place.name}.` }[tab] });
function draw(top = false) {
  const s = load(place.id), body = el('div', { className: 'checkbody' });
  const tabs = el('div', { className: 'seg', role: 'group' }, ...[['questions', 'Questions'], ['results', 'Results and plan'], ['toolkit', 'Toolkit']].map(([k, t]) => { const b = btn(t, () => { tab = k; at = null; draw(true); }); b.setAttribute('aria-pressed', tab === k); return b; }));
  tabs.setAttribute('aria-label', 'Parts of the check');
  ({ questions, results, toolkit })[tab](body, s);
  $('v-pressure').replaceChildren(tabs, body, el('p', { id: 'checkmsg', role: 'status' }), el('p', { className: 'muted method', textContent: mod.status }));
  changed(head());
  if (top) { scrollTo(0, 0); $('headline').focus({ preventScroll: true }); }
}
// p: { id, name, area, facts }
export function show(p, open) {
  place = p;
  if (lastPlace !== p.id) { all = false; tab = ''; at = null; lastPlace = p.id; }
  if (open) { tab = open; at = null; }
  tab ||= preparedness(mod.questions, load(p.id).answers).score === null ? 'questions' : 'results';
  draw();
  return head();
}
