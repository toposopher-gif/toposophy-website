// Builds data/planner.json from open data. Run: npm run data [-- 2027]
import { writeFile } from 'node:fs/promises';
import Holidays from 'date-holidays';
import { addDays, daysOfYear, weekday } from '../model.js';

const YEAR = Number(process.argv[2] ?? 2027);
const SEASON_FROM = 2023; // first year after the pandemic slump
const EUROSTAT = 'https://ec.europa.eu/eurostat/api/dissemination/statistics/1.0/data';
const OPENHOLIDAYS = 'https://openholidaysapi.org';

// id, display name, NUTS 2 region, Eurostat country code, area described
const DESTINATIONS = [
  ['athens', 'Athens', 'EL30', 'EL', 'the Attica region'],
  ['south-aegean', 'South Aegean islands', 'EL42', 'EL', 'the South Aegean region'],
  ['crete', 'Crete', 'EL43', 'EL', 'Crete'],
  ['thessaloniki', 'Thessaloniki and Halkidiki', 'EL52', 'EL', 'the Central Macedonia region'],
  ['amsterdam', 'Amsterdam', 'NL32', 'NL', 'the North Holland region'],
  ['barcelona', 'Barcelona and Catalonia', 'ES51', 'ES', 'Catalonia'],
  ['copenhagen', 'Copenhagen', 'DK01', 'DK', 'the Capital Region of Denmark'],
  ['dubrovnik', 'Croatian Adriatic coast', 'HR03', 'HR', 'the Adriatic Croatia region'],
  ['lisbon', 'Lisbon', 'PT1A', 'PT', 'the Greater Lisbon region'],
  ['paris', 'Paris', 'FR10', 'FR', 'the Île-de-France region'],
  ['rome', 'Rome', 'ITI4', 'IT', 'the Lazio region'],
  ['venice', 'Venice', 'ITH3', 'IT', 'the Veneto region'],
  ['vienna', 'Vienna', 'AT13', 'AT', 'Vienna'],
].map(([id, name, nuts, country, area]) => ({ id, name, nuts, country, area }));

// Eurostat code -> ISO code, where they differ
const ISO = { EL: 'GR', UK: 'GB', CH_LI: 'CH' };
// German states differ hugely in size, so weight them by population.
const DE_NUTS = { BW: 'DE1', BY: 'DE2', BE: 'DE3', BB: 'DE4', HB: 'DE5', HH: 'DE6', HE: 'DE7', MV: 'DE8', NI: 'DE9', NW: 'DEA', RP: 'DEB', SL: 'DEC', SN: 'DED', ST: 'DEE', SH: 'DEF', TH: 'DEG' };

async function getJson(url) {
  for (let i = 0; ; i++) {
    const res = await fetch(url, { signal: AbortSignal.timeout(60000) }).catch((e) => ({ ok: false, status: e.message }));
    if (res.ok) return res.json();
    if (i === 3) throw new Error(`${url}: ${res.status}`);
    await new Promise((r) => setTimeout(r, 1000 * 2 ** i));
  }
}

async function eurostat(dataset, params) {
  const j = await getJson(`${EUROSTAT}/${dataset}?${new URLSearchParams(params)}`);
  const cats = j.id.map((d) => j.dimension[d].category.index);
  return {
    label: (dim, code) => j.dimension[dim].category.label[code],
    codes: (dim) => Object.keys(j.dimension[dim].category.index),
    get(sel) {
      let pos = 0;
      for (let i = 0; i < j.id.length; i++) {
        const dim = j.id[i];
        const code = sel[dim] ?? (j.size[i] === 1 ? Object.keys(cats[i])[0] : null);
        if (code === null) throw new Error(`${dataset}: choose a value for ${dim}`);
        if (!(code in cats[i])) return undefined;
        pos = pos * j.size[i] + cats[i][code];
      }
      return j.value[pos];
    },
  };
}

const geo = (codes) => codes.map((c) => ['geo', c]);
const countries = [...new Set(DESTINATIONS.map((d) => d.country))];
const [nights, origin, pop] = await Promise.all([
  eurostat('tour_occ_nin2m', [['unit', 'NR'], ['nace_r2', 'I551-I553'], ['sinceTimePeriod', SEASON_FROM], ...geo(DESTINATIONS.map((d) => d.nuts))]),
  eurostat('tour_occ_ninraw', [['unit', 'NR'], ['nace_r2', 'I551-I553'], ['sinceTimePeriod', SEASON_FROM - 1], ...geo(countries)]),
  eurostat('demo_r_d2jan', [['sex', 'T'], ['age', 'TOTAL'], ['unit', 'NR'], ['lastTimePeriod', 1], ...geo(Object.values(DE_NUTS))]),
]);

const years = nights.codes('time').filter((y) => DESTINATIONS.every((d) =>
  Array.from({ length: 12 }, (_, m) => nights.get({ geo: d.nuts, time: y, c_resid: 'TOTAL', month: `M${String(m + 1).padStart(2, '0')}` })).every((v) => v > 0)));
if (years.length < 2) throw new Error('Not enough complete years of monthly nights');

const isCountry = (c) => /^[A-Z]{2}$/.test(c) || c === 'CH_LI';
const NAMES = { CH_LI: 'Switzerland', UK: 'United Kingdom' };

const destinations = DESTINATIONS.map((d) => {
  const season = Array.from({ length: 12 }, (_, m) => {
    const month = `M${String(m + 1).padStart(2, '0')}`;
    const perDay = years.map((y) => nights.get({ geo: d.nuts, time: y, c_resid: 'TOTAL', month }) / new Date(Date.UTC(+y, m + 1, 0)).getUTCDate());
    return Math.round(perDay.reduce((a, b) => a + b) / years.length);
  });
  // The region's own domestic share, then the national mix of foreign markets.
  const latest = years.at(-1);
  const total = nights.get({ geo: d.nuts, time: latest, c_resid: 'TOTAL', month: 'TOTAL' });
  const dom = nights.get({ geo: d.nuts, time: latest, c_resid: 'DOM', month: 'TOTAL' });
  if (!(dom > 0 && dom < total)) throw new Error(`${d.nuts}: no domestic nights`);
  const foreign = origin.codes('c_resid').filter((c) => isCountry(c) && c !== d.country)
    .map((c) => ({ c, v: origin.get({ geo: d.country, time: latest, c_resid: c }) ?? 0 }));
  const world = origin.get({ geo: d.country, time: latest, c_resid: 'WORLD' });
  const eu = origin.get({ geo: d.country, time: latest, c_resid: 'INT_EU27_2020' });
  const EU = 'BE BG CZ DK DE EE IE EL ES FR HR IT CY LV LT LU HU MT NL AT PL PT RO SI SK FI SE'.split(' ');
  const home = origin.get({ geo: d.country, time: latest, c_resid: d.country }) ?? origin.get({ geo: d.country, time: latest, c_resid: 'DOM' })
    ?? eu - foreign.filter((f) => EU.includes(f.c)).reduce((s, f) => s + f.v, 0);
  const foreignTotal = world - home;
  if (!(foreignTotal > 0)) throw new Error(`${d.country}: no foreign nights`);
  const markets = [{ c: d.country, share: dom / total }, ...foreign.map((f) => ({ c: f.c, share: (1 - dom / total) * (f.v / foreignTotal) }))]
    .sort((a, b) => b.share - a.share).slice(0, 13).filter((m) => m.share >= 0.005)
    .map((m) => ({ code: ISO[m.c] ?? m.c, name: NAMES[m.c] ?? origin.label('c_resid', m.c), share: +m.share.toFixed(4) }));
  return { ...d, season, markets };
});

const codes = [...new Set(destinations.flatMap((d) => d.markets.map((m) => m.code)))].sort();
const supported = new Set((await getJson(`${OPENHOLIDAYS}/Countries`)).map((c) => c.isoCode));
const days = daysOfYear(YEAR);

function publicHolidays(code) {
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
  if (code === 'FR') return subs.filter((s) => /^FR-Z[ABC]$/.test(s)); // the three mainland zones
  if (code === 'CH') return [...new Set([...subs, ...groups].map((s) => s.split('-').slice(0, 2).join('-')))]; // cantons
  return subs.length ? subs : groups.length ? groups : ['*'];
}

// Repairs to known problems in the source. Each one is disclosed on the page.
function repair(code, h) {
  const name = h.name[0].text;
  // France and French-speaking Belgium publish only the last day of school.
  if (/^(end of lessons|start of summer)/i.test(name)) return { ...h, endDate: `${YEAR}-08-31`, name: [{ text: 'Summer holidays' }] };
  // Listed as five weeks to 21 March; Dutch spring breaks last about one week.
  if (code === 'NL' && h.startDate === '2027-02-13' && h.endDate === '2027-03-21') return { ...h, endDate: '2027-02-21' };
  return h;
}

// Turns overlapping regional entries into date runs with the share of the country that is off.
async function schoolHolidays(code) {
  if (!supported.has(code)) return [];
  const list = (await getJson(`${OPENHOLIDAYS}/SchoolHolidays?countryIsoCode=${code}&validFrom=${YEAR}-01-01&validTo=${YEAR}-12-31&languageIsoCode=EN`))
    .filter((h) => !/^start of the/i.test(h.name[0].text)).map((h) => repair(code, h)).map((h) => ({ ...h, areas: areas(code, h) }));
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

const holidays = Object.fromEntries(await Promise.all(codes.map(async (c) => [c, { public: publicHolidays(c), school: await schoolHolidays(c) }])));

for (const d of destinations) {
  const known = d.markets.reduce((s, m) => s + m.share, 0);
  const gaps = d.markets.filter((m) => !holidays[m.code].school.length);
  d.notes = [`The figures cover ${d.area}, not the city or resort alone.`,
    `The source markets listed cover ${Math.round(known * 100)}% of overnight stays.`];
  if (gaps.length) d.notes.push(`No ${YEAR} school holiday dates were available for ${gaps.map((m) => m.name).join(', ')} (${Math.round(gaps.reduce((s, m) => s + m.share, 0) * 100)}% of overnight stays). Only their public holidays are counted, so their school breaks are missing from the forecast.`);
}

for (const d of destinations) {
  const early = d.markets.filter((m) => { const s = holidays[m.code].school; return s.length && s.at(-1).end < `${YEAR}-09-15`; });
  if (early.length) d.notes.push(`School dates for ${early.map((m) => m.name).join(', ')} stop before autumn ${YEAR}.`);
}

const span = `${years[0]}–${years.at(-1)}`;
await writeFile(new URL('../data/planner.json', import.meta.url), JSON.stringify({
  year: YEAR, built: new Date().toISOString().slice(0, 10), destinations, holidays,
  notes: [
    `Each month's level is the average for ${span}. Easter moves each year, so check March and April with care.`,
    'The mix of foreign visitors is the national one, because Eurostat does not publish it by region. The split between domestic and foreign visitors is regional.',
    'Published school dates can be incomplete, and regions count equally except in Germany, where states are weighted by population. Regional public holidays are not included.',
    'Summer dates for France and French-speaking Belgium are assumed to run to 31 August, because the source gives only the last day of school.',
    ...(YEAR === 2027 ? ['The source lists a five-week spring break for the southern Netherlands. It has been shortened to one week.'] : []),
    'There is no open feed of future cruise calls or flights, so add the ones you know about.',
  ],
  sources: [
    { name: 'Eurostat, nights by month and region', url: 'https://ec.europa.eu/eurostat/databrowser/view/tour_occ_nin2m/default/table', detail: `(${span})` },
    { name: 'Eurostat, nights by country of origin', url: 'https://ec.europa.eu/eurostat/databrowser/view/tour_occ_ninraw/default/table', detail: `(${years.at(-1)})` },
    { name: 'OpenHolidays API', url: 'https://www.openholidaysapi.org/', detail: `(${YEAR} school holidays)` },
    { name: 'date-holidays', url: 'https://github.com/commenthol/date-holidays', detail: `(${YEAR} public holidays)` },
  ],
}, null, 1) + '\n');
console.log(`Wrote ${destinations.length} destinations, ${codes.length} source markets, seasons ${span}`);
