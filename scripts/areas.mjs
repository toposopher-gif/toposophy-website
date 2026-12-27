// Pure helpers for build-areas.mjs.
const PLACE = /museum|temple|archaeological site|monument|square|\bpark$|garden|cathedral|church|basilica|chapel|monastery|mosque|synagogue|palace|castle|fortress|tower|bridge|marketplace|market square|market hall|flea market|food market|street market|neighbou?rhood|quarter|hill|opera house|theat(re|er)|gallery|\barch$|fountain|\bzoo|aquarium|beach|harbou?r|promenade|avenue|street|cemetery|landmark|tourist attraction|amphitheat|stoa|agora|city walls|canal|shopping|amusement|cultural center|national library|stadium|residential building|building complex/i;
// Never places to visit today, whatever else they are.
const GONE = /destroyed|demolished|attack|battle|\bevent\b(?! venue)|competition|tournament|olympic sports|season|edition|artefact|airport|station|rapid transit|hospital|embassy|diocese|disaster|treaty|historical (country|period|event)|catalog|football club|defen[cs]e line|defensive line|stock exchange|association|newspaper|ancient city|Roman city/i;
// Areas too large to be one spot, or bodies rather than places. Allowed when it is also a clear sight.
const BODY = /commune of|municipality|administrative(?! quarter)|city district|arrondissement|big city|suburb|town|university|school|academy|organi[sz]ation|company|agency|legislature|parliament|country|empire|sculpture|painting|statue|artwork|prison|publisher|former/i;
const SIGHT = /museum|palace|castle|church|cathedral|basilica|chapel|monastery|temple|fountain|\bzoo|park$|tourist attraction|garden|tower|square|bridge|monument|theat(re|er) building/i;
export const visitable = (types) => types.some((t) => PLACE.test(t)) && !types.some((t) => GONE.test(t))
  && (!types.some((t) => BODY.test(t)) || types.some((t) => SIGHT.test(t) && !BODY.test(t)));

const rad = Math.PI / 180;
export const km = (a, b) => 111.2 * Math.hypot(a.lat - b.lat, (a.lon - b.lon) * Math.cos(a.lat * rad));

// Two best-known sights, or one where the pair would be long or repeat itself.
export function areaName([a, b]) {
  if (!b || b.name.includes(a.name) || a.name.includes(b.name)) return a.name;
  const both = `${a.name} and ${b.name}`;
  return both.length <= 52 ? both : a.name;
}

// Repeatedly takes the spot with the most sights and guest stays within walking distance.
// Each signal counts for half. Shares are percentages of everything found in the destination,
// so they compare areas inside one destination only.
export function findAreas(sights, stays = [], { reach = 0.45, keep = 12 } = {}) {
  const pull = sights.reduce((s, p) => s + p.pull, 0), reviews = stays.reduce((s, x) => s + x.reviews, 0);
  let left = [...sights], homes = [...stays];
  const out = [];
  while (left.length && out.length < keep) {
    let best = null;
    for (const c of left) {
      const a = left.filter((p) => km(c, p) <= reach).reduce((s, p) => s + p.pull, 0) / pull;
      const b = reviews ? homes.reduce((s, x) => s + (km(c, x) <= reach ? x.reviews : 0), 0) / reviews : 0;
      if (!best || a + b > best.score) best = { c, a, b, score: a + b };
    }
    const { c } = best;
    const group = left.filter((p) => km(c, p) <= reach).sort((a, b) => b.pull - a.pull);
    left = left.filter((p) => !group.includes(p)); homes = homes.filter((x) => km(c, x) > reach);
    const pct = (v) => Math.round(v * 1000) / 10;
    out.push({
      name: areaName(group), town: group[0].town,
      lon: +c.lon.toFixed(4), lat: +c.lat.toFixed(4), sights: pct(best.a), stays: reviews ? pct(best.b) : null,
      share: pct(best.score / (reviews ? 2 : 1)),
      places: group.slice(0, 5).map((p) => ({ name: p.name, ...(p.counted ? { visitors: p.counted.visitors, year: +p.counted.when.slice(0, 4) } : {}) })),
    });
  }
  return out.sort((a, b) => b.share - a.share);
}

// Guest stays added up in squares of about 220 m, for the map: [lon, lat, reviews].
export function cells(stays, size = 0.002) {
  const sum = new Map();
  for (const s of stays) {
    const w = size / Math.cos(Math.round(s.lat) * rad);
    const k = `${(Math.floor(s.lon / w) * w + w / 2).toFixed(5)},${(Math.floor(s.lat / size) * size + size / 2).toFixed(5)}`;
    sum.set(k, (sum.get(k) ?? 0) + s.reviews);
  }
  return [...sum].filter(([, v]) => v >= 10).map(([k, v]) => [...k.split(',').map(Number), v]);
}

// Spearman: do two measures put things in the same order? 1 is the same order, 0 is no relation.
export function rankCorrelation(xs, ys) {
  const rank = (v) => v.map((x) => v.filter((y) => y < x).length + (v.filter((y) => y === x).length + 1) / 2);
  const a = rank(xs), b = rank(ys), mean = (v) => v.reduce((s, x) => s + x, 0) / v.length;
  const ma = mean(a), mb = mean(b);
  const cov = a.reduce((s, x, i) => s + (x - ma) * (b[i] - mb), 0);
  return cov / Math.sqrt(a.reduce((s, x) => s + (x - ma) ** 2, 0) * b.reduce((s, x) => s + (x - mb) ** 2, 0));
}
