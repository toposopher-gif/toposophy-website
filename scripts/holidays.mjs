// School and public holidays for one country and year.
import Holidays from 'date-holidays';
import { addDays, daysOfYear, weekday } from '../model.js';

const OPENHOLIDAYS = 'https://openholidaysapi.org';
const FRANCE = 'https://data.education.gouv.fr/api/explore/v2.1/catalog/datasets/fr-en-calendrier-scolaire/records';
// German states differ hugely in size, so weight them by population.
export const DE_NUTS = { BW: 'DE1', BY: 'DE2', BE: 'DE3', BB: 'DE4', HB: 'DE5', HH: 'DE6', HE: 'DE7', MV: 'DE8', NI: 'DE9', NW: 'DEA', RP: 'DEB', SL: 'DEC', SN: 'DED', ST: 'DEE', SH: 'DEF', TH: 'DEG' };

export async function getJson(url) {
  for (let i = 0; ; i++) {
    const res = await fetch(url, { signal: AbortSignal.timeout(60000) }).catch((e) => ({ ok: false, status: e.message }));
    if (res.ok) return res.json();
    if (i === 3) throw new Error(`${url}: ${res.status}`);
    await new Promise((r) => setTimeout(r, 1000 * 2 ** i));
  }
}

// The French education ministry's own calendar, for the three mainland zones.
async function france(YEAR) {
  const out = new Map();
  for (const zone of ['Zone A', 'Zone B', 'Zone C']) {
    const where = `zones="${zone}" and end_date>='${YEAR}-01-01' and start_date<='${YEAR}-12-31' and location="${{ 'Zone A': 'Lyon', 'Zone B': 'Lille', 'Zone C': 'Paris' }[zone]}"`;
    const j = await getJson(`${FRANCE}?${new URLSearchParams({ limit: 100, where })}`);
    for (const r of j.results) {
      if (/enseignant/i.test(r.population ?? '')) continue;
      // Times are UTC, so a date stored as 22:00 or 23:00 is the next day in France. The end is the day classes resume.
      const day = (t) => new Date(Date.parse(t) + 2 * 3600000).toISOString().slice(0, 10);
      const names = { 'Vacances de Noël': 'Christmas', "Vacances d'Hiver": 'Winter', 'Vacances de Printemps': 'Spring', "Vacances d'Été": 'Summer', 'Vacances de la Toussaint': 'Autumn', "Pont de l'Ascension": 'Ascension' };
      const name = names[r.description] ?? null;
      if (name) out.set(`${zone}${name}${day(r.start_date)}`, { startDate: day(r.start_date), endDate: [day(r.start_date), addDays(day(r.end_date), -1)].sort().at(-1), name: [{ text: name }], areas: [zone] });
    }
  }
  if (!out.size) throw new Error('No French school dates');
  return [...out.values()];
}

export function publicHolidays(code, YEAR) {
  const list = new Holidays(code).getHolidays(YEAR, 'en') ?? [];
  const out = {};
  for (const h of list.filter((x) => x.type === 'public')) {
    // An entry can last several days; its end is exclusive local time.
    const n = Math.max(1, Math.round((h.end - h.start) / 86400000));
    for (let i = 0, d = h.date.slice(0, 10); i < n; i++, d = addDays(d, 1)) if (d.startsWith(YEAR)) out[d] ??= h.name.replace(' (substitute day)', '');
  }
  if (!Object.keys(out).length) throw new Error(`${code}: no public holidays`);
  return out;
}

// Which parts of a country an entry covers, at one consistent level per country.
function areas(code, h) {
  const subs = (h.subdivisions ?? []).map((s) => s.code), groups = (h.groups ?? []).map((g) => g.code);
  if (h.nationwide) return ['*'];
  if (code === 'NL' && groups.length) return groups; // three holiday regions, not the towns inside them
  if (code === 'CH') return [...new Set([...subs, ...groups].map((s) => s.split('-').slice(0, 2).join('-')))]; // cantons
  return subs.length ? subs : groups.length ? groups : ['*'];
}

// Repairs to known problems in the source. Each one is disclosed on the page.
function repair(code, h, YEAR) {
  const name = h.name[0].text;
  // French-speaking Belgium publishes only the last day of school.
  if (/^start of summer/i.test(name)) return { ...h, endDate: `${YEAR}-08-31`, name: [{ text: 'Summer holidays' }] };
  // Listed as five weeks to 21 March; Dutch spring breaks last about one week.
  if (code === 'NL' && h.startDate === '2027-02-13' && h.endDate === '2027-03-21') return { ...h, endDate: '2027-02-21' };
  return h;
}

// Turns overlapping regional entries into date runs with the share of the country that is off.
export async function schoolHolidays(code, YEAR, pop) {
  const days = daysOfYear(YEAR);
  const list = code === 'FR' ? await france(YEAR) : (await getJson(`${OPENHOLIDAYS}/SchoolHolidays?countryIsoCode=${code}&validFrom=${YEAR}-01-01&validTo=${YEAR}-12-31&languageIsoCode=EN`))
    .filter((h) => !/^start of the/i.test(h.name[0].text)).map((h) => repair(code, h, YEAR)).map((h) => ({ ...h, areas: h.areas ?? areas(code, h) }));
  if (!list.length) return [];
  const all = [...new Set(list.flatMap((h) => h.areas))].filter((a) => a !== '*');
  const weight = (a) => (code === 'DE' ? pop.get({ geo: DE_NUTS[a.split('-')[1]] }) : 1);
  const sum = all.reduce((s, a) => s + weight(a), 0) || 1;
  const off = new Map(days.map((d) => [d, new Map()]));
  for (const h of list) {
    for (const a of h.areas.includes('*') ? (all.length ? all : ['*']) : h.areas) {
      for (let d = h.startDate; d <= h.endDate; d = addDays(d, 1)) off.get(d)?.set(a, h.name[0].text);
    }
  }
  // Schools list Monday to Friday; the weekends either side are free too.
  for (const d of days) {
    if (weekday(d) !== 5) continue;
    for (const next of [addDays(d, -1), addDays(d, 2)]) for (const [a, n] of off.get(next) ?? []) for (const w of [d, addDays(d, 1)]) if (off.get(w) && !off.get(w).has(a)) off.get(w).set(a, n);
  }
  const runs = [];
  for (const d of days) {
    const m = off.get(d);
    if (!m.size) continue;
    const share = m.has('*') ? 1 : [...m.keys()].reduce((s, a) => s + weight(a), 0) / sum;
    const tally = {};
    for (const [a, n] of m) tally[n] = (tally[n] ?? 0) + (a === '*' ? 1 : weight(a));
    const name = Object.entries(tally).sort((a, b) => b[1] - a[1])[0][0].replace(/ holidays?$/i, '').toLowerCase().replace(/^./, (c) => c.toUpperCase()) + ' school holidays';
    const last = runs.at(-1);
    const s = +share.toFixed(3);
    if (last && last.name === name && last.share === s && addDays(last.end, 1) === d) last.end = d;
    else runs.push({ start: d, end: d, name, share: s });
  }
  return runs;
}

