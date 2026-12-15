// The weekly availability grid uses half-hour blocks and converts them to and from
// the weekly windows the DB stores. Shared by onboarding step 5 and Edit Availability.
export type Day = 'Mon' | 'Tue' | 'Wed' | 'Thu' | 'Fri' | 'Sat' | 'Sun';
export type WeekGrid = Record<Day, Set<number>>;
export type AvailabilityWindow = { dayOfWeek: number; startTime: string; endTime: string };

export const AV_DAYS: Day[] = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
export const WEEKDAYS: Day[] = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri'];

// dayOfWeek per the API contract: 0 = Sunday … 6 = Saturday.
const DAY_OF_WEEK: Record<Day, number> = { Sun: 0, Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6 };

// Block starts are decimal clock hours: 8 = 8:00–8:30am … 22.5 = 10:30–11:00pm.
const FIRST_HOUR = 8;
const END_HOUR = 23;
export const HOUR_STEP = 0.5;
export const HOURS: number[] = Array.from({ length: (END_HOUR - FIRST_HOUR) / HOUR_STEP }, (_, i) => FIRST_HOUR + i * HOUR_STEP);

export function availabilityHourLabel(hour: number): string {
  const h = Math.floor(hour) % 24;
  return `${h % 12 || 12}${hour % 1 ? ':30' : ''} ${h < 12 ? 'AM' : 'PM'}`;
}

/** 9.5 → "09:30" */
function hhmm(h: number): string {
  return `${String(Math.floor(h)).padStart(2, '0')}:${h % 1 ? '30' : '00'}`;
}

/** "HH:MM" → minutes since midnight (tolerates a trailing ":SS"). */
function hm(s: string): number {
  const [h, m] = s.split(':').map(Number);
  return (h ?? 0) * 60 + (m ?? 0);
}

export function emptyGrid(): WeekGrid {
  const m = {} as WeekGrid;
  AV_DAYS.forEach((d) => { m[d] = new Set<number>(); });
  return m;
}

/** Hours open across the whole week. */
export function totalHours(grid: WeekGrid): number {
  return AV_DAYS.reduce((n, d) => n + grid[d].size, 0) * HOUR_STEP;
}

/**
 * Saved windows → the grid. A block is on only when a window covers all of it.
 */
export function gridFromWindows(windows: AvailabilityWindow[]): WeekGrid {
  const grid = emptyGrid();
  for (const day of AV_DAYS) {
    for (const h of HOURS) {
      const start = h * 60;
      const covered = windows.some(
        (w) => w.dayOfWeek === DAY_OF_WEEK[day] && hm(w.startTime) <= start && hm(w.endTime) >= start + HOUR_STEP * 60,
      );
      if (covered) grid[day].add(h);
    }
  }
  return grid;
}

/** Grid → weekly windows, merging runs of consecutive blocks into one window. */
export function windowsFromGrid(grid: WeekGrid): AvailabilityWindow[] {
  const out: AvailabilityWindow[] = [];
  for (const day of AV_DAYS) {
    const hours = [...grid[day]].sort((a, b) => a - b);
    let runStart: number | null = null;
    let prev: number | null = null;
    const flush = () => {
      if (runStart != null && prev != null) {
        out.push({ dayOfWeek: DAY_OF_WEEK[day], startTime: hhmm(runStart), endTime: hhmm(prev + HOUR_STEP) });
      }
      runStart = null;
      prev = null;
    };
    for (const h of hours) {
      if (runStart == null) { runStart = h; prev = h; continue; }
      if (h === (prev as number) + HOUR_STEP) { prev = h; continue; }
      flush();
      runStart = h;
      prev = h;
    }
    flush();
  }
  return out;
}
