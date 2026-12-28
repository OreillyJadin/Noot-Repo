import { isPastSession, sessionPhase, type Booking } from '@noot/core';
import { countdownBubbles } from './countdownLabel';

export type SessionTab = 'upcoming' | 'live' | 'past' | 'saved';

export function sessionTabFromParam(tab?: string): SessionTab {
  return tab === 'live' || tab === 'past' || tab === 'saved' ? tab : 'upcoming';
}

type HomeSessionTiming = Pick<Booking, 'status' | 'scheduledAt' | 'durationMinutes'>;

export function homeSessionCardState(booking: HomeSessionTiming, now: number) {
  const phase = sessionPhase(booking, now);
  const start = Date.parse(booking.scheduledAt);
  const target = phase === 'active' ? start + booking.durationMinutes * 60_000 : start;
  return {
    phase,
    bubbles: phase === 'upcoming' || phase === 'active' ? countdownBubbles(target, now) : null,
  };
}

export function homeSessionDetailsHref(booking: HomeSessionTiming, now: number) {
  if (sessionPhase(booking, now) === 'active') return '/sessions?tab=live';
  return isPastSession(booking, now) ? '/sessions?tab=past' : '/sessions?tab=upcoming';
}
