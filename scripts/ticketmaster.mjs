// Fetches ticketed events from the Ticketmaster Discovery API into data/ticketmaster.json.
// Usage: TICKETMASTER_API_KEY=... NODE_USE_ENV_PROXY=1 npm run tickets
// The output is git-ignored: Ticketmaster's terms allow caching only for reasonable periods.
import { readFile, writeFile } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';

// Search centre and radius in km. The radius stays close to the city, not the whole region.
export const AREAS = {
  athens: [37.98, 23.73, 40], 'south-aegean': [36.43, 28.22, 60], crete: [35.34, 25.14, 100], thessaloniki: [40.64, 22.94, 40],
  amsterdam: [52.37, 4.9, 25], barcelona: [41.39, 2.17, 30], copenhagen: [55.68, 12.57, 30], dubrovnik: [42.65, 18.09, 40],
  lisbon: [38.72, -9.14, 30], paris: [48.86, 2.35, 30], rome: [41.9, 12.5, 30], venice: [45.44, 12.33, 40], vienna: [48.21, 16.37, 30],
};
const PAGE = 200, MAX_PAGES = 5; // the API refuses results past 1,000

// Keeps dated, live events and merges repeat listings (packages, extra ticket types) for one show.
export function tidy(raw) {
  const seen = new Map();
  for (const e of raw) {
    const date = e.dates?.start?.localDate;
    if (!date || e.dates.start.dateTBD || e.dates.start.dateTBA || ['cancelled', 'canceled', 'postponed'].includes(e.dates.status?.code)) continue;
    if (!/^https:\/\//.test(e.url ?? '')) continue;
    const venue = e._embedded?.venues?.[0]?.name ?? '';
    const act = e._embedded?.attractions?.[0]?.name ?? e.name;
    const key = `${date}|${venue}|${act}`.toLowerCase();
    if (!seen.has(key)) seen.set(key, { name: act, date, venue, kind: e.classifications?.[0]?.segment?.name ?? 'Other', url: e.url });
  }
  return [...seen.values()].sort((a, b) => a.date.localeCompare(b.date) || a.name.localeCompare(b.name));
}

const wait = (ms) => new Promise((r) => setTimeout(r, ms));

async function page(params, key) {
  const url = new URL('https://app.ticketmaster.com/discovery/v2/events.json');
  for (const [k, v] of Object.entries({ ...params, apikey: key })) url.searchParams.set(k, v);
  await wait(250); // the limit is five requests a second
  let res;
  try { res = await fetch(url); } catch { throw new Error('Ticketmaster could not be reached'); }
  // Never print the URL: it contains the key.
  if (!res.ok) throw new Error(`Ticketmaster answered ${res.status}${res.status === 401 ? ' (check the key)' : ''}`);
  return res.json();
}

async function main() {
  const key = process.env.TICKETMASTER_API_KEY;
  if (!key) throw new Error('Set TICKETMASTER_API_KEY first');
  const { year, destinations } = JSON.parse(await readFile(new URL('../data/planner.json', import.meta.url)));
  const out = { fetched: new Date().toISOString().slice(0, 10), year, events: {} };
  for (const { id } of destinations) {
    const [lat, lon, radius] = AREAS[id];
    const raw = [];
    for (let m = 1; m <= 12; m++) {
      const mm = String(m).padStart(2, '0'), last = new Date(Date.UTC(year, m, 0)).getUTCDate();
      const params = { latlong: `${lat},${lon}`, radius, unit: 'km', locale: '*', size: PAGE, sort: 'date,asc', startDateTime: `${year}-${mm}-01T00:00:00Z`, endDateTime: `${year}-${mm}-${last}T23:59:59Z` };
      for (let p = 0, pages = 1; p < Math.min(pages, MAX_PAGES); p++) {
        const body = await page({ ...params, page: p }, key);
        pages = body.page?.totalPages ?? 0;
        if (p === 0 && pages > MAX_PAGES) console.warn(`${id} ${year}-${mm}: only the first ${PAGE * MAX_PAGES} of ${body.page.totalElements} listings were read`);
        raw.push(...(body._embedded?.events ?? []));
      }
    }
    out.events[id] = tidy(raw);
    console.log(`${id}: ${out.events[id].length} events from ${raw.length} listings`);
  }
  await writeFile(new URL('../data/ticketmaster.json', import.meta.url), JSON.stringify(out));
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) main().catch((e) => { console.error(e.message); process.exitCode = 1; });
