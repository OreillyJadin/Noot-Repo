// Hermes (iOS/Android) has no Intl.RelativeTimeFormat, so the phrases are built by hand.
const UNITS: [string, number][] = [
  ['year', 365 * 24 * 60 * 60],
  ['month', 30 * 24 * 60 * 60],
  ['week', 7 * 24 * 60 * 60],
  ['day', 24 * 60 * 60],
  ['hour', 60 * 60],
  ['minute', 60],
];

const ADJACENT: Record<string, [past: string, future: string]> = {
  year: ['last year', 'next year'],
  month: ['last month', 'next month'],
  week: ['last week', 'next week'],
  day: ['yesterday', 'tomorrow'],
};

export function formatRelativeTime(iso: string | null, now = Date.now()): string {
  if (!iso) return 'Never';
  const timestamp = Date.parse(iso);
  if (!Number.isFinite(timestamp)) return 'Never';

  const seconds = Math.round((timestamp - now) / 1000);
  if (Math.abs(seconds) < 60) return 'now';

  const [unit, size] = UNITS.find(([, s]) => Math.abs(seconds) >= s)!;
  const value = Math.round(seconds / size);
  const count = Math.abs(value);
  const adjacent = ADJACENT[unit];
  if (count === 1 && adjacent) return value < 0 ? adjacent[0] : adjacent[1];
  const phrase = `${count} ${unit}${count === 1 ? '' : 's'}`;
  return value < 0 ? `${phrase} ago` : `in ${phrase}`;
}
