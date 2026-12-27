// Pure rules: how reports are matched, checked against each other and graded.
// "origin" is who measured or published the fact first. Feeds often repeat one another,
// so only different origins count as independent confirmation.
export const DAY = 864e5;
const HOUR = 36e5;

export function km(a, b) {
  const r = Math.PI / 180;
  const h = Math.sin((b.lat - a.lat) * r / 2) ** 2 + Math.cos(a.lat * r) * Math.cos(b.lat * r) * Math.sin((b.lon - a.lon) * r / 2) ** 2;
  return 12742 * Math.asin(Math.min(1, Math.sqrt(h)));
}

export const originOf = (code) => ({ NEIC: 'USGS', US: 'USGS', JTWC: 'US Joint Typhoon Warning Center' }[code?.toUpperCase()] ?? code);

// confirmed: two or more independent origins. differ: they disagree on the size. single: one origin.
export function status(claims, sizes = []) {
  if (new Set(claims.map((c) => c.origin)).size < 2) return 'single';
  return sizes.length > 1 && Math.max(...sizes) - Math.min(...sizes) > 0.5 + 1e-9 ? 'differ' : 'confirmed';
}

// Reports of one earthquake: within 60 seconds and 200 km. Each needs {source, origin, time, lat, lon, mag, place, url}.
export function mergeQuakes(reports, min = 5) {
  const groups = [];
  for (const r of [...reports].sort((a, b) => a.time - b.time)) {
    const g = groups.find((x) => !x.some((y) => y.source === r.source) && Math.abs(x[0].time - r.time) <= 60e3 && km(x[0], r) <= 200);
    if (g) g.push(r); else groups.push([r]);
  }
  return groups.filter((g) => g.some((r) => r.mag >= min)).map((g) => {
    const main = g.find((r) => r.source === 'USGS') ?? g.find((r) => r.source === 'GFZ') ?? g[0];
    const alert = g.find((r) => r.alert)?.alert;
    // One size per origin. EMSC locates quakes itself but its magnitude nearly always equals the
    // USGS one (65 of 70 when checked in December 2026), so it can't count as a check on size.
    const first = new Map();
    for (const r of g) if (r.source !== 'EMSC' && !first.has(r.origin)) first.set(r.origin, r.mag);
    const claims = g.map((r) => ({ source: r.source, origin: r.origin, says: `Magnitude ${r.mag.toFixed(1)}${r.alert ? `, ${r.alert.toLowerCase()} alert` : ''}`, url: r.url }));
    let level = { Red: 3, Orange: 2 }[alert] ?? 1;
    if (level < 2 && main.mag >= 7) level = 2;
    return { id: `eq-${main.time}`, topic: 'quake', title: main.place.replace(/^0 km \w+ of /, ''), detail: `Magnitude ${main.mag.toFixed(1)}`, time: main.time, lat: main.lat, lon: main.lon, level, status: status(claims, [...first.values()]), claims };
  });
}

// Internet outages from IODA. Many countries failing at the same moment on one signal is
// a measuring fault, so those are dropped and counted. Short blips are ignored.
export function outages(rows, now) {
  const starts = new Map();
  for (const r of rows) {
    const k = `${r.datasource}|${r.start}`;
    starts.set(k, (starts.get(k) ?? new Set()).add(r.location));
  }
  const faulty = new Set();
  const byPlace = new Map();
  for (const r of rows) {
    if (starts.get(`${r.datasource}|${r.start}`).size >= 10) { faulty.add(r.location); continue; }
    const end = (r.start + r.duration) * 1000;
    if (r.duration < 3600 || end < now - DAY) continue;
    byPlace.set(r.location, [...(byPlace.get(r.location) ?? []), r]);
  }
  const names = { bgp: 'network routes', 'merit-nt': 'background traffic', gtr: 'Google traffic', 'ping-slash24': 'active probes' };
  const items = [...byPlace].map(([loc, list]) => {
    const last = list.reduce((a, b) => (b.start + b.duration > a.start + a.duration ? b : a));
    const signals = [...new Set(list.filter((r) => r.start <= last.start + last.duration && last.start <= r.start + r.duration).map((r) => names[r.datasource] ?? r.datasource))];
    const hours = Math.round(last.duration / 3600);
    return {
      id: `net-${loc}`, topic: 'net', title: last.location_name, detail: `Unusual drop lasting ${hours >= 48 ? `${Math.round(hours / 24)} days` : `${hours} h`}`, time: last.start * 1000, level: signals.length > 1 ? 2 : 1, status: 'single',
      note: `Seen in ${signals.length} of IODA's signals: ${signals.join(', ')}.`,
      claims: [{ source: 'IODA', origin: 'IODA, Georgia Tech', says: signals.join(', '), url: `https://ioda.inetintel.cc.gatech.edu/${loc}` }],
    };
  });
  return { items, faulty: faulty.size };
}

// A flaw is "confirmed" only if its own publisher also says it is being exploited.
export const saysExploited = (text) => /exploit(ed|ation)[^.]{0,40}in the wild/i.test(text) && !/\b(no|not|without)\b[^.]{0,60}in the wild/i.test(text);

export function flaw(kev, nvd, epss) {
  const metric = ['cvssMetricV40', 'cvssMetricV31', 'cvssMetricV30'].flatMap((k) => nvd?.metrics?.[k] ?? [])[0]?.cvssData;
  const text = nvd?.descriptions?.find((d) => d.lang === 'en')?.value ?? '';
  const page = `https://nvd.nist.gov/vuln/detail/${kev.cveID}`;
  const claims = [{ source: 'CISA', origin: 'CISA', says: 'Being used in attacks', url: 'https://www.cisa.gov/known-exploited-vulnerabilities-catalog' }];
  const ransom = kev.knownRansomwareCampaignUse === 'Known';
  if (saysExploited(text)) claims.push({ source: 'NVD', origin: nvd.sourceIdentifier, says: 'Publisher reports attacks', url: page });
  const st = status(claims);
  // These add context, not confirmation of attacks.
  if (nvd) claims.push(...(metric ? [{ source: 'NVD', origin: 'Severity score', says: `${metric.baseScore} out of 10`, url: page }] : []));
  if (epss) claims.push({ source: 'FIRST', origin: 'EPSS prediction', says: `${(epss * 100).toFixed(epss < 0.01 ? 1 : 0)}% chance of attacks in 30 days`, url: 'https://www.first.org/epss/' });
  return { id: kev.cveID, topic: 'cyber', title: kev.product.toLowerCase().startsWith(kev.vendorProject.toLowerCase()) ? kev.product : `${kev.vendorProject} ${kev.product}`, detail: `${kev.cveID}${ransom ? ', used in ransomware' : ''}`, time: Date.parse(kev.dateAdded), dateOnly: true, level: ransom || metric?.baseScore >= 9 ? 3 : 2, status: st, claims, note: kev.shortDescription };
}

// ok, stale or failed. maxHours is how old the source's own timestamp may be.
export function health(source, now) {
  if (source.error) return 'failed';
  if (source.maxHours && (source.asOf == null || now - source.asOf > source.maxHours * HOUR)) return 'stale';
  return 'ok';
}
