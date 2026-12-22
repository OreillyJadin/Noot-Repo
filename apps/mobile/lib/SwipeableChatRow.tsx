import React, { useEffect, useRef, useState, type ReactNode } from 'react';
import { Animated, PanResponder, Platform, Pressable, StyleSheet, Text, View, type PanResponderGestureState, type PressableProps, type ViewStyle } from 'react-native';
import { useTheme } from '@noot/ui';
import { computeSwipeOffset, resolveSwipeEnd, shouldCaptureHorizontalSwipe } from './swipeChatGesture';

const ACTION_WIDTH = 84;
const useNativeDriver = Platform.OS !== 'web';
const webTouchStyle: ViewStyle & { touchAction: 'pan-y'; userSelect: 'none' } = {
  touchAction: 'pan-y',
  userSelect: 'none',
};

interface Props {
  children: ReactNode;
  accessibilityLabel: string;
  style: PressableProps['style'];
  isOpen: boolean;
  onOpenChange: (open: boolean) => void;
  onSwipeStateChange: (swiping: boolean) => void;
  onPress: () => void;
  onClear: () => void;
}

type SwipeCallbacks = Pick<Props, 'onOpenChange' | 'onSwipeStateChange' | 'onClear'>;

interface Drag {
  startOffset: number | null;
  captureDx: number;
  dx: number;
  vx: number;
  lastMoveAt: number;
  end: 'released' | 'terminated' | null;
}

function createSwipe() {
  const translateX = new Animated.Value(0);
  let callbacks: SwipeCallbacks | undefined;
  let rowWidth = ACTION_WIDTH;
  let open = false;
  let swiped = false;
  let clearing = false;
  let captureDx = 0;
  let drag: Drag | null = null;

  const springTo = (toValue: number) => {
    Animated.spring(translateX, {
      toValue, stiffness: 320, damping: 32, mass: 1, overshootClamping: true, useNativeDriver,
    }).start();
  };

  const snap = (nextOpen: boolean) => {
    if (clearing) return;
    open = nextOpen;
    callbacks?.onOpenChange(nextOpen);
    if (!drag) springTo(nextOpen ? -ACTION_WIDTH : 0);
  };

  const updateDrag = (gesture: Drag) => {
    if (gesture.startOffset === null) return;
    if (gesture.end === 'terminated') {
      drag = null;
      translateX.setValue(gesture.startOffset);
      springTo(open ? -ACTION_WIDTH : 0);
      return;
    }
    const offset = computeSwipeOffset(gesture.startOffset, gesture.captureDx + gesture.dx, ACTION_WIDTH, rowWidth);
    translateX.setValue(offset);
    if (!gesture.end) return;

    const end = resolveSwipeEnd(offset, gesture.vx, open, ACTION_WIDTH, rowWidth);
    drag = null;
    callbacks?.onSwipeStateChange(false);
    if (end !== 'clear') {
      snap(end === 'open');
      return;
    }

    clearing = true;
    open = false;
    callbacks?.onOpenChange(false);
    Animated.timing(translateX, { toValue: -rowWidth, duration: 140, useNativeDriver }).start(({ finished }) => {
      if (finished) callbacks?.onClear();
    });
  };

  const shouldCapture = (_: unknown, { dx, dy }: PanResponderGestureState) => {
    if (clearing || !shouldCaptureHorizontalSwipe(dx, dy, open)) return false;
    captureDx = dx;
    return true;
  };

  const { panHandlers } = PanResponder.create({
    onMoveShouldSetPanResponder: shouldCapture,
    onMoveShouldSetPanResponderCapture: shouldCapture,
    onPanResponderGrant: (_, { vx }) => {
      swiped = true;
      // PanResponder resets dx on grant; subsequent moves are relative to this point.
      const gesture: Drag = { startOffset: null, captureDx, dx: 0, vx, lastMoveAt: Date.now(), end: null };
      drag = gesture;
      callbacks?.onSwipeStateChange(true);
      translateX.stopAnimation((offset) => {
        if (drag !== gesture) return;
        gesture.startOffset = offset;
        updateDrag(gesture);
      });
    },
    onPanResponderMove: (_, { dx }) => {
      if (!drag) return;
      drag.dx = dx;
      drag.lastMoveAt = Date.now();
      updateDrag(drag);
    },
    onPanResponderRelease: (_, { dx, vx }) => {
      if (!drag) return;
      drag.dx = dx;
      drag.vx = Date.now() - drag.lastMoveAt > 80 ? 0 : vx;
      drag.end = 'released';
      updateDrag(drag);
    },
    onPanResponderTerminate: () => {
      if (!drag) return;
      callbacks?.onSwipeStateChange(false);
      if (drag.startOffset !== null) {
        drag = null;
        springTo(open ? -ACTION_WIDTH : 0);
      } else {
        drag.end = 'terminated';
      }
    },
    onPanResponderTerminationRequest: () => false,
    onShouldBlockNativeResponder: () => true,
  });

  return {
    translateX,
    panHandlers,
    snap,
    setCallbacks: (next: SwipeCallbacks) => { callbacks = next; },
    setRowWidth: (width: number) => { rowWidth = width || ACTION_WIDTH; },
    syncOpen: (next: boolean) => {
      if (open === next || clearing) return;
      open = next;
      if (!drag) springTo(open ? -ACTION_WIDTH : 0);
    },
    dispose: () => {
      if (drag) callbacks?.onSwipeStateChange(false);
      drag = null;
      callbacks = undefined;
      translateX.stopAnimation();
    },
    onPressIn: () => { swiped = false; },
    onRowPress: (onPress: () => void) => {
      if (swiped || clearing) return;
      if (open) snap(false);
      else onPress();
    },
  };
}

export function SwipeableChatRow({
  children, accessibilityLabel, style, isOpen: open, onOpenChange, onSwipeStateChange, onPress, onClear,
}: Props) {
  const t = useTheme();
  const [swipe] = useState(createSwipe);
  const clearRef = useRef<View>(null);
  useEffect(() => {
    swipe.setCallbacks({ onOpenChange, onSwipeStateChange, onClear });
  }, [swipe, onOpenChange, onSwipeStateChange, onClear]);
  useEffect(() => swipe.syncOpen(open), [swipe, open]);
  useEffect(() => {
    if (Platform.OS !== 'web' || open) return;
    const button = clearRef.current as unknown as HTMLElement | null;
    if (button && button.ownerDocument.activeElement === button) button.blur();
  }, [open]);
  useEffect(() => swipe.dispose, [swipe]);

  return (
    <View
      style={[styles.container, Platform.OS === 'web' && webTouchStyle]}
      onLayout={(e) => swipe.setRowWidth(e.nativeEvent.layout.width)}
      {...swipe.panHandlers}
    >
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
        ref={clearRef}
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
        <View style={styles.actionContent}>
          <Text numberOfLines={1} adjustsFontSizeToFit style={[styles.actionLabel, { color: t.statusDark ? '#000' : '#fff' }]}>Clear</Text>
        </View>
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
    left: 0,
    right: 0,
    alignItems: 'flex-end',
  },
  actionContent: {
    width: ACTION_WIDTH,
    height: '100%',
    paddingHorizontal: 8,
    justifyContent: 'center',
    alignItems: 'center',
  },
  actionLabel: { fontSize: 15, fontWeight: '600' },
});
