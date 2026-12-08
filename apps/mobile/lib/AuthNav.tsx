import React from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { useRouter } from 'expo-router';
import { Ic, TEXT_CAPS, useTheme } from '@noot/ui';

export function AuthNav({ title, fallback = '/' }: { title: string; fallback?: '/' | '/signin' }) {
  const router = useRouter();
  const t = useTheme();

  return (
    <View style={styles.row}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel="Back"
        onPress={() => (router.canGoBack() ? router.back() : router.replace(fallback))}
        style={styles.side}
      >
        <Ic name="back" size={24} color={t.accent} />
      </Pressable>
      <Text maxFontSizeMultiplier={TEXT_CAPS.screenTitle} style={[styles.title, { color: t.text }]}>{title}</Text>
      <View style={styles.side} />
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 16, paddingVertical: 4 },
  side: { width: 44, minHeight: 44, alignItems: 'center', justifyContent: 'center' },
  title: { flex: 1, fontSize: 16, fontWeight: '700', textAlign: 'center' },
});
