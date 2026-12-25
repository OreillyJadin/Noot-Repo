import { isPastSession, sessionPhase, type Booking } from '@noot/core';

export type SessionTab = 'upcoming' | 'live' | 'past' | 'saved';

export function sessionTabFromParam(tab?: string): SessionTab {
  return tab === 'live' || tab === 'past' || tab === 'saved' ? tab : 'upcoming';
}

export function homeSessionDetailsHref(booking: Pick<Booking, 'status' | 'scheduledAt' | 'durationMinutes'>, now: number) {
  if (sessionPhase(booking, now) === 'active') return '/sessions?tab=live';
  return isPastSession(booking, now) ? '/sessions?tab=past' : '/sessions?tab=upcoming';
}
