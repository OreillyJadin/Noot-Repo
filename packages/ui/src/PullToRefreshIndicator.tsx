import React from 'react';
import { Animated, Easing, Platform, StyleSheet, View } from 'react-native';
import Svg, { Circle } from 'react-native-svg';
import { arcDashOffset } from './pullToRefresh';

const SIZE = 24;
const CENTER = SIZE / 2;
const RADIUS = 10;
const CIRCUMFERENCE = 2 * Math.PI * RADIUS;

export interface PullToRefreshIndicatorProps {
  progress: number;
  refreshing: boolean;
  tint: string;
  top: number;
}

export function PullToRefreshIndicator({ progress, refreshing, tint, top }: PullToRefreshIndicatorProps) {
  const spin = React.useRef(new Animated.Value(0)).current;

  React.useEffect(() => {
    if (!refreshing) return;
    spin.setValue(0);
    const animation = Animated.loop(Animated.timing(spin, {
      toValue: 1,
      duration: 750,
      easing: Easing.linear,
      isInteraction: false,
      useNativeDriver: Platform.OS !== 'web',
    }));
    animation.start();
    return () => animation.stop();
  }, [refreshing, spin]);

  if (!refreshing && progress === 0) return null;
  const rotate = refreshing
    ? spin.interpolate({ inputRange: [0, 1], outputRange: ['-90deg', '270deg'] })
    : `${-90 + 60 * progress}deg`;

  return (
    <View pointerEvents="none" style={[styles.overlay, { top }]}>
      <Animated.View style={{
        opacity: refreshing ? 1 : Math.min(1, progress * 2),
        transform: [{ scale: refreshing ? 1 : 0.65 + 0.35 * progress }, { rotate }],
      }}>
        <Svg width={SIZE} height={SIZE}>
          <Circle cx={CENTER} cy={CENTER} r={RADIUS} fill="none" stroke={tint} strokeWidth={2} strokeOpacity={0.22} />
          <Circle
            cx={CENTER}
            cy={CENTER}
            r={RADIUS}
            fill="none"
            stroke={tint}
            strokeWidth={2}
            strokeLinecap="round"
            strokeDasharray={[CIRCUMFERENCE, CIRCUMFERENCE]}
            strokeDashoffset={arcDashOffset(refreshing ? 0.75 : progress, CIRCUMFERENCE)}
          />
        </Svg>
      </Animated.View>
    </View>
  );
}

const styles = StyleSheet.create({
  overlay: { position: 'absolute', left: 0, right: 0, alignItems: 'center' },
});
