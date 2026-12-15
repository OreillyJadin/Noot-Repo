import { canReportNoShow, type Booking } from '@noot/core';

type PastSession = Pick<Booking,
  'status' | 'scheduledAt' | 'durationMinutes' | 'disputeStatus' |
  'noShowClaimedAt' | 'completionClaimedAt' | 'completionObjectedAt'
>;

const COMPLETION_OBJECTION_WINDOW_MS = 24 * 60 * 60 * 1000;

export function pastSessionAction(booking: PastSession, hasTutor: boolean, now: number) {
  if (booking.status !== 'confirmed' || booking.noShowClaimedAt || booking.disputeStatus !== 'none') {
    return null;
  }
  if (booking.completionClaimedAt && !booking.completionObjectedAt
    && now <= Date.parse(booking.completionClaimedAt) + COMPLETION_OBJECTION_WINDOW_MS) {
    return 'object-to-completion';
  }
  return hasTutor && canReportNoShow(booking, now) ? 'report-no-show' : null;
}
