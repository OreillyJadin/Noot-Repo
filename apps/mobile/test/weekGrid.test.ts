// Run: pnpm test
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { emptyGrid, totalHours, windowsFromGrid, gridFromWindows, availabilityHourLabel, HOURS, HOUR_STEP, type Day } from '../lib/weekGrid.ts';

test('Evening preset covers every hour from 5 PM through 11 PM', () => {
  const editor = readFileSync(new URL('../lib/AvailabilityEditor.tsx', import.meta.url), 'utf8');
  const match = editor.match(/label: 'Evening', hours: \[([\d., ]+)\]/);
  assert.ok(match);
  const hours = match[1].split(',').map(Number);
  assert.deepEqual(hours, [17, 17.5, 18, 18.5, 19, 19.5, 20, 20.5, 21, 21.5, 22, 22.5]);
  assert.ok(hours.every((hour) => HOURS.includes(hour)));
  assert.equal(`${availabilityHourLabel(hours[0])}–${availabilityHourLabel(hours.at(-1)! + HOUR_STEP)}`, '5 PM–11 PM');
  const grid = emptyGrid();
  grid.Mon = new Set(hours);
  assert.deepEqual(windowsFromGrid(grid), [{ dayOfWeek: 1, startTime: '17:00', endTime: '23:00' }]);
});

test('availability labels distinguish start hours from the end of evening and late slots', () => {
  assert.equal(availabilityHourLabel(17), '5 PM');
  assert.equal(availabilityHourLabel(21), '9 PM');
  assert.equal(availabilityHourLabel(22), '10 PM');
  assert.equal(availabilityHourLabel(23), '11 PM');
  assert.equal(availabilityHourLabel(12), '12 PM');
  assert.equal(availabilityHourLabel(24), '12 AM');
  assert.equal(availabilityHourLabel(14.5), '2:30 PM');
});

const paint = (cells: [day: Day, hour: number][]) => {
  const g = emptyGrid();
  for (const [d, h] of cells) g[d].add(h);
  return g;
};

test('a single half-hour block is its own window', () => {
  assert.deepEqual(windowsFromGrid(paint([['Mon', 15.5]])), [{ dayOfWeek: 1, startTime: '15:30', endTime: '16:00' }]);
});

test('consecutive blocks on one day merge into one window', () => {
  assert.deepEqual(windowsFromGrid(paint([['Mon', 9], ['Mon', 10], ['Mon', 9.5]])), [
    { dayOfWeek: 1, startTime: '09:00', endTime: '10:30' },
  ]);
});

test('a gap splits the day into two windows', () => {
  assert.deepEqual(windowsFromGrid(paint([['Tue', 8], ['Tue', 8.5], ['Tue', 9.5]])), [
    { dayOfWeek: 2, startTime: '08:00', endTime: '09:00' },
    { dayOfWeek: 2, startTime: '09:30', endTime: '10:00' },
  ]);
});

test('Sunday is day_of_week 0 and the last block ends at 11pm', () => {
  assert.deepEqual(windowsFromGrid(paint([['Sun', 22.5]])), [{ dayOfWeek: 0, startTime: '22:30', endTime: '23:00' }]);
});

test('the old step-5 evening block (8–11pm) survives a re-save whole', () => {
  const saved = [{ dayOfWeek: 1, startTime: '20:00:00', endTime: '23:00:00' }];
  assert.deepEqual(windowsFromGrid(gridFromWindows(saved)), [{ dayOfWeek: 1, startTime: '20:00', endTime: '23:00' }]);
});

test('what is saved reads back as the same grid', () => {
  const g = paint([['Mon', 8], ['Mon', 8.5], ['Wed', 17], ['Sun', 22.5], ['Fri', 14.5]]);
  assert.deepEqual(gridFromWindows(windowsFromGrid(g)), g);
});

test('an old 3-hour block reads back as six half-hour blocks', () => {
  const g = gridFromWindows([{ dayOfWeek: 1, startTime: '11:00:00', endTime: '14:00:00' }]);
  assert.deepEqual(g, paint([['Mon', 11], ['Mon', 11.5], ['Mon', 12], ['Mon', 12.5], ['Mon', 13], ['Mon', 13.5]]));
});

test('a window that only partly covers a half-hour does not light it', () => {
  const g = gridFromWindows([{ dayOfWeek: 1, startTime: '09:15', endTime: '10:15' }]);
  assert.deepEqual(g, paint([['Mon', 9.5]]));
});

test('totalHours counts every open hour in the week', () => {
  assert.equal(totalHours(emptyGrid()), 0);
  assert.equal(totalHours(paint([['Mon', 8], ['Mon', 9], ['Sat', 20]])), 1.5);
});

test('empty in, empty out', () => {
  assert.deepEqual(windowsFromGrid(emptyGrid()), []);
  assert.deepEqual(gridFromWindows([]), emptyGrid());
});
