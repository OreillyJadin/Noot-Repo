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

export function formatComputerSharePayload(url: string, roomName?: string | null) {
  return {
    title: 'Noot — Computer Screen-Share Link',
    subject: 'Your Noot computer screen-share link',
    message: [
      'Noot — Computer Screen-Share Access',
      'Open this private link on your computer to join your Noot tutoring session and share your screen. Your mic and camera start off to avoid echo.',
      url,
      ...(roomName ? [`Meeting code: ${roomName.toUpperCase()}`] : []),
      'This link is private to your Noot account and expires shortly after the session ends. Do not forward it.',
      '— Noot (trynoot.com)',
    ].join('\n\n'),
  };
}
