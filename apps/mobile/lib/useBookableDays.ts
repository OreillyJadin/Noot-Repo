import { useMemo } from 'react';
import { campusInstant, campusParts } from '@noot/core';
import { buildBookableDays } from './data';

export function useBookableDays(now: number) {
  const { year, month, day } = campusParts(now);
  return useMemo(() => buildBookableDays(campusInstant({ year, month, day })), [year, month, day]);
}
