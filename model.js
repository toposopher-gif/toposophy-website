// Visitor pressure model. Pure functions, no DOM, shared by the page and the tests.
//
// Index 100 = an average day in the destination's busiest month.
// Official monthly nights set each month's level. Weekends and source-market
// holidays only move visitors between days inside a month, so every month still
// averages to the official figure. The user's own events are added on top.

export const DEFAULTS = { holidayUplift: 0.2, weekendUplift: 0.15 };

export const LEVELS = [
  { id: 1, name: 'Quiet', min: 0 },
  { id: 2, name: 'Moderate', min: 50 },
  { id: 3, name: 'Busy', min: 75 },
  { id: 4, name: 'Very busy', min: 100 },
];

export const levelOf = (index) => LEVELS.findLast((l) => index >= l.min) ?? LEVELS[0];

const DAY = 86400000;
export const iso = (ms) => new Date(ms).toISOString().slice(0, 10);
export const parse = (s) => Date.parse(s + 'T00:00:00Z');
export const addDays = (s, n) => iso(parse(s) + n * DAY);
export const weekday = (s) => (new Date(parse(s)).getUTCDay() + 6) % 7; // Monday = 0

export function daysOfYear(year) {
  const out = [];
  for (let t = Date.UTC(year, 0, 1); t < Date.UTC(year + 1, 0, 1); t += DAY) out.push(iso(t));
  return out;
}

// Is this a day off because of a public holiday? A Friday or Monday holiday
// extends the weekend, so those two days count as well. A holiday that simply
// falls on a weekend gives nobody extra time off, so it doesn't count.
export function publicHoliday(date, holidays = {}) {
  const wd = weekday(date);
  if (wd < 5) return holidays[date] ?? null;
  const friday = addDays(date, 4 - wd);
  const monday = addDays(date, 7 - wd);
  const name = holidays[friday] ?? holidays[monday];
  return name ? (holidays[date] ?? `${name} weekend`) : null;
}

// Which source markets are off on a date, and how much of the demand they represent.
export function marketsOff(date, markets, holidays) {
  const off = [];
  for (const m of markets) {
    const h = holidays[m.code] ?? {};
    const pub = publicHoliday(date, h.public);
    const school = (h.school ?? [])
      .filter((s) => s.start <= date && date <= s.end)
      .sort((a, b) => b.share - a.share)[0];
    const part = pub ? 1 : school ? school.share : 0;
    if (part > 0) off.push({ code: m.code, name: m.name, reason: pub ?? school.name, part, weight: m.share * part });
  }
  off.sort((a, b) => b.weight - a.weight);
  return { off, share: Math.min(1, off.reduce((s, o) => s + o.weight, 0)) };
}

// season: 12 values, average nights per day in each month.
export function forecast({ year, destination, holidays, events = [], settings = DEFAULTS }) {
  const peak = Math.max(...destination.season);
  const days = daysOfYear(year).map((date) => {
    const { off, share } = marketsOff(date, destination.markets, holidays);
    const wd = weekday(date);
    const weekend = wd === 4 || wd === 5; // Friday and Saturday nights
    const hol = 1 + settings.holidayUplift * share;
    const wkd = weekend ? 1 + settings.weekendUplift : 1;
    return { date, month: +date.slice(5, 7) - 1, off, share, weekend, hol, wkd };
  });
  const sums = Array.from({ length: 12 }, () => ({ hol: 0, wkd: 0, both: 0, n: 0 }));
  for (const d of days) {
    const s = sums[d.month];
    s.hol += d.hol; s.wkd += d.wkd; s.both += d.hol * d.wkd; s.n++;
  }
  return days.map((d) => {
    const s = sums[d.month];
    const season = destination.season[d.month];
    const onlyHol = season * d.hol / (s.hol / s.n);
    const onlyWkd = season * d.wkd / (s.wkd / s.n);
    const nights = season * d.hol * d.wkd / (s.both / s.n);
    const todays = events.filter((e) => e.start <= d.date && d.date <= e.end);
    const extra = todays.reduce((s, e) => s + e.people, 0);
    const index = ((nights + extra) / peak) * 100;
    // Index points each cause adds. Holiday and weekend effects multiply, so each
    // gets its average contribution over both orders; the four always sum to the index.
    const pts = (x) => (x / peak) * 100;
    const parts = {
      season: pts(season),
      holiday: pts((onlyHol - season + nights - onlyWkd) / 2),
      weekend: pts((onlyWkd - season + nights - onlyHol) / 2),
      events: pts(extra),
    };
    return { ...d, nights, extra, events: todays, index, parts, level: levelOf(Math.round(index)) };
  });
}

// Seven-day window with the highest (or lowest) average index.
export function extremeWeek(days, sign = 1) {
  let best = null;
  for (let i = 0; i + 7 <= days.length; i++) {
    const avg = days.slice(i, i + 7).reduce((s, d) => s + d.index, 0) / 7;
    if (!best || sign * avg > sign * best.avg) best = { start: days[i].date, end: days[i + 6].date, avg };
  }
  return best;
}

// Seven-day centred average, for a readable year-long curve.
export function smooth(days) {
  return days.map((_, i) => {
    const w = days.slice(Math.max(0, i - 3), i + 4);
    return w.reduce((s, d) => s + d.index, 0) / w.length;
  });
}

// Groups the busiest days into periods a person would name, such as
// "Fridays and Saturdays in August". Uses every very busy day, or the top 20 if few.
export function busyPeriods(days) {
  let pool = days.filter((d) => d.level.id === 4);
  if (pool.length < 5) pool = [...days].sort((a, b) => b.index - a.index).slice(0, 20).sort((a, b) => a.date.localeCompare(b.date));
  const groups = new Map();
  for (const d of pool) {
    const key = `${d.month}-${d.weekend}`;
    if (!groups.has(key)) groups.set(key, { month: d.month, weekend: d.weekend, days: [] });
    groups.get(key).days.push(d);
  }
  return [...groups.values()].map((g) => {
    const n = g.days.length;
    const runs = [];
    for (const d of g.days) {
      const last = runs.at(-1);
      if (last && addDays(last.end, 1) === d.date) last.end = d.date; else runs.push({ start: d.date, end: d.date });
    }
    const seen = new Map();
    for (const d of g.days) for (const o of d.off) seen.set(o.name, { days: (seen.get(o.name)?.days ?? 0) + 1, weight: (seen.get(o.name)?.weight ?? 0) + o.weight });
    const markets = [...seen].filter(([, s]) => s.days >= n / 2).sort((a, b) => b[1].weight - a[1].weight).map(([name]) => name);
    return { ...g, runs, markets, avg: g.days.reduce((s, d) => s + d.index, 0) / n, top: g.days.reduce((a, b) => (b.index > a.index ? b : a)) };
  }).sort((a, b) => b.avg - a.avg);
}

const km = (a, b) => Math.hypot((a.lon - b.lon) * Math.cos(a.lat * Math.PI / 180), a.lat - b.lat) * 111.2;

// Where each published event takes place. A venue within a short walk of an area belongs to
// that area. Any other venue is a spot of its own, or "far" if it is well outside the map.
export function placeEvents(published, venues, areas = []) {
  const spots = new Map();
  const events = published.map((e) => ({ ...e, areas: [...new Set((e.at ?? []).map((id) => {
    const v = venues[id], near = areas.map((a) => ({ a, d: km(v, a) })).sort((x, y) => x.d - y.d)[0];
    if (near?.d <= 0.7) return near.a.name;
    if (near) spots.set(v.name, { name: v.name, town: near.a.town, lon: v.lon, lat: v.lat, share: 0, places: [], spot: true, far: near.d > 8 ? Math.round(near.d) : 0 });
    return v.name;
  }))] }));
  return { events, spots: [...spots.values()] };
}

// Big enough to change where people are: races, parades and large open-air events, or a fair with 10,000 people or more.
export const drawsCrowd = (e) => !!e.mass || e.known?.people >= 10000;

// The areas in order for one day. Places with the user's own events come first, by size, then
// places with a big published event, then the usual order. Smaller events are shown but move nothing.
export function rankAreas(areas = [], day, published = [], spots = []) {
  const today = published.filter((e) => e.start <= day.date && day.date <= e.end);
  const own = (name) => day.events.filter((e) => (e.area ? e.area === name : today.some((p) => p.name === e.name && p.areas.includes(name))));
  const list = [...areas, ...spots.filter((s) => !s.far)].map((a) => {
    const events = own(a.name), on = today.filter((p) => p.areas.includes(a.name) && !events.some((e) => e.name === p.name));
    return { ...a, events, published: on, extra: events.reduce((s, e) => s + e.people, 0), big: on.some(drawsCrowd), known: Math.max(0, ...on.map((e) => e.known?.people ?? 0)) };
  }).filter((a) => !a.spot || a.events.length || a.published.length);
  return list.sort((a, b) => b.extra - a.extra || b.big - a.big || (a.big ? b.known - a.known : 0) || b.share - a.share);
}

const DATE = /^\d{4}-\d{2}-\d{2}$/;
const validDate = (s) => DATE.test(s ?? '') && !Number.isNaN(parse(s)) && iso(parse(s)) === s;

export function cleanEvent(e) {
  const start = (e.start ?? '').trim();
  const end = (e.end ?? '').trim() || start;
  const name = (e.name ?? '').trim();
  const people = Number(String(e.people ?? '').trim() || NaN);
  if (!validDate(start) || !validDate(end)) return { error: 'dates must look like 2027-05-14' };
  if (end < start) return { error: 'the end date is before the start date' };
  if (!name) return { error: 'the name is missing' };
  if (!Number.isFinite(people) || people <= 0) return { error: 'people per day must be a number above 0' };
  return { event: { start, end, name, type: (e.type ?? '').trim() || 'Event', people, ...((e.area ?? '').trim() ? { area: e.area.trim() } : {}) } };
}

export function csvRows(text) {
  const rows = [];
  let row = [], cell = '', quoted = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (quoted) {
      if (c === '"' && text[i + 1] === '"') { cell += '"'; i++; }
      else if (c === '"') quoted = false;
      else cell += c;
    } else if (c === '"') quoted = true;
    else if (c === ',') { row.push(cell); cell = ''; }
    else if (c === '\n') { row.push(cell); rows.push(row); row = []; cell = ''; }
    else if (c !== '\r') cell += c;
  }
  row.push(cell); rows.push(row);
  return rows.filter((r) => r.some((c) => c.trim()));
}

export const CSV_COLUMNS = ['start', 'end', 'name', 'type', 'people', 'area'];

export function parseEvents(text) {
  const [head = [], ...rows] = csvRows(text.replace(/^\uFEFF/, ''));
  const cols = head.map((h) => h.trim().toLowerCase());
  const missing = ['start', 'name', 'people'].filter((c) => !cols.includes(c));
  if (missing.length) return { events: [], errors: [`Missing column: ${missing.join(', ')}`] };
  const events = [], errors = [];
  rows.forEach((r, i) => {
    const res = cleanEvent(Object.fromEntries(cols.map((c, j) => [c, r[j]])));
    if (res.error) errors.push(`Row ${i + 2}: ${res.error}`); else events.push(res.event);
  });
  return { events, errors };
}

export function toCsv(events) {
  const q = (v) => (/[",\n]/.test(v) ? `"${String(v).replaceAll('"', '""')}"` : String(v));
  return [CSV_COLUMNS.join(','), ...events.map((e) => CSV_COLUMNS.map((c) => q(e[c] ?? '')).join(','))].join('\n') + '\n';
}
