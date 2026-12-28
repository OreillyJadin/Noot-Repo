const campusDateTime = new Intl.DateTimeFormat('en-US', {
  weekday: 'long', month: 'long', day: 'numeric',
  hour: 'numeric', minute: '2-digit', timeZone: 'America/Chicago',
});

export function bookingConfirmationBody(
  tutorName: string | null | undefined,
  course: string,
  scheduledAt: string,
): string {
  const name = tutorName?.trim() || 'Your tutor';
  const subject = course.trim();
  const start = new Date(scheduledAt);
  const when = Number.isFinite(start.getTime()) ? ` for ${campusDateTime.format(start)} CT` : '';
  return `${name} accepted your ${subject ? `${subject} ` : ''}session${when}.`;
}
