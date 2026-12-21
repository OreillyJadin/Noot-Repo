import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { Booking } from '@noot/core';
import { blankSessionFields, draftFromBooking, tutorBookingCourse } from '../lib/bookingDraft.ts';

test('profile booking prefers the selected course, then defaults to the tutor’s first course', () => {
  const courses: Parameters<typeof tutorBookingCourse>[1] = [['MATH 125', 'A', 40, 0, false]];
  assert.equal(tutorBookingCourse('CH 101', courses), 'CH 101');
  assert.equal(tutorBookingCourse('', courses), 'MATH 125');
  assert.equal(tutorBookingCourse(undefined, courses), 'MATH 125');
  assert.equal(tutorBookingCourse('', []), '');
});

const fixture: Booking = {
  id: 'booking-1',
  studentId: 'student-1',
  tutorId: 'tutor-1',
  subject: 'MATH 125',
  scheduledAt: '2026-10-16T13:00:00.000Z',
  rescheduleProposedAt: null,
  rescheduleProposedBy: null,
  lockedRefundPercent: null,
  rescheduleWaiveLateFee: false,
  durationMinutes: 60,
  price: 40,
  creditApplied: 0,
  platformFee: 7,
  tutorPayoutAmount: 33,
  sessionType: 'video',
  meetingLink: null,
  location: null,
  status: 'confirmed',
  acceptBy: null,
  acceptedAt: null,
  cancelReason: null,
  declineNote: null,
  requestNote: 'Need help with chain rule',
  cancellationDeadline: '2026-10-16T12:00:00.000Z',
  cancelledAt: null,
  refundStatus: 'not_applicable',
  stripePaymentIntentId: null,
  createdAt: '2026-10-15T12:00:00.000Z',
  updatedAt: '2026-10-15T12:00:00.000Z',
};

test('draftFromBooking carries the student request note', () => {
  assert.equal(draftFromBooking(fixture).requestNote, 'Need help with chain rule');
});

test('draftFromBooking preserves a null request note', () => {
  assert.equal(draftFromBooking({ ...fixture, requestNote: null }).requestNote, null);
});

test('draft carries reschedule fee hints and blank fields clear them', () => {
  const draft = draftFromBooking({ ...fixture, lockedRefundPercent: 50, rescheduleWaiveLateFee: true });
  assert.equal(draft.lockedRefundPercent, 50);
  assert.equal(draft.rescheduleWaiveLateFee, true);
  assert.equal(blankSessionFields().lockedRefundPercent, undefined);
  assert.equal(blankSessionFields().rescheduleWaiveLateFee, undefined);
});

test('draftFromBooking does not set draft-only student fields', () => {
  const draft = draftFromBooking(fixture);
  assert.equal(draft.slot, undefined);
  assert.equal(draft.dayIndex, undefined);
  assert.equal(draft.message, undefined);
  assert.equal(draft.tag, undefined);
});

test('draft distinguishes a saved card without a hold from a held or free booking', () => {
  const saved = { ...fixture, stripeSetupIntentId: 'seti_test' };
  assert.equal(draftFromBooking(saved).awaitingCardHold, true);
  assert.equal(draftFromBooking({ ...saved, stripePaymentIntentId: 'pi_test' }).awaitingCardHold, false);
  assert.equal(draftFromBooking(fixture).awaitingCardHold, false);
  assert.equal(blankSessionFields().awaitingCardHold, undefined);
});

test('draftFromBooking and blankSessionFields have the same keys', () => {
  assert.deepEqual(
    Object.keys(draftFromBooking(fixture)).sort(),
    Object.keys(blankSessionFields()).sort(),
  );
});
