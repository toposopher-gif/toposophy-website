// Reads every source once and writes data/monitor.json. Run: npm run monitor
import { writeFile } from 'node:fs/promises';
import { DAY, km, originOf, status, mergeQuakes, outages, flaw, health } from './rules.js';
import { advice, adviceByCountry, airports, codeOf, countriesIn, outbreaks, plain, rss, weather } from './travel-rules.js';

const now = Date.now();
const iso = (ms) => new Date(ms).toISOString().slice(0, 19);
const utc = (s) => Date.parse(/Z|[+-]\d\d:\d\d$/.test(s) ? s : `${s}Z`);
const https = (u) => (/^https:\/\//.test(u ?? '') ? u : undefined);

const SOURCES = {
  usgs: { name: 'USGS', about: 'Earthquakes', page: 'https://earthquake.usgs.gov/', maxHours: 1, url: 'https://earthquake.usgs.gov/earthquakes/feed/v1.0/summary/4.5_week.geojson', asOf: (d) => d.metadata.generated },
  emsc: { name: 'EMSC', about: 'Earthquakes', page: 'https://www.seismicportal.eu/', url: `https://www.seismicportal.eu/fdsnws/event/1/query?format=json&minmag=4.5&start=${iso(now - 7 * DAY)}&limit=1000`, asOf: (d) => Math.max(...d.features.map((f) => utc(f.properties.lastupdate))), maxHours: 24 },
  gfz: { name: 'GFZ GEOFON', about: 'Earthquakes', page: 'https://geofon.gfz.de/', text: true, url: `https://geofon.gfz.de/fdsnws/event/1/query?format=text&minmag=4.5&start=${iso(now - 7 * DAY)}&limit=1000` },
  gdacs: { name: 'GDACS', about: 'Disaster alerts', page: 'https://www.gdacs.org/', maxHours: 12, url: 'https://www.gdacs.org/gdacsapi/api/events/geteventlist/EVENTS4APP', asOf: (d) => Math.max(...d.features.map((f) => utc(f.properties.datemodified))) },
  eonet: { name: 'NASA EONET', about: 'Natural events', page: 'https://eonet.gsfc.nasa.gov/', url: 'https://eonet.gsfc.nasa.gov/api/v3/events?status=open&days=14' },
  nhc: { name: 'US National Hurricane Center', about: 'Atlantic and East Pacific storms', page: 'https://www.nhc.noaa.gov/', url: 'https://www.nhc.noaa.gov/CurrentStorms.json' },
  kev: { name: 'CISA', about: 'Software flaws used in attacks', page: 'https://www.cisa.gov/known-exploited-vulnerabilities-catalog', maxHours: 24 * 7, url: 'https://raw.githubusercontent.com/cisagov/kev-data/main/known_exploited_vulnerabilities.json', asOf: (d) => utc(d.dateReleased) },
  nvd: { name: 'NVD', about: 'Severity of software flaws', page: 'https://nvd.nist.gov/', maxHours: 1, url: `https://services.nvd.nist.gov/rest/json/cves/2.0?hasKev&kevStartDate=${iso(now - 15 * DAY)}.000&kevEndDate=${iso(now)}.000`, asOf: (d) => utc(d.timestamp) },
  ioda: { name: 'IODA', about: 'Internet outages by country', page: 'https://ioda.inetintel.cc.gatech.edu/', url: `https://api.ioda.inetintel.cc.gatech.edu/v2/outages/events?entityType=country&from=${Math.floor(now / 1000) - 172800}&until=${Math.floor(now / 1000)}&limit=2000`, asOf: (d) => utc(d.metadata.responseTime), maxHours: 1 },
  cloudflare: { name: 'Cloudflare', about: 'Own service status', page: 'https://www.cloudflarestatus.com/', url: 'https://www.cloudflarestatus.com/api/v2/incidents.json' },
  github: { name: 'GitHub', about: 'Own service status', page: 'https://www.githubstatus.com/', url: 'https://www.githubstatus.com/api/v2/incidents.json' },
  uk: { name: 'UK Foreign Office', about: 'Travel advice', page: 'https://www.gov.uk/foreign-travel-advice', maxHours: 24 * 7, url: 'https://www.gov.uk/api/content/foreign-travel-advice', asOf: (d) => Math.max(...d.links.children.map((c) => utc(c.public_updated_at))) },
  us: { name: 'US State Department', about: 'Travel advice', page: 'https://travel.state.gov/', maxHours: 24 * 21, url: 'https://cadataapi.state.gov/api/TravelAdvisories', asOf: (d) => Math.max(...d.map((c) => utc(c.Updated))) },
  canada: { name: 'Global Affairs Canada', about: 'Travel advice', page: 'https://travel.gc.ca/travelling/advisories', maxHours: 24 * 4, url: 'https://data.international.gc.ca/travel-voyage/index-updated.json', asOf: (d) => d.metadata.generated.timestamp * 1000 },
  germany: { name: 'German Foreign Office', about: 'Travel advice', page: 'https://www.auswaertiges-amt.de/de/reiseundsicherheit', maxHours: 24 * 14, url: 'https://www.auswaertiges-amt.de/opendata/travelwarning', asOf: (d) => Math.max(...Object.values(d.response).map((c) => c?.lastModified ?? 0)) * 1000 },
  who: { name: 'WHO', about: 'Disease outbreaks', page: 'https://www.who.int/emergencies/disease-outbreak-news', maxHours: 24 * 30, url: 'https://www.who.int/api/news/diseaseoutbreaknews?$orderby=PublicationDateAndTime%20desc&$top=30', asOf: (d) => Math.max(...d.value.map((v) => utc(v.PublicationDateAndTime))) },
  ecdc: { name: 'ECDC', about: 'Disease outbreaks, from Europe', page: 'https://www.ecdc.europa.eu/', text: true, maxHours: 24 * 45, url: 'https://www.ecdc.europa.eu/en/taxonomy/term/1310/feed', asOf: (d) => Math.max(...rss(d).map((i) => i.time)) },
  cdc: { name: 'US CDC', about: 'Travel health notices', page: 'https://wwwnc.cdc.gov/travel/notices', text: true, maxHours: 24 * 45, url: 'https://wwwnc.cdc.gov/travel/rss/notices.xml', asOf: (d) => Math.max(...rss(d).map((i) => i.time)) },
  faa: { name: 'US FAA', about: 'Delays at US airports', page: 'https://nasstatus.faa.gov/', text: true, maxHours: 1, url: 'https://nasstatus.faa.gov/api/airport-status-information', asOf: (d) => Date.parse(d.match(/<Update_Time>(.*?)</)[1]) },
  google: { name: 'Google Cloud', about: 'Own service status', page: 'https://status.cloud.google.com/', url: 'https://status.cloud.google.com/incidents.json' },
};

async function read(s) {
  try {
    const res = await fetch(s.url, { signal: AbortSignal.timeout(40e3), headers: { 'User-Agent': 'disruption-monitor/0.1' } });
    if (res.status === 204) return s.text ? '' : null;
    if (!res.ok) throw new Error(`answered ${res.status}`);
    const body = s.text ? await res.text() : await res.json();
    s.asOf = s.asOf?.(body);
    if (!Number.isFinite(s.asOf)) delete s.asOf;
    return body;
  } catch (e) { s.error = e.name === 'TimeoutError' ? 'no answer in 40 seconds' : String(e.message).slice(0, 80); delete s.asOf; return null; }
}
const raw = Object.fromEntries(await Promise.all(Object.entries(SOURCES).map(async ([k, s]) => [k, await read(s)])));

// Sources that need one request per country. A few gaps are fine; mostly failing is a failure.
async function each(list, n, fn) {
  const queue = [...list], out = [];
  await Promise.all(Array.from({ length: n }, async () => { for (let x; (x = queue.shift());) { try { out.push(await fn(x)); } catch { out.push(null); } } }));
  return out.filter(Boolean);
}
const page = async (url) => { const r = await fetch(url, { signal: AbortSignal.timeout(20e3), headers: { 'User-Agent': 'disruption-monitor/0.1' } }); if (!r.ok) throw new Error(r.status); return r; };
const LANDS = 'austria belgium bosnia-herzegovina bulgaria croatia cyprus czechia denmark estonia finland france germany greece hungary iceland ireland italy latvia lithuania luxembourg malta moldova montenegro netherlands norway poland portugal republic-of-north-macedonia romania serbia slovakia slovenia spain sweden switzerland ukraine united-kingdom'.split(' ');
SOURCES.meteo = { name: 'MeteoAlarm', about: 'Weather warnings in Europe', page: 'https://meteoalarm.org/', maxHours: 24 };
const [ukPages, feeds] = await Promise.all([
  each(raw.uk?.links.children ?? [], 6, async (c) => (await page(c.api_url)).json()),
  each(LANDS, 6, async (slug) => ({ slug, xml: await (await page(`https://feeds.meteoalarm.org/feeds/meteoalarm-legacy-atom-${slug}`)).text() })),
]);
if (raw.uk && ukPages.length < raw.uk.links.children.length * 0.9) SOURCES.uk.error = `only ${ukPages.length} of ${raw.uk.links.children.length} country pages answered`;
if (feeds.length < LANDS.length * 0.9) SOURCES.meteo.error = `only ${feeds.length} of ${LANDS.length} countries answered`;
else SOURCES.meteo.asOf = Math.max(...feeds.map((f) => Date.parse(f.xml.match(/<updated>(.*?)</)?.[1]) || 0));

const recentKev = (raw.kev?.vulnerabilities ?? []).filter((v) => utc(`${v.dateAdded}T00:00:00`) >= now - 14 * DAY);
SOURCES.epss = { name: 'FIRST EPSS', about: 'Predicted attacks on software flaws', page: 'https://www.first.org/epss/', maxHours: 72, url: `https://api.first.org/data/v1/epss?limit=1000&cve=${recentKev.slice(0, 100).map((v) => v.cveID).join(',')}`, asOf: (d) => utc(`${d.data[0].date}T00:00:00`) };
raw.epss = await read(SOURCES.epss);

const notes = [], items = [];

const gd = (raw.gdacs?.features ?? []).map((f) => ({ ...f.properties, lon: f.geometry.coordinates[0], lat: f.geometry.coordinates[1] }));
items.push(...mergeQuakes([
  ...(raw.usgs?.features ?? []).filter((f) => f.properties.type === 'earthquake').map((f) => ({ source: 'USGS', origin: 'USGS', time: f.properties.time, lon: f.geometry.coordinates[0], lat: f.geometry.coordinates[1], mag: f.properties.mag, place: f.properties.place, url: https(f.properties.url) })),
  ...(raw.gfz ?? '').split('\n').slice(1).filter(Boolean).map((l) => l.split('|')).map((c) => ({ source: 'GFZ', origin: 'GFZ', time: utc(c[1]), lat: +c[2], lon: +c[3], mag: +c[10], place: c[12], url: `https://geofon.gfz.de/eqinfo/event.php?id=${encodeURIComponent(c[0])}` })),
  ...(raw.emsc?.features ?? []).map(({ properties: p }) => ({ source: 'EMSC', origin: originOf(p.auth), time: utc(p.time), lat: p.lat, lon: p.lon, mag: p.mag, place: p.flynn_region.toLowerCase().replace(/(^|[\s,(-])\p{L}/gu, (m) => m.toUpperCase()), url: `https://www.seismicportal.eu/eventdetails.html?unid=${encodeURIComponent(p.unid)}` })),
  ...gd.filter((p) => p.eventtype === 'EQ').map((p) => ({ source: 'GDACS', origin: originOf(p.source), alert: p.alertlevel, time: utc(p.fromdate), lat: p.lat, lon: p.lon, mag: p.severitydata.severity, place: p.country, url: https(p.url.report) })),
].filter((r) => Number.isFinite(r.mag) && Number.isFinite(r.time) && r.time >= now - 7 * DAY)));

const TYPES = { TC: 'Tropical cyclone', FL: 'Flood', WF: 'Wildfire', VO: 'Volcano', DR: 'Drought', TS: 'Tsunami' };
const eonet = (raw.eonet?.events ?? []).map((e) => ({ ...e, last: e.geometry.at(-1) })).filter((e) => e.last.type === 'Point');
const planned = eonet.filter((e) => /prescribed/i.test(e.title)).length;
const kinds = { TC: 'severeStorms', WF: 'wildfires', VO: 'volcanoes', FL: 'floods' };
for (const p of gd.filter((x) => x.eventtype !== 'EQ' && x.iscurrent === 'true')) {
  const claims = [{ source: 'GDACS', origin: originOf(p.source), says: `${p.alertlevel} alert`, url: https(p.url.report) }];
  const reach = p.eventtype === 'TC' ? 800 : 50;
  for (const e of eonet) {
    if (e.categories[0].id !== kinds[p.eventtype] || /prescribed/i.test(e.title)) continue;
    if (km(p, { lon: e.last.coordinates[0], lat: e.last.coordinates[1] }) > reach || Math.abs(utc(e.last.date) - utc(p.todate)) > 3 * DAY) continue;
    claims.push({ source: 'NASA EONET', origin: originOf(e.sources[0]?.id ?? 'NASA'), says: e.title, url: https(e.link) });
  }
  const size = p.eventtype === 'WF' ? `${Math.round(p.severitydata.severity).toLocaleString('en-GB')} hectares` : p.eventtype === 'TC' ? p.severitydata.severitytext : p.eventtype === 'DR' ? p.severitydata.severitytext : '';
  items.push({ id: `gd-${p.eventtype}-${p.eventid}`, topic: 'hazard', title: `${TYPES[p.eventtype] ?? p.eventtype}: ${p.eventtype === 'TC' ? `${p.name.replace(/^Tropical Cyclone /, '')}${p.country ? `, ${p.country}` : ''}` : p.country || p.name}`, detail: size, time: utc(p.datemodified), timeLabel: 'Updated', lat: p.lat, lon: p.lon, level: { Red: 3, Orange: 2 }[p.alertlevel] ?? 1, status: status(claims), claims });
}
for (const s of raw.nhc?.activeStorms ?? []) {
  const claims = [{ source: 'US National Hurricane Center', origin: 'US National Hurricane Center', says: `${s.classification}, ${s.intensity} knots`, url: 'https://www.nhc.noaa.gov/' }];
  const twin = items.find((i) => i.topic === 'hazard' && i.title.startsWith('Tropical cyclone') && i.title.toUpperCase().includes(s.name.toUpperCase()));
  if (twin) { twin.claims.push(...claims); twin.status = status(twin.claims); } else items.push({ id: `nhc-${s.id}`, topic: 'hazard', title: `Tropical cyclone: ${s.name}`, detail: `${s.intensity} knots`, time: utc(s.lastUpdate), timeLabel: 'Updated', lat: s.latitudeNumeric, lon: s.longitudeNumeric, level: +s.intensity >= 64 ? 2 : 1, status: 'single', claims });
}
if (planned) notes.push(`${planned} planned burns in NASA's feed were left out, because they are not disasters.`);

// Travel advice. An out-of-date list is not used, so it can't confirm anything.
const fresh = (k) => raw[k] && health(SOURCES[k], now) === 'ok';
const reports = [], unknown = [];
const report = (code, name, r) => { if (code) reports.push({ code, ...r }); else unknown.push(name); };
if (fresh('uk')) for (const p of ukPages) {
  const s = p.details.alert_status ?? [], name = p.details.country.name;
  const rank = s.includes('avoid_all_travel_to_whole_country') ? 3 : s.includes('avoid_all_but_essential_travel_to_whole_country') ? 2 : 0;
  report(codeOf(name), name, { source: 'UK Foreign Office', rank, says: { 3: 'Avoid all travel', 2: 'Avoid all but essential travel' }[rank] ?? (s.length ? 'Warning for parts of the country only' : 'No warning against travel'), url: `https://www.gov.uk${p.base_path}`, time: utc(p.public_updated_at) });
}
if (fresh('us')) for (const c of raw.us) {
  const [, name, l] = c.Title.trim().match(/^(.*?)\s*(?:Travel Advisory)?\s*-\s*Level (\d)/) ?? [];
  if (l) report(codeOf(name), name, { source: 'US State Department', rank: { 4: 3, 3: 2 }[l] ?? 0, says: { 4: 'Level 4: do not travel', 3: 'Level 3: reconsider travel', 2: 'Level 2: take more care' }[l] ?? 'Level 1: normal precautions', url: https(c.Link), time: utc(c.Updated) });
}
if (fresh('canada')) for (const c of Object.values(raw.canada.data)) report(c['country-iso'], '', { source: 'Global Affairs Canada', rank: c['advisory-state'] >= 2 ? c['advisory-state'] : 0, says: c.eng['advisory-text'], url: `https://travel.gc.ca/destinations/${c.eng['url-slug']}`, time: c['date-published'].timestamp * 1000 });
if (fresh('germany')) for (const c of Object.values(raw.germany.response)) if (c?.countryCode) report(c.countryCode, '', { source: 'German Foreign Office', rank: c.warning ? 3 : 0, says: c.warning ? 'Travel warning' : c.partialWarning ? 'Warning for parts of the country only' : 'No travel warning', url: 'https://www.auswaertiges-amt.de/de/reiseundsicherheit', time: c.lastModified * 1000 });
items.push(...advice(reports));
for (const k of ['uk', 'us', 'canada', 'germany']) if (raw[k] && !fresh(k)) notes.push(`${SOURCES[k].name}'s travel advice was left out, because its published file was last updated on ${new Date(SOURCES[k].asOf).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', timeZone: 'UTC' })}.`);

const month = (r) => r.time >= now - 60 * DAY;
items.push(...outbreaks([
  ...(raw.who?.value ?? []).map((v) => ({ source: 'WHO', title: plain(v.OverrideTitle || v.Title), text: '', time: utc(v.PublicationDateAndTime), url: `https://www.who.int/emergencies/disease-outbreak-news/item/${v.UrlName}` })).filter(month),
  ...rss(raw.ecdc ?? '').map((i) => ({ source: 'ECDC', ...i })).filter(month),
  ...rss(raw.cdc ?? '').map((i) => ({ source: 'US CDC', ...i, rank: +(i.title.match(/^Level (\d)/)?.[1] ?? 0), title: i.title.replace(/^Level \d\s*-\s*/, '') })).filter((i) => month(i) || i.rank >= 3),
]));

const us = airports(raw.faa ?? '', SOURCES.faa.asOf ?? now);
items.push(...us.items);
if (us.ignored) notes.push(`${us.ignored} US airport "closures" were left out, because they only stop private or military aircraft.`);
items.push(...weather(feeds, now));

const nvd = new Map((raw.nvd?.vulnerabilities ?? []).map((v) => [v.cve.id, v.cve]));
const epss = new Map((raw.epss?.data ?? []).map((e) => [e.cve, +e.epss]));
items.push(...recentKev.map((v) => flaw(v, nvd.get(v.cveID), epss.get(v.cveID))));

const net = outages(raw.ioda?.data ?? [], now);
items.push(...net.items);
if (net.faulty) notes.push(`${net.faulty} countries were left out of internet outages, because they all appeared to fail at the same moment on one signal. That points to a measuring fault.`);

const op = (name, i, times, level, detail, url) => ({ id: `op-${i.id}`, topic: 'cloud', title: `${name}: ${i.name}`, detail, time: times[0], ended: times[1], level, status: 'single', claims: [{ source: name, origin: `${name}, about itself`, says: detail, url: https(url) }] });
for (const [k, name] of [['cloudflare', 'Cloudflare'], ['github', 'GitHub']]) {
  for (const i of raw[k]?.incidents ?? []) {
    const end = i.resolved_at ? utc(i.resolved_at) : undefined;
    if (i.impact === 'none' || (end && end < now - 7 * DAY)) continue;
    items.push(op(name, i, [utc(i.created_at), end], end ? 1 : { critical: 3, major: 2 }[i.impact] ?? 1, `${i.impact[0].toUpperCase()}${i.impact.slice(1)} impact, ${end ? 'resolved' : 'ongoing'}`, i.shortlink));
  }
}
for (const i of raw.google ?? []) {
  const end = i.end ? utc(i.end) : undefined;
  if (end && end < now - 7 * DAY) continue;
  items.push(op('Google Cloud', { id: i.id, name: String(i.external_desc).slice(0, 140) }, [utc(i.begin), end], end ? 1 : i.severity === 'high' ? 3 : 2, `${i.severity} severity, ${end ? 'resolved' : 'ongoing'}`, `https://status.cloud.google.com/${i.uri}`));
}

// Countries each entry concerns. Those with no country, such as cloud services, stay untagged.
for (const i of items) {
  if (i.topic === 'net') i.cc = [i.id.split('/').pop()].filter((c) => /^[A-Z]{2}$/.test(c));
  if (i.topic === 'quake' || i.topic === 'hazard') i.cc = [...countriesIn(i.title)];
}
items.sort((a, b) => b.level - a.level || b.time - a.time);
const sources = Object.values(SOURCES).map((s) => ({ name: s.name, about: s.about, page: s.page, asOf: s.asOf, error: s.error, maxHours: s.maxHours, health: health(s, now) }));
if (sources.every((s) => s.error)) { console.error('Every source failed, so the last data was kept.'); process.exit(1); }
await writeFile(new URL('data/monitor.json', import.meta.url), JSON.stringify({ built: now, items, advice: adviceByCountry(reports), sources, notes }));
const tally = (f) => JSON.stringify(items.reduce((o, i) => ({ ...o, [f(i)]: (o[f(i)] ?? 0) + 1 }), {}));
console.log(`${items.length} items`, tally((i) => i.topic), tally((i) => `${i.topic}/${i.status}`), tally((i) => `level ${i.level}`));
console.log(sources.map((s) => `${s.name}: ${s.health}${s.error ? ` (${s.error})` : ''}`).join('; '));
notes.forEach((n) => console.log(n));
if (unknown.length) console.log('Country names not recognised:', unknown.join(', '));
