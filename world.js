import { $, el, link, plural } from './dom.js';

// The worldwide list and map. The shell calls init once the monitor data has loaded.
export const TOPICS = { travel: 'Travel advice', health: 'Disease outbreaks', weather: 'Weather in Europe', air: 'US airports', quake: 'Earthquakes', hazard: 'Storms, fires and floods', cyber: 'Software flaws', net: 'Internet outages', cloud: 'Cloud services' };
export const LEVELS = { 3: 'Severe', 2: 'Serious', 1: 'Minor' };
const STATUS = { confirmed: ['✓ Confirmed', 'Independent sources agree'], single: ['○ Single source', 'Not independently confirmed'], differ: ['≠ Sources differ', 'Magnitudes don’t match'] };
export const time = (ms, dateOnly) => new Intl.DateTimeFormat('en-GB', { timeZone: 'UTC', day: 'numeric', month: 'short', ...(dateOnly ? {} : { hour: '2-digit', minute: '2-digit' }) }).format(ms) + (dateOnly ? '' : ' UTC');

let data, topic = '', scope = 'all', shown = 40, open = '', mine = () => true, anyPlace = false, changed = () => {};
// Levels don't compare across topics, so entries are grouped by topic, with the long flaw list last.
const ORDER = ['quake', 'hazard', 'health', 'weather', 'air', 'net', 'cloud', 'travel', 'cyber'];
const scoped = () => data.items.filter((i) => scope === 'all' || mine(i));

function matches(i) {
  const q = $('w-search').value.trim().toLowerCase();
  return (!topic || i.topic === topic) && (!$('w-status').value || i.status === $('w-status').value) && (!q || `${i.title} ${i.detail} ${i.note ?? ''}`.toLowerCase().includes(q));
}

function row(i) {
  const label = i.topic === 'cyber' ? 'Added to the attack list' : i.topic === 'cloud' || i.topic === 'net' ? 'Began' : i.timeLabel ?? '';
  const n = el('details', { id: `i-${i.id}`, open: i.id === open, className: i.id === open ? 'here' : '' },
    el('summary', {}, el('span', { className: `lv lv${i.level}`, textContent: LEVELS[i.level] }), el('span', {}, el('b', { textContent: i.title }), el('small', { textContent: [i.detail, `${label} ${time(i.time, i.dateOnly)}`.trim(), i.ended && `ended ${time(i.ended)}`].filter(Boolean).join(' · ') })), el('span', { className: 'st', textContent: STATUS[i.status][0] })),
    el('ul', {}, ...claims(i).map((c) => el('li', {}, link(c.source, c.url), `: ${c.says} `, c.origin === c.source ? null : el('span', { textContent: `(${c.origin})` })))),
    el('p', { className: 'sub', textContent: `${STATUS[i.status][1]}.${i.note ? ` ${i.note}` : ''}` }));
  return el('li', {}, n);
}
const claims = (i) => i.claims.map((c) => ({ ...c, origin: c.source === c.origin || c.origin.startsWith(`${c.source},`) ? c.source : /score|prediction/.test(c.origin) ? c.origin.toLowerCase().replace('epss', 'EPSS') : `original report: ${c.origin}` }));

function render() {
  const within = scoped(), minor = $('w-minor').checked;
  const all = within.filter(matches), list = all.filter((i) => minor || i.level > 1).sort((a, b) => ORDER.indexOf(a.topic) - ORDER.indexOf(b.topic) || b.level - a.level || b.time - a.time), hidden = all.length - list.length;
  $('w-count').textContent = `${plural(list.length, 'alert')}${hidden ? `, and ${hidden} minor not shown` : ''}`;
  const part = list.slice(0, shown);
  $('w-list').replaceChildren(...ORDER.map((t) => [t, part.filter((i) => i.topic === t)]).filter(([, l]) => l.length).map(([t, l]) => el('section', {}, el('h2', {}, TOPICS[t], el('small', { textContent: ` ${list.filter((i) => i.topic === t).length}` })), el('ul', {}, ...l.map(row)))));
  if (!list.length) $('w-list').append(el('p', { className: 'reading', textContent: hidden ? 'Only minor alerts here. Turn on “Show minor” to see them.' : scope === 'mine' ? 'No alert touches your places or visitor markets with these filters.' : 'Nothing matches these filters.' }));
  $('w-more').hidden = list.length <= shown;
  const count = (t) => within.filter((i) => (!t || i.topic === t) && (minor || i.level > 1)).length;
  $('w-topics').replaceChildren(...Object.entries({ '': 'All', ...TOPICS }).filter(([t]) => !t || t === topic || count(t)).map(([t, name]) => {
    const b = el('button', { type: 'button' }, name, el('small', { textContent: ` ${count(t)}` })); b.dataset.t = t; b.setAttribute('aria-pressed', t === topic);
    b.onclick = () => { topic = t; shown = 40; open = ''; render(); $('w-topics').querySelector(`[data-t="${t}"]`).focus(); }; return b;
  }));
  for (const k of ['mine', 'all']) $(`w-${k}`).setAttribute('aria-pressed', scope === k);
  $('w-scope').hidden = !anyPlace;
  changed();
}

export function show(id) {
  const i = data.items.find((x) => x.id === id);
  open = id; topic = ''; $('w-search').value = ''; $('w-status').value = '';
  if (!mine(i)) scope = 'all';
  if (i.level < 2) $('w-minor').checked = true;
  shown = Infinity;
  render();
  document.getElementById(`i-${id}`).scrollIntoView({ block: 'center', behavior: matchMedia('(prefers-reduced-motion:reduce)').matches ? 'auto' : 'smooth' });
}

function drawMap(land) {
  const NS = 'http://www.w3.org/2000/svg';
  const mk = (t, a) => { const n = document.createElementNS(NS, t); for (const k in a) n.setAttribute(k, a[k]); return n; };
  const dots = data.items.filter((i) => Number.isFinite(i.lat)).sort((a, b) => a.level - b.level);
  $('w-map').replaceChildren(mk('path', { d: land.path, class: 'land' }), ...dots.map((i) => {
    const c = mk('circle', { cx: i.lon + 180, cy: 90 - i.lat, r: { 1: 1.3, 2: 2.6, 3: 3.4 }[i.level], class: `m${i.level}` });
    c.append(Object.assign(document.createElementNS(NS, 'title'), { textContent: `${i.title}, ${i.detail || LEVELS[i.level]}` }));
    c.addEventListener('click', () => show(i.id));
    return c;
  }));
  $('w-mapnote').textContent = `Earthquakes, storms, fires, floods and droughts. Grey is minor, coral is serious, white is severe. Select a dot for details. Other alerts are only in the list.`;
}

export function head() {
  const list = scoped().filter((i) => i.level > 1), n = (t) => list.filter((i) => i.topic === t).length, ok = data.sources.filter((s) => s.health === 'ok').length;
  const sub = `Collected ${time(data.built)}, ${age()} ago. ${ok} of ${data.sources.length} sources working.`;
  if (scope === 'mine') return { title: list.length ? `${plural(list.length, 'serious alert')} ${list.length === 1 ? 'touches' : 'touch'} your places or visitor markets` : 'No serious alert touches your places or visitor markets', sub };
  const avoid = list.filter((i) => i.topic === 'travel' && i.level === 3).length;
  return { title: `${plural(list.length, 'serious alert')} worldwide`, sub: `${[avoid && `${plural(avoid, 'country', 'countries')} to avoid`, n('health') && plural(n('health'), 'outbreak'), n('quake') + n('hazard') && plural(n('quake') + n('hazard'), 'disaster'), n('weather') && plural(n('weather'), 'European weather warning'), n('net') + n('cloud') && plural(n('net') + n('cloud'), 'outage')].filter(Boolean).join(', ')}. ${sub}` };
}
const hours = () => Math.floor((Date.now() - data.built) / 36e5);
export const age = () => (hours() < 1 ? 'less than an hour' : hours() < 48 ? plural(hours(), 'hour') : plural(Math.floor(hours() / 24), 'day'));
// Updates are due every 6 hours, so older than 8 means one was missed.
export const late = () => hours() >= 8;

// Tells the list which entries concern the person's places and visitor markets.
export function follow(test, any) {
  if (any !== anyPlace) scope = any ? 'mine' : 'all';
  mine = test; anyPlace = any;
  if (data) render();
}

export function init(d, land, onChange) {
  data = d;
  $('w-search').oninput = $('w-status').onchange = $('w-minor').onchange = () => { shown = 40; open = ''; render(); };
  for (const k of ['mine', 'all']) $(`w-${k}`).onclick = () => { scope = k; topic = ''; shown = 40; open = ''; render(); };
  $('w-more').onclick = () => { shown += 40; render(); };
  $('w-health').append(...data.sources.map((s) => el('tr', {}, el('td', {}, link(s.name, s.page)), el('td', { textContent: s.about }),
    el('td', { className: s.health === 'ok' ? '' : 'bad', textContent: { ok: 'Working', stale: 'Out of date', failed: `Failed: ${s.error}` }[s.health] }), el('td', { textContent: s.asOf ? time(s.asOf) : 'No timestamp given' }))));
  $('w-notes').append(...data.notes.map((t) => el('li', { textContent: t })));
  drawMap(land); render(); changed = onChange;
}
