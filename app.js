import { $, el, link, plural, store, svg } from './dom.js';
import * as calendar from './calendar.js';
import * as check from './check.js';
import * as world from './world.js';
import { drawsCrowd, extremeWeek, rankAreas } from './model.js';
import { ahead, alertsFor, holidaysAhead, marketAlerts, serious } from './overview.js';

// The shell: the home page, the places a person follows, the four views, and the overview of the active place.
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

let planner, monitor, europe, places = [], active = null, jumping = false, lastView = '';
const destOf = (p) => planner.destinations.find((d) => d.id === p);
const codeOf = (p) => (p.startsWith('c-') ? p.slice(2) : iso2(destOf(p).country));
const nameOf = (p) => destOf(p)?.name ?? country(codeOf(p));
const inCountry = (c) => planner.destinations.filter((d) => iso2(d.country) === c);
const valid = (p) => typeof p === 'string' && (p.startsWith('c-') ? /^c-[A-Z]{2}$/.test(p) : !!destOf(p));
// The middle of a destination's busy areas. Regions with several towns use the strongest one.
const centreOf = (d) => d?.areas?.list[0];
const items = () => monitor?.items ?? [];
// The app opens on a home page with no place chosen. An overview needs a place, so without one it is home too.
const view = () => { const h = location.hash.slice(1); return VIEWS.includes(h) && (active || h !== 'overview') ? h : 'home'; };
const press = (text, onclick, className = '') => Object.assign(el('button', { type: 'button', textContent: text, className }), { onclick });
const top = (days) => days.reduce((a, b) => (b.index > a.index ? b : a));

// Opens a view that then scrolls to its own spot, so the usual return to the top is skipped.
function jump(v) { jumping = view() !== v; location.hash = v; render(); }
function openDay(id, date) {
  if (!places.includes(id)) places.push(id);
  setPlaces(places, id); jump('calendar'); calendar.showDay(date);
}
let checkTab = '';
function openCheck(t) { checkTab = t; jump('pressure'); scrollTo(0, 0); }
const openAlert = (id) => { jump('world'); world.show(id); };

function setPlaces(list, next) {
  places = [...new Set(list)]; active = next ?? (places.includes(active) ? active : null);
  store.set('do:places', places); store.set('do:active', active);
  const codes = new Set(places.flatMap((p) => [codeOf(p), ...(destOf(p) ? [destOf(p)] : inCountry(codeOf(p))).flatMap((d) => d.markets.map((m) => m.code))]));
  const near = new Set(places.flatMap((p) => alertsFor(items(), codeOf(p), centreOf(destOf(p))).map((i) => i.id)));
  if (monitor) world.follow((i) => near.has(i.id) || i.cc?.some((c) => codes.has(c)), places.length > 0);
  if (active && view() === 'home') { jump('overview'); scrollTo(0, 0); } else render();
}
const addPlace = (p) => setPlaces([...places, p], p);

// ---------- The place picker
const picker = $('picker'), find = $('find');
const countryCodes = () => [...new Set([...Object.keys(monitor?.advice ?? {}), ...planner.destinations.map((d) => iso2(d.country))])];
const plain = (s) => s.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();
function openPicker() { find.value = ''; drawPicker(); picker.showModal(); }
function drawPicker() {
  const q = plain(find.value.trim()), hit = (n) => plain(n).includes(q);
  const choose = (p) => { picker.close(); addPlace(p); };
  $('mine').hidden = !places.length;
  $('minelist').replaceChildren(...places.map((p) => {
    const b = press(nameOf(p), () => choose(p)), x = press('Remove', () => { setPlaces(places.filter((y) => y !== p)); drawPicker(); (document.querySelector('#minelist button') ?? find).focus(); }, 'plain');
    if (p === active) b.setAttribute('aria-current', 'true');
    x.setAttribute('aria-label', `Remove ${nameOf(p)}`);
    return el('li', {}, b, x);
  }));
  const cities = planner.destinations.filter((d) => !places.includes(d.id) && (hit(d.name) || hit(country(iso2(d.country)))));
  const lands = q ? countryCodes().filter((c) => !places.includes(`c-${c}`) && hit(country(c))).sort((a, b) => country(a).localeCompare(country(b))).slice(0, 12) : [];
  const group = (title, note, list) => (list.length ? [el('h3', { textContent: title }), el('p', { className: 'muted', textContent: note }), el('div', { className: 'choices' }, ...list)] : []);
  $('found').replaceChildren(...group('Cities and regions', `Crowd forecast for ${planner.year}, pressure check and alerts`, cities.map((d) => press(d.name, () => choose(d.id)))),
    ...group('Countries', 'Alerts, travel advice and readiness questions', lands.map((c) => press(country(c), () => choose(`c-${c}`)))),
    ...(q ? (cities.length + lands.length ? [] : [el('p', { textContent: 'No match. Try the English name of the country.' })]) : [el('p', { className: 'muted', textContent: 'Looking for a country? Type its name above.' })]));
}
find.oninput = drawPicker;
find.onkeydown = (e) => { if (e.key === 'Enter') { e.preventDefault(); $('found').querySelector('button')?.click(); } };
$('switch').onclick = openPicker;
$('pickerclose').onclick = () => picker.close();
picker.onclick = (e) => { if (e.target === picker) picker.close(); };

// ---------- Pictures
// The whole year as bars, coloured and sized by pressure. Hovering reads out a day; a click opens it.
function yearPicture(d, days) {
  const max = Math.max(110, ...days.map((x) => x.index)), peak = extremeWeek(days), at = (date) => days.findIndex((x) => x.date === date) / days.length * 100, mid = at(peak.start) + 350 / days.length;
  const art = svg('svg', { viewBox: `0 0 ${days.length} 100`, preserveAspectRatio: 'none', role: 'img', 'aria-label': `Pressure through ${planner.year}. It peaks ${span(peak.start, peak.end)}.` },
    ...days.map((x, i) => svg('rect', { class: `h${x.level.id}`, x: i, width: 1.03, y: 100 - x.index / max * 100, height: x.index / max * 100 })));
  const cursor = el('i', { className: 'cursor', hidden: true }), read = el('p', { className: 'read' }), rest = () => { cursor.hidden = true; read.replaceChildren(el('b', { textContent: `Crowds through ${planner.year}. ` }), 'Select any day to see why it is busy.'); };
  const pin = el('p', { className: 'peak' }, el('b', { textContent: 'Peak week' }), ` ${span(peak.start, peak.end)}`); pin.style.left = `clamp(80px, ${mid}%, calc(100% - 80px))`; pin.style.bottom = `${Math.max(...days.filter((x) => Math.abs(at(x.date) - mid) < 10).map((x) => x.index)) / max * 100}%`;
  const box = el('div', { className: 'yearbox' }, art, cursor, pin);
  if (today >= days[0].date && today <= days.at(-1).date) { const t = el('i', { className: 'today', title: 'Today' }); t.style.left = `${at(today)}%`; box.append(t); }
  const pick = (e) => { const r = art.getBoundingClientRect(); return days[Math.max(0, Math.min(days.length - 1, Math.floor((e.clientX - r.left) / r.width * days.length)))]; };
  box.onpointermove = (e) => { const x = pick(e); cursor.hidden = false; cursor.style.left = `${at(x.date)}%`; const ev = d.published.filter((p) => p.start <= x.date && x.date <= p.end); read.replaceChildren(el('b', { textContent: `${day(x.date, { weekday: 'short', day: 'numeric', month: 'long' })}: ${Math.round(x.index)}, ${x.level.name.toLowerCase()}` }), ev.length ? `. ${ev.map((p) => p.name).join(', ')}` : ''); };
  box.onpointerleave = rest; box.onclick = (e) => openDay(d.id, pick(e).date); rest();
  const months = el('div', { className: 'months', ariaHidden: 'true' }, ...Array.from({ length: 12 }, (_, m) => el('span', { textContent: day(`${planner.year}-${String(m + 1).padStart(2, '0')}-01`, { month: 'short' }) })));
  const key = el('ul', { className: 'key' }, ...['Quiet', 'Moderate', 'Busy', 'Very busy'].map((t, i) => el('li', {}, el('i', { className: `h${i + 1}` }), t)));
  return el('div', { className: 'year' }, el('div', { className: 'yearhead' }, read, key), box, months);
}
const ministrip = (days) => svg('svg', { class: 'mini', viewBox: `0 0 ${days.length} 10`, preserveAspectRatio: 'none', 'aria-hidden': 'true' }, ...days.map((x, i) => svg('rect', { class: `f${x.level.id}`, x: i, width: 1.03, height: 10 })));

// Europe, with every country and destination clickable. Buttons beside it do the same for keyboards.
const LABEL = { athens: ['start', 9, 14], thessaloniki: ['start', 9, -5], 'south-aegean': ['end', -10, 12], crete: ['start', 9, 14], dubrovnik: ['start', 10, 5], venice: ['start', 9, -7], rome: ['end', -10, 5], vienna: ['start', 9, 5] };
function europeMap() {
  const k = europe.w / (europe.east - europe.west), rad = Math.PI / 180, merc = (l) => Math.log(Math.tan(Math.PI / 4 + l * rad / 2)) / rad;
  const root = svg('svg', { class: 'europe', viewBox: `0 0 ${europe.w} ${europe.h}`, 'aria-hidden': 'true' });
  for (const c of europe.countries) {
    const known = c.code && countryCodes().includes(c.code), p = svg('path', { d: c.d, class: known ? 'land' : 'land off' });
    if (known) { p.append(svg('title', {}, country(c.code))); p.onclick = () => addPlace(`c-${c.code}`); }
    root.append(p);
  }
  for (const d of planner.destinations) {
    const c = centreOf(d); if (!c) continue;
    const [anchor, dx, dy] = LABEL[d.id] ?? ['start', 10, 5], x = (c.lon - europe.west) * k, y = (merc(europe.north) - merc(c.lat)) * k;
    const g = svg('g', { class: 'town' }, svg('circle', { cx: x, cy: y, r: 16, class: 'hit' }), svg('circle', { cx: x, cy: y, r: 6 }), svg('text', { x: x + dx, y: y + dy, 'text-anchor': anchor }, d.name.split(' and ')[0].replace('Croatian ', '').replace(' islands', '').replace('Adriatic coast', 'Croatian coast')));
    g.onclick = () => addPlace(d.id); root.append(g);
  }
  return root;
}

// ---------- Overview sections
const band = (tone, ...kids) => el('section', { className: `band ${tone}` }, el('div', { className: 'wrap' }, ...kids));
const heading = (title, note) => el('div', { className: 'head' }, el('h2', { textContent: title }), note ? el('p', { textContent: note }) : null);
const fact = (value, label, note, go) => { const b = el('button', { type: 'button', className: 'fact' }, el('span', { textContent: label }), el('b', { textContent: value }), el('small', { textContent: note })); b.onclick = go; return b; };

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

// What to do next: one question to start with, or the first actions.
function nextBand(p) {
  const r = check.result(p), open = r.actions.filter((a) => a.status < 2);
  if (r.prep.score === null) {
    const started = r.prep.answered > 0;
    return band('warm', el('div', { className: 'invite' }, el('div', {}, el('h2', { textContent: `How ready is ${p.startsWith('c-') ? the(codeOf(p)) : nameOf(p)} for its busiest days?` }), el('p', { textContent: started ? `You have answered ${r.prep.answered} of ${r.prep.total} questions. ${plural(r.prep.need, 'more clear answer')} and you get a score.` : `${r.prep.total} quick questions give you a readiness score, a ranked action plan and the tools to carry it out.` }), press(started ? 'Continue the check' : 'See all questions', () => openCheck('questions'))),
      check.firstQuestion(checkPlace(p), () => openCheck('questions'))));
  }
  return band('warm', el('div', { className: 'headrow' }, heading(open.length ? 'What to do first' : 'Every recommended action is done', open.length ? 'Ranked by size of the gap, likely impact and effort.' : 'Repeat the check to see how your score has changed.'), press(open.length ? `Open the full plan (${plural(open.length, 'action')})` : 'Open the check', () => openCheck('results'))),
    el('ol', { className: 'firsts' }, ...open.slice(0, 3).map((a, i) => el('li', {}, el('b', { textContent: i + 1 }), el('div', {}, el('h3', { textContent: a.title }), el('p', { textContent: check.text(a.first, factsFor(destOf(p))) }), el('p', { className: 'when', textContent: `${a.when}. ${a.who || a.owner}${a.status ? '. In progress' : ''}` }))))));
}

// Eight weeks as one picture: daily bars, with events and holidays as bars underneath.
function weeksBand(d, next) {
  const from = next[0].date, to = next.at(-1).date, n = next.length, best = top(next), max = Math.max(30, best.index * 1.05), at = (s) => Math.max(0, Math.min(n - 1, Math.round((Date.parse(s) - Date.parse(from)) / 864e5)));
  const bars = el('div', { className: 'strip' }, ...next.map((x) => { const i = el('i', { className: `b${x.level.id}`, title: `${day(x.date, { weekday: 'short', day: 'numeric', month: 'long' })}: ${Math.round(x.index)}, ${x.level.name.toLowerCase()}` }); i.style.height = `${x.index / max * 100}%`; i.dataset.d = x.date; return i; }));
  bars.onclick = (e) => e.target.dataset.d && openDay(d.id, e.target.dataset.d);
  bars.setAttribute('role', 'img'); bars.setAttribute('aria-label', `Daily pressure from ${day(from)} to ${day(to)}. Highest on ${day(best.date)}, at ${Math.round(best.index)}.`);
  const row = (name, note, start, end, cls, url) => { const i = el('i', { className: cls }); i.style.left = `${at(start) / n * 100}%`; i.style.width = `${(at(end) - at(start) + 1) / n * 100}%`; return el('li', {}, el('p', {}, link(name, url), el('small', { textContent: note })), el('div', { className: 'lane' }, i)); };
  const ev = d.published.filter((e) => e.end >= from && e.start <= to).slice(0, 6), hol = [];
  // Markets on holiday over the same dates share a row.
  for (const m of holidaysAhead(d.markets, planner.holidays, from, to)) {
    const same = hol.find((h) => h.start === m.holiday.start && h.end === m.holiday.end);
    if (same) { same.names.push(m.name); same.share += m.share; } else hol.push({ start: m.holiday.start, end: m.holiday.end, names: [m.name], share: m.share });
  }
  const weeks = el('div', { className: 'weeks', ariaHidden: 'true' }, ...next.filter((_, i) => i % 14 === 0).map((x) => el('span', { textContent: day(x.date, { day: 'numeric', month: 'short' }) })));
  return band('', el('div', { className: 'headrow' }, heading(`The next ${Math.round(n / 7)} weeks${best.level.id === 1 ? ' look quiet' : `: busiest on ${day(best.date)}`}`, `Highest day: ${day(best.date, { weekday: 'long', day: 'numeric', month: 'long' })}, at ${Math.round(best.index)}, where 100 is an average day in the busiest month.`), press('Open this day', () => openDay(d.id, best.date))),
    el('div', { className: 'gantt' }, el('div', { className: 'ganttop' }, bars, weeks), el('ul', {},
      ...ev.map((e) => row(e.name, `${span(e.start, e.end)}${e.tentative ? ', to be confirmed' : ''}. ${e.wide ? 'Across the city' : e.areas.length ? e.areas.join(' and ') : 'Venue not confirmed'}`, e.start, e.end, 'ev', e.url)),
      ...hol.slice(0, 5).map((m) => row(`School holidays: ${m.names.slice(0, 3).join(', ')}${m.names.length > 3 ? ` and ${m.names.length - 3} more` : ''}`, `${m.start === `${planner.year}-01-01` ? `Until ${day(m.end)}` : span(m.start, m.end)}. ${Math.round(m.share * 100)}% of overnight stays`, m.start, m.end, 'hol')),
      ...(ev.length + hol.length ? [] : [el('li', { textContent: 'No published events or main-market school holidays found in this period.' })]))));
}

const alertRow = (i) => { const b = el('button', { type: 'button', className: 'alert' }, el('span', { className: `lv lv${i.level}`, textContent: world.LEVELS[i.level] }), el('span', {}, el('b', { textContent: i.title }), el('small', { textContent: [i.detail, i.away !== undefined && `about ${i.away} km away`, i.status === 'confirmed' ? 'confirmed' : 'single source'].filter(Boolean).join(' · ') }))); b.onclick = () => openAlert(i.id); return el('li', {}, b); };
function nowPart(p) {
  const code = codeOf(p), d = destOf(p), all = alertsFor(items(), code, centreOf(d)), list = serious(all), rest = all.length - Math.min(5, list.length);
  const works = monitor.sources.filter((s) => s.health === 'ok').length;
  return el('div', {}, heading(list.length ? `${plural(list.length, 'serious alert')} in or near ${the(code)}` : `Nothing serious in or near ${the(code)}`, `Checked ${world.age()} ago across ${works} sources.${d ? ' Covers the country and 300 km around.' : ''}`),
    list.length ? el('ul', { className: 'alerts' }, ...list.slice(0, 5).map(alertRow)) : null,
    el('p', { className: 'muted', textContent: `${rest ? `${rest} more ${list.length > 5 ? '' : 'minor '}in Alerts. ` : ''}Strikes, protests and local transport are not covered${code === 'US' ? '' : ', and live airport delays are US only'}.` }));
}
function marketPart(d, code) {
  const list = d.markets.filter((m) => m.code !== code).slice(0, 8), bad = new Map(marketAlerts(items(), d.markets, code).map((m) => [m.code, m.alerts])), max = list[0].share;
  return el('div', {}, heading('Where your visitors come from', `Share of overnight stays in ${d.area}, and any serious alert at home.`), el('ul', { className: 'markets' }, ...list.map((m) => {
    const i = el('i'), a = bad.get(m.code); i.style.width = `${m.share / max * 100}%`;
    const say = a ? press(`${a[0].title.replace(`${m.name}: `, '').replace(/^./, (c) => c.toUpperCase())}${a.length > 1 ? ` and ${a.length - 1} more` : ''}`, () => openAlert(a[0].id), `plain lv${a[0].level}`) : el('span', { className: 'muted', textContent: 'No serious alert' });
    return el('li', {}, el('span', { textContent: m.name }), el('div', { className: 'track' }, i), el('b', { textContent: `${Math.round(m.share * 100)}%` }), say);
  })));
}
function advicePart(code) {
  const list = monitor.advice?.[code] ?? [];
  return el('div', {}, heading(`What other governments tell people about ${the(code)}`, 'This advice affects bookings and travel insurance.'),
    list.length ? el('ul', { className: 'advice' }, ...list.map((a) => el('li', {}, el('b', { className: a.rank >= 2 ? 'lv2' : '', textContent: a.says }), el('p', {}, link(a.source, a.url), `, updated ${world.time(a.time, true)}${now - a.time > 300 * 864e5 ? ` ${new Date(a.time).getUTCFullYear()}` : ''}`)))) : el('p', { textContent: 'No advice found in the sources that are working.' }));
}
function areaBand(d, days) {
  const best = top(days), list = rankAreas(d.areas?.list, best, d.published, d.spots);
  if (!list.length) return null;
  const towns = new Set(d.areas.list.map((x) => x.town)).size > 1, first = list[0].town;
  return band('line', el('div', { className: 'spot' }, el('div', {}, calendar.areaMap(list, d.areas.cells ?? [], first), el('p', { className: 'muted', textContent: `${towns ? `${first} is shown. ` : ''}${d.areas.stays ? 'Larger dots mean more guest stays.' : 'Order based on sights only.'}` })),
    el('div', {}, heading('Where crowds gather on the busiest day', `${day(best.date, { weekday: 'long', day: 'numeric', month: 'long' })}, strongest first.`), el('ol', { className: 'ranks' }, ...list.slice(0, 6).map((a, i) => el('li', {}, el('b', { textContent: i + 1 }), el('span', {}, a.name, el('small', { textContent: [towns && a.town, a.published.map((e) => e.name).join(', ')].filter(Boolean).join('. ') }))))), press('See every area', () => { openDay(d.id, best.date); calendar.showAreas(); }))));
}
function compareBand(title, list) {
  return band('line', heading(title, `Each strip is ${planner.year}, January to December.`), el('ul', { className: 'compare' }, ...list.map((p) => {
    const d = destOf(p), days = d && calendar.forecastFor(d), peak = d && extremeWeek(days), n = monitor ? serious(alertsFor(items(), codeOf(p), centreOf(d))).length : null, r = check.ready() ? check.result(p) : null;
    const b = el('button', { type: 'button' }, el('b', { textContent: nameOf(p) }), d ? ministrip(days) : el('span', { className: 'muted', textContent: 'No crowd forecast' }),
      el('span', { textContent: [peak && `Peaks ${span(peak.start, peak.end)}`, r?.exp && `exposure ${r.exp.score}`, r && (r.prep.score === null ? 'readiness not checked' : `readiness ${r.prep.score}`), n !== null && (n ? plural(n, 'serious alert') : 'no serious alerts')].filter(Boolean).join(' · ').replace(/^./, (c) => c.toUpperCase()) }));
    b.onclick = () => { if (places.includes(p)) setPlaces(places, p); else addPlace(p); scrollTo(0, 0); }; return el('li', {}, b);
  })));
}

function welcome() {
  const go = press('Search cities and countries', openPicker, 'main');
  $('extra').replaceChildren(el('div', { className: 'welcome' }, el('div', {}, go, ...(places.length ? [el('h2', { textContent: 'Your places' }), el('div', { className: 'choices yours' }, ...places.map((p) => press(nameOf(p), () => addPlace(p))))] : []), el('h2', { textContent: `With a crowd forecast for ${planner.year}` }), el('div', { className: 'choices' }, ...planner.destinations.filter((d) => !places.includes(d.id)).map((d) => press(d.name, () => addPlace(d.id)))), el('p', { textContent: 'Any other country works too: you get alerts, foreign travel advice and the readiness check.' })), europe ? europeMap() : ''));
  $('v-overview').replaceChildren(band('', el('ul', { className: 'three' }, ...[['See it coming', 'A day-by-day forecast of crowds, with the events, holidays and areas behind each busy day.'], ['Know if you are ready', 'Fifteen questions and open data give two scores: how much pressure you face, and how prepared you are.'], ['Act on it', 'A ranked plan for your destination, with a playbook and checklists your teams can use.']].map(([t, x]) => el('li', {}, el('h2', { textContent: t }), el('p', { textContent: x }))))));
  return { title: 'How busy will your destination get, and are you ready?', sub: 'Choose the city, region or country you look after.' };
}

function overview() {
  const code = codeOf(active), d = destOf(active), inside = inCountry(code), days = d ? calendar.forecastFor(d) : [], next = ahead(days, today), left = ahead(days, today, 366), kids = [];
  const n = monitor ? serious(alertsFor(items(), code, centreOf(d))).length : null, r = check.ready() ? check.result(active) : null, peak = d && extremeWeek(left.length > 7 ? left : days);
  const facts = [
    r?.exp ? fact(r.exp.score, 'Exposure to pressure', `${check.EXPOSURE[check.band(r.exp.score)]}, compared with EU tourist areas`, () => openCheck('results')) : null,
    r ? fact(r.prep.score ?? '?', 'Readiness', r.prep.score === null ? 'Not checked yet' : check.READY[check.band(r.prep.score)], () => openCheck(r.prep.score === null ? 'questions' : 'results')) : null,
    n !== null ? fact(n, 'Serious alerts', `In or near ${the(code)}`, () => { location.hash = 'world'; }) : null,
    d ? fact(left.filter((x) => x.level.id === 4).length, 'Very busy days', left.length === days.length ? `In ${planner.year}` : 'Still to come this year', () => openDay(d.id, top(left.length ? left : days).date)) : null];
  $('extra').replaceChildren(el('div', { className: 'factrow' }, ...facts.filter(Boolean)), d ? yearPicture(d, days) : '');
  if (check.ready()) kids.push(nextBand(active));
  if (next.length) kids.push(weeksBand(d, next));
  if (monitor) kids.push(band('line', el('div', { className: 'two' }, d ? el('div', { className: 'stackd' }, nowPart(active), advicePart(code)) : nowPart(active), d ? marketPart(d, code) : advicePart(code))));
  if (d) kids.push(areaBand(d, left.length ? left : days));
  if (!d && inside.length) kids.push(compareBand(`Destinations in ${the(code)}`, inside.map((x) => x.id)));
  if (!d && !inside.length) kids.push(band('', heading('No crowd forecast here yet', `It covers ${planner.destinations.length} European destinations. Alerts, advice and the readiness check work for ${the(code)}.`)));
  if (places.length > 1) kids.push(compareBand('Your places side by side', places));
  $('v-overview').replaceChildren(...kids.filter(Boolean));
  const near = next.length && top(next).level.id;
  return { title: nameOf(active), sub: d ? `${next.length ? `${['Quiet', 'Moderate', 'Busy', 'Very busy'][near - 1]} over the next ${Math.round(next.length / 7)} weeks. ` : ''}Pressure peaks ${span(peak.start, peak.end)}.` : monitor ? `${n ? plural(n, 'serious alert') : 'No serious alerts'} right now.` : '' };
}

function pressureView() {
  const t = checkTab; checkTab = '';
  if (active && check.ready()) return check.show(checkPlace(active), t);
  $('v-pressure').replaceChildren(el('p', { className: 'reading', textContent: check.ready() ? 'Choose a place first. The check is saved separately for each one.' : "The assessment content isn't included in this copy of the app." }), press('Choose a place', openPicker, 'main'));
  return { title: 'Pressure check', sub: 'How much pressure there is, how ready you are, and what to do first.' };
}
function calendarView() {
  const d = active && destOf(active), inside = active && !d ? inCountry(codeOf(active)) : [], open = !d;
  $('calbody').hidden = open; $('nocalendar').hidden = $('caldests').hidden = !open;
  if (d) { calendar.pick(d.id); return calendar.head; }
  $('nocalendar').textContent = active && !inside.length ? `There is no crowd forecast for ${the(codeOf(active))} yet. These destinations have one:` : 'Choose a destination:';
  $('caldests').replaceChildren(...(inside.length ? inside : planner.destinations).map((x) => press(x.name, () => addPlace(x.id))));
  return { title: 'Crowd calendar', sub: `A day-by-day forecast of visitor pressure for ${planner.year}.` };
}

const setHead = (h) => { $('headline').textContent = h.title; $('summary').textContent = h.sub; };
function render() {
  const v = view(), moved = v !== lastView; lastView = v;
  if (v === 'home' && active) { active = null; store.set('do:active', null); }
  document.body.dataset.view = v === 'home' ? 'welcome' : v;
  document.querySelector('nav a').hidden = !active;
  $('place').textContent = active ? nameOf(active) : 'Choose a place';
  $('switch').setAttribute('aria-label', active ? `${nameOf(active)}. Change place` : 'Choose a place');
  for (const x of VIEWS) $(`v-${x}`).hidden = x !== (v === 'home' ? 'overview' : v);
  for (const a of document.querySelectorAll('nav a')) if (a.hash === `#${v}`) a.setAttribute('aria-current', 'page'); else a.removeAttribute('aria-current');
  $('w-mapbox').hidden = v !== 'world' || !monitor;
  if (v === 'world' && !monitor) $('v-world').hidden = true;
  $('old').hidden = !monitor || !world.late() || !['overview', 'world'].includes(v);
  if (v !== 'overview' && v !== 'home') $('extra').replaceChildren();
  setHead(v === 'home' ? welcome() : v === 'overview' ? overview() : v === 'pressure' ? pressureView() : v === 'calendar' ? calendarView() : monitor ? world.head() : { title: "The alerts couldn't be loaded", sub: 'Refresh the page to try again.' });
  return moved;
}

try {
  const get = async (u) => { const r = await fetch(u); if (!r.ok) throw new Error(`${u}: ${r.status}`); return r.json(); };
  const optional = (u) => get(u).catch((err) => { console.error(err); return null; }); // each view works without the others' data
  const [p, areas, m, land, content, bench, eu] = await Promise.all([get('data/planner.json'), ...['areas', 'monitor', 'land', 'private/pressure', 'benchmarks', 'europe'].map((f) => optional(`data/${f}.json`))]);
  planner = p; monitor = m; europe = eu;
  calendar.init(planner, areas, () => { if (view() === 'calendar') setHead(calendar.head); });
  if (content) check.init(content, bench, (h) => { if (view() === 'pressure') setHead(h); });
  if (monitor) {
    world.init(monitor, land ?? { path: '' }, () => { if (view() === 'world') setHead(world.head()); });
    if (world.late()) $('old').textContent = `The alerts are ${world.age()} old, so an update was missed. Check the sources for the current situation.`;
  }
  const saved = store.get('do:places', [store.get('vpp:destination', null)].filter(Boolean));
  active = store.get('do:active', null); if (active && (!valid(active) || view() === 'home')) active = null;
  setPlaces((Array.isArray(saved) ? saved : []).filter(valid));
  addEventListener('hashchange', () => { if (!jumping) { render(); scrollTo(0, 0); } jumping = false; });
} catch (err) {
  console.error(err);
  $('headline').textContent = "The data couldn't be loaded. Refresh the page to try again.";
}
