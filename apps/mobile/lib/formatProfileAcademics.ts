export function formatProfileAcademics(major?: string | null, year?: string | null): string {
  return [major?.trim(), year?.trim()].filter(Boolean).join(' • ');
}
