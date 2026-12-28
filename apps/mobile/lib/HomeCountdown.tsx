import React from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { AdaptiveRow, useTheme } from '@noot/ui';
import type { countdownBubbles } from './countdownLabel';

export function HomeCountdown({ bubbles }: { bubbles: NonNullable<ReturnType<typeof countdownBubbles>> }) {
  const t = useTheme();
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
});
