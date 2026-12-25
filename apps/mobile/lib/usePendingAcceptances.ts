import { useCallback, useState } from 'react';
import { useFocusEffect } from 'expo-router';
import { createPendingAcceptances } from './pendingAcceptances';

export function usePendingAcceptances() {
  const [acceptingIds, setAcceptingIds] = useState<ReadonlySet<string>>(() => new Set());
  const [acceptances] = useState(() => createPendingAcceptances(setAcceptingIds));
  useFocusEffect(useCallback(() => acceptances.invalidateNavigation, [acceptances]));
  return { acceptingIds, acceptances };
}
