import assert from 'node:assert/strict';
import { test } from 'node:test';
import { calendarTimes, coveredRows, rowFor } from '../lib/calendarRows.ts';

test('the calendar runs 8:00 AM to 11:00 PM in half-hour rows', () => {
  const times = calendarTimes();
  assert.equal(times.length, 30);
  assert.equal(times[0], 8 * 60);
  assert.equal(times[1], 8 * 60 + 30);
  assert.equal(times.at(-1), 22 * 60 + 30);
});

test('a time sits on the row it falls in, and nowhere outside the calendar hours', () => {
  assert.equal(rowFor(9 * 60), 9 * 60);
  assert.equal(rowFor(9 * 60 + 15), 9 * 60);
  assert.equal(rowFor(9 * 60 + 45), 9 * 60 + 30);
  assert.equal(rowFor(7 * 60 + 59), null);
  assert.equal(rowFor(23 * 60), null);
});

test('a session covers the rows after its first for its whole length', () => {
  assert.deepEqual(coveredRows(30), []);
  assert.deepEqual(coveredRows(60), [1]);
  assert.deepEqual(coveredRows(90), [1, 2]);
  assert.deepEqual(coveredRows(45), [1]);
});
