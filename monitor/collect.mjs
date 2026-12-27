// Reads every source once and writes data/monitor.json. Run: npm run monitor
import { writeFile } from 'node:fs/promises';
import { DAY, km, originOf, status, mergeQuakes, outages, flaw, health } from './rules.js';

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

items.sort((a, b) => b.level - a.level || b.time - a.time);
const sources = Object.values(SOURCES).map((s) => ({ name: s.name, about: s.about, page: s.page, asOf: s.asOf, error: s.error, maxHours: s.maxHours, health: health(s, now) }));
if (sources.every((s) => s.error)) { console.error('Every source failed, so the last data was kept.'); process.exit(1); }
await writeFile(new URL('data/monitor.json', import.meta.url), JSON.stringify({ built: now, items, sources, notes }));
const tally = (f) => JSON.stringify(items.reduce((o, i) => ({ ...o, [f(i)]: (o[f(i)] ?? 0) + 1 }), {}));
console.log(`${items.length} items`, tally((i) => i.topic), tally((i) => `${i.topic}/${i.status}`), tally((i) => `level ${i.level}`));
console.log(sources.map((s) => `${s.name}: ${s.health}${s.error ? ` (${s.error})` : ''}`).join('; '));
notes.forEach((n) => console.log(n));
