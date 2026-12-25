import React from 'react';
import { View, StyleSheet } from 'react-native';
import { GeckoMark } from './Gecko';

export function GeckoWatermark({ centered = false, variant }: { centered?: boolean; variant?: 'home' }) {
  return (
    <View
      pointerEvents="none"
      accessible={false}
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      style={[StyleSheet.absoluteFill, styles.layer, centered && styles.centered]}
    >
      {variant === 'home'
        ? <GeckoMark size={308} style={styles.homeMark} />
        : <GeckoMark size={240} style={{ opacity: 0.06 }} />}
    </View>
  );
}

const styles = StyleSheet.create({
  layer: { overflow: 'hidden', alignItems: 'flex-end', justifyContent: 'center' },
  centered: { alignItems: 'center' },
  homeMark: { opacity: 0.11, marginRight: -40, tintColor: '#FFFFFF' },
});
