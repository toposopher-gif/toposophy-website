// Decides whether freshly collected data is fit to show. Run after collect.mjs: npm run monitor:check
import { readFile } from 'node:fs/promises';
const { built, items, sources } = JSON.parse(await readFile(new URL('data/monitor.json', import.meta.url)));
const age = (Date.now() - built) / 6e4;
const failed = sources.filter((s) => s.health === 'failed').map((s) => s.name);
const problems = [age > 20 && `data is ${Math.round(age)} minutes old`, !items.length && 'no entries', failed.length > sources.length / 2 && 'more than half the sources failed'].filter(Boolean);
console.log(`${items.length} entries, ${sources.length - failed.length} of ${sources.length} sources read${failed.length ? `, failed: ${failed.join(', ')}` : ''}`);
console.log(problems.length ? `DO NOT PUBLISH: ${problems.join('; ')}` : 'OK TO PUBLISH');
process.exitCode = problems.length ? 1 : 0;
