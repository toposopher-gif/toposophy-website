const $ = (id) => document.getElementById(id);
const el = (tag, props = {}, ...kids) => { const n = Object.assign(document.createElement(tag), props); n.append(...kids.filter((k) => k != null)); return n; };
const link = (text, href) => (/^https:\/\//.test(href ?? '') ? el('a', { href, textContent: text, target: '_blank', rel: 'noopener' }) : text);
const TOPICS = { travel: 'Travel advice', health: 'Disease outbreaks', weather: 'Weather in Europe', air: 'US airports', quake: 'Earthquakes', hazard: 'Storms, fires and floods', cyber: 'Software flaws', net: 'Internet outages', cloud: 'Cloud services' };
const LEVELS = { 3: 'Severe', 2: 'Serious', 1: 'Minor' };
const STATUS = { confirmed: ['✓ Confirmed', 'Independent sources agree'], single: ['○ Single source', 'Not independently confirmed'], differ: ['≠ Sources differ', 'Magnitudes don’t match'] };
const time = (ms, dateOnly) => new Intl.DateTimeFormat('en-GB', { timeZone: 'UTC', day: 'numeric', month: 'short', ...(dateOnly ? {} : { hour: '2-digit', minute: '2-digit' }) }).format(ms) + (dateOnly ? '' : ' UTC');
const plural = (n, a, b = `${a}s`) => `${n} ${n === 1 ? a : b}`;

let data, topic = '', shown = 40, open = '';

function matches(i) {
  const q = $('search').value.trim().toLowerCase();
  return (!topic || i.topic === topic) && (!$('status').value || i.status === $('status').value)
    && (!q || `${i.title} ${i.detail} ${i.note ?? ''}`.toLowerCase().includes(q));
}

function row(i) {
  const label = i.topic === 'cyber' ? 'Added to the attack list' : i.topic === 'cloud' || i.topic === 'net' ? 'Began' : i.timeLabel ?? '';
  const more = el('details', { open: i.id === open }, el('summary', { textContent: 'See what each source says' }),
    el('ul', {}, ...claims(i).map((c) => el('li', {}, link(c.source, c.url), `: ${c.says} `, c.origin === c.source ? null : el('span', { textContent: `(${c.origin})` })))),
    i.note ? el('p', { className: 'sub', textContent: i.note }) : null);
  const n = el('li', { id: `i-${i.id}`, className: i.id === open ? 'here' : '' },
    el('div', { className: `lv lv${i.level}`, textContent: LEVELS[i.level] }),
    el('div', { className: 'body' }, el('h3', { textContent: i.title }),
      el('p', { className: 'sub', textContent: [i.detail, `${label} ${time(i.time, i.dateOnly)}`.trim(), i.ended && `ended ${time(i.ended)}`].filter(Boolean).join(' · ') }), more),
    el('div', { className: 'st' }, STATUS[i.status][0], el('small', { textContent: STATUS[i.status][1] })));
  return n;
}
const claims = (i) => i.claims.map((c) => ({ ...c, origin: c.source === c.origin || c.origin.startsWith(`${c.source},`) ? c.source : /score|prediction/.test(c.origin) ? c.origin.toLowerCase().replace('epss', 'EPSS') : `original report: ${c.origin}` }));

function render() {
  // Levels don't compare across topics, so serious entries are ordered by topic, with the long flaw list last.
  const order = ['quake', 'hazard', 'health', 'weather', 'air', 'net', 'cloud', 'travel', 'cyber'];
  const all = data.items.filter(matches).sort((a, b) => (b.level > 1) - (a.level > 1) || order.indexOf(a.topic) - order.indexOf(b.topic) || b.level - a.level || b.time - a.time);
  const list = all.filter((i) => $('minor').checked || i.level > 1);
  const hidden = all.length - list.length;
  $('count').textContent = `${plural(list.length, 'entry', 'entries')}${hidden ? `, and ${hidden} minor hidden` : ''}`;
  $('list').replaceChildren(...list.slice(0, shown).map(row));
  if (!list.length) $('list').append(el('li', {}, el('p', { className: 'body', textContent: hidden ? 'Only minor entries match. Turn on “Show minor” to see them.' : 'Nothing matches these filters.' })));
  $('more').hidden = list.length <= shown;
  for (const b of $('topics').children) b.setAttribute('aria-pressed', b.dataset.t === topic);
}

function show(id) {
  const i = data.items.find((x) => x.id === id);
  open = id; topic = i.topic; $('search').value = ''; $('status').value = '';
  if (i.level < 2) $('minor').checked = true;
  shown = Infinity;
  render();
  document.getElementById(`i-${id}`).scrollIntoView({ block: 'center', behavior: matchMedia('(prefers-reduced-motion:reduce)').matches ? 'auto' : 'smooth' });
}

function drawMap(land) {
  const NS = 'http://www.w3.org/2000/svg';
  const mk = (t, a) => { const n = document.createElementNS(NS, t); for (const k in a) n.setAttribute(k, a[k]); return n; };
  const dots = data.items.filter((i) => Number.isFinite(i.lat)).sort((a, b) => a.level - b.level);
  $('map').replaceChildren(mk('path', { d: land.path, class: 'land' }), ...dots.map((i) => {
    const c = mk('circle', { cx: i.lon + 180, cy: 90 - i.lat, r: { 1: 1.3, 2: 2.6, 3: 3.4 }[i.level], class: `m${i.level}` });
    c.append(Object.assign(document.createElementNS(NS, 'title'), { textContent: `${i.title}, ${i.detail || LEVELS[i.level]}` }));
    c.addEventListener('click', () => show(i.id));
    return c;
  }));
  $('mapnote').textContent = `${dots.length} earthquakes, storms, fires, floods and droughts. Grey is minor, orange is serious, red is severe. Select a dot for details. Everything else is only in the list.`;
}

function headline() {
  const n = (t) => data.items.filter((i) => i.topic === t && i.level > 1).length;
  const avoid = data.items.filter((i) => i.topic === 'travel' && i.level === 3).length;
  const alerts = n('quake') + n('hazard'), outages = n('net') + n('cloud');
  $('headline').textContent = [`${plural(avoid, 'country', 'countries')} with severe travel warnings`, n('health') ? plural(n('health'), 'serious outbreak') : '', alerts ? plural(alerts, 'disaster alert') : '', n('weather') ? plural(n('weather'), 'European weather alert') : '', outages ? plural(outages, 'serious outage') : ''].filter(Boolean).join(', ');
  const ok = data.sources.filter((s) => s.health === 'ok').length;
  const hours = Math.floor((Date.now() - data.built) / 36e5);
  $('asof').textContent = `Data collected ${time(data.built)}, ${hours < 1 ? 'less than an hour' : hours < 48 ? plural(hours, 'hour') : plural(Math.floor(hours / 24), 'day')} ago. ${ok} of ${data.sources.length} sources working. ${plural(n('cyber'), 'software flaw')} under attack. Quakes cover 7 days, flaws 14, outbreaks 60.`;
  // Updates are due every 6 hours, so older than 8 means one was missed.
  if (hours >= 8) { $('old').hidden = false; $('old').textContent = `This data is ${hours >= 48 ? `${Math.floor(hours / 24)} days` : `${hours} hours`} old, so an update was missed. Check the sources for the current situation.`; }
}

try {
  const get = async (u) => { const r = await fetch(u); if (!r.ok) throw new Error(r.status); return r.json(); };
  const [d, land] = await Promise.all([get('data/monitor.json'), get('data/land.json')]);
  data = d;
  const count = (t) => data.items.filter((i) => !t || i.topic === t).length;
  $('topics').append(...Object.entries({ '': 'All', ...TOPICS }).map(([t, name]) => {
    const b = el('button', { type: 'button', textContent: `${name} (${count(t)})` });
    b.dataset.t = t; b.onclick = () => { topic = t; shown = 40; open = ''; render(); };
    return b;
  }));
  $('search').oninput = $('status').onchange = $('minor').onchange = () => { shown = 40; open = ''; render(); };
  $('more').onclick = () => { shown += 40; render(); };
  $('health').append(...data.sources.map((s) => el('tr', {}, el('td', {}, link(s.name, s.page)), el('td', { textContent: s.about }),
    el('td', { className: s.health === 'ok' ? '' : 'bad', textContent: { ok: 'Working', stale: 'Out of date', failed: `Failed: ${s.error}` }[s.health] }), el('td', { textContent: s.asOf ? time(s.asOf) : 'No timestamp given' }))));
  $('notes').append(...data.notes.map((t) => el('li', { textContent: t })));
  $('app').hidden = false;
  headline(); drawMap(land); render();
} catch (err) {
  console.error(err);
  $('headline').textContent = "The data couldn't be loaded. Refresh the page to try again.";
}
