// Compares each destination's region with every EU region that reports. Writes data/benchmarks.json. Run: npm run benchmarks
import { readFile, writeFile } from 'node:fs/promises';
import { getJson } from './holidays.mjs';
import { percentile } from '../assess.js';

const API = 'https://ec.europa.eu/eurostat/api/dissemination/statistics/1.0/data';
const EU = new Set('BE BG CZ DK DE EE IE EL ES FR HR IT CY LV LT LU HU MT NL AT PL PT RO SI SK FI SE'.split(' '));
const isRegion = (c) => /^[A-Z]{2}[A-Z0-9]{2}$/.test(c) && EU.has(c.slice(0, 2)) && !c.endsWith('ZZ');

// Every cell of a dataset, as [{ geo, time, month, unit, value }].
async function cells(dataset, params) {
  const j = await getJson(`${API}/${dataset}?${new URLSearchParams([...params, ['c_resid', 'TOTAL'], ['nace_r2', 'I551-I553']])}`);
  const codes = j.id.map((d) => Object.entries(j.dimension[d].category.index).sort((a, b) => a[1] - b[1]).map(([c]) => c));
  return Object.entries(j.value).map(([k, value]) => {
    const out = { value }; let n = +k;
    for (let i = j.id.length - 1; i >= 0; i--) { out[j.id[i]] = codes[i][n % j.size[i]]; n = Math.floor(n / j.size[i]); }
    return out;
  }).filter((c) => isRegion(c.geo));
}

const { destinations } = JSON.parse(await readFile(new URL('../data/planner.json', import.meta.url)));
const [annual, monthly] = await Promise.all([
  cells('tour_occ_nin2', [['unit', 'NR'], ['unit', 'P_THAB'], ['unit', 'P_KM2'], ['sinceTimePeriod', 2019]]),
  cells('tour_occ_nin2m', [['unit', 'NR'], ['lastTimePeriod', 2]]),
]);

// The latest year with figures for all our destinations, for every measure.
const nuts = destinations.map((d) => d.nuts);
const has = (y) => nuts.every((g) => ['NR', 'P_THAB', 'P_KM2'].every((u) => annual.some((c) => c.geo === g && c.time === y && c.unit === u)) && monthly.filter((c) => c.geo === g && c.time === y && c.month !== 'TOTAL').length === 12);
const year = [...new Set(monthly.map((c) => c.time))].sort().reverse().find(has);
if (!year) throw new Error('No recent year has figures for every destination');

const measures = { residents: {}, land: {}, season: {}, growth: {} };
for (const c of annual.filter((x) => x.time === year)) {
  if (c.unit === 'P_THAB') measures.residents[c.geo] = c.value / 1000;
  if (c.unit === 'P_KM2') measures.land[c.geo] = c.value;
  const before = c.unit === 'NR' && annual.find((x) => x.geo === c.geo && x.unit === 'NR' && x.time === '2019')?.value;
  if (before > 0) measures.growth[c.geo] = c.value / before - 1;
}
for (const [g, list] of Map.groupBy(monthly.filter((c) => c.time === year && c.month !== 'TOTAL'), (c) => c.geo)) {
  const v = list.map((c) => c.value), sum = v.reduce((a, b) => a + b, 0);
  if (v.length === 12 && sum > 0) measures.season[g] = v.toSorted((a, b) => b - a).slice(0, 3).reduce((a, b) => a + b) / sum;
}
const regions = Object.fromEntries(Object.entries(measures).map(([k, m]) => [k, Object.keys(m).length]));
const out = Object.fromEntries(destinations.map((d) => [d.id, Object.fromEntries(Object.entries(measures).filter(([, m]) => d.nuts in m).map(([k, m]) => [k, { value: +m[d.nuts].toFixed(4), pct: Math.round(percentile(m[d.nuts], Object.values(m))) }]))]));
await writeFile(new URL('../data/benchmarks.json', import.meta.url), JSON.stringify({ built: new Date().toISOString().slice(0, 10), year: +year, regions, destinations: out }, null, 1) + '\n');
console.log(year, regions); console.table(Object.fromEntries(Object.entries(out).map(([k, v]) => [k, Object.fromEntries(Object.entries(v).map(([m, x]) => [m, `${x.value} p${x.pct}`]))])));
