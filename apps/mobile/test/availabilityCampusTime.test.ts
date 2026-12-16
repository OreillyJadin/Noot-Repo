import { test } from 'node:test';
import assert from 'node:assert/strict';
import { campusInstant, campusParts, campusSlotISO } from '../../../packages/core/src/campusTime.ts';
import { slotsFromWindows, bookedSlots, bookingBusyRange, nextFromWindows } from '../lib/availability.ts';
import { DAYS, MONTHS, buildBookableDays } from '../lib/data.ts';

test('booking lead time uses campus clock and empty availability stays empty', () => {
  const now = new Date('2026-07-02T19:00:00Z');
  const slots = slotsFromWindows([{ dayOfWeek: 4, startTime: '14:00', endTime: '18:00' }], 60, now, 120);
  assert.deepEqual(slots[0]?.map((s) => s.replace(/ CT$/, '')), ['4:30 PM', '5:00 PM']);
  assert.deepEqual(slotsFromWindows([], 60, now), {});
});

test('slots inside the two-hour lead time are omitted even just after midnight', () => {
  const now = new Date('2026-07-02T03:30:00Z');
  const slots = slotsFromWindows([{ dayOfWeek: 4, startTime: '00:00', endTime: '03:00' }], 60, now, 120);
  assert.deepEqual(slots[1]?.map((s) => s.replace(/ CT$/, '')), ['1:00 AM', '1:30 AM', '2:00 AM']);
});

test('spring-forward gap is omitted and every slot ends inside its campus window', () => {
  const now = new Date('2026-03-08T05:00:00Z');
  const slots = slotsFromWindows([{ dayOfWeek: 0, startTime: '01:00', endTime: '04:00' }], 60, now, 120);
  assert.deepEqual(slots[1]?.map((s) => s.replace(/ CT$/, '')), ['1:30 AM', '3:00 AM']);
  for (const slot of slots[1]!) {
    const at = Date.parse(campusSlotISO({ year: 2026, month: 3, day: 8 }, slot));
    assert.ok(campusParts(at + 3600000).minutes <= 240);
  }
});

test('zero lead time keeps a slot 30 minutes from now', () => {
  const now = new Date('2026-07-02T19:00:00Z');
  const slots = slotsFromWindows([{ dayOfWeek: 4, startTime: '14:30', endTime: '15:00' }], 30, now, 0);
  assert.deepEqual(slots[0]?.map((s) => s.replace(/ CT$/, '')), ['2:30 PM']);
});

test('next available includes a tutor with only a half-hour opening', () => {
  const now = new Date('2026-07-02T16:00:00Z');
  const next = nextFromWindows([{ dayOfWeek: 4, startTime: '14:30', endTime: '15:00' }], now);
  assert.equal(next.dayIndex, 0);
  assert.equal(next.label.replace(/ CT$/, ''), 'Today 2:30 PM');
});

test('busy ranges block the campus slot, not the device-local slot', () => {
  const d = DAYS[1]!;
  const at = campusInstant({ year: d.year, month: MONTHS.indexOf(d.month) + 1, day: d.dom }, 900);
  assert.deepEqual([...bookedSlots({ 1: ['3:00 PM', '4:00 PM', 'bad'] }, [
    { startsAt: at.toISOString(), endsAt: new Date(at.getTime() + 3600000).toISOString() },
  ], DAYS)[1]!], ['3:00 PM']);
  assert.deepEqual(bookedSlots({ 1: ['3:00 PM'] }, [], DAYS), {});
});

test('rolling past campus midnight keeps the date, slots, and busy range aligned', () => {
  const before = new Date('2026-08-01T04:59:00Z');
  const after = new Date('2026-08-01T05:01:00Z');
  const windows = [{ dayOfWeek: 6, startTime: '02:30', endTime: '04:00' }];
  const busy = [{ startsAt: '2026-08-01T07:30:00.000Z', endsAt: '2026-08-01T08:00:00.000Z' }];
  const beforeDays = buildBookableDays(before);
  const afterDays = buildBookableDays(after);
  assert.equal(beforeDays[0]!.key, '2026-07-31');
  assert.equal(beforeDays[1]!.label, 'Tomorrow');
  assert.equal(afterDays[0]!.label, 'Today');
  assert.equal(beforeDays[1]!.key, afterDays[0]!.key);
  assert.equal(afterDays[0]!.key, '2026-08-01');

  for (const [now, days, index] of [[before, beforeDays, 1], [after, afterDays, 0]] as const) {
    const slots = slotsFromWindows(windows, 60, now, 120, days);
    const booked = bookedSlots(slots, busy, days);
    const firstSlot = slots[index]![0]!;
    assert.deepEqual(slots[index]!.map((s) => s.replace(/ CT$/, '')), ['2:30 AM', '3:00 AM']);
    assert.deepEqual([...booked[index]!], [firstSlot]);
    assert.equal(campusSlotISO(days[index]!.date, firstSlot), busy[0]!.startsAt);
  }
  assert.equal(bookingBusyRange(beforeDays).from.toISOString(), '2026-07-31T05:00:00.000Z');
  assert.equal(bookingBusyRange(afterDays).from.toISOString(), '2026-08-01T05:00:00.000Z');
  assert.equal(bookingBusyRange(afterDays).to.toISOString(), '2026-08-15T05:00:00.000Z');
});
