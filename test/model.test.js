import test from 'node:test';
import assert from 'node:assert/strict';
import { smooth, busyPeriods, forecast, publicHoliday, marketsOff, parseEvents, toCsv, extremeWeek, levelOf, daysOfYear } from '../model.js';

// Made-up numbers, for testing only.
const destination = {
  season: [10, 10, 20, 30, 50, 80, 100, 90, 60, 30, 15, 12],
  markets: [{ code: 'AA', name: 'Aland', share: 0.6 }, { code: 'BB', name: 'Bland', share: 0.4 }],
};
const holidays = {
  AA: { public: { '2027-05-17': 'Whit Monday' }, school: [{ start: '2027-02-08', end: '2027-02-12', name: 'Winter', share: 0.5 }] },
  BB: { public: {} },
};
const run = (extra = {}) => forecast({ year: 2027, destination, holidays, ...extra });
const on = (days, d) => days.find((x) => x.date === d);

test('each month still averages to the official figure', () => {
  const days = run();
  destination.season.forEach((v, m) => {
    const month = days.filter((d) => d.month === m);
    assert.ok(Math.abs(month.reduce((s, d) => s + d.nights, 0) / month.length - v) < 1e-9);
  });
});

test('a holiday Monday extends to the weekend before it', () => {
  const h = holidays.AA.public;
  assert.equal(publicHoliday('2027-05-17', h), 'Whit Monday');
  assert.equal(publicHoliday('2027-05-15', h), 'Whit Monday weekend');
  assert.equal(publicHoliday('2027-05-22', h), null);
  assert.equal(publicHoliday('2027-05-14', h), null);
});

test('a holiday on an ordinary weekend adds no time off', () => {
  assert.equal(publicHoliday('2027-05-01', { '2027-05-01': 'Labour Day' }), null);
  assert.equal(publicHoliday('2027-03-28', { '2027-03-28': 'Easter Sunday', '2027-03-29': 'Easter Monday' }), 'Easter Sunday');
});

test('regional school holidays count in proportion', () => {
  assert.ok(Math.abs(marketsOff('2027-02-10', destination.markets, holidays).share - 0.3) < 1e-9);
});

test('holidays raise a day against its neighbours', () => {
  const days = run();
  assert.ok(on(days, '2027-05-17').index > on(days, '2027-05-18').index);
});

test('events add people on their own days only', () => {
  const events = [{ start: '2027-01-12', end: '2027-01-13', name: 'Fair', type: 'Event', people: 50 }];
  const a = run(), b = run({ events });
  assert.ok(Math.abs(on(b, '2027-01-12').index - on(a, '2027-01-12').index - 50) < 1e-9);
  assert.equal(on(b, '2027-01-14').index, on(a, '2027-01-14').index);
});

test('the parts of a score add up to it', () => {
  const events = [{ start: '2027-05-15', end: '2027-05-16', name: 'Fair', type: 'Event', people: 30 }];
  for (const d of run({ events })) {
    const sum = Object.values(d.parts).reduce((a, b) => a + b, 0);
    assert.ok(Math.abs(sum - d.index) < 1e-9);
  }
  const d = on(run({ events }), '2027-05-15');
  assert.ok(d.parts.holiday > 0 && d.parts.weekend > 0 && d.parts.events === 30);
});

test('busy periods cover every very busy day once', () => {
  const days = run();
  const periods = busyPeriods(days);
  const listed = periods.flatMap((p) => p.days.map((d) => d.date));
  assert.equal(new Set(listed).size, listed.length);
  assert.equal(listed.length, days.filter((d) => d.level.id === 4).length);
  assert.ok(periods.every((p, i) => !i || periods[i - 1].avg >= p.avg));
  assert.equal(smooth(days).length, days.length);
});

test('busiest and quietest weeks', () => {
  const days = run();
  assert.equal(extremeWeek(days, 1).start.slice(5, 7), '07');
  assert.ok(['01', '02'].includes(extremeWeek(days, -1).start.slice(5, 7)));
});

test('levels and leap years', () => {
  assert.equal(levelOf(49.9).name, 'Quiet');
  assert.equal(levelOf(100).name, 'Very busy');
  assert.equal(daysOfYear(2028).length, 366);
});

test('CSV survives a round trip and reports bad rows', () => {
  const events = [{ start: '2027-06-01', end: '2027-06-02', name: 'Jazz, "live"', type: 'Event', people: 3000 }];
  assert.deepEqual(parseEvents(toCsv(events)), { events, errors: [] });
  const bad = parseEvents('start,name,people\n2027-02-30,X,5\n2027-03-01,Y,0\n2027-03-02,Z,9');
  assert.equal(bad.events.length, 1);
  assert.equal(bad.errors.length, 2);
  assert.match(parseEvents('a,b\n1,2').errors[0], /Missing column/);
});
