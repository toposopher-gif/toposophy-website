// What matters to one city or country, picked out of the monitor data. Pure functions, shared with the tests.
const RAD = Math.PI / 180;
export const km = (a, b) => 6371 * Math.acos(Math.min(1, Math.sin(a.lat * RAD) * Math.sin(b.lat * RAD) + Math.cos(a.lat * RAD) * Math.cos(b.lat * RAD) * Math.cos((a.lon - b.lon) * RAD)));

// Alerts tagged with the country, plus quakes, storms and fires within 300 km of the place, even across a border.
// Software flaws and cloud services have no country, so they are never local.
export function alertsFor(items, code, centre) {
  const near = (i) => centre && Number.isFinite(i.lat) && km(i, centre) <= 300;
  return items.filter((i) => !i.ended && (i.cc?.includes(code) || near(i)))
    .map((i) => (near(i) ? { ...i, away: Math.round(km(i, centre)) } : i))
    .sort((a, b) => b.level - a.level || b.time - a.time);
}
export const serious = (list) => list.filter((i) => i.level > 1);

// The visitor markets with a serious alert at home, biggest market first.
export function marketAlerts(items, markets, own) {
  return markets.filter((m) => m.code !== own).map((m) => ({ ...m, alerts: serious(alertsFor(items, m.code)) }))
    .filter((m) => m.alerts.length).sort((a, b) => b.share - a.share);
}

// The part of the forecast that is still to come: n days from today, or from the start of the forecast year.
export function ahead(days, today, n = 56) {
  const i = days.findIndex((d) => d.date >= today);
  return i < 0 ? [] : days.slice(i, i + n);
}

// School holidays in the visitor markets that touch the window, biggest market first.
export function holidaysAhead(markets, holidays, from, to) {
  return markets.map((m) => {
    const list = (holidays[m.code]?.school ?? []).filter((s) => s.start <= to && s.end >= from).sort((a, b) => b.share - a.share);
    return list.length && { ...m, name: m.name, holiday: list[0], weight: m.share * list[0].share };
  }).filter(Boolean).sort((a, b) => b.weight - a.weight);
}
