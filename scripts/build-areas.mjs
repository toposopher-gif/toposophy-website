// Finds the parts of each city where visitors concentrate and writes data/areas.json.
// Two signals: major sights (Wikidata; pull = number of Wikipedia languages covering the place)
// and guest stays (reviews left in the last 12 months, Inside Airbnb, CC BY 4.0).
// Run: npm run areas
import { writeFile } from 'node:fs/promises';
import { csvRows } from '../model.js';
import { cells, findAreas, km, rankCorrelation, visitable } from './areas.mjs';

// Centre (longitude, latitude) and radius in km of each town searched.
const TOWNS = {
  athens: [['Athens', 23.7275, 37.9755, 4]],
  'south-aegean': [['Rhodes', 28.2247, 36.4443, 3], ['Santorini', 25.4319, 36.4166, 9], ['Mykonos', 25.3289, 37.4467, 6], ['Kos', 27.2877, 36.8936, 4]],
  crete: [['Heraklion', 25.1343, 35.3387, 7], ['Chania', 24.0180, 35.5138, 4], ['Rethymno', 24.4737, 35.3662, 4]],
  thessaloniki: [['Thessaloniki', 22.9444, 40.6325, 4]],
  amsterdam: [['Amsterdam', 4.8952, 52.3702, 5]],
  barcelona: [['Barcelona', 2.1700, 41.3950, 5.5]],
  copenhagen: [['Copenhagen', 12.5780, 55.6800, 4.5]],
  dubrovnik: [['Dubrovnik', 18.1080, 42.6410, 4], ['Split', 16.4402, 43.5081, 4], ['Zadar', 15.2239, 44.1157, 3]],
  lisbon: [['Lisbon', -9.1650, 38.7120, 7]],
  paris: [['Paris', 2.3376, 48.8606, 6]],
  rome: [['Rome', 12.4800, 41.8980, 5]],
  venice: [['Venice', 12.3358, 45.4360, 4]],
  vienna: [['Vienna', 16.3690, 48.2050, 6]],
};
// Short-term rental files, for the guest stays. No file covers the Croatian coast.
const STAYS = { athens: 'greece/attica/athens', 'south-aegean': 'greece/south-aegean/south-aegean', crete: 'greece/crete/crete', thessaloniki: 'greece/central-macedonia/thessaloniki', amsterdam: 'the-netherlands/north-holland/amsterdam', barcelona: 'spain/catalonia/barcelona', copenhagen: 'denmark/hovedstaden/copenhagen', lisbon: 'portugal/lisbon/lisbon', paris: 'france/ile-de-france/paris', rome: 'italy/lazio/rome', venice: 'italy/veneto/venice', vienna: 'austria/vienna/vienna' };
const headers = { 'User-Agent': 'open-data-planner/0.1' };

async function get(url, text = false, tries = 5) {
  for (let i = 0; ; i++) {
    const r = await fetch(url, { headers, signal: AbortSignal.timeout(58e3) }).catch((e) => ({ ok: false, status: e.name, headers: new Headers() }));
    if (r.ok) return text ? r.text() : r.json();
    if (i + 1 >= tries) throw new Error(`${r.status} from ${new URL(url).host}`);
    await new Promise((f) => setTimeout(f, Math.min(60e3, Math.max(1000 * r.headers.get('retry-after'), 1500 * 2 ** i))));
  }
}
const sparql = async (q) => (await get(`https://query.wikidata.org/sparql?format=json&query=${encodeURIComponent(q)}`)).results.bindings;
async function pool(list, n, fn) {
  const queue = [...list.entries()], out = [];
  await Promise.all(Array.from({ length: n }, async () => { for (let e; (e = queue.shift());) out[e[0]] = await fn(e[1]); }));
  return out;
}

async function placesIn([town, lon, lat, r]) {
  const rows = await sparql(`SELECT ?i ?c ?n (GROUP_CONCAT(DISTINCT ?t;separator="|") AS ?ts) (SAMPLE(?end) AS ?e) WHERE {
    SERVICE wikibase:around { ?i wdt:P625 ?c . bd:serviceParam wikibase:center "Point(${lon} ${lat})"^^geo:wktLiteral ; wikibase:radius "${r}" . }
    ?i wikibase:sitelinks ?n . FILTER(?n>=5) ?i wdt:P31 ?ty . ?ty rdfs:label ?t . FILTER(lang(?t)="en") OPTIONAL { ?i wdt:P576|wdt:P3999 ?end }
  } GROUP BY ?i ?c ?n ORDER BY DESC(?n) LIMIT 500`);
  const seen = new Map();
  for (const x of rows) {
    const id = x.i.value.split('/').pop();
    if (seen.has(id) || x.e || !visitable(x.ts.value.split('|'))) continue;
    const [lo, la] = x.c.value.match(/-?[\d.]+/g).map(Number);
    seen.set(id, { id, town, lon: lo, lat: la, pull: +x.n.value });
  }
  const places = [...seen.values()].slice(0, 90);
  if (!places.length) return [];
  const info = await sparql(`SELECT ?i ?label ?v ?when WHERE { VALUES ?i { ${places.map((p) => `wd:${p.id}`).join(' ')} }
    { ?i rdfs:label ?label . FILTER(lang(?label)="en") }
    UNION { ?i p:P1174 ?s . ?s ps:P1174 ?v ; pq:P585 ?when . FILTER(YEAR(?when)>=2022) } }`);
  const by = new Map(places.map((p) => [p.id, p]));
  for (const x of info) {
    const p = by.get(x.i.value.split('/').pop());
    if (x.label) p.name = x.label.value.replace(new RegExp(`, ${p.town}$`), '');
    if (x.v && (!p.counted || x.when.value > p.counted.when)) p.counted = { visitors: +x.v.value, when: x.when.value.slice(0, 10) };
  }
  return places.filter((p) => p.name);
}

const page = await get('https://insideairbnb.com/get-the-data/', true);
async function staysIn(dest) {
  const url = STAYS[dest] && page.match(new RegExp(`https://data\\.insideairbnb\\.com/${STAYS[dest]}/(\\d{4}-\\d\\d-\\d\\d)/visualisations/listings\\.csv`));
  if (!url) return { list: [] };
  const [head, ...rows] = csvRows(await get(url[0], true));
  const col = (n) => { const i = head.indexOf(n); if (i < 0) throw new Error(`No ${n} column for ${dest}`); return i; };
  const [la, lo, n] = ['latitude', 'longitude', 'number_of_reviews_ltm'].map(col);
  return { date: url[1], list: rows.map((r) => ({ lat: +r[la], lon: +r[lo], reviews: +r[n] })).filter((r) => r.reviews > 0 && Number.isFinite(r.lat) && Number.isFinite(r.lon)) };
}

const towns = Object.entries(TOWNS).flatMap(([dest, list]) => list.map((t) => ({ dest, t })));
const [found, stays] = await Promise.all([
  pool(towns, 4, async ({ dest, t }) => (await placesIn(t)).map((p) => ({ ...p, dest }))).then((l) => l.flat()),
  pool(Object.keys(TOWNS), 4, async (d) => [d, await staysIn(d)]).then(Object.fromEntries),
]);

// Everyday names, where the sights alone would puzzle a local. Used for the strongest area within 700 m.
const KNOWN_AS = [['Fira', 25.4316, 36.4190], ['Oia', 25.3757, 36.4618], ['Rhodes Old Town', 28.2243, 36.4445], ['Mykonos Town', 25.3270, 37.4460], ['Kos Town', 27.2890, 36.8945], ['Chania Old Harbour', 24.0175, 35.5175], ['Heraklion centre', 25.1345, 35.3390], ['Rethymno Old Town', 24.4730, 35.3700], ['Dubrovnik Old Town', 18.1105, 42.6407], ['Split Old Town', 16.4402, 43.5081], ['Zadar Old Town', 15.2240, 44.1157]];

const areas = {}, check = [];
for (const [d, list] of Object.entries(TOWNS)) {
  const near = stays[d].list.filter((s) => list.some(([, lon, lat, r]) => km({ lon, lat }, s) <= r));
  areas[d] = { stays: stays[d].date ?? null, list: findAreas(found.filter((p) => p.dest === d), near), cells: cells(near) };
  for (const [name, lon, lat] of KNOWN_AS) {
    const a = areas[d].list.find((x) => km({ lon, lat }, x) <= 0.7);
    if (a) a.name = name;
  }
  const counted = found.filter((p) => p.dest === d && p.counted);
  if (counted.length >= 5) check.push({ dest: d, places: counted.length, correlation: +rankCorrelation(counted.map((p) => p.pull), counted.map((p) => p.counted.visitors)).toFixed(2) });
}
await writeFile(new URL('../data/areas.json', import.meta.url), JSON.stringify({ built: new Date().toISOString().slice(0, 10), check, areas }));
console.log(check.map((c) => `${c.dest}: ${c.correlation} (${c.places})`).join('; '));
for (const [d, { stays: s, list, cells: c }] of Object.entries(areas)) console.log(`${d} ${s} ${c.length} cells\n  ` + list.map((a) => `sights ${a.sights}% stays ${a.stays}% ${a.town}/${a.name}: ${a.places.map((p) => p.name).join(', ')}`).join('\n  '));
