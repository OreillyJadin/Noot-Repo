import React from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { AdaptiveRow, useTheme } from '@noot/ui';
import { countdownBubbles, countdownLabel } from './countdownLabel';
import { useSessionClock } from './useSessionClock';

export function HomeCountdown({ start, end }: { start: number; end: number }) {
  const t = useTheme();
  const now = useSessionClock(1_000);
  const bubbles = countdownBubbles(start, now);
  if (!bubbles) {
    return <Text style={[styles.status, { color: t.text2 }]}>{countdownLabel(start, end, now)}</Text>;
  }
  return (
    <AdaptiveRow style={styles.row}>
      {bubbles.map(({ label, value }) => (
        <View key={label} style={[styles.bubble, { backgroundColor: t.surface2 }]}>
          <Text style={[styles.value, { color: t.text }]}>{String(value).padStart(2, '0')}</Text>
          <Text style={[styles.label, { color: t.text2 }]}>{label}</Text>
        </View>
      ))}
    </AdaptiveRow>
  );
}

const styles = StyleSheet.create({
  row: { gap: 8, alignSelf: 'stretch' },
  bubble: { flexGrow: 1, flexBasis: 0, minWidth: 0, minHeight: 70, justifyContent: 'center', alignItems: 'center', borderRadius: 22, padding: 8 },
  value: { fontSize: 23, fontWeight: '700', fontVariant: ['tabular-nums'], textAlign: 'center' },
  label: { fontSize: 12, textAlign: 'center' },
  status: { fontSize: 13, fontWeight: '600' },
});
