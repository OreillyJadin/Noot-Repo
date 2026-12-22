import assert from 'node:assert/strict';
import test from 'node:test';
import {
  ACCEPT_CUTOFF_MINUTES,
  ACCEPT_WINDOW_HOURS,
  MIN_BOOKING_LEAD_HOURS,
  SHORT_NOTICE_MINUTES,
  acceptDeadline,
} from '../functions/_shared/acceptance.ts';

const minute = 60 * 1000;
const hour = 60 * minute;

test('booking minimum lead time is removed (0 hours)', () => {
  assert.equal(MIN_BOOKING_LEAD_HOURS, 0);
});

test('a booking three days out gives the tutor twelve hours', () => {
  const now = Date.UTC(2026, 0, 1);
  assert.equal(
    acceptDeadline(now, now + 3 * 24 * hour).getTime(),
    now + ACCEPT_WINDOW_HOURS * hour,
  );
});

test('a booking ten hours out gives the tutor until 30 minutes before the session', () => {
  const now = Date.UTC(2026, 0, 1);
  const scheduledAt = now + 10 * hour;
  assert.equal(
    acceptDeadline(now, scheduledAt).getTime(),
    scheduledAt - ACCEPT_CUTOFF_MINUTES * minute,
  );
});

test('a booking one hour out gives the tutor until 30 minutes before the session', () => {
  const now = Date.UTC(2026, 0, 1);
  const scheduledAt = now + SHORT_NOTICE_MINUTES * minute;
  assert.equal(
    acceptDeadline(now, scheduledAt).getTime(),
    scheduledAt - ACCEPT_CUTOFF_MINUTES * minute,
  );
});

test('a booking right before the session gives the tutor until the session starts', () => {
  const now = Date.UTC(2026, 0, 1);
  for (const leadMinutes of [59, 45, 30, 15, 5]) {
    const scheduledAt = now + leadMinutes * minute;
    assert.equal(
      acceptDeadline(now, scheduledAt).getTime(),
      scheduledAt,
      `lead=${leadMinutes}m`,
    );
  }
});

test('every future booking deadline is strictly after now and no later than the session start', () => {
  const now = Date.UTC(2026, 0, 1);
  const furthestStart = 14 * 24 * hour;
  const step = 5 * minute;
  for (let offset = step; offset <= furthestStart; offset += step) {
    const scheduledAt = now + offset;
    const deadline = acceptDeadline(now, scheduledAt).getTime();
    assert.ok(deadline > now, `deadline > now at ${offset}ms`);
    assert.ok(deadline <= scheduledAt, `deadline <= scheduledAt at ${offset}ms`);
    if (offset >= SHORT_NOTICE_MINUTES * minute) {
      assert.ok(scheduledAt - deadline >= ACCEPT_CUTOFF_MINUTES * minute, `30m cutoff at ${offset}ms`);
    } else {
      assert.equal(deadline, scheduledAt, `start-time deadline at ${offset}ms`);
    }
  }
});
