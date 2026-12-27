import { useCallback, useState } from 'react';
import { useFocusEffect } from 'expo-router';

export function useSessionClock(interval = 30_000) {
  const [now, setNow] = useState(Date.now);
  useFocusEffect(useCallback(() => {
    setNow(Date.now());
    const id = setInterval(() => setNow(Date.now()), interval);
    return () => clearInterval(id);
  }, [interval]));
  return now;
}
