import React, { useCallback, useState } from 'react';
import { Alert, Text, View } from 'react-native';
import { useFocusEffect, useRouter } from 'expo-router';
import { api, type Booking } from '@noot/core';
import { Button, useTheme } from '@noot/ui';
import { useSessionClock } from './useSessionClock';
import { videoJoinState } from './videoSession';

export function JoinVideoButton({ bookingId }: { bookingId: string }) {
  const t = useTheme();
  const router = useRouter();
  const now = useSessionClock();
  const [booking, setBooking] = useState<Booking | null>(null);
  const [loadFailed, setLoadFailed] = useState(false);
  const [busy, setBusy] = useState(false);
  const load = useCallback(async () => {
    const b = await api.bookings.get(bookingId);
    setBooking(b);
    setLoadFailed(!b);
  }, [bookingId]);
  useFocusEffect(useCallback(() => {
    let active = true;
    setBooking(null);
    setLoadFailed(false);
    const refresh = () => api.bookings.get(bookingId).then((b) => {
      if (active) { setBooking(b); setLoadFailed(!b); }
    }).catch(() => { if (active) setLoadFailed(true); });
    void refresh();
    const timer = setInterval(refresh, 30_000);
    return () => { active = false; clearInterval(timer); };
  }, [bookingId]));
  const state = videoJoinState(booking, now);
  const join = async () => {
    setBusy(true);
    try {
      if (loadFailed) { await load(); return; }
      router.push({ pathname: '/video_call', params: { bookingId } });
    } catch (error) {
      Alert.alert('Video session', error instanceof Error ? error.message : 'Unable to open your video session. Please try again.');
    } finally { setBusy(false); }
  };
  const emailComputerLink = async () => {
    setBusy(true);
    try {
      await api.bookings.emailVideoLink(bookingId);
      Alert.alert('Link sent', 'Link sent to your Noot email. Open it on your computer.');
    } catch {
      Alert.alert('Couldn’t send your link', 'Try again or join from your phone.');
    } finally { setBusy(false); }
  };
  const available = !loadFailed && state.enabled;
  return (
    <View style={{ gap: 6, marginTop: 12 }}>
      {available ? <>
        <Text style={{ color: t.text2, fontSize: 12 }}>Email yourself a private link to join on a computer.</Text>
        <Button label={busy ? 'Sending link…' : state.label}
          full kind="primary" size="sm" disabled={busy} onPress={emailComputerLink} />
        <Button label="Join quickly from your phone"
          full kind="secondary" size="sm" disabled={busy} onPress={join} />
        {booking?.dailyRoomName ? (
          <Text style={{ color: t.text3, fontSize: 12 }}>Meeting code: {booking.dailyRoomName.toUpperCase()}</Text>
        ) : null}
      </> : (
        <Button label={loadFailed ? (busy ? 'Loading…' : 'Retry video details') : state.label}
          full kind="secondary" size="sm" disabled={busy || !loadFailed} onPress={join} />
      )}
    </View>
  );
}
