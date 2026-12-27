import { drawsCrowd, placeEvents, rankAreas, smooth, busyPeriods, addDays, forecast, extremeWeek, levelOf, LEVELS, DEFAULTS, weekday, cleanEvent, parseEvents, toCsv, parse } from './model.js';

import { $, el, link, plural, store } from './dom.js';

// The crowd calendar for one destination. The shell calls init once, then pick for each destination.
const fmt = (d, o) => new Intl.DateTimeFormat('en-GB', { timeZone: 'UTC', ...o }).format(parse(d));
const long = (d) => fmt(d, { weekday: 'long', day: 'numeric', month: 'long' });
const short = (d) => fmt(d, { day: 'numeric', month: 'short' });
const num = (n) => Math.round(n).toLocaleString('en-GB');

let data, dest, days, week, selected, events = [], changed = () => {};
export let head = { title: '', sub: '' };
let settings = { ...DEFAULTS, ...store.get('vpp:settings:2', {}) };
const tip = el('div', { id: 'tip', hidden: true });
document.body.append(tip);

const publishedOn = (date) => dest.published.filter((e) => e.start <= date && date <= e.end);
const when = (e) => (e.start === e.end ? short(e.start) : `${short(e.start)} – ${short(e.end)}`);
const range = (a, b) => (a === b ? fmt(a, { day: 'numeric', month: 'long' }) : a.slice(0, 7) === b.slice(0, 7)
  ? `${+a.slice(8)}–${fmt(b, { day: 'numeric', month: 'long' })}`
  : `${fmt(a, { day: 'numeric', month: 'long' })} – ${fmt(b, { day: 'numeric', month: 'long' })}`);
const signed = (n) => (n > 0 ? `+${n}` : n < 0 ? `−${-n}` : '0');
const counted = (e) => events.some((x) => x.name === e.name && x.start <= e.end && e.start <= x.end);
// Where a published event takes place, in words.
const placeText = (e) => (e.wide ? 'Across the city' : e.areas?.length ? `${e.usual ? 'Usual place' : 'At'}: ${e.areas.join(' and ')}` : 'Venue not confirmed');

function reasons(d) {
  const out = d.events.map((e) => `${e.name} (+${num(e.people)})`);
  out.push(...publishedOn(d.date).map((e) => e.name));
  if (d.off.length) out.push(`${d.off.slice(0, 3).map((o) => `${o.name}: ${o.reason}`).join('; ')}${d.off.length > 3 ? `; and ${d.off.length - 3} more` : ''}`);
  if (d.weekend) out.push('Weekend');
  return out;
}

// Whole-number parts that always add up to the rounded index.
function wholeParts(parts, index) {
  const holiday = Math.round(parts.holiday), weekend = Math.round(parts.weekend), extra = Math.round(parts.events);
  return { season: Math.round(index) - holiday - weekend - extra, holiday, weekend, events: extra };
}

function placeTip(r) {
  tip.hidden = false;
  const t = tip.getBoundingClientRect();
  tip.style.left = `${Math.max(8, Math.min(innerWidth - t.width - 8, r.left + r.width / 2 - t.width / 2))}px`;
  tip.style.top = `${r.top - t.height - 8 < 8 ? r.bottom + 8 : r.top - t.height - 8}px`;
}

function showTip(d, node) {
  tip.replaceChildren(el('b', { textContent: `${Math.round(d.index)} · ${d.level.name}` }), long(d.date), ...publishedOn(d.date).map((e) => el('div', { textContent: e.name })));
  placeTip(node.getBoundingClientRect());
}

function renderCalendar() {
  const months = Array.from({ length: 12 }, () => []);
  days.forEach((d) => months[d.month].push(d));
  $('calendar').replaceChildren(...months.map((list) => {
    const grid = el('div', { className: 'grid' }, ...['M', 'T', 'W', 'T', 'F', 'S', 'S'].map((t) => el('span', { textContent: t, ariaHidden: 'true' })));
    list.forEach((d, i) => {
      const b = el('button', { type: 'button', className: `day b${d.level.id}${d.events.length ? ' has' : publishedOn(d.date).length ? ' pub' : ''}`, textContent: i + 1 });
      b.dataset.date = d.date;
      if (i === 0) b.style.gridColumnStart = weekday(d.date) + 1;
      b.setAttribute('aria-label', `${long(d.date)}, index ${Math.round(d.index)}, ${d.level.name}${d.events.length || publishedOn(d.date).length ? ', has events' : ''}`);
      b.setAttribute('aria-pressed', d.date === selected);
      b.onclick = () => choose(d.date);
      b.onpointerenter = (e) => { if (e.pointerType !== 'touch') showTip(d, b); };
      b.onfocus = () => { if (b.matches(':focus-visible')) showTip(d, b); };
      b.onpointerleave = b.onblur = () => { tip.hidden = true; };
      grid.append(b);
    });
    return el('div', { className: 'month' }, el('h3', { textContent: fmt(list[0].date, { month: 'long' }) }), grid);
  }));
}
const mark = () => document.querySelectorAll('.day').forEach((b) => b.setAttribute('aria-pressed', b.dataset.date === selected));

// Opens a tab. On small screens the panel is a sheet, so it also slides up.
const TABS = ['day', 'events', 'assume'];
function openTab(name, open = true) {
  for (const t of TABS) {
    $(`tab-${t}`).setAttribute('aria-selected', t === name);
    $(`tab-${t}`).tabIndex = t === name ? 0 : -1;
    $(`p-${t}`).hidden = t !== name;
  }
  if (open) $('panel').classList.add('open');
  document.querySelector('.sheet').scrollTop = 0;
}

function choose(date, scroll) {
  selected = date;
  tip.hidden = true;
  mark(); renderDetail(); renderAreas(); drawChart(); openTab('day');
  const b = document.querySelector(`[data-date="${date}"]`);
  const sheetTop = matchMedia('(max-width:960px)').matches ? $('panel').getBoundingClientRect().top : innerHeight;
  const r = b.getBoundingClientRect();
  if (scroll || r.bottom > sheetTop - 8) {
    const calm = matchMedia('(prefers-reduced-motion:reduce)').matches;
    scrollBy({ top: r.top - Math.max(60, sheetTop / 2 - 20), behavior: calm ? 'auto' : 'smooth' });
  }
}

function fillForm(e) {
  const f = $('eventform').elements;
  f.name.value = e.name; f.type.value = e.kind === 'meeting' ? 'Conference or exhibition' : 'Event'; f.start.value = e.start; f.end.value = e.end;
  $('eventmsg').textContent = `${e.known ? `Known attendance: ${num(e.known.people)} in total (${e.known.basis}). Many may be locals. ` : ''}Enter the extra visitors you expect per day for ${e.name}, then choose Add.`;
  openTab('events');
  f.people.focus();
}

function publishedItem(e, onDay = false) {
  const kids = [el('span', {}, link(e.name, e.url), el('small', { textContent: `${when(e)}${e.tentative ? ', to be confirmed' : ''}${counted(e) ? '. Counted in the score' : onDay ? '. No visitor figure, so not in the score' : ''}. ${placeText(e)}.${e.known ? ` Attendance: ${num(e.known.people)} (${e.known.basis}).` : ''}` }))];
  if (!counted(e)) {
    const b = el('button', { type: 'button', textContent: 'Add visitors' });
    b.setAttribute('aria-label', `Add visitor numbers for ${e.name}`);
    b.onclick = () => fillForm(e);
    kids.push(b);
  }
  return el('li', {}, ...kids);
}

function renderDetail() {
  const d = days.find((x) => x.date === selected);
  const p = wholeParts(d.parts, d.index);
  const rows = [['Time of year', p.season], ['Holidays', p.holiday], ['Weekend', p.weekend]];
  if (d.events.length) rows.push(['Your events', p.events]);
  const scale = Math.max(100, d.index);
  const parts = el('dl', { className: 'parts' }, ...rows.flatMap(([label, v], i) => {
    const bar = el('i', { className: v < 0 ? 'less' : '' });
    bar.style.width = `${Math.abs(v) / scale * 100}%`;
    return [el('dt', { textContent: label }), el('div', { className: 'track', ariaHidden: 'true' }, bar), el('dd', { textContent: i ? signed(v) : v })];
  }));
  const kids = [
    el('h2', { textContent: long(d.date) }),
    el('div', { className: 'score' }, el('b', { className: `b${d.level.id}`, textContent: Math.round(d.index) }), el('span', { textContent: d.level.name })),
    el('p', { className: 'muted', textContent: `About ${num(+d.nights.toPrecision(2))} overnight visitors across ${dest.area}${d.extra ? `, plus ${num(d.extra)} from your events` : ''}.` }),
    el('h3', { textContent: 'What makes up the score' }), parts,
  ];
  if (p.holiday < 0 || p.weekend < 0) kids.push(el('p', { className: 'muted', textContent: 'A minus means quieter than the average day that month.' }));
  const spots = rankAreas(dest.areas?.list, d, dest.published, dest.spots).slice(0, 3), map = el('button', { type: 'button', className: 'plain', textContent: 'See the map' });
  map.onclick = () => { closePanel(); $('where').scrollIntoView(); };
  if (spots.length) kids.push(el('h3', { textContent: 'Most pressure likely around' }), el('p', {}, `${spots.map((a) => a.name).join('; ')}. `, map));
  const pub = publishedOn(d.date), busy = dest.busyDays?.dates.includes(d.date);
  if (pub.length || d.events.length || busy) {
    kids.push(el('h3', { textContent: 'On this day' }), el('ul', { className: 'list' },
      ...d.events.map((e) => el('li', { textContent: `${e.name}: +${num(e.people)} visitors` })),
      ...pub.filter((e) => !counted(e)).map((e) => publishedItem(e, true)),
      ...pub.filter(counted).map((e) => el('li', {}, link(`${e.name}, source`, e.url))),
      ...(busy ? [el('li', {}, link(dest.busyDays.label, dest.busyDays.url))] : [])));
  }
  kids.push(el('h3', { textContent: 'Holidays in main markets' }));
  if (!d.off.length) kids.push(el('p', { textContent: 'None found.' }));
  else kids.push(el('details', {}, el('summary', { textContent: `${d.off.length} of ${dest.markets.length} main markets on holiday` }),
    el('ul', { className: 'list' }, ...d.off.map((o) => el('li', {}, el('span', {}, o.name, el('small', { textContent: `${o.reason}${o.part < 1 ? `, ${Math.round(o.part * 100)}% of regions` : ''}` })))))));
  $('p-day').replaceChildren(...kids);
}

// Parts of the city, strongest first, for the selected day.
function renderAreas() {
  const d = days.find((x) => x.date === selected), { list: found = [], cells = [], stays } = dest.areas ?? {};
  const list = rankAreas(found, d, dest.published, dest.spots);
  $('where').hidden = !list.length;
  if (!list.length) return;
  const towns = [...new Set(list.map((a) => a.town))];
  $('wheretitle').textContent = `Where pressure is highest in ${towns.length > 1 ? `${towns.slice(0, -1).join(', ')} and ${towns.at(-1)}` : towns[0]}`;
  const level = d.level.id >= 3 ? 'Expect the most pressure in these areas, strongest first.' : 'Any crowding is most likely in these areas, strongest first.';
  $('wherenote').textContent = `${long(d.date)} is ${d.level.name.toLowerCase()} overall (${Math.round(d.index)}). ${level} ${list.some((a) => a.extra || a.big) ? 'Places with a big event that day come first.' : 'No big event is linked to a place that day, so this is the usual order.'}`;
  $('maps').replaceChildren(...towns.map((t) => el('figure', {}, areaMap(list, cells, t), towns.length > 1 ? el('figcaption', { textContent: t }) : '')));
  $('mapkey').textContent = `${stays ? 'Stronger colour means more guest stays in short-term rentals. Numbers match the list.' : 'Numbers match the list. No guest stay data is available here, so the order uses sights only.'}${list.some((a) => a.spot) ? ' A pin on the edge of the map is further out in that direction.' : ''}`;
  const far = new Map(dest.spots.filter((s) => s.far).map((s) => [s.name, s.far]));
  $('elsewhere').replaceChildren(...publishedOn(d.date).filter((e) => e.wide || !e.areas.length || e.areas.some((n) => far.has(n))).map((e) => el('li', {}, link(e.name, e.url), `: ${e.wide ? 'across the city' : e.areas.length ? `${e.areas[0]}, about ${far.get(e.areas[0])} km from the areas above` : 'venue not confirmed'}`)));
  $('elsewheretitle').hidden = !$('elsewhere').children.length;
  const top = Math.max(...found.flatMap((a) => [a.sights, a.stays ?? 0]));
  const bar = (label, v) => { const i = el('i'); i.style.width = `${v / top * 100}%`; return [el('dt', { textContent: label }), el('div', { className: 'track', ariaHidden: 'true' }, i), el('dd', { textContent: `${v < 1 ? v : Math.round(v)}%` })]; };
  $('areas').replaceChildren(...list.map((a) => {
    const known = a.places.filter((p) => p.visitors).slice(0, 2).map((p) => `${p.name}: ${num(p.visitors)} visitors in ${p.year}`);
    const others = a.places.map((p) => p.name).filter((n) => !a.name.includes(n)).slice(0, 3);
    return el('li', {},
      el('div', {},
        el('h3', {}, link(a.name, `https://www.openstreetmap.org/?mlat=${a.lat}&mlon=${a.lon}#map=16/${a.lat}/${a.lon}`), towns.length > 1 ? `, ${a.town}` : ''),
        others.length ? el('p', { textContent: `Also ${others.join(', ')}` }) : '',
        ...a.published.map((e) => el('p', { className: drawsCrowd(e) ? 'extra' : '' }, link(e.name, e.url), `${e.known ? `: ${num(e.known.people)} (${e.known.basis})` : ''}${e.usual ? ', usual place' : ''}`)),
        a.extra ? el('p', { className: 'extra', textContent: a.events.map((e) => `${e.name}: +${num(e.people)}`).join('; ') }) : '',
        known.length ? el('p', { className: 'sum', textContent: `${known.join('. ')}.` }) : ''),
      a.spot ? el('p', { className: 'sum', textContent: 'Event venue' }) : el('dl', { className: 'parts' }, ...bar('Sights', a.sights), ...(a.stays === null ? [] : bar('Stays', a.stays))));
  }));
}

// A town drawn from its guest stays, with the numbered areas on top.
function areaMap(list, cells, town) {
  const mine = list.filter((a) => a.town === town && !a.spot), spots = list.filter((a) => a.town === town && a.spot), k = Math.cos(mine[0].lat * Math.PI / 180);
  const X = (lon) => lon * k * 1000, Y = (lat) => -lat * 1000, pad = 9;
  const xs = mine.map((a) => X(a.lon)), ys = mine.map((a) => Y(a.lat));
  // Every map is at least 28 units wide (about 3 km), and close to 4:3.
  let x0 = Math.min(...xs) - pad, x1 = Math.max(...xs) + pad, y0 = Math.min(...ys) - pad, y1 = Math.max(...ys) + pad;
  const w = Math.max(28, x1 - x0, (y1 - y0) * 4 / 3), h = w * 3 / 4, cx = (x0 + x1) / 2, cy = (y0 + y1) / 2;
  x0 = cx - w / 2; y0 = cy - h / 2;
  const root = svg('svg', { viewBox: `${x0} ${y0} ${w} ${h}`, role: 'img', 'aria-label': `Map of ${town}: ${[...mine, ...spots].map((a) => `${list.indexOf(a) + 1}, ${a.name}`).join('; ')}` });
  const seen = cells.filter(([lon, lat]) => X(lon) > x0 - 2 && X(lon) < x0 + w + 2 && Y(lat) > y0 - 2 && Y(lat) < y0 + h + 2);
  const max = Math.max(...seen.map((c) => c[2]));
  root.append(...seen.map(([lon, lat, v]) => svg('rect', { class: 'cell', x: X(lon) - 1, y: Y(lat) - 1, width: 1.92, height: 1.92, opacity: (0.1 + 0.8 * Math.sqrt(v / max)).toFixed(2) })));
  for (const a of [...[...mine].reverse(), ...spots]) {
    const g = svg('g', { class: 'pin' }), r = w / 38, in_ = (v, lo, size) => Math.max(lo + r * 1.3, Math.min(lo + size - r * 1.3, v));
    const px = in_(X(a.lon), x0, w), py = in_(Y(a.lat), y0, h);
    g.append(svg('circle', { class: a.spot ? 'spot' : '', cx: px, cy: py, r }), svg('text', { x: px, y: py, 'font-size': r * 1.25, 'text-anchor': 'middle', 'dominant-baseline': 'central' }, list.indexOf(a) + 1));
    root.append(g);
  }
  return root;
}

function periodTitle(p) {
  const month = fmt(p.days[0].date, { month: 'long' });
  const n = p.days.length;
  if (n === 1) return long(p.days[0].date);
  if (p.weekend) return n > 2 ? `Fridays and Saturdays in ${month}` : p.runs.map((r) => range(r.start, r.end)).join(' and ');
  if (p.runs.length === 1) return range(p.runs[0].start, p.runs[0].end);
  return `Sundays to Thursdays in ${month}`;
}

function periodWhy(p) {
  const out = [];
  const mine = [...new Set(p.days.flatMap((d) => d.events.map((e) => e.name)))];
  if (mine.length) out.push(`your events (${mine.slice(0, 3).join(', ')}${mine.length > 3 ? ` and ${mine.length - 3} more` : ''})`);
  if (p.markets.length) out.push(`${p.markets.length} of ${dest.markets.length} main markets on holiday, led by ${p.markets.slice(0, 2).join(' and ')}`);
  const text = out.join('; ') || 'high season; no main market is on holiday for most of these days';
  return `${text[0].toUpperCase()}${text.slice(1)}.`;
}

function renderHeadline(periods) {
  const lo = extremeWeek(days, -1);
  const n = days.filter((d) => d.level.id === 4).length;
  week = extremeWeek(days, 1);
  const title = `${dest.name} ${/ and |islands$/.test(dest.name) ? 'peak' : 'peaks'} ${range(week.start, week.end)}`;
  const waiting = dest.published.filter((e) => !counted(e)).length;
  const first = periodTitle(periods[0]);
  const sub = [
    n ? `${data.year} has ${plural(n, 'very busy day')}. The highest scores are on ${first}.` : `No day in ${data.year} reaches very busy.`,
    `The quietest week is ${range(lo.start, lo.end)}.`,
    waiting ? `${plural(waiting, 'published event')} ${waiting === 1 ? "isn't" : "aren't"} in the score yet, because no visitor figure has been added.` : '',
  ].join(' ');
  head = { title, sub };
}

function renderPeriods(periods) {
  const n = periods.reduce((s, p) => s + p.days.length, 0);
  $('busynote').textContent = `${periods[0].days[0].level.id === 4 && periods.every((p) => p.days.every((d) => d.level.id === 4)) ? `All ${n} very busy days` : `The ${n} busiest days`}, grouped. The large number is the average index. Holiday and weekend points compare with an average day that month, so they can be 0 when holidays last all month.`;
  $('periods').replaceChildren(...periods.map((p) => {
    const avg = (k) => p.days.reduce((s, d) => s + d.parts[k], 0) / p.days.length;
    const w = wholeParts({ holiday: avg('holiday'), weekend: avg('weekend'), events: avg('events') }, p.avg);
    const t = el('button', { type: 'button', className: 't', textContent: periodTitle(p) });
    t.onclick = () => choose(p.top.date, true);
    const sum = [`Time of year ${w.season}`, `holidays ${signed(w.holiday)}`, `weekend ${signed(w.weekend)}`, ...(w.events ? [`your events ${signed(w.events)}`] : [])].join(', ');
    return el('li', {}, el('div', { className: `n b${levelOf(Math.round(p.avg)).id}`, textContent: Math.round(p.avg) }),
      el('div', {}, t, el('p', { className: 'sum', textContent: `${plural(p.days.length, 'day')}, highest on ${fmt(p.top.date, { weekday: 'short', day: 'numeric', month: 'short' })} (${Math.round(p.top.index)})` })),
      el('div', {}, el('p', { textContent: periodWhy(p) }), el('p', { className: 'sum', textContent: sum })));
  }));
}

const svg = (tag, attrs = {}, text) => {
  const n = document.createElementNS('http://www.w3.org/2000/svg', tag);
  for (const [k, v] of Object.entries(attrs)) n.setAttribute(k, v);
  if (text !== undefined) n.textContent = text;
  return n;
};
let chart = null; // geometry of the last drawing, for hover and click

function drawChart() {
  const root = $('chart'), W = root.clientWidth;
  if (!W || !days) return;
  const wide = W >= 700, avg = smooth(days), N = days.length;
  const top = Math.max(110, Math.max(...avg) * 1.12), plot = wide ? 230 : 180, y0 = plot + 14;
  const x = (i) => (i + 0.5) / N * W, y = (v) => y0 - v / top * plot;
  const at = (date) => Math.max(0, Math.min(N - 1, (parse(date) - parse(days[0].date)) / 864e5));
  const kids = [];

  // The fill changes colour at the same thresholds as the calendar.
  const grad = svg('linearGradient', { id: 'heat', gradientUnits: 'userSpaceOnUse', x1: 0, x2: 0, y1: y0, y2: y(top) });
  LEVELS.forEach((l, i) => {
    for (const v of [l.min, LEVELS[i + 1]?.min ?? top]) grad.append(svg('stop', { offset: Math.min(1, v / top), style: `stop-color:var(--l${l.id})` }));
  });
  const defs = svg('defs'); defs.append(grad); kids.push(defs);
  const line = avg.map((v, i) => `${i ? 'L' : 'M'}${x(i).toFixed(1)} ${y(v).toFixed(1)}`).join('');
  for (const l of LEVELS.slice(1)) kids.push(svg('line', { class: 'grid', x1: 0, x2: W, y1: y(l.min), y2: y(l.min) }));
  kids.push(svg('path', { d: `${line}L${x(N - 1)} ${y0}L${x(0)} ${y0}Z`, fill: 'url(#heat)' }), svg('path', { class: 'line', d: line }));
  for (const l of LEVELS.slice(1)) kids.push(svg('text', { class: 'halo', x: 0, y: y(l.min) - 5 }, `${l.name} ${l.min}+`));

  for (let m = 0; m < 12; m++) {
    const i = days.findIndex((d) => d.month === m);
    if (m) kids.push(svg('line', { class: 'grid', x1: x(i), x2: x(i), y1: y0, y2: y0 + 6 }));
    const name = fmt(days[i].date, { month: 'short' });
    kids.push(svg('text', { x: x(i + 15), y: y0 + 19, 'text-anchor': 'middle' }, wide ? name : name[0]));
  }

  const peak = at(addDays(week.start, 3)), px = x(peak);
  kids.push(svg('circle', { class: 'dot', cx: px, cy: y(avg[peak]), r: 5 }),
    svg('text', { class: 'strong halo', x: Math.max(60, Math.min(W - 60, px)), y: y(avg[peak]) - 11, 'text-anchor': 'middle' }, `Peak week, ${Math.round(week.avg)}`));

  // Events sit in lanes under the axis. Names are drawn only where they fit.
  const lanes = [];
  const list = [...events.filter((e) => e.end >= days[0].date && e.start <= days[N - 1].date).map((e) => ({ ...e, mine: true })), ...dest.published.filter((e) => !counted(e))].sort((a, b) => a.start.localeCompare(b.start));
  for (const e of list) {
    const a = x(at(e.start)) - W / N / 2, w = Math.max(7, x(at(e.end)) + W / N / 2 - a);
    const tw = wide ? e.name.length * 6.9 + 6 : 0;
    const left = a + w + tw > W;
    const s = left ? a - tw : a, end = left ? a + w : a + w + tw;
    let lane = lanes.findIndex((z) => z + 10 <= s);
    if (lane < 0) lane = lanes.push(0) - 1;
    lanes[lane] = end;
    const ly = y0 + 34 + lane * (wide ? 19 : 12);
    kids.push(svg('rect', { class: e.mine ? 'mine' : 'pub', x: a, y: ly, width: w, height: 8, rx: 3 }));
    if (wide) kids.push(svg('text', { x: left ? a - 5 : a + w + 5, y: ly + 8.5, 'text-anchor': left ? 'end' : 'start' }, e.name));
  }
  const H = y0 + 34 + lanes.length * (wide ? 19 : 12) + 4;
  const sx = x(at(selected));
  kids.push(svg('line', { class: 'sel', x1: sx, x2: sx, y1: 0, y2: y0 }));
  const hover = svg('line', { class: 'hover', y1: 0, y2: y0, visibility: 'hidden' });
  kids.push(hover);
  root.setAttribute('viewBox', `0 0 ${W} ${H}`); root.style.height = `${H}px`;
  root.setAttribute('aria-label', `${head.title}. The calendar below gives every day.`);
  root.replaceChildren(...kids);
  chart = { W, N, avg, x, y, hover };
}
const chartDay = (e) => Math.max(0, Math.min(chart.N - 1, Math.floor((e.clientX - $('chart').getBoundingClientRect().left) / chart.W * chart.N)));
$('chart').onpointermove = (e) => {
  if (e.pointerType === 'touch') return;
  const i = chartDay(e), d = days[i], box = $('chart').getBoundingClientRect();
  chart.hover.setAttribute('x1', chart.x(i)); chart.hover.setAttribute('x2', chart.x(i)); chart.hover.setAttribute('visibility', 'visible');
  tip.replaceChildren(el('b', { textContent: `Week average ${Math.round(chart.avg[i])}` }), `${long(d.date)}: ${Math.round(d.index)}, ${d.level.name}`, ...[...d.events, ...publishedOn(d.date).filter((p) => !counted(p))].map((p) => el('div', { textContent: p.name })));
  const top = box.top + chart.y(chart.avg[i]);
  placeTip({ left: box.left + chart.x(i), width: 0, top, bottom: top });
};
$('chart').onpointerleave = () => { tip.hidden = true; chart?.hover.setAttribute('visibility', 'hidden'); };
$('chart').onclick = (e) => choose(days[chartDay(e)].date);
for (const [i, t] of TABS.entries()) {
  const b = $(`tab-${t}`);
  b.onclick = () => openTab(t);
  b.onkeydown = (e) => {
    const step = { ArrowRight: 1, ArrowLeft: -1 }[e.key];
    if (!step) return;
    const next = TABS[(i + step + TABS.length) % TABS.length];
    openTab(next); $(`tab-${next}`).focus();
  };
}
openTab('day', false);
const closePanel = () => $('panel').classList.remove('open');
$('close').onclick = closePanel;
addEventListener('keydown', (e) => { if (e.key === 'Escape') { tip.hidden = true; closePanel(); } });
const resized = new ResizeObserver(() => drawChart());
resized.observe($('curve'));

function renderEvents() {
  $('events').replaceChildren(...events.map((e, i) => {
    const b = el('button', { type: 'button', textContent: 'Remove' });
    b.setAttribute('aria-label', `Remove ${e.name}`);
    b.onclick = () => { events.splice(i, 1); saveEvents(); };
    return el('li', {}, el('span', { textContent: `${e.name} (${e.type}), ${when(e)}, +${num(e.people)} a day${e.area ? `, ${e.area}` : ''}` }), b);
  }));
  $('export').disabled = !events.length;
}

function renderPublished() {
  $('nopublished').hidden = dest.published.length > 0;
  const group = (id, list) => { $(id).replaceChildren(...list.map((e) => publishedItem(e))); $(id).previousElementSibling.hidden = !list.length; };
  group('published', dest.published.filter((e) => e.kind !== 'meeting'));
  group('meetings', dest.published.filter((e) => e.kind === 'meeting'));
}

function saveEvents() {
  events.sort((a, b) => a.start.localeCompare(b.start));
  store.set(`vpp:events:${dest.id}`, events);
  update();
}

function update() {
  days = forecast({ year: data.year, destination: dest, holidays: data.holidays, events, settings });
  selected ??= days.reduce((a, b) => (b.index > a.index ? b : a)).date;
  $('hout').textContent = `+${Math.round(settings.holidayUplift * 100)}%`;
  $('wout').textContent = `+${Math.round(settings.weekendUplift * 100)}%`;
  const periods = busyPeriods(days);
  renderHeadline(periods); renderCalendar(); renderDetail(); renderAreas(); renderPeriods(periods); renderEvents(); renderPublished(); drawChart(); changed();
}

export function pick(id) {
  if (dest?.id === id) return;
  dest = data.destinations.find((d) => d.id === id);
  events = store.get(`vpp:events:${dest.id}`, []);
  selected = null;
  $('ev-area').replaceChildren(el('option', { value: '', textContent: 'Not set' }), ...[...(dest.areas?.list ?? []), ...dest.spots.filter((s) => !s.far)].map((a) => el('option', { value: a.name, textContent: a.name })));
  $('wherecheck').textContent = dest.areaCheck;
  $('curvetitle').textContent = `${dest.name} through ${data.year}`;
  $('notes').replaceChildren(...[...dest.notes, ...data.notes].map((t) => el('li', { textContent: t })));
  update();
}

async function download(name, text) {
  if (window.claude?.use) { // hosted as a Claude artifact, where ordinary downloads are blocked
    try {
      const downloads = await window.claude.use('downloads');
      if (!downloads) throw new Error('unavailable');
      await downloads.save({ filename: name, data: text });
    } catch (err) { console.warn('Download not saved', err); $('dlmsg').textContent = 'The file was not saved.'; }
    return;
  }
  const url = URL.createObjectURL(new Blob([text], { type: 'text/csv' }));
  el('a', { href: url, download: name }).click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

$('eventform').onsubmit = (e) => {
  e.preventDefault();
  const { event, error } = cleanEvent(Object.fromEntries(new FormData(e.target)));
  if (error) { $('eventmsg').textContent = `Not added: ${error}.`; return; }
  events.push(event); selected = event.start.startsWith(data.year) ? event.start : selected;
  e.target.reset(); saveEvents();
  $('eventmsg').textContent = event.end < `${data.year}-01-01` || event.start > `${data.year}-12-31` ? `Added, but it falls outside ${data.year}, so the calendar doesn't show it.` : `Added ${event.name}.`;
};
$('import').onchange = async (e) => {
  const file = e.target.files[0];
  if (!file) return;
  const res = parseEvents(await file.text());
  e.target.value = '';
  events.push(...res.events); saveEvents();
  $('eventmsg').textContent = [`Imported ${res.events.length} events.`, ...res.errors.slice(0, 5)].join('\n');
};
$('export').onclick = () => download(`${dest.id}-events.csv`, toCsv(events));
$('exportdays').onclick = () => {
  const q = (s) => `"${s.replaceAll('"', '""')}"`;
  download(`${dest.id}-${data.year}.csv`, ['date,index,level,why', ...days.map((d) => [d.date, d.index.toFixed(1), d.level.name, q(reasons(d).join(' | '))].join(','))].join('\n'));
};
for (const k of ['holidayUplift', 'weekendUplift']) {
  $(k).value = settings[k];
  $(k).oninput = (e) => { settings[k] = +e.target.value; store.set('vpp:settings:2', settings); update(); };
}
$('reset').onclick = () => {
  settings = { ...DEFAULTS };
  store.set('vpp:settings:2', settings);
  for (const k of Object.keys(DEFAULTS)) $(k).value = settings[k];
  update();
};
$('legend').append(...LEVELS.map((l, i) => el('li', {}, el('i', { className: `b${l.id}` }), `${l.name} ${LEVELS[i + 1] ? `${l.min}–${LEVELS[i + 1].min - 1}` : `${l.min}+`}`)), el('li', {}, el('i', { className: 'dot' }), 'Your event'), el('li', {}, el('i', { className: 'ring' }), 'Published event'));

// The forecast for any destination, with the events this browser has saved for it.
export const forecastFor = (d) => forecast({ year: data.year, destination: d, holidays: data.holidays, events: store.get(`vpp:events:${d.id}`, []), settings });
export const showDay = (date) => choose(date, true);

export function init(planner, extra, onChange) {
  data = planner;
  for (const d of data.destinations) {
    d.areas = extra?.areas[d.id];
    const placed = placeEvents(d.published, data.venues, d.areas?.list);
    d.published = placed.events; d.spots = placed.spots;
    const c = extra?.check.find((x) => x.dest === d.id);
    d.areaCheck = `Sights and stays count for half each. Races, parades, large open-air events and fairs of 10,000 people or more move their place to the top. “Sights” is an area's share of well-known places. “Stays” is its share of short-term rental reviews in the last 12 months, so hotels are missing. ${c ? `For ${c.places} sights here with official visitor counts, ranking by fame matches ranking by visitors ${c.correlation >= 0.6 ? 'well' : c.correlation >= 0.35 ? 'only partly' : 'poorly, so check the order locally'} (correlation ${c.correlation}).` : 'Too few official visitor counts exist here to test this.'} Shopping, nightlife, stations and cruise terminals are under-represented, and a big sight that stands alone can rank too low or be missing.`;
  }
  if (extra) data.sources.push({ name: 'Wikidata', url: 'https://www.wikidata.org/', detail: 'Sights, coordinates and visitor counts' }, { name: 'Inside Airbnb', url: 'https://insideairbnb.com/get-the-data/', detail: 'Short-term rental reviews by location, September 2026, CC BY 4.0' });
  $('sources').append(...data.sources.map((s) => el('li', {}, el('a', { href: s.url, textContent: s.name }), ` ${s.detail}`)));
  changed = onChange;
}
