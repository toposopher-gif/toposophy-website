// Compares each destination's local areas with other EU tourist areas, using Eurostat. Writes data/benchmarks.json. Run: npm run benchmarks
import { readFile, writeFile } from 'node:fs/promises';
import { getJson } from './holidays.mjs';
import { exposure, percentile } from '../assess.js';

const API = 'https://ec.europa.eu/eurostat/api/dissemination/statistics/1.0/data';
const EU = new Set('BE BG CZ DK DE EE IE EL ES FR HR IT CY LV LT LU HU MT NL AT PL PT RO SI SK FI SE'.split(' '));
const PEER_NIGHTS = 1e6; // compare with real tourist areas, not with every rural district
const inEU = (c, label) => EU.has(c.slice(0, 2)) && !c.includes('ZZ') && !/\(NUTS 20\d\d\)/.test(label);

// The local areas (NUTS 3) inside each destination, with plain names.
const LOCAL = {
  athens: { EL303: 'Central Athens' }, 'south-aegean': { EL421: 'Dodecanese (Rhodes, Kos and others)', EL422: 'Cyclades (Santorini, Mykonos and others)' },
  crete: { EL431: 'Heraklion', EL432: 'Lasithi', EL433: 'Rethymno', EL434: 'Chania' }, thessaloniki: { EL522: 'Thessaloniki', EL527: 'Halkidiki' },
  amsterdam: { NL32B: 'Greater Amsterdam' }, barcelona: { ES511: 'Barcelona province' }, copenhagen: { DK011: 'City of Copenhagen' },
  dubrovnik: { HR031: 'Primorje-Gorski Kotar (Rijeka, Krk)', HR032: 'Lika-Senj', HR033: 'Zadar', HR034: 'Šibenik-Knin', HR035: 'Split-Dalmatia', HR036: 'Istria', HR037: 'Dubrovnik-Neretva' },
  lisbon: { PT1A0: 'Greater Lisbon' }, paris: { FR101: 'City of Paris' }, rome: { ITI43: 'Rome province' }, venice: { ITH35: 'Venice province' }, vienna: { AT130: 'Vienna' },
};

// Every cell of a dataset, as [{ geo, time, month, unit, value }].
async function cells(dataset, params) {
  const j = await getJson(`${API}/${dataset}?${new URLSearchParams([...params, ['c_resid', 'TOTAL']])}`);
  const codes = j.id.map((d) => Object.entries(j.dimension[d].category.index).sort((a, b) => a[1] - b[1]).map(([c]) => c));
  return Object.entries(j.value).map(([k, value]) => {
    const out = { value }; let n = +k;
    for (let i = j.id.length - 1; i >= 0; i--) { out[j.id[i]] = codes[i][n % j.size[i]]; n = Math.floor(n / j.size[i]); }
    return out;
  }).filter((c) => inEU(c.geo, j.dimension.geo.category.label[c.geo] ?? ''));
}
const ALL = ['nace_r2', 'I551-I553'], table = (list, unit, time) => Object.fromEntries(list.filter((c) => (!unit || c.unit === unit) && c.time === time).map((c) => [c.geo, c.value]));

const { destinations } = JSON.parse(await readFile(new URL('../data/planner.json', import.meta.url)));
const [local, rentals, monthly, annual] = await Promise.all([
  cells('tour_occ_nin3', [ALL, ['unit', 'NR'], ['unit', 'P_THAB'], ['unit', 'P_KM2'], ['lastTimePeriod', 2]]),
  cells('tour_ce_oan3', [['lastTimePeriod', 2]]),
  cells('tour_occ_nin2m', [ALL, ['unit', 'NR'], ['lastTimePeriod', 2]]),
  cells('tour_occ_nin2', [ALL, ['unit', 'NR'], ['sinceTimePeriod', 2019]]),
]);
const codes = destinations.flatMap((d) => Object.keys(LOCAL[d.id]));
const year = [...new Set(local.map((c) => c.time))].sort().reverse().find((y) =>
  codes.every((g) => ['NR', 'P_THAB', 'P_KM2'].every((u) => g in table(local, u, y)) && g in table(rentals, null, y)) && destinations.every((d) => monthly.filter((c) => c.geo === d.nuts && c.time === y && c.month !== 'TOTAL').length === 12));
if (!year) throw new Error('No recent year has figures for every destination');

// Regional season (NUTS 2): share of nights in the 3 busiest months, and nights per day in the busiest month as a share of the year.
const season = {}, peak = {};
for (const [g, list] of Map.groupBy(monthly.filter((c) => c.time === year && c.month !== 'TOTAL' && c.geo.length === 4), (c) => c.geo)) {
  const sum = list.reduce((a, c) => a + c.value, 0);
  if (list.length !== 12 || !(sum > 0)) continue;
  season[g] = list.map((c) => c.value).sort((a, b) => b - a).slice(0, 3).reduce((a, b) => a + b) / sum;
  peak[g] = Math.max(...list.map((c) => c.value / new Date(Date.UTC(+year, +c.month.slice(1), 0)).getUTCDate())) / sum;
}
const then = table(annual, 'NR', '2019'), now = table(annual, 'NR', year);
const growth = Object.fromEntries(Object.keys(now).filter((g) => g.length === 4 && then[g] > 0).map((g) => [g, now[g] / then[g] - 1]));

// Local pressure (NUTS 3), only for areas with enough nights to be a tourist area.
const nights = table(local, 'NR', year), perThousand = table(local, 'P_THAB', year), land = table(local, 'P_KM2', year), homes = table(rentals, null, year);
const peers = {};
for (const g of Object.keys(nights).filter((x) => x.length === 5 && nights[x] >= PEER_NIGHTS)) {
  const p = peak[g.slice(0, 4)];
  if (p && perThousand[g] > 0 && land[g] > 0 && g in homes) peers[g] = { people: perThousand[g] * p / 10, land: land[g], homes: homes[g] * perThousand[g] / 1000 / nights[g] };
}
const rank = (v, all) => ({ value: +v.toFixed(4), pct: Math.round(percentile(v, all)) });
const out = Object.fromEntries(destinations.map((d) => {
  const areas = Object.entries(LOCAL[d.id]).map(([code, name]) => {
    if (!peers[code]) throw new Error(`${name}: missing figures or too small`);
    return { id: code, name, parts: Object.fromEntries(['people', 'land', 'homes'].map((k) => [k, rank(peers[code][k], Object.values(peers).map((x) => x[k]))])) };
  }).sort((a, b) => exposure(b).score - exposure(a).score);
  const context = Object.fromEntries([['season', season], ['growth', growth]].filter(([, m]) => d.nuts in m).map(([k, m]) => [k, rank(m[d.nuts], Object.values(m))]));
  return [d.id, { areas, context }];
}));
await writeFile(new URL('../data/benchmarks.json', import.meta.url), JSON.stringify({ built: new Date().toISOString().slice(0, 10), year: +year, peers: Object.keys(peers).length, regions: Object.keys(season).length, destinations: out }, null, 1) + '\n');
console.log(`${year}: ${Object.keys(peers).length} tourist areas, ${Object.keys(season).length} regions`);
for (const [k, v] of Object.entries(out)) console.log(k, v.areas.map((a) => `${a.name} ${exposure(a).score}`).join(', '), '| season', v.context.season?.pct, 'growth', v.context.growth?.pct);
