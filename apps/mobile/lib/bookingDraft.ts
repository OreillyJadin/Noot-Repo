// A real booking → the in-memory booking draft the tutor-side screens read (tb2, chat_tutor).
// The tutor screens used to open those with whatever draft happened to be in the store —
// usually none — so session details and the chat had nothing to show (tracker B2).
import type { Booking } from '@noot/core';
import type { Tutor } from './data';
import type { BookingDraft } from './store';

export function tutorBookingCourse(course: string | undefined, courses: Tutor['courses']): string {
  return (course || courses[0]?.[0]) ?? '';
}

export function awaitingCardHold(b: Pick<Booking, 'stripeSetupIntentId' | 'stripePaymentIntentId'>): boolean {
  return !!b.stripeSetupIntentId && !b.stripePaymentIntentId;
}

export function draftFromBooking(b: Booking): Partial<BookingDraft> {
  return {
    bookingId: b.id,
    seriesId: b.seriesId,
    seriesIndex: b.seriesIndex,
    seriesStatus: b.seriesStatus,
    seriesWeeks: b.seriesWeeks,
    studentId: b.studentId,
    tutorId: b.tutorId,
    course: b.subject,
    scheduledAt: b.scheduledAt,
    requestNote: b.requestNote,
    acceptBy: b.acceptBy,
    acceptedAt: b.acceptedAt,
    status: b.status,
    cancelReason: b.cancelReason,
    declineNote: b.declineNote,
    rescheduleProposedAt: b.rescheduleProposedAt,
    rescheduleProposedBy: b.rescheduleProposedBy,
    lockedRefundPercent: b.lockedRefundPercent,
    rescheduleWaiveLateFee: b.rescheduleWaiveLateFee,
    location: b.location ?? undefined,
    sessionType: b.sessionType === 'video' ? 'video' : 'in_person',
    dailyRoomName: b.dailyRoomName ?? null,
    videoLinkSentAt: b.videoLinkSentAt ?? null,
    dailyRoomDeletedAt: b.dailyRoomDeletedAt ?? null,
    lengthMin: b.durationMinutes,
    price: b.price,
    studentFee: b.studentFee,
    creditApplied: b.creditApplied,
    tutorPayoutAmount: b.tutorPayoutAmount,
    awaitingCardHold: awaitingCardHold(b),
  };
}

/**
 * The same fields draftFromBooking fills, all undefined — spread into a
 * patchBooking() call when opening a thread that has no upcoming booking, so a
 * previously opened session's details can't leak into this conversation.
 * Keep the key set in sync with draftFromBooking above.
 */
export function blankSessionFields(): Partial<BookingDraft> {
  return {
    bookingId: undefined,
    seriesId: undefined,
    seriesIndex: undefined,
    seriesStatus: undefined,
    seriesWeeks: undefined,
    studentId: undefined,
    tutorId: undefined,
    course: undefined,
    scheduledAt: undefined,
    requestNote: undefined,
    acceptBy: undefined,
    acceptedAt: undefined,
    status: undefined,
    cancelReason: undefined,
    declineNote: undefined,
    rescheduleProposedAt: undefined,
    rescheduleProposedBy: undefined,
    lockedRefundPercent: undefined,
    rescheduleWaiveLateFee: undefined,
    location: undefined,
    sessionType: undefined,
    dailyRoomName: undefined,
    videoLinkSentAt: undefined,
    dailyRoomDeletedAt: undefined,
    lengthMin: undefined,
    price: undefined,
    studentFee: undefined,
    creditApplied: undefined,
    tutorPayoutAmount: undefined,
    awaitingCardHold: undefined,
  };
}
