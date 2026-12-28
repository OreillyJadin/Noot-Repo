import assert from 'node:assert/strict';
import test from 'node:test';
import { bookingConfirmationBody } from '../functions/_shared/bookingNotificationCopy.ts';

test('booking confirmation includes the Central date and time, even when the UTC date has rolled over', () => {
  assert.equal(
    bookingConfirmationBody('Tony', 'MATH 100', '2026-07-04T00:15:00Z'),
    'Tony accepted your MATH 100 session for Friday, July 3 at 7:15 PM CT.',
  );
});

test('booking confirmation gracefully omits a blank course and falls back for a missing name', () => {
  assert.equal(
    bookingConfirmationBody(undefined, ' ', '2026-12-28T18:00:00Z'),
    'Your tutor accepted your session for Monday, December 28 at 12:00 PM CT.',
  );
});

test('booking confirmation can still be sent when the scheduled timestamp is invalid', () => {
  assert.equal(bookingConfirmationBody('Tony', 'MATH 100', ''), 'Tony accepted your MATH 100 session.');
});
