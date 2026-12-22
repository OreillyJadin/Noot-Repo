export const MIN_BOOKING_LEAD_HOURS = 0;
export const ACCEPT_WINDOW_HOURS = 12;
export const ACCEPT_CUTOFF_MINUTES = 30;
export const SHORT_NOTICE_MINUTES = 60;

export function acceptDeadline(nowMs: number, scheduledAtMs: number): Date {
  const minuteMs = 60 * 1000;
  const windowDeadline = nowMs + ACCEPT_WINDOW_HOURS * 60 * minuteMs;
  const cutoffDeadline = scheduledAtMs - ACCEPT_CUTOFF_MINUTES * minuteMs;
  const normalDeadline = Math.min(windowDeadline, cutoffDeadline);
  if (normalDeadline - nowMs >= ACCEPT_CUTOFF_MINUTES * minuteMs) {
    return new Date(normalDeadline);
  }
  return new Date(scheduledAtMs);
}
