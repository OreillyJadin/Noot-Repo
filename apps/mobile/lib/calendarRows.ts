// The rows of the tutor calendar's day view: 8:00 AM to 11:00 PM in half-hour steps. Pure —
// see test/calendarRows.test.ts.
export const CAL_START_MINUTES = 8 * 60;
export const CAL_END_MINUTES = 23 * 60;
export const CAL_SLOT_MINUTES = 30;

/** Each row's start, in minutes since midnight: 480, 510, … 1350 (10:30 PM). */
export function calendarTimes(): number[] {
  const out: number[] = [];
  for (let m = CAL_START_MINUTES; m < CAL_END_MINUTES; m += CAL_SLOT_MINUTES) out.push(m);
  return out;
}

/** The row a time falls in (9:15 → the 9:00 row), or null outside the calendar's hours. */
export function rowFor(minutes: number): number | null {
  if (minutes < CAL_START_MINUTES || minutes >= CAL_END_MINUTES) return null;
  return minutes - ((minutes - CAL_START_MINUTES) % CAL_SLOT_MINUTES);
}

/** How many rows after its first a session of this length runs through, as offsets: 60 → [1]. */
export function coveredRows(durationMinutes: number): number[] {
  const rows = Math.ceil(durationMinutes / CAL_SLOT_MINUTES);
  return Array.from({ length: Math.max(0, rows - 1) }, (_, i) => i + 1);
}
