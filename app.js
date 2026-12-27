import { $, el, link, plural, store } from './dom.js';
import * as calendar from './calendar.js';
import * as check from './check.js';
import * as world from './world.js';
import { drawsCrowd, extremeWeek, rankAreas } from './model.js';
import { ahead, alertsFor, holidaysAhead, marketAlerts, serious } from './overview.js';

// The shell: the places a person follows, the three views, and the overview of the active place.
// A place is 'athens' (a destination with a forecast) or 'c-GR' (a country).
const names = new Intl.DisplayNames(['en'], { type: 'region' });
const iso2 = (c) => (c === 'EL' ? 'GR' : c);
const SPECIAL = { CD: 'Democratic Republic of the Congo', CG: 'Republic of the Congo', MM: 'Myanmar', PS: 'Palestinian territories' };
const country = (c) => SPECIAL[c] ?? names.of(c).replace(/ SAR China$/, '');
const the = (c) => (/^(Netherlands|United|Philippines|Bahamas|Maldives|Gambia|Democratic|Republic|Czech|Palestinian|Central African|Comoros|Seychelles|Solomon|Marshall|Cayman|Falkland|Faroe|Isle)/.test(country(c)) ? 'the ' : '') + country(c);
const day = (s, o = { day: 'numeric', month: 'long' }) => new Intl.DateTimeFormat('en-GB', { timeZone: 'UTC', ...o }).format(Date.parse(`${s}T00:00:00Z`));
const span = (a, b) => (a === b ? day(a) : a.slice(0, 7) === b.slice(0, 7) ? `${+a.slice(8)}–${day(b)}` : `${day(a)} – ${day(b)}`);
const now = new Date(), today = [now.getFullYear(), now.getMonth() + 1, now.getDate()].map((n) => String(n).padStart(2, '0')).join('-');
const VIEWS = ['overview', 'pressure', 'calendar', 'world'];

let planner, monitor, places = [], active = null, jumping = false;
const destOf = (p) => planner.destinations.find((d) => d.id === p);
const codeOf = (p) => (p.startsWith('c-') ? p.slice(2) : iso2(destOf(p).country));
const nameOf = (p) => destOf(p)?.name ?? country(codeOf(p));
const inCountry = (c) => planner.destinations.filter((d) => iso2(d.country) === c);
const valid = (p) => typeof p === 'string' && (p.startsWith('c-') ? /^c-[A-Z]{2}$/.test(p) : !!destOf(p));
// The middle of a destination's busy areas. Regions with several towns use the strongest one.
const centreOf = (d) => d?.areas?.list[0];
const items = () => monitor?.items ?? [];
const view = () => (VIEWS.includes(location.hash.slice(1)) ? location.hash.slice(1) : 'overview');

const press = (text, onclick, className = '') => Object.assign(el('button', { type: 'button', textContent: text, className }), { onclick });
function setPlaces(list, next) {
  places = [...new Set(list)]; active = next ?? (places.includes(active) ? active : places[0] ?? null);
  store.set('do:places', places); store.set('do:active', active);
  const codes = new Set(places.flatMap((p) => [codeOf(p), ...(destOf(p) ? [destOf(p)] : inCountry(codeOf(p))).flatMap((d) => d.markets.map((m) => m.code))]));
  const near = new Set(places.flatMap((p) => alertsFor(items(), codeOf(p), centreOf(destOf(p))).map((i) => i.id)));
  if (monitor) world.follow((i) => near.has(i.id) || i.cc?.some((c) => codes.has(c)), places.length > 0);
  render();
}
const addPlace = (p) => setPlaces([...places, p], p);

function renderChips() {
  $('places').hidden = !places.length;
  $('chips').replaceChildren(...places.map((p) => {
    const b = press(nameOf(p), () => { active = p; store.set('do:active', p); render(); }), x = press('×', () => { setPlaces(places.filter((q) => q !== p)); (document.querySelector('#chips button') ?? $('headline')).focus(); }, 'x');
    b.setAttribute('aria-pressed', p === active); x.setAttribute('aria-label', `Remove ${nameOf(p)}`);
    return el('li', {}, b, x);
  }));
}
function placeOptions(first) {
  const codes = [...new Set([...Object.keys(monitor?.advice ?? {}), ...planner.destinations.map((d) => iso2(d.country))])];
  const group = (label, list) => { const g = el('optgroup', { label }); g.append(...list.map(([v, t]) => el('option', { value: v, textContent: t }))); return g; };
  return [el('option', { value: '', textContent: first }), group('Cities and regions, with crowd forecast', planner.destinations.map((d) => [d.id, d.name])),
    group('Countries', codes.map((c) => [`c-${c}`, country(c)]).sort((a, b) => a[1].localeCompare(b[1])))];
}

const section = (title, note, ...kids) => el('section', {}, el('h2', { textContent: title }), note ? el('p', { className: 'muted', textContent: note }) : null, ...kids);
const alertRow = (i, prefix = '') => el('li', {}, el('span', { className: `lv lv${i.level}`, textContent: world.LEVELS[i.level] }), el('div', {},
  press(prefix + i.title, () => { jump('world'); world.show(i.id); }, 'plain'),
  el('p', { textContent: [world.TOPICS[i.topic], i.detail, i.away !== undefined && `about ${i.away} km away`, i.status === 'confirmed' ? 'confirmed by independent sources' : 'single source'].filter(Boolean).join(' · ') })));

function nowSection(p) {
  const code = codeOf(p), d = destOf(p), all = alertsFor(items(), code, centreOf(d)), list = serious(all), minor = all.length - list.length;
  const works = monitor.sources.filter((s) => s.health === 'ok').length;
  const s = section(`Right now in ${the(code)}`, `${d ? 'The whole country, plus anything within 300 km of the city or its main town. ' : ''}Checked ${world.age()} ago.`,
    list.length ? el('ul', { className: 'alerts' }, ...list.slice(0, 6).map((i) => alertRow(i))) : el('p', { className: 'clear', textContent: `No serious alert from the ${works} sources working. They don't cover everything: strikes, protests and local transport are missing${code === 'US' ? '' : ', and live airport delays are only for the US'}.` }));
  const more = list.length - 6;
  if (more > 0 || minor) s.append(el('p', { className: 'muted', textContent: `${[more > 0 ? `${more} more serious` : '', minor ? `${minor} minor` : ''].filter(Boolean).join(' and ')} in the Disruptions view.` }));
  return s;
}
function adviceSection(code) {
  const list = monitor.advice?.[code] ?? [];
  return section(`What other governments say about ${the(code)}`, 'Their advice shapes whether people book, and can affect travel insurance.',
    list.length ? el('ul', { className: 'facts' }, ...list.map((a) => el('li', {}, link(a.source, a.url), `: ${a.says}`, el('small', { textContent: `Updated ${world.time(a.time, true)}${now - a.time > 300 * 864e5 ? ` ${new Date(a.time).getUTCFullYear()}` : ''}` })))) : el('p', { className: 'clear', textContent: 'No advice found in the sources that are working.' }));
}
function marketSection(d, code) {
  const list = marketAlerts(items(), d.markets, code), foreign = d.markets.filter((m) => m.code !== code);
  const s = section('Your visitor markets', `Serious alerts at home in the ${foreign.length} main foreign markets. The share is of overnight stays in ${d.area}.`,
    list.length ? el('ul', { className: 'alerts' }, ...list.flatMap((m) => m.alerts.slice(0, 2).map((i) => alertRow(i, i.title.startsWith(m.name) ? '' : `${m.name}: `))).slice(0, 8)) : null);
  s.append(el('p', { className: 'clear', textContent: list.length ? `Share of stays: ${list.map((m) => `${m.name} ${Math.round(m.share * 100)}%`).join(', ')}. No serious alert in the other ${foreign.length - list.length}.` : 'No serious alert in any of them.' }));
  return s;
}
const top = (days) => days.reduce((a, b) => (b.index > a.index ? b : a));
function aheadSection(d, next) {
  const max = Math.max(110, ...next.map((x) => x.index)), best = top(next);
  const strip = el('div', { className: 'strip' }, ...next.map((x) => { const i = el('i', { className: `b${x.level.id}`, title: `${day(x.date)}: ${Math.round(x.index)}, ${x.level.name.toLowerCase()}` }); i.style.height = `${x.index / max * 100}%`; i.dataset.d = x.date; return i; }));
  strip.setAttribute('role', 'img'); strip.setAttribute('aria-label', `Daily pressure from ${day(next[0].date)} to ${day(next.at(-1).date)}. Highest on ${day(best.date)}, at ${Math.round(best.index)}.`);
  strip.onclick = (e) => e.target.dataset.d && openDay(d.id, e.target.dataset.d);
  return section(`Crowds over the next ${Math.round(next.length / 7)} weeks`, '100 is an average day in the busiest month.', strip,
    el('div', { className: 'scale' }, el('span', { textContent: day(next[0].date) }), el('span', { textContent: day(next.at(-1).date) })),
    el('p', {}, `Busiest: ${day(best.date, { weekday: 'long', day: 'numeric', month: 'long' })}, at ${Math.round(best.index)} (${best.level.name.toLowerCase()}). `, press('Open this day', () => openDay(d.id, best.date), 'plain')));
}
// Opens a view that then scrolls to its own spot, so the usual return to the top is skipped.
function jump(v) { jumping = view() !== v; location.hash = v; render(); }
function openDay(id, date) {
  if (!places.includes(id)) places.push(id);
  setPlaces(places, id); jump('calendar'); calendar.showDay(date);
}
function areaSection(d, next) {
  const best = top(next), list = rankAreas(d.areas?.list, best, d.published, d.spots).slice(0, 5);
  if (!list.length) return null;
  return section('Where it is likely to be busiest', `On ${day(best.date)}, strongest first.`, el('ol', { className: 'facts' }, ...list.map((a, i) => el('li', {}, `${i + 1}. ${a.name}${new Set(d.areas.list.map((x) => x.town)).size > 1 ? `, ${a.town}` : ''}`, a.published.length ? el('small', { textContent: a.published.map((e) => e.name).join(', ') }) : null))));
}
function comingSection(d, next) {
  const from = next[0].date, to = next.at(-1).date;
  const ev = d.published.filter((e) => e.end >= from && e.start <= to).slice(0, 6), hol = holidaysAhead(d.markets, planner.holidays, from, to).slice(0, 4);
  return section('Coming up', `Published events and school holidays from ${day(from)} to ${day(to)}.`, el('ul', { className: 'facts' },
    ...ev.map((e) => el('li', {}, link(e.name, e.url), el('small', { textContent: `${span(e.start, e.end)}${e.tentative ? ', to be confirmed' : ''}. ${e.wide ? 'Across the city' : e.areas.length ? e.areas.join(' and ') : 'Venue not confirmed'}.` }))),
    ...hol.map((m) => el('li', {}, `School holidays, ${m.name}`, el('small', { textContent: `${m.holiday.start === `${planner.year}-01-01` ? `Until ${day(m.holiday.end)}` : span(m.holiday.start, m.holiday.end)}${m.holiday.share < 1 ? `, ${Math.round(m.holiday.share * 100)}% of regions` : ''}. ${Math.round(m.share * 100)}% of overnight stays.` }))),
    ...(ev.length + hol.length ? [] : [el('li', { textContent: 'Nothing found in this period.' })])));
}
function table(title, list) {
  const rows = list.map((p) => {
    const d = destOf(p), n = monitor ? serious(alertsFor(items(), codeOf(p), centreOf(d))).length : null, days = d && calendar.forecastFor(d), next = d ? ahead(days, today) : [], best = next.length ? top(next) : null, peak = d && extremeWeek(days);
    return el('tr', {}, el('td', { className: 'places' }, press(nameOf(p), () => { if (places.includes(p)) { active = p; render(); } else addPlace(p); }, 'plain')), el('td', { textContent: n === null ? '–' : n || 'None' }),
      el('td', { textContent: best ? `${day(best.date, { day: 'numeric', month: 'short' })} (${Math.round(best.index)})` : 'No forecast' }), el('td', { textContent: peak ? span(peak.start, peak.end) : '–' }));
  });
  const s = section(title, '', el('div', { className: 'scroll' }, el('table', {}, el('thead', {}, el('tr', {}, ...['Place', 'Serious alerts', 'Busiest day, next 8 weeks', `Peak week of ${planner.year}`].map((t) => el('th', { textContent: t })))), el('tbody', {}, ...rows))));
  s.className = 'full'; return s;
}

// Local facts that fill in the recommendations and the playbook. Countries have none.
function factsFor(d) {
  if (!d) return {};
  const days = calendar.forecastFor(d), left = ahead(days, today, 366), next = left.length > 7 ? left : days, peak = extremeWeek(next), best = top(next);
  const areas = rankAreas(d.areas?.list, { ...best, events: [] }).map((a) => a.name), high = new Map(next.filter((x) => x.index >= 75).map((x) => [x.date, x.index]));
  const events = d.published.filter((e) => drawsCrowd(e) && [...high.keys()].some((k) => e.start <= k && k <= e.end)).map((e) => ({ e, at: Math.max(...[...high].filter(([k]) => e.start <= k && k <= e.end).map(([, v]) => v)) })).sort((a, b) => b.at - a.at);
  const very = next.filter((x) => x.level.id === 4).length;
  return { week: span(peak.start, peak.end), area: areas[0], area2: areas[1], event: events[0]?.e.name, busy: very && `${very} very busy days` };
}
const checkPlace = (p) => { const d = destOf(p); return { id: p, name: nameOf(p), area: d?.area, facts: factsFor(d) }; };
let checkTab = '';
function openCheck(t) { checkTab = t; jump('pressure'); scrollTo(0, 0); }
function checkSection(p) {
  const r = check.result(p), open = r.actions.filter((a) => a.status < 2).slice(0, 5), started = r.prep.answered > 0;
  const s = section('Visitor pressure check', '', check.meters(r));
  if (open.length) s.append(el('h3', { textContent: 'Do these first' }), el('ol', { className: 'facts' }, ...open.map((a, i) => el('li', {}, `${i + 1}. ${a.title}`, el('small', { textContent: `${a.when}${a.status ? '. In progress' : ''}` })))));
  s.append(started ? press('See results and actions', () => openCheck('results'), 'main') : press('Start the assessment', () => openCheck('questions'), 'main'));
  s.className = 'full'; return s;
}
function pressureView() {
  const t = checkTab; checkTab = '';
  if (active && check.ready()) return check.show(checkPlace(active), t);
  $('v-pressure').replaceChildren(el('p', { className: 'reading', textContent: check.ready() ? 'Choose a place on the overview first.' : "The assessment content isn't included in this copy of the app." }), press('Go to the overview', () => { location.hash = 'overview'; }));
  return { title: 'Visitor pressure check', sub: 'How much pressure there is, how ready you are for it, and what to do first.' };
}

function overview() {
  if (!active) {
    const box = el('div', { className: 'choices' }, ...planner.destinations.map((d) => press(d.name, () => addPlace(d.id))));
    const pick = el('select', { id: 'firstcountry' }, ...placeOptions('Choose a country…')); pick.querySelector('optgroup').remove(); pick.onchange = () => pick.value && addPlace(pick.value);
    $('v-overview').replaceChildren(el('div', { className: 'start' }, el('h2', { textContent: 'Cities and regions' }), el('p', { className: 'muted', textContent: `Alerts, plus a day-by-day crowd forecast for ${planner.year} and the areas likely to be busiest.` }), box,
      el('h2', { textContent: 'Countries' }), el('p', { className: 'muted', textContent: 'Alerts and foreign travel advice for any country.' }), el('label', { className: 'sr', htmlFor: 'firstcountry', textContent: 'Country' }), pick));
    return { title: 'Choose your cities or countries', sub: 'See current disruption, what other governments tell travellers, and how crowded it is likely to get. Add as many places as you look after.' };
  }
  const code = codeOf(active), d = destOf(active), inside = inCountry(code), kids = [];
  const next = d ? ahead(calendar.forecastFor(d), today) : [];
  if (places.length > 1) kids.push(table('Your places', places));
  if (check.ready()) kids.push(checkSection(active));
  if (monitor) kids.push(nowSection(active));
  if (next.length) kids.push(aheadSection(d, next));
  if (monitor) kids.push(adviceSection(code));
  if (next.length) kids.push(areaSection(d, next));
  if (monitor && d) kids.push(marketSection(d, code));
  if (next.length) kids.push(comingSection(d, next));
  if (!d) kids.push(inside.length ? table(`Destinations in ${the(code)}`, inside.map((x) => x.id)) : section('Crowd forecast', '', el('p', { className: 'clear', textContent: `Not available for ${the(code)} yet. It covers ${planner.destinations.length} European destinations.` })));
  if (d && !next.length) kids.push(section('Crowd forecast', '', el('p', { className: 'clear', textContent: `The forecast for ${planner.year} has ended.` })));
  $('v-overview').replaceChildren(el('div', { className: 'over' }, ...kids.filter(Boolean)));
  const n = monitor ? serious(alertsFor(items(), code, centreOf(d))).length : 0, best = next.length && top(next), m = monitor && d ? marketAlerts(items(), d.markets, code).length : 0;
  return { title: nameOf(active), sub: [monitor ? `${n ? plural(n, 'serious alert') : 'No serious alerts'} in or near ${the(code)}.` : 'Alerts could not be loaded.', m ? `${plural(m, 'main visitor market')} ${m === 1 ? 'has' : 'have'} one at home.` : '', best ? `The busiest day in the next 8 weeks is likely to be ${day(best.date)}.` : ''].filter(Boolean).join(' ') };
}

function calendarView() {
  const d = active && destOf(active), inside = active && !d ? inCountry(codeOf(active)) : [], open = !d;
  $('calbody').hidden = open; $('nocalendar').hidden = $('caldests').hidden = !open;
  if (d) { calendar.pick(d.id); return calendar.head; }
  $('nocalendar').textContent = active && !inside.length ? `There is no crowd forecast for ${the(codeOf(active))} yet. These destinations have one:` : 'Choose a destination:';
  $('caldests').replaceChildren(...(inside.length ? inside : planner.destinations).map((x) => press(x.name, () => addPlace(x.id))));
  return { title: 'Crowd calendar', sub: `A day-by-day forecast of visitor pressure for ${planner.year}.` };
}

function render() {
  const v = view();
  renderChips();
  for (const x of VIEWS) $(`v-${x}`).hidden = x !== v;
  for (const a of document.querySelectorAll('nav a')) if (a.hash === `#${v}`) a.setAttribute('aria-current', 'page'); else a.removeAttribute('aria-current');
  $('w-mapbox').hidden = v !== 'world' || !monitor;
  if (v === 'world' && !monitor) $('v-world').hidden = true;
  const head = v === 'overview' ? overview() : v === 'pressure' ? pressureView() : v === 'calendar' ? calendarView() : monitor ? world.head : { title: "The disruption data couldn't be loaded", sub: 'Refresh the page to try again.' };
  $('headline').textContent = head.title; $('summary').textContent = head.sub;
}

try {
  const get = async (u) => { const r = await fetch(u); if (!r.ok) throw new Error(`${u}: ${r.status}`); return r.json(); };
  const optional = (u) => get(u).catch((err) => { console.error(err); return null; }); // each view works without the others' data
  const [p, areas, m, land, content, bench] = await Promise.all([get('data/planner.json'), optional('data/areas.json'), optional('data/monitor.json'), optional('data/land.json'), optional('data/private/pressure.json'), optional('data/benchmarks.json')]);
  planner = p; monitor = m;
  calendar.init(planner, areas, () => { if (view() === 'calendar') { $('headline').textContent = calendar.head.title; $('summary').textContent = calendar.head.sub; } });
  if (content) check.init(content, bench, () => {});
  if (monitor) {
    world.init(monitor, land ?? { path: '' });
    if (world.late()) { $('old').hidden = false; $('old').textContent = `The disruption data is ${world.age()} old, so an update was missed. Check the sources for the current situation.`; }
  }
  $('add').append(...placeOptions('Add a city or country…'));
  $('add').onchange = (e) => { const p = e.target.value; e.target.value = ''; if (p) addPlace(p); };
  const saved = store.get('do:places', [store.get('vpp:destination', null)].filter(Boolean));
  active = store.get('do:active', null);
  setPlaces((Array.isArray(saved) ? saved : []).filter(valid));
  addEventListener('hashchange', () => { if (!jumping) { render(); scrollTo(0, 0); } jumping = false; });
} catch (err) {
  console.error(err);
  $('headline').textContent = "The data couldn't be loaded. Refresh the page to try again.";
}
