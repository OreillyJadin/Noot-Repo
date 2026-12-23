import assert from 'node:assert/strict';
import test from 'node:test';
import {
  MIN_BOOKING_LEAD_HOURS,
  acceptDeadline,
} from '../functions/_shared/acceptance.ts';

const minute = 60 * 1000;
const hour = 60 * minute;

test('booking minimum lead time is removed (0 hours)', () => {
  assert.equal(MIN_BOOKING_LEAD_HOURS, 0);
});

test('a booking three days out gives the tutor until the session starts', () => {
  const now = Date.UTC(2026, 0, 1);
  const scheduledAt = now + 3 * 24 * hour;
  assert.equal(
    acceptDeadline(scheduledAt).getTime(),
    scheduledAt,
  );
});

test('a booking ten hours out gives the tutor until the session starts', () => {
  const now = Date.UTC(2026, 0, 1);
  const scheduledAt = now + 10 * hour;
  assert.equal(
    acceptDeadline(scheduledAt).getTime(),
    scheduledAt,
  );
});

test('a booking one hour out gives the tutor until the session starts', () => {
  const now = Date.UTC(2026, 0, 1);
  const scheduledAt = now + hour;
  assert.equal(
    acceptDeadline(scheduledAt).getTime(),
    scheduledAt,
  );
});

test('a booking right before the session gives the tutor until the session starts', () => {
  const now = Date.UTC(2026, 0, 1);
  for (const leadMinutes of [59, 45, 30, 15, 5]) {
    const scheduledAt = now + leadMinutes * minute;
    assert.equal(
      acceptDeadline(scheduledAt).getTime(),
      scheduledAt,
      `lead=${leadMinutes}m`,
    );
  }
});

test('every future booking deadline is exactly the session start', () => {
  const now = Date.UTC(2026, 0, 1);
  const furthestStart = 14 * 24 * hour;
  const step = 5 * minute;
  for (let offset = step; offset <= furthestStart; offset += step) {
    const scheduledAt = now + offset;
    assert.equal(acceptDeadline(scheduledAt).getTime(), scheduledAt, `start-time deadline at ${offset}ms`);
  }
});
