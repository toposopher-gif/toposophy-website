// Builds data/planner.json from open data. Run: npm run data [-- 2027]
import { readFile, writeFile } from 'node:fs/promises';
import { cleanEvent } from '../model.js';
import { DE_NUTS, getJson, publicHolidays, schoolHolidays } from './holidays.mjs';

const YEAR = Number(process.argv[2] ?? 2027);
const SEASON_FROM = 2023; // first year after the pandemic slump
const EUROSTAT = 'https://ec.europa.eu/eurostat/api/dissemination/statistics/1.0/data';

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
const holidays = Object.fromEntries(await Promise.all(codes.map(async (c) => [c, { public: publicHolidays(c, YEAR), school: await schoolHolidays(c, YEAR, pop) }])));

// Fill gaps with typical dates collected by hand. They apply to one year only.
const extra = JSON.parse(await readFile(new URL('../data/school-extra.json', import.meta.url)));
const typical = [];
for (const c of codes) {
  const breaks = (extra[c]?.breaks ?? []).filter(([start]) => start.startsWith(YEAR));
  if (holidays[c].school.length || !breaks.length) continue;
  holidays[c].school = breaks.map(([start, end, name]) => ({ start, end, name: `${name} school holidays (typical dates)`, share: 1 }));
  typical.push(c);
}

for (const d of destinations) {
  const known = d.markets.reduce((s, m) => s + m.share, 0);
  const gaps = d.markets.filter((m) => !holidays[m.code].school.length);
  d.notes = [`The figures cover ${d.area}, not the city or resort alone.`,
    `The source markets listed cover ${Math.round(known * 100)}% of overnight stays.`];
  if (gaps.length) d.notes.push(`No ${YEAR} school holiday dates were available for ${gaps.map((m) => m.name).join(', ')} (${Math.round(gaps.reduce((s, m) => s + m.share, 0) * 100)}% of overnight stays). Only their public holidays are counted, so their school breaks are missing from the forecast.`);
}

for (const d of destinations) {
  const rough = d.markets.filter((m) => typical.includes(m.code));
  if (rough.length) d.notes.push(`School dates for ${rough.map((m) => m.name).join(', ')} are typical dates from published calendars, not a complete list. They leave out some breaks, such as autumn.`);
  const early = d.markets.filter((m) => !typical.includes(m.code)).filter((m) => { const s = holidays[m.code].school; return s.length && s.at(-1).end < `${YEAR}-09-15`; });
  if (early.length) d.notes.push(`School dates for ${early.map((m) => m.name).join(', ')} stop before autumn ${YEAR}.`);
}

// Published events, collected by hand with a source for each date.
const published = JSON.parse(await readFile(new URL('../data/events.json', import.meta.url)));
for (const d of destinations) {
  d.published = (published.events[d.id] ?? []).filter((e) => e.start.startsWith(YEAR));
  for (const e of d.published) if (cleanEvent({ ...e, people: 1 }).error) throw new Error(`Bad event: ${d.id}, ${e.name}`);
  for (const e of d.published) for (const v of e.at ?? []) if (!published.venues[v]) throw new Error(`Unknown venue: ${v}, ${e.name}`);
  const busy = published.officialBusyDays[d.id];
  if (busy?.dates[0].startsWith(YEAR)) d.busyDays = busy;
}

const span = `${years[0]}–${years.at(-1)}`;
await writeFile(new URL('../data/planner.json', import.meta.url), JSON.stringify({
  year: YEAR, built: new Date().toISOString().slice(0, 10), destinations, holidays, venues: published.venues,
  notes: [
    `Each month's level is the average for ${span}. Easter moves each year, so check March and April with care.`,
    'The mix of foreign visitors is the national one, because Eurostat does not publish it by region. The split between domestic and foreign visitors is regional.',
    'Published school dates can be incomplete, and regions count equally except in Germany, where states are weighted by population. Regional public holidays are not included.',
    'Summer dates for French-speaking Belgium are assumed to run to 31 August, because the source gives only the last day of school.',
    ...(YEAR === 2027 ? ['The source lists a five-week spring break for the southern Netherlands. It has been shortened to one week.'] : []),
    'There is no open feed of future cruise calls or flights, so add the ones you know about.',
    `Published events were checked on ${published.checked}. The list is not complete, and dates can change.`,
  ],
  sources: [
    { name: 'Eurostat, nights by month and region', url: 'https://ec.europa.eu/eurostat/databrowser/view/tour_occ_nin2m/default/table', detail: `(${span})` },
    { name: 'Eurostat, nights by country of origin', url: 'https://ec.europa.eu/eurostat/databrowser/view/tour_occ_ninraw/default/table', detail: `(${years.at(-1)})` },
    { name: 'OpenHolidays API', url: 'https://www.openholidaysapi.org/', detail: `(${YEAR} school holidays)` },
    { name: 'French Ministry of Education', url: 'https://data.education.gouv.fr/explore/dataset/fr-en-calendrier-scolaire/', detail: `(${YEAR} school holidays)` },
    ...typical.map((c) => ({ name: `School dates, ${destinations.flatMap((d) => d.markets).find((m) => m.code === c).name}`, url: extra[c].source, detail: `(${extra[c].basis})` })),
    { name: 'date-holidays', url: 'https://github.com/commenthol/date-holidays', detail: `(${YEAR} public holidays)` },
  ],
}, null, 1) + '\n');
console.log(`Wrote ${destinations.length} destinations, ${codes.length} source markets, seasons ${span}`);
