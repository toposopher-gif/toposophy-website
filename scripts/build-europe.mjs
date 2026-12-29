// Draws the clickable map of Europe on the first screen. Run once, with world-atlas and topojson-client installed:
// node scripts/build-europe.mjs <folder with node_modules>
import { readFile, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { join } from 'node:path';

const need = createRequire(join(process.argv[2] ?? process.cwd(), 'x.js'));
const { feature } = need('topojson-client');
const atlas = JSON.parse(await readFile(need.resolve('world-atlas/countries-50m.json')));
const ISO = { '008': 'AL', '020': 'AD', '040': 'AT', '112': 'BY', '056': 'BE', '070': 'BA', '100': 'BG', '191': 'HR', '196': 'CY', '203': 'CZ', '208': 'DK', '233': 'EE', '246': 'FI', '250': 'FR', '276': 'DE', '300': 'GR', '348': 'HU', '372': 'IE', '380': 'IT', '428': 'LV', '440': 'LT', '442': 'LU', '470': 'MT', '498': 'MD', '499': 'ME', '528': 'NL', '807': 'MK', '578': 'NO', '616': 'PL', '620': 'PT', '642': 'RO', '643': 'RU', '688': 'RS', '703': 'SK', '705': 'SI', '724': 'ES', '752': 'SE', '756': 'CH', '792': 'TR', '804': 'UA', '826': 'GB', '504': 'MA', '012': 'DZ', '788': 'TN' };
export const VIEW = { west: -12, east: 31, south: 34, north: 59.5, w: 700 };
const rad = Math.PI / 180, merc = (lat) => Math.log(Math.tan(Math.PI / 4 + lat * rad / 2)) / rad, k = VIEW.w / (VIEW.east - VIEW.west), top = merc(VIEW.north);
const h = Math.round((top - merc(VIEW.south)) * k);
const px = ([lon, lat]) => [(lon - VIEW.west) * k, (top - merc(Math.max(-80, Math.min(84, lat)))) * k];

const countries = [];
for (const f of feature(atlas, atlas.objects.countries).features) {
  const polys = f.geometry.type === 'Polygon' ? [f.geometry.coordinates] : f.geometry.coordinates;
  let d = '';
  for (const ring of polys.flat()) {
    const pts = ring.map(px);
    if (!pts.some(([x, y]) => x > -20 && x < VIEW.w + 20 && y > -20 && y < h + 20)) continue;
    const near = pts.map(([x, y]) => [Math.max(-60, Math.min(VIEW.w + 60, x)), Math.max(-60, Math.min(h + 60, y))].map((v) => v.toFixed(1)).join(' '));
    const line = near.filter((p, i) => p !== near[i - 1]);
    if (line.length > 3) d += `M${line.join('L')}Z`;
  }
  if (d) countries.push({ code: ISO[f.id] ?? null, d });
}
await writeFile(new URL('../data/europe.json', import.meta.url), JSON.stringify({ note: 'Natural Earth 1:50m, via world-atlas', ...VIEW, h, countries }));
console.log(countries.length, 'countries,', countries.filter((c) => !c.code).length, 'without a code, height', h);
