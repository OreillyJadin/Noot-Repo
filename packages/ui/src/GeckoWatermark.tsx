import React from 'react';
import { View, StyleSheet } from 'react-native';
import { GeckoMark } from './Gecko';

// gecko-sage.png is a square with transparent padding around the lizard (fractions of its side).
const ART_PAD_RIGHT = 0.195;
const ART_PAD_BOTTOM = 0.264;
const HOME_SIZE = 168;

export interface GeckoWatermarkProps {
  centered?: boolean;
  tintColor?: string;
  variant?: 'home';
  /** 'home' only: how much of the band's bottom the content below covers. */
  overlap?: number;
}

export function GeckoWatermark({ centered = false, tintColor, variant, overlap = 0 }: GeckoWatermarkProps) {
  return (
    <View
      pointerEvents="none"
      accessible={false}
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      style={[StyleSheet.absoluteFill, styles.layer, centered && styles.centered]}
    >
      {variant === 'home' ? (
        <GeckoMark
          size={HOME_SIZE}
          style={{
            position: 'absolute',
            right: 16 - HOME_SIZE * ART_PAD_RIGHT,
            bottom: Math.max(overlap - 12, 2) - HOME_SIZE * ART_PAD_BOTTOM,
            opacity: 0.1,
            tintColor,
          }}
        />
      ) : (
        <GeckoMark size={240} style={{ opacity: 0.06, tintColor }} />
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  layer: { overflow: 'hidden', alignItems: 'flex-end', justifyContent: 'center' },
  centered: { alignItems: 'center' },
});
