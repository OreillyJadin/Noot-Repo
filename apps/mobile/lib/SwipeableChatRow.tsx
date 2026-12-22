import React, { useState, type ReactNode } from 'react';
import { Animated, PanResponder, Platform, Pressable, StyleSheet, Text, View, type PressableProps, type ViewStyle } from 'react-native';
import { useTheme } from '@noot/ui';

const ACTION_WIDTH = 84;
const SNAP_THRESHOLD = 40;
const webTouchStyle: ViewStyle & { touchAction: 'pan-y'; userSelect: 'none' } = {
  touchAction: 'pan-y',
  userSelect: 'none',
};

interface Props {
  children: ReactNode;
  accessibilityLabel: string;
  style: PressableProps['style'];
  onPress: () => void;
  onClear: () => void;
}

function createSwipe(setOpen: (open: boolean) => void) {
  const translateX = new Animated.Value(0);
  let open = false;
  let swiped = false;

  const snap = (nextOpen: boolean) => {
    open = nextOpen;
    setOpen(nextOpen);
    Animated.timing(translateX, {
      toValue: nextOpen ? -ACTION_WIDTH : 0,
      duration: 160,
      useNativeDriver: Platform.OS !== 'web',
    }).start();
  };

  const { panHandlers } = PanResponder.create({
    onMoveShouldSetPanResponderCapture: (_, { dx, dy }) => {
      if (Math.abs(dx) < 8 || Math.abs(dx) <= Math.abs(dy)) return false;
      if (!open && dx > 0) return false;
      return true;
    },
    onPanResponderGrant: () => {
      swiped = true;
      translateX.stopAnimation();
    },
    onPanResponderMove: (_, { dx }) => {
      const start = open ? -ACTION_WIDTH : 0;
      translateX.setValue(Math.max(-ACTION_WIDTH, Math.min(0, start + dx)));
    },
    onPanResponderRelease: (_, { dx }) => {
      snap(open ? dx < SNAP_THRESHOLD : dx <= -SNAP_THRESHOLD);
    },
    onPanResponderTerminate: () => snap(open),
  });

  return {
    translateX,
    panHandlers,
    snap,
    onPressIn: () => { swiped = false; },
    onRowPress: (onPress: () => void) => {
      if (swiped) return;
      if (open) snap(false);
      else onPress();
    },
  };
}

export function SwipeableChatRow({ children, accessibilityLabel, style, onPress, onClear }: Props) {
  const t = useTheme();
  const [open, setOpen] = useState(false);
  const [swipe] = useState(() => createSwipe(setOpen));

  return (
    <View style={[styles.container, Platform.OS === 'web' && webTouchStyle]} {...swipe.panHandlers}>
      <Animated.View style={[styles.foreground, { backgroundColor: t.surface, transform: [{ translateX: swipe.translateX }] }]}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={accessibilityLabel}
          accessibilityActions={[{ name: 'delete', label: 'Clear conversation' }]}
          onAccessibilityAction={(e) => {
            if (e.nativeEvent.actionName === 'delete') onClear();
          }}
          onPressIn={swipe.onPressIn}
          onPress={() => swipe.onRowPress(onPress)}
          style={style}
        >
          {children}
        </Pressable>
      </Animated.View>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel="Clear conversation"
        aria-hidden={Platform.OS === 'web' ? undefined : !open}
        tabIndex={Platform.OS === 'web' || open ? 0 : -1}
        onFocus={Platform.OS === 'web' ? () => swipe.snap(true) : undefined}
        onBlur={Platform.OS === 'web' ? () => swipe.snap(false) : undefined}
        pointerEvents={open ? 'auto' : 'none'}
        onPress={onClear}
        style={[styles.action, { backgroundColor: t.danger }]}
      >
        <Text numberOfLines={1} adjustsFontSizeToFit style={[styles.actionLabel, { color: t.statusDark ? '#000' : '#fff' }]}>Clear</Text>
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { overflow: 'hidden' },
  foreground: { zIndex: 1 },
  action: {
    position: 'absolute',
    zIndex: 0,
    top: 0,
    bottom: 0,
    right: 0,
    width: ACTION_WIDTH,
    paddingHorizontal: 8,
    justifyContent: 'center',
    alignItems: 'center',
  },
  actionLabel: { fontSize: 15, fontWeight: '600' },
});
