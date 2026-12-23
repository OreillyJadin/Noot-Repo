export const MIN_BOOKING_LEAD_HOURS = 0;

export function acceptDeadline(scheduledAtMs: number): Date {
  return new Date(scheduledAtMs);
}
