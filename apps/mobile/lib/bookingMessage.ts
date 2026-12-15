import { formatCampusDate, formatCampusTime } from '@noot/core';

export function bookingMessageTemplate(
  tag: string | null,
  course: string,
  studentFirst: string,
  hasPreviousBooking: boolean | null,
  scheduledAt?: string,
): string {
  if (!tag || hasPreviousBooking === null) return '';
  if (hasPreviousBooking) {
    if (!scheduledAt) return '';
    const time = formatCampusTime(scheduledAt, false);
    const date = formatCampusDate(scheduledAt);
    return `Hi, I'm looking for tutoring in ${course}, hope this time works ${time} CT on ${date}.`;
  }
  switch (tag) {
    case 'Finish HW':
      return `Hey, I'm ${studentFirst}! I look forward to going over my homework for ${course} with you.`;
    case 'Exam Study':
      return `Hey, I'm ${studentFirst}! I'd love your help preparing for an upcoming ${course} exam — hoping to feel solid on the key topics.`;
    case 'Resume':
      return `Hey, I'm ${studentFirst}! I'd like help polishing my resume and getting some feedback. Looking forward to it!`;
    case 'Advising':
      return `Hey, I'm ${studentFirst}! I'm looking for some advising and guidance around ${course}. Excited to chat.`;
    default:
      return `Hey, I'm ${studentFirst}! Looking forward to working through ${course} with you.`;
  }
}
