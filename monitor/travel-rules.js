// Rules for travel advice, outbreaks, airports and weather warnings. Pure functions.
import { DAY, status } from './rules.js';

const names = new Intl.DisplayNames(['en'], { type: 'region' });
const fold = (s) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/&/g, 'and').replace(/\bst\b\.?/g, 'saint').replace(/\bthe\b/g, '').replace(/[^a-z]+/g, ' ').trim();
const byName = new Map();
for (let a = 65; a < 91; a++) for (let b = 65; b < 91; b++) {
  const c = String.fromCharCode(a, b), n = names.of(c);
  if (n !== c && !/^(XK|UN|EU|EZ|QO|XA|XB|ZZ|DD|SU|YU|CS|FX|TP|ZR|BU|NH|HV|DY|RH|VD|YD|UK|AN|CT|FQ|JT|MI|NQ|NT|PC|PU|PZ|WK|SF|EA|IC|CP|DG|AC|TA|CQ)$/.test(c)) byName.set(fold(n), c);
}
const ALIAS = { burma: 'MM', 'myanmar burma': 'MM', 'democratic republic of congo': 'CD', 'republic of congo': 'CG', congo: 'CG', 'republic of south sudan': 'SS', 'ivory coast': 'CI', 'cote d ivoire': 'CI', gaza: 'PS', 'west bank': 'PS', 'occupied palestinian territories': 'PS', palestine: 'PS', czechia: 'CZ', 'czech republic': 'CZ', 'swaziland': 'SZ', turkey: 'TR', macau: 'MO', macao: 'MO', naoero: 'NR', usa: 'US', 'cabo verde': 'CV', 'kyrgyz republic': 'KG', 'hong kong': 'HK', 'cape verde': 'CV', 'saint vincent and grenadines': 'VC', 'saint martin and saint barthelemy': 'MF', 'federated states of micronesia': 'FM', bonaire: 'BQ', 'israel': 'IL', kosovo: 'XK', 'bosnia and herzegovina': 'BA', 'timor leste': 'TL', 'pitcairn island': 'PN', 'mainland china': 'CN', 'sao tome and principe': 'ST' };
export const codeOf = (name) => ALIAS[fold(name)] ?? byName.get(fold(name)) ?? null;
export const countryName = (code) => ({ MM: 'Myanmar', PS: 'Palestinian territories', CD: 'Democratic Republic of the Congo', CG: 'Republic of the Congo' }[code] ?? names.of(code).replace(/ SAR China$/, ''));

// reports: {code, source, rank, says, url, time}. rank 3: avoid all travel. 2: only essential travel. 0: neither, for the whole country.
// Governments judge for themselves, so two of them count as independent.
// One entry per government. A territory listed in parts counts by its lowest rank, because the advice covers the whole.
const perGovernment = (rows) => [...Map.groupBy(rows, (r) => r.source).values()].map((l) => l.reduce((a, b) => (b.rank < a.rank ? b : a)));
// What each government says about every country, including those with no warning.
export const adviceByCountry = (reports) => Object.fromEntries([...Map.groupBy(reports, (r) => r.code)].map(([code, rows]) => [code, perGovernment(rows).map(({ source, rank, says, url, time }) => ({ source, rank, says, url, time }))]));

export function advice(reports) {
  const by = Map.groupBy(reports, (r) => r.code);
  return [...by].filter(([, l]) => l.some((r) => r.rank >= 2)).map(([code, rows]) => {
    const list = perGovernment(rows);
    if (!list.some((r) => r.rank >= 2)) return null;
    const against = list.filter((r) => r.rank >= 2), all = against.filter((r) => r.rank === 3);
    const claims = [...list].sort((a, b) => b.rank - a.rank).map((r) => ({ source: r.source, origin: r.source, says: r.says, url: r.url }));
    return {
      id: `adv-${code}`, cc: [code], topic: 'travel', title: countryName(code), time: Math.max(...against.map((r) => r.time)), timeLabel: 'Advice updated', dateOnly: true,
      detail: `${against.length} of ${list.length} governments ${against.length === 1 ? 'advises' : 'advise'} against ${all.length === against.length ? 'all' : all.length ? 'all or non-essential' : 'non-essential'} travel to the whole country`,
      level: all.length >= 2 ? 3 : against.length >= 2 || all.length ? 2 : 1, status: status(against.map((r) => ({ origin: r.source }))), claims,
    };
  }).filter(Boolean);
}

const DISEASES = ['ebola', 'marburg', 'nipah', 'mpox', 'middle east respiratory', 'yellow fever', 'dengue', 'chikungunya', 'cholera', 'polio', 'measles', 'hantavirus', 'diphtheria', 'typhoid', 'malaria', 'avian influenza', 'zika', 'plague', 'lassa', 'oropouche', 'rift valley', 'rocky mountain', 'mening', 'shigella', 'new world screwworm', 'leishmaniasis'];
const diseaseOf = (t) => DISEASES.find((d) => t.toLowerCase().includes(d));
const COUNTRIES = [...byName].map(([n, c]) => [n, c]).concat(Object.entries(ALIAS)).filter(([n]) => n.length > 3 && n !== 'congo');
COUNTRIES.sort((a, b) => b[0].length - a[0].length);
// Longest names first, and each match is used up, so Papua New Guinea is not also Guinea.
export function countriesIn(text) {
  let t = ` ${fold(text)} `.replace(/ (new mexico|new jersey|gulf of mexico) /g, ' '); const out = new Set();
  for (const [n, c] of COUNTRIES) if (t.includes(` ${n} `)) { out.add(c); t = t.replaceAll(` ${n} `, '  |  '); }
  return out;
}

// reports: {source, title, text, time, url, rank?}. Same disease in a shared country is one outbreak.
export function outbreaks(reports) {
  const groups = [];
  for (const r of reports) {
    const disease = diseaseOf(r.title); if (!disease) continue;
    const where = countriesIn(`${r.title} ${r.text}`), wide = /\bglobal\b|worldwide/i.test(r.title);
    const g = groups.find((x) => x.disease === disease && (x.wide === wide) && (wide || [...where].some((c) => x.where.has(c))));
    if (g) { g.list.push(r); where.forEach((c) => g.where.add(c)); } else groups.push({ disease, where, wide, list: [r] });
  }
  return groups.map(({ disease, where, list }) => {
    const main = [...list].sort((a, b) => b.time - a.time)[0], rank = Math.max(0, ...list.map((r) => r.rank ?? 0));
    const seen = new Set(), claims = [];
    for (const r of [...list].sort((a, b) => b.time - a.time)) if (!seen.has(r.source)) { seen.add(r.source); claims.push({ source: r.source, origin: r.source, says: r.title + (r.rank ? `, CDC level ${r.rank} of 4` : ''), url: r.url }); }
    return {
      id: `out-${main.url.split('/').pop()}`, cc: [...where], topic: 'health', title: main.title, detail: rank ? `US travel health level ${rank} of 4` : '', time: main.time, timeLabel: 'Updated', dateOnly: true,
      level: rank >= 4 ? 3 : rank === 3 ? 2 : 1, status: status(claims), claims, note: 'Health agencies start from what national authorities report. They judge the risk separately.',
    };
  });
}

const tag = (x, t) => x.match(new RegExp(`<${t}[^>]*>([\\s\\S]*?)</${t}>`))?.[1].trim();
const tags = (x, t) => [...x.matchAll(new RegExp(`<${t}(?:\\s[^>]*)?>([\\s\\S]*?)</${t}>`, 'g'))].map((m) => m[1]);
export const plain = (s = '') => s.replace(/<!\[CDATA\[|\]\]>/g, '').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(+n)).replace(/&quot;/g, '"').replace(/&nbsp;/g, ' ').replace(/(&amp;)+(amp;)*/g, '&').replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim();
export const rss = (xml) => tags(xml, 'item').map((i) => ({ title: plain(tag(i, 'title')), url: plain(tag(i, 'link')), text: plain(tag(i, 'description')), time: Date.parse(plain(tag(i, 'pubDate'))) }));

// US airports. "Closures" that only bar private or military aircraft are not closures for passengers.
export function airports(xml, now) {
  const items = [], page = 'https://nasstatus.faa.gov/';
  let ignored = 0;
  const add = (code, what, reason, level) => items.push({ id: `air-${code}-${what.slice(0, 6)}`, topic: 'air', cc: ['US'], title: `${code} airport, United States`, detail: `${what}${reason ? `: ${plain(reason).toLowerCase()}` : ''}`, time: now, timeLabel: 'As of', level, status: 'single', claims: [{ source: 'FAA', origin: 'FAA', says: what, url: page }] });
  for (const p of tags(xml, 'Program')) add(tag(p, 'ARPT'), `Departures to it stopped until ${tag(p, 'End_Time') ?? 'further notice'}`, tag(p, 'Reason'), 2);
  for (const g of tags(xml, 'Ground_Delay')) add(tag(g, 'ARPT'), `Arrivals delayed ${tag(g, 'Avg')} on average`, tag(g, 'Reason'), 1);
  for (const d of tags(xml, 'Delay')) add(tag(d, 'ARPT'), `Delays of ${tag(d, 'Min')} to ${tag(d, 'Max')}`, tag(d, 'Reason'), 1);
  for (const a of tags(xml, 'Airport')) {
    const why = tag(a, 'Reason') ?? '';
    if (/CLSD TO|\bGA\b|PPR|VTOL|TRANSIENT/i.test(why)) { ignored++; continue; }
    add(tag(a, 'ARPT'), `Closed, expected to reopen ${tag(a, 'Reopen') ?? 'at an unknown time'}`, '', 2);
  }
  return { items, ignored };
}

// European weather warnings, grouped by country, colour and hazard. Yellow is left out: it is routine.
export function weather(feeds, now) {
  const by = new Map();
  for (const { slug, xml } of feeds) for (const e of tags(xml, 'entry')) {
    const m = plain(tag(e, 'title')).match(/^(Orange|Red) (.+?) Warning issued for (.+?) - (.+)$/i);
    const from = Date.parse(tag(e, 'cap:onset') ?? tag(e, 'cap:effective')), to = Date.parse(tag(e, 'cap:expires'));
    if (!m || tag(e, 'cap:status') !== 'Actual' || /cancel/i.test(tag(e, 'cap:message_type')) || !(to > now) || from > now + DAY) continue;
    const k = `${slug}|${m[1]}|${m[2]}`, g = by.get(k) ?? { slug, colour: m[1], type: m[2], country: m[3], areas: new Set(), from, to };
    g.areas.add(m[4]); g.from = Math.min(g.from, from); g.to = Math.max(g.to, to); by.set(k, g);
  }
  return [...by.values()].map((g) => ({
    id: `wx-${g.slug}-${g.colour}-${g.type}`.replace(/\W+/g, '-').toLowerCase(), topic: 'weather', cc: [codeOf(g.country)].filter(Boolean), title: `${g.country}: ${g.type.toLowerCase().replace('coastalevent', 'coastal hazard')}`, detail: `${g.colour} warning for ${g.areas.size === 1 ? [...g.areas][0] : `${g.areas.size} areas`}`,
    time: g.from, timeLabel: g.from > now ? 'Starts' : 'Began', level: /red/i.test(g.colour) ? 3 : 2, status: 'single',
    claims: [{ source: 'MeteoAlarm', origin: `${g.country}'s weather service`, says: `${g.colour} ${g.type.toLowerCase()} warning`, url: 'https://meteoalarm.org/' }], note: g.areas.size > 1 ? `Areas: ${[...g.areas].slice(0, 12).join(', ')}${g.areas.size > 12 ? ` and ${g.areas.size - 12} more` : ''}.` : undefined,
  }));
}
