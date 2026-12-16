import React, { useEffect, useState } from 'react';
import { ActivityIndicator, StyleSheet, Text, View } from 'react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { SafeAreaView } from 'react-native-safe-area-context';
import { api, type Booking } from '@noot/core';
import { Button, useTheme } from '@noot/ui';
import { CallWhiteboard } from '../lib/CallWhiteboard';
import { DailyCallPanel, openDailyInBrowser } from '../lib/DailyCallPanel';
import { parseDailyCall, videoJoinState } from '../lib/videoSession';
import { useSessionClock } from '../lib/useSessionClock';

const JOIN_ERROR = 'Unable to open your video session. Please try again.';

export default function VideoCallScreen() {
  const { bookingId } = useLocalSearchParams<{ bookingId: string }>();
  const router = useRouter();
  const t = useTheme();
  return (
    <SafeAreaView style={[styles.screen, { backgroundColor: t.bg }]}>
      <View style={styles.header}>
        <Text style={[styles.title, { color: t.text }]}>Video session</Text>
        <Button label="Leave call" kind="secondary" size="sm" onPress={() => {
          if (router.canGoBack()) router.back();
          else router.replace('/sessions');
        }} />
      </View>
      {typeof bookingId === 'string' && bookingId ? <VideoCall key={bookingId} bookingId={bookingId} /> : (
        <Text style={{ color: t.text2 }}>{JOIN_ERROR}</Text>
      )}
    </SafeAreaView>
  );
}

function VideoCall({ bookingId }: { bookingId: string }) {
  const t = useTheme();
  const now = useSessionClock();
  const [booking, setBooking] = useState<Booking | null>(null);
  const [call, setCall] = useState<ReturnType<typeof parseDailyCall> | null>(null);
  const [error, setError] = useState('');
  const [attempt, setAttempt] = useState(0);
  const [showBoard, setShowBoard] = useState(false);
  const [callState, setCallState] = useState<'embedded' | 'browser' | 'failed'>('embedded');
  const [browserFailed, setBrowserFailed] = useState(false);

  useEffect(() => {
    let active = true;
    let room: string | null = null;
    void (async () => {
      try {
        const booking = await api.bookings.get(bookingId);
        if (!active) return;
        const state = videoJoinState(booking, Date.now());
        if (!booking || !state.enabled) {
          setError(booking ? state.label : JOIN_ERROR);
          return;
        }
        const { url } = await api.bookings.joinVideo(bookingId);
        const call = parseDailyCall(url, booking.dailyRoomName);
        if (!active) return;
        room = booking.dailyRoomName;
        setBooking(booking);
        setCall(call);
      } catch (err) {
        if (active) setError(err instanceof Error ? err.message : JOIN_ERROR);
      }
    })();
    const timer = setInterval(() => {
      if (!room) return;
      void api.bookings.get(bookingId).then((current) => {
        if (active) setBooking(current?.dailyRoomName === room ? current : null);
      }).catch(() => {});
    }, 30_000);
    return () => { active = false; clearInterval(timer); };
  }, [bookingId, attempt]);

  if (error) return (
    <View style={styles.message}>
      <Text style={{ color: t.text2 }}>{error}</Text>
      <Button label="Try again" kind="secondary" size="sm" onPress={() => { setError(''); setAttempt((n) => n + 1); }} />
    </View>
  );
  if (!call) return <View style={styles.message}><ActivityIndicator accessibilityLabel="Opening video session" /></View>;
  if (!videoJoinState(booking, now).enabled) {
    return <View style={styles.message}><Text style={{ color: t.text2 }}>This video session is no longer available.</Text></View>;
  }

  const openBrowser = async () => {
    setBrowserFailed(false);
    try {
      const opened = openDailyInBrowser(call.url);
      setCallState('browser');
      await opened;
    } catch {
      setBrowserFailed(true);
      setCallState(callState);
    }
  };
  return (
    <View style={styles.content}>
      <View style={[styles.video, { borderColor: t.text3 }]}>
        {call.simulated ? (
          <View style={styles.message}><Text style={{ color: t.text2 }}>Simulated call · video and audio unavailable</Text></View>
        ) : callState === 'embedded' ? (
          <DailyCallPanel url={call.url} onError={() => setCallState('failed')} />
        ) : (
          <View style={styles.message}>
            <Text style={{ color: t.text2 }}>
              {callState === 'browser' ? 'Continue your video call in the browser.' : 'Video couldn’t load here.'}
            </Text>
            <Button label="Open embedded video" kind="secondary" size="sm" onPress={() => setCallState('embedded')} />
          </View>
        )}
      </View>
      <View style={styles.controls}>
        <Button label={showBoard ? 'Hide whiteboard' : 'Open whiteboard'} kind="secondary" size="sm" onPress={() => setShowBoard(!showBoard)} />
        {!call.simulated && <Button label="Join in browser" kind="ghost" size="sm" onPress={() => { void openBrowser(); }} />}
      </View>
      {browserFailed && <Text accessibilityRole="alert" style={{ color: t.text2 }}>Could not open the browser. Check your browser settings and try again.</Text>}
      {showBoard && <CallWhiteboard bookingId={bookingId} />}
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, paddingHorizontal: 12, paddingBottom: 8, gap: 8 },
  header: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 },
  title: { fontSize: 18, fontWeight: '600', flex: 1 },
  content: { flex: 1, gap: 8 },
  video: { flex: 1, borderRadius: 8, borderWidth: 1, overflow: 'hidden' },
  controls: { flexDirection: 'row', flexWrap: 'wrap', gap: 4 },
  message: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 8, padding: 12 },
});
