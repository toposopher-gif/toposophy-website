import { forecast, extremeWeek, LEVELS, DEFAULTS, weekday, cleanEvent, parseEvents, toCsv, parse } from './model.js';

const $ = (id) => document.getElementById(id);
const el = (tag, props = {}, ...kids) => { const n = Object.assign(document.createElement(tag), props); n.append(...kids); return n; };
const fmt = (d, o) => new Intl.DateTimeFormat('en-GB', { timeZone: 'UTC', ...o }).format(parse(d));
const long = (d) => fmt(d, { weekday: 'long', day: 'numeric', month: 'long' });
const short = (d) => fmt(d, { day: 'numeric', month: 'short' });
const num = (n) => Math.round(n).toLocaleString('en-GB');
const store = {
  get(k, fallback) { try { return JSON.parse(localStorage.getItem(k)) ?? fallback; } catch { return fallback; } },
  set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* storage blocked: keep going without saving */ } },
};

let data, dest, days, selected, events = [];
let settings = { ...DEFAULTS, ...store.get('vpp:settings:2', {}) };
const tip = el('div', { id: 'tip', hidden: true });
document.body.append(tip);

const publishedOn = (date) => dest.published.filter((e) => e.start <= date && date <= e.end);
const when = (e) => (e.start === e.end ? short(e.start) : `${short(e.start)} – ${short(e.end)}`);
const link = (text, href) => el('a', { href, textContent: text, target: '_blank', rel: 'noopener' });

function reasons(d) {
  const out = d.events.map((e) => `${e.name} (+${num(e.people)})`);
  out.push(...publishedOn(d.date).map((e) => e.name));
  if (d.off.length) out.push(`${d.off.slice(0, 3).map((o) => `${o.name}: ${o.reason}`).join('; ')}${d.off.length > 3 ? `; and ${d.off.length - 3} more` : ''}`);
  if (d.weekend) out.push('Weekend');
  return out;
}

function showTip(d, node) {
  tip.replaceChildren(el('b', { textContent: `${Math.round(d.index)} · ${d.level.name}` }), long(d.date), ...publishedOn(d.date).map((e) => el('div', { textContent: e.name })));
  tip.hidden = false;
  const r = node.getBoundingClientRect(), t = tip.getBoundingClientRect();
  tip.style.left = `${Math.max(8, Math.min(innerWidth - t.width - 8, r.left + r.width / 2 - t.width / 2))}px`;
  tip.style.top = `${r.top - t.height - 6 < 8 ? r.bottom + 6 : r.top - t.height - 6}px`;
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
      b.onclick = () => { selected = d.date; mark(); renderDetail(); };
      b.onpointerenter = b.onfocus = () => showTip(d, b);
      b.onpointerleave = b.onblur = () => { tip.hidden = true; };
      grid.append(b);
    });
    return el('div', { className: 'month' }, el('h3', { textContent: fmt(list[0].date, { month: 'long' }) }), grid);
  }));
}
const mark = () => document.querySelectorAll('.day').forEach((b) => b.setAttribute('aria-pressed', b.dataset.date === selected));

function renderDetail() {
  const d = days.find((x) => x.date === selected);
  const items = [
    `About ${num(+d.nights.toPrecision(2))} overnight visitors across ${dest.area}`,
    ...d.events.map((e) => `${e.name}: +${num(e.people)} visitors`),
    ...d.off.map((o) => `${o.name}: ${o.reason}${o.part < 1 ? ` (${Math.round(o.part * 100)}% of regions)` : ''}`),
  ];
  if (!d.off.length) items.push('No holidays found in the main source markets');
  if (d.weekend) items.push('Friday or Saturday night');
  $('detail').replaceChildren(
    el('h2', { textContent: long(d.date) }),
    el('strong', { className: 'big', textContent: Math.round(d.index) }), ` ${d.level.name}`,
    el('ul', {}, ...publishedOn(d.date).map((e) => el('li', {}, link(e.name, e.url), e.tentative ? ' (date to be confirmed)' : '')),
      ...(dest.busyDays?.dates.includes(d.date) ? [el('li', {}, link(dest.busyDays.label, dest.busyDays.url))] : []),
      ...items.map((t) => el('li', { textContent: t }))));
}

function renderStats() {
  const hi = extremeWeek(days, 1), lo = extremeWeek(days, -1);
  const n = days.filter((d) => d.level.id === 4).length;
  const top = days.reduce((a, b) => (b.index > a.index ? b : a));
  const stat = (label, value, note) => el('div', { className: 'stat' }, el('p', { textContent: label }), el('strong', { textContent: value }), el('p', { textContent: note }));
  $('stats').replaceChildren(
    stat('Busiest day', short(top.date), `Index ${Math.round(top.index)}`),
    stat('Busiest week', `${short(hi.start)} – ${short(hi.end)}`, `Average index ${Math.round(hi.avg)}`),
    stat('Quietest week', `${short(lo.start)} – ${short(lo.end)}`, `Average index ${Math.round(lo.avg)}`),
    stat('Very busy days', n, 'Index 100 or more'));
}

function renderTop() {
  const top = [...days].sort((a, b) => b.index - a.index).slice(0, 20);
  $('top').replaceChildren(...top.map((d) => el('tr', {},
    el('td', { textContent: fmt(d.date, { weekday: 'short', day: 'numeric', month: 'short' }) }), el('td', { textContent: d.level.name }),
    el('td', { className: 'num', textContent: Math.round(d.index) }), el('td', { textContent: reasons(d).join(' · ') || 'Peak season' }))));
}

function renderEvents() {
  $('events').replaceChildren(...events.map((e, i) => {
    const b = el('button', { type: 'button', textContent: 'Remove' });
    b.setAttribute('aria-label', `Remove ${e.name}`);
    b.onclick = () => { events.splice(i, 1); saveEvents(); };
    return el('li', {}, el('span', { textContent: `${e.name} (${e.type}), ${when(e)}, +${num(e.people)} a day` }), b);
  }));
  $('export').disabled = !events.length;
}

function renderPublished() {
  $('nopublished').hidden = dest.published.length > 0;
  $('published').replaceChildren(...dest.published.map((e) => {
    const b = el('button', { type: 'button', textContent: 'Add visitors' });
    b.setAttribute('aria-label', `Add visitor numbers for ${e.name}`);
    b.onclick = () => {
      const f = $('eventform').elements;
      f.name.value = e.name; f.type.value = 'Event'; f.start.value = e.start; f.end.value = e.end;
      $('eventmsg').textContent = `Enter the extra visitors per day for ${e.name}, then choose Add.`;
      f.people.focus();
    };
    return el('li', {}, el('span', {}, link(e.name, e.url), `, ${when(e)}${e.tentative ? ' (to be confirmed)' : ''}`), b);
  }));
}

function saveEvents() {
  events.sort((a, b) => a.start.localeCompare(b.start));
  store.set(`vpp:events:${dest.id}`, events);
  update();
}

function update() {
  days = forecast({ year: data.year, destination: dest, holidays: data.holidays, events, settings });
  if (!selected) selected = days.reduce((a, b) => (b.index > a.index ? b : a)).date;
  $('hout').textContent = `+${Math.round(settings.holidayUplift * 100)}%`;
  $('wout').textContent = `+${Math.round(settings.weekendUplift * 100)}%`;
  renderStats(); renderCalendar(); renderDetail(); renderTop(); renderEvents();
}

function pick(id) {
  dest = data.destinations.find((d) => d.id === id) ?? data.destinations[0];
  $('destination').value = dest.id;
  store.set('vpp:destination', dest.id);
  events = store.get(`vpp:events:${dest.id}`, []);
  selected = null;
  $('caltitle').textContent = `${dest.name}, ${data.year}`;
  $('notes').replaceChildren(...[...dest.notes, ...data.notes].map((t) => el('li', { textContent: t })));
  renderPublished();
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

$('destination').onchange = (e) => pick(e.target.value);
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
$('legend').append(...LEVELS.map((l, i) => el('li', {}, el('i', { className: `b${l.id}` }), `${l.name} ${LEVELS[i + 1] ? `${l.min}–${LEVELS[i + 1].min - 1}` : `${l.min}+`}`)), el('li', {}, el('i', { className: 'dot' }), 'Your event'), el('li', {}, el('i', { className: 'ring' }), 'Published event'));

try {
  const res = await fetch('data/planner.json');
  if (!res.ok) throw new Error(res.status);
  data = await res.json();
  $('year').textContent = data.year;
  $('destination').append(...data.destinations.map((d) => el('option', { value: d.id, textContent: d.name })));
  $('sources').append(...data.sources.map((s) => el('li', {}, el('a', { href: s.url, textContent: s.name }), ` ${s.detail}`)));
  $('app').hidden = false; $('status').hidden = true;
  pick(store.get('vpp:destination', null));
} catch (err) {
  console.error(err);
  $('app').hidden = true; $('status').hidden = false;
  $('status').textContent = "The planner data couldn't be loaded. Refresh the page to try again.";
}
