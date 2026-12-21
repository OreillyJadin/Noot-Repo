import type { Booking } from '@noot/core';

type VideoBooking = Pick<Booking, 'sessionType' | 'status' | 'scheduledAt' | 'durationMinutes' |
  'videoLinkSentAt' | 'dailyRoomName' | 'dailyRoomDeletedAt'>;

export function videoJoinState(b: VideoBooking | null, now: number) {
  const waiting = { enabled: false, label: 'Link arrives 1 hour before' };
  if (!b || b.sessionType !== 'video') return waiting;
  const start = new Date(b.scheduledAt).getTime();
  const end = start + (b.durationMinutes + 30) * 60_000;
  if (!Number.isFinite(start) || b.status !== 'confirmed' || b.dailyRoomDeletedAt) return waiting;
  if (now > end) return { enabled: false, label: 'Video session has ended' };
  if (now < start - 3_600_000 || !b.videoLinkSentAt || !b.dailyRoomName) return waiting;
  return { enabled: true, label: 'Join video session' };
}

export function parseDailyCall(value: string, roomName: string | null) {
  const url = new URL(value);
  if (url.protocol !== 'https:' || !url.hostname.endsWith('.daily.co') || url.port || url.username || url.password ||
      !roomName || url.pathname !== `/${roomName}` || !url.searchParams.get('t')) {
    throw new Error('Unable to open your video session. Please try again.');
  }
  return { url: url.href, simulated: url.hostname === 'noot-sim.daily.co' && url.searchParams.get('t') === 'sim' };
}

export function canNavigateDailyCall(origin: string, request: { url: string; isTopFrame?: boolean }) {
  return request.isTopFrame === false || request.url === 'about:blank' || request.url.startsWith(`${origin}/`);
}
