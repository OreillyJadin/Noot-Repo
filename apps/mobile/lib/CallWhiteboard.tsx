import React, { useCallback, useRef, useState } from 'react';
import { Platform, Pressable, StyleSheet, Text, View, type GestureResponderEvent, type ViewStyle } from 'react-native';
import { useFocusEffect } from 'expo-router';
import Svg, { Circle, Polyline } from 'react-native-svg';
import { api, WHITEBOARD_COLORS, type WhiteboardColor, type WhiteboardDrawing, type WhiteboardStroke } from '@noot/core';
import { Button, useTheme } from '@noot/ui';
import { appendPoint, createStrokeSaveQueue, mergeStrokes, settlePendingStroke, type PendingStroke } from './whiteboardDrawing';

const colors = { ink: '#202324', blue: '#1758b4', red: '#ac242d' };
const labels = { ink: 'Black', blue: 'Blue', red: 'Red' };
const touchStyle: ViewStyle & { touchAction: 'none' } = { touchAction: 'none' };
const paperRatio = 4 / 3;

function Mark({ drawing, width, height }: { drawing: WhiteboardDrawing; width: number; height: number }) {
  const { color, points } = drawing;
  if (points.length === 2) {
    return <Circle cx={points[0]! * width} cy={points[1]! * height} r={1.5} fill={colors[color]} />;
  }
  const path = points.map((n, i) => n * (i % 2 === 0 ? width : height)).join(' ');
  return <Polyline points={path} fill="none" stroke={colors[color]} strokeWidth={3} strokeLinecap="round" strokeLinejoin="round" />;
}

export function CallWhiteboard({ bookingId }: { bookingId: string }) {
  const t = useTheme();
  const [space, setSpace] = useState({ width: 0, height: 0 });
  const width = Math.min(space.width, space.height * paperRatio);
  const size = { width, height: width / paperRatio };
  const [color, setColor] = useState<WhiteboardColor>('ink');
  const [strokes, setStrokes] = useState<WhiteboardStroke[]>([]);
  const [ink, setInk] = useState<WhiteboardDrawing | null>(null);
  const [pending, setPending] = useState<PendingStroke[]>([]);
  const [saveInOrder] = useState(createStrokeSaveQueue);
  const [connected, setConnected] = useState(false);
  const [loaded, setLoaded] = useState(false);
  const [failedAttempt, setFailedAttempt] = useState<number | null>(null);
  const [sendFailed, setSendFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const drawing = useRef<WhiteboardDrawing | null>(null);
  const nextLocalId = useRef(0);

  useFocusEffect(useCallback(() => {
    let active = true;
    let generation = 0;
    const refresh = async () => {
      const request = ++generation;
      try {
        const snapshot = await api.callWhiteboard.list(bookingId);
        if (!active || request !== generation) return;
        setStrokes((current) => mergeStrokes(current, snapshot));
        setLoaded(true);
        setFailedAttempt(null);
      } catch {
        if (active && request === generation) setFailedAttempt(attempt);
      }
    };
    const unsubscribe = api.callWhiteboard.subscribe(bookingId, (stroke) => {
      if (active) setStrokes((current) => mergeStrokes(current, [stroke]));
    }, (online) => {
      if (!active) return;
      setConnected(online);
      if (online) void refresh();
    });
    void refresh();
    return () => { active = false; unsubscribe(); };
  }, [bookingId, attempt]));

  const add = ({ nativeEvent: { locationX, locationY } }: GestureResponderEvent) => {
    if (!drawing.current) return;
    const points = appendPoint(drawing.current.points, locationX, locationY, size.width, size.height);
    if (points === drawing.current.points) return;
    drawing.current = { color: drawing.current.color, points };
    setInk(drawing.current);
  };
  const finish = async () => {
    const completed = drawing.current;
    drawing.current = null;
    setInk(null);
    if (!completed?.points.length) return;
    const localId = nextLocalId.current++;
    setPending((current) => [...current, { localId, drawing: completed }]);
    try {
      const stroke = await saveInOrder(() => api.callWhiteboard.draw(bookingId, completed));
      setStrokes((current) => mergeStrokes(current, [stroke]));
    } catch {
      setSendFailed(true);
    } finally {
      setPending((current) => settlePendingStroke(current, localId));
    }
  };

  return (
    <View style={styles.board}>
      <View style={styles.toolbar}>
        <Text style={[styles.title, { color: t.text }]}>Whiteboard</Text>
        {WHITEBOARD_COLORS.map((pen) => (
          <Pressable key={pen} accessibilityRole="button" accessibilityLabel={`${labels[pen]} pen`}
            accessibilityState={{ selected: color === pen }} onPress={() => setColor(pen)}
            style={[styles.pen, { borderColor: color === pen ? t.text : 'transparent' }]}>
            <View style={[styles.swatch, { backgroundColor: colors[pen] }]} />
          </Pressable>
        ))}
      </View>
      <View style={styles.paperSpace} onLayout={({ nativeEvent: { layout: { width, height } } }) => setSpace({ width, height })}>
        <View style={[styles.paper, size]}>
          <View style={StyleSheet.absoluteFill} pointerEvents="none">
            <Svg width={size.width} height={size.height}>
              {strokes.map((stroke) => <Mark key={stroke.id} drawing={stroke} {...size} />)}
              {pending.map(({ localId, drawing }) => <Mark key={`pending-${localId}`} drawing={drawing} {...size} />)}
              {ink && <Mark drawing={ink} {...size} />}
            </Svg>
          </View>
          <View
            accessible accessibilityLabel="Shared drawing canvas"
            style={[StyleSheet.absoluteFill, Platform.OS === 'web' && touchStyle]}
            onStartShouldSetResponder={() => loaded}
            onResponderGrant={(event) => {
              setSendFailed(false);
              drawing.current = { color, points: [] };
              add(event);
            }}
            onResponderMove={add}
            onResponderRelease={() => { void finish(); }}
            onResponderTerminate={() => { drawing.current = null; setInk(null); }}
          />
        </View>
      </View>
      {failedAttempt === attempt ? (
        <Button label="Retry whiteboard" kind="ghost" size="sm" onPress={() => {
          setConnected(false);
          setAttempt((n) => n + 1);
        }} />
      ) : (
        <Text accessibilityLiveRegion="polite" style={{ color: t.text2, fontSize: 12 }}>
          {sendFailed ? 'Stroke wasn’t shared. Try drawing it again.' : !loaded ? 'Loading whiteboard…'
            : !connected ? 'Reconnecting whiteboard…' : 'Strokes are shared when you lift your finger.'}
        </Text>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  board: { flex: 1, minHeight: 0, gap: 4 },
  toolbar: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  title: { flex: 1, fontSize: 16, fontWeight: '600' },
  pen: { width: 36, height: 36, borderRadius: 18, borderWidth: 2, alignItems: 'center', justifyContent: 'center' },
  swatch: { width: 20, height: 20, borderRadius: 10 },
  paperSpace: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  paper: { overflow: 'hidden', borderRadius: 8, backgroundColor: '#fff' },
});
