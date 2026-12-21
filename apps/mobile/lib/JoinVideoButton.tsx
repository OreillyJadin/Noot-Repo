import React, { useCallback, useState } from 'react';
import { Alert, Platform, Share, Text, View } from 'react-native';
import { useFocusEffect, useRouter } from 'expo-router';
import { api, type Booking } from '@noot/core';
import { Button, useTheme } from '@noot/ui';
import { useSessionClock } from './useSessionClock';
import { formatComputerEmailBody, formatComputerSharePayload, videoJoinState } from './videoSession';

async function composeComputerEmail(subject: string, message: string, url: string, roomName?: string | null): Promise<boolean> {
  if (Platform.OS === 'web') return false;
  try {
    const mail = await import('expo-mail-composer');
    if (!await mail.isAvailableAsync()) return false;
    if (Platform.OS === 'android') {
      const { Asset } = await import('expo-asset');
      // eslint-disable-next-line @typescript-eslint/no-require-imports
      const [banner] = await Asset.loadAsync(require('../../../supabase/assets/noot-banner.png'));
      if (!banner?.localUri) return false;
      await mail.composeAsync({ subject, body: message, attachments: [banner.localUri] });
    } else {
      const base = process.env.EXPO_PUBLIC_SUPABASE_URL;
      if (!base?.startsWith('https://')) return false;
      const bannerUrl = new URL('/storage/v1/object/public/email-assets/noot-banner.png', base).href;
      await mail.composeAsync({ subject, body: formatComputerEmailBody(url, bannerUrl, roomName), isHtml: true });
    }
    return true;
  } catch {
    return false;
  }
}

export function JoinVideoButton({ bookingId }: { bookingId: string }) {
  const t = useTheme();
  const router = useRouter();
  const now = useSessionClock();
  const [booking, setBooking] = useState<Booking | null>(null);
  const [loadFailed, setLoadFailed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [webShareMessage, setWebShareMessage] = useState('');
  const load = useCallback(async () => {
    const b = await api.bookings.get(bookingId);
    setBooking(b);
    setLoadFailed(!b);
  }, [bookingId]);
  useFocusEffect(useCallback(() => {
    let active = true;
    setBooking(null);
    setLoadFailed(false);
    setWebShareMessage('');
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
  const shareComputerLink = async () => {
    setBusy(true);
    setWebShareMessage('');
    try {
      const { url } = await api.bookings.joinVideo(bookingId, { device: 'computer', shortLink: true });
      const { title, subject, message } = formatComputerSharePayload(url, booking?.dailyRoomName);
      if (await composeComputerEmail(subject, message, url, booking?.dailyRoomName)) return;
      try {
        await Share.share({ title, message }, { subject });
      } catch (error) {
        if (Platform.OS !== 'web') throw error;
        setWebShareMessage(message);
      }
    } catch (error) {
      Alert.alert('Video session', error instanceof Error ? error.message : 'Unable to open your video session. Please try again.');
    } finally { setBusy(false); }
  };
  const confirmComputerShare = () => Alert.alert(
    'Send a computer access link',
    "To share your screen, send this private link to yourself and open it on your computer. Don't forward it to anyone else. It expires shortly after the session ends.",
    [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Continue', onPress: () => { void shareComputerLink(); } },
    ],
  );
  return (
    <View style={{ gap: 6, marginTop: 12 }}>
      <Button label={busy ? 'Opening…' : loadFailed ? 'Retry video details' : state.label}
        full kind="secondary" size="sm" disabled={busy || (!loadFailed && !state.enabled)} onPress={join} />
      {state.enabled && booking?.dailyRoomName ? (
        <View style={{ alignItems: 'flex-start', gap: 2 }}>
          <Text style={{ color: t.text3, fontSize: 12 }}>Meeting code: {booking.dailyRoomName.toUpperCase()}</Text>
          <Button
            label="Want to share your screen? Click here to forward a computer access link."
            kind="ghost"
            size="sm"
            disabled={busy}
            style={{ minHeight: 28, paddingHorizontal: 0, maxWidth: '100%' }}
            onPress={confirmComputerShare}
          />
          {webShareMessage ? <Text selectable style={{ color: t.text2 }}>{webShareMessage}</Text> : null}
        </View>
      ) : null}
    </View>
  );
}
