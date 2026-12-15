import type { Href } from 'expo-router';
import { sessionPhase } from '@noot/core';
import type { Booking, Conversation } from '@noot/core';
import type { Tutor } from './data';
import { draftFromBooking } from './bookingDraft';
import type { BookingDraft, Role } from './store';

// 'New session request' is deliberately NOT here: the request can only be accepted from
// the sessions surface, so its notice lands on /tutor_sessions — the chat has no accept UI.
export const BOOKING_CHAT_NOTIFICATION_TITLES = new Set([
  'New session booked',
]);

export interface NotificationTarget {
  role: Role;
  route: Href;
  draft?: Partial<BookingDraft>;
}

export function targetFor(
  n: { type: string; title: string; data: Record<string, unknown> },
  ctx: {
    uid: string;
    currentRole: Role;
    conversation?: Conversation | null;
    booking?: Booking | null;
    series?: { studentId: string; tutorId: string } | null;
    tutor?: Tutor | null;
    canRate?: boolean;
    now?: number;
  },
): NotificationTarget {
  if (n.type === 'message') {
    const conversation = ctx.conversation;
    if (conversation?.kind === 'direct' && conversation.tutorId === ctx.uid) {
      return {
        role: 'tutor',
        route: '/chat_tutor',
        draft: { studentId: conversation.studentId ?? undefined },
      };
    }
    if (conversation?.kind === 'direct' && conversation.studentId === ctx.uid && ctx.tutor) {
      return { role: 'student', route: '/chat', draft: { tutor: ctx.tutor } };
    }
    return { role: ctx.currentRole, route: '/notifications' };
  }

  if (n.type === 'booking') {
    const booking = ctx.booking;
    if (!booking) {
      if (ctx.series) {
        const role: Role = ctx.series.tutorId === ctx.uid ? 'tutor' : 'student';
        return { role, route: role === 'tutor' ? '/tutor_sessions' : '/sessions' };
      }
      return {
        role: ctx.currentRole,
        route: ctx.currentRole === 'tutor' ? '/tutor_sessions' : '/sessions',
      };
    }

    const role: Role = booking.tutorId === ctx.uid ? 'tutor' : 'student';
    const isFuture = new Date(booking.scheduledAt).getTime() > (ctx.now ?? Date.now());

    if (
      role === 'tutor' && n.data.event === 'session_extension_requested' &&
      n.data.bookingId === booking.id && sessionPhase(booking, ctx.now) === 'active'
    ) {
      return { role, route: { pathname: '/tutor_sessions', params: { tab: 'live' } } };
    }

    if (
      n.data.event === 'rate_session' &&
      n.data.bookingId === booking.id &&
      booking.studentId === ctx.uid &&
      booking.status === 'completed' &&
      ctx.canRate && ctx.tutor
    ) {
      return {
        role: 'student',
        route: '/c2',
        draft: { ...draftFromBooking(booking), tutor: ctx.tutor },
      };
    }

    if (
      n.title === 'Session confirmed' &&
      role === 'student' &&
      booking.studentId === ctx.uid &&
      booking.status === 'confirmed' &&
      isFuture &&
      n.data.bookingId === booking.id
    ) {
      return {
        role,
        route: { pathname: '/b5', params: { bookingId: booking.id } },
      };
    }

    // Notification row data only contains bookingId, so the server's notification title
    // identifies which booking events should open their conversation.
    if (BOOKING_CHAT_NOTIFICATION_TITLES.has(n.title)) {
      if (role === 'tutor') {
        return { role, route: '/chat_tutor', draft: draftFromBooking(booking) };
      }
      if (ctx.tutor) {
        return {
          role,
          route: '/chat',
          draft: { tutor: ctx.tutor, bookingId: booking.id },
        };
      }
    }

    if (role === 'tutor') {
      if (booking.status === 'pending') return { role, route: '/tutor_sessions' };
      if (booking.status === 'confirmed' && isFuture) {
        return { role, route: '/tb2', draft: draftFromBooking(booking) };
      }
      return { role, route: { pathname: '/tutor_sessions', params: { tab: 'past' } } };
    }

    if ((booking.status === 'pending' || booking.status === 'confirmed') && isFuture) {
      return { role, route: '/sessions' };
    }
    return { role, route: { pathname: '/sessions', params: { tab: 'past' } } };
  }

  if (n.type === 'system' && n.data.event === 'tutor_weekly_digest') {
    return { role: 'tutor', route: '/tutor_home' };
  }

  if (n.type === 'system' && (n.data.interviewId || n.data.scheduledAt)) {
    return { role: 'tutor', route: '/tutor_home' };
  }

  if (n.type === 'system' && n.data.event === 'course_request_covered' && typeof n.data.courseCode === 'string') {
    return { role: 'student', route: `/b1?q=${encodeURIComponent(n.data.courseCode)}` };
  }

  return { role: ctx.currentRole, route: '/notifications' };
}
