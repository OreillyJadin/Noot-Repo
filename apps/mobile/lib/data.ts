// Shape + adapter layer between @noot/core and the ported UI. Live screens fetch via
// @noot/core and map into the UI Tutor shape with the adapter at the bottom.
// DAYS is a 14-day window for legacy viewing screens.
// Per-tutor availability slots come
// from api.tutors.getAvailability(...) via lib/availability.ts (no more mock generator).
import { campusDays, type CampusDate, type TutorSummary } from '@noot/core';

export const DOW = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
export const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

export interface Day {
  i: number;
  key: string;
  date: CampusDate;
  /** 0-6 (Sun=0) — matches TutorAvailability.dayOfWeek for the real calendar. */
  dowNum: number;
  dow: string;
  dom: number;
  month: string;
  /** Full year, so a picked day maps to a real timestamp (not a hardcoded 2026). */
  year: number;
  label: string;
}

/**
 * How far ahead a session may be booked. Later sessions save a card at checkout
 * and confirm payment two days before the session.
 * Must stay in step with BOOKING_HORIZON_DAYS in supabase/functions/_shared/booking.ts,
 * which rejects anything beyond it server-side.
 *
 * This is deliberately NOT the length of DAYS: the tutor calendar shows two weeks of
 * their own sessions. Booking screens use buildBookableDays instead.
 */
export const BOOKING_HORIZON_DAYS = 14;

export function buildDays(now = new Date()): Day[] {
  return campusDays(14, now).map((d, i) => ({
    key: `${d.year}-${String(d.month).padStart(2, '0')}-${String(d.day).padStart(2, '0')}`,
    date: { year: d.year, month: d.month, day: d.day },
    i, dowNum: d.dayOfWeek, dow: DOW[d.dayOfWeek]!, dom: d.day,
    month: MONTHS[d.month - 1]!, year: d.year,
    label: i === 0 ? 'Today' : i === 1 ? 'Tomorrow' : `${DOW[d.dayOfWeek]} ${MONTHS[d.month - 1]} ${d.day}`,
  }));
}

/** Two weeks from today. For *viewing* (the tutor calendar pages this in weeks of 7). */
export const DAYS = buildDays();

/**
 * The subset a student may actually book. Use this in any day picker that leads to a
 * payment; the server rejects anything past it.
 *
 * Note the slice length is BOOKING_HORIZON_DAYS, not +1: the server's check is
 * `scheduled_at <= now + 14 days` measured in real time, not calendar days. Offering the
 * 15th day (today + 14) would surface slots whose clock time is later in the day than
 * "now", which the server refuses only AFTER the student has filled in the whole form.
 * Fourteen entries — today through today+13 — are always strictly inside the window.
 */
export function buildBookableDays(now: Date): Day[] {
  return buildDays(now).slice(0, BOOKING_HORIZON_DAYS);
}

export interface Tutor {
  id: string;
  name: string;
  year: string;
  major: string;
  sessions: number;
  rate: number;
  /** Transcript checked by an admin — the Verified badge (T6). */
  verified: boolean;
  /** The grade on record, if any ('' when none — never invented). */
  verifiedGrade: string;
  responseRate: number | null;
  responseMinutes: number | null;
  /** Public profile photo URL, or null to fall back to the generic avatar. */
  avatarUrl: string | null;
  next: number;
  nextLabel: string;
  bio: string;
  /** [courseCode, grade, rate, sessions, currentlyTaking] */
  courses: [string, string, number, number, boolean][];
}

/** TutorSummary (users+profile+courses) → the mock Tutor card shape. */
export function toTutor(s: TutorSummary): Tutor {
  const name = s.lastName ? `${s.firstName} ${s.lastName.charAt(0)}.` : s.firstName;
  const courses: Tutor['courses'] = s.courses.length
    ? s.courses.map((c) => [c.courseCode, c.grade ?? '', c.hourlyRate, c.sessions, c.currentlyTaking])
    : s.subjects.map((code) => [code, s.verifiedGrade ?? '', s.hourlyRate, 0, false]);
  const rate = s.hourlyRate || Math.min(...courses.map((c) => c[2]));
  return {
    id: s.userId,
    name,
    year: s.year ?? '',
    major: s.major ?? '',
    sessions: s.totalSessions,
    rate,
    verified: s.verified,
    verifiedGrade: s.verifiedGrade ?? '',
    responseRate: s.responseRate,
    responseMinutes: s.responseMinutes,
    avatarUrl: s.avatarUrl,
    next: 0,
    nextLabel: '',
    bio: s.bio,
    courses,
  };
}
