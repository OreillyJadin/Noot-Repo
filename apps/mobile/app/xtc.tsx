// X2 Cancel Session (Tutor) — ported from screens-changes.jsx (XTutorCancel).
// Student always gets a 100% refund; this screen records the cancellation and
// offers proposing a reschedule instead. "Propose a reschedule
// instead" → Propose Reschedule (X3). "Cancel & refund" confirms, then Done → Home.
import React, { useEffect, useState } from 'react';
import { View, Text, StyleSheet, Alert } from 'react-native';
import { useRouter } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Screen, NavTop, Body, ActionBar, Button, Card, Avatar, Ic, H1, Sub, HeroIcon, useTheme } from '@noot/ui';
import { api } from '@noot/core';
import { useApp, type BookingDraft } from '../lib/store';
import { DAYS, type Tutor } from '../lib/data';
import { NoSession } from '../lib/NoSession';
import { useCounterpart } from '../lib/useCounterpart';
import { sessionDayAndTime } from '../lib/formatSessionTime';
import { draftFromBooking } from '../lib/bookingDraft';

function money(n: number): string {
  return '$' + n.toFixed(2).replace('.00', '');
}

function sessionFacts(booking: BookingDraft, tutor: Tutor) {
  const dayObj = DAYS.find((d) => d.i === booking.dayIndex) ?? DAYS[1]!;
  const slot = booking.slot ?? '3:00 PM';
  const course = booking.course ?? tutor.courses[0]![0];
  const courseRow = tutor.courses.find((c) => c[0] === course) ?? tutor.courses[0]!;
  const lengthMin = booking.lengthMin ?? 60;
  const gross = booking.price ?? courseRow[2] * (lengthMin / 60);
  return { dayObj, slot, course, gross };
}

function baseCost(booking: BookingDraft, tutor: Tutor): number {
  return sessionFacts(booking, tutor).gross;
}

// Recap strip reused across the exceptions screens (inlined per-file — see PORTING_GUIDE).
function SessionStrip({ booking, tutor, who, studentName }: { booking: BookingDraft; tutor: Tutor; who: 'student' | 'tutor'; studentName: string }) {
  const t = useTheme();
  const f = sessionFacts(booking, tutor);
  const sessionTime = sessionDayAndTime(booking.scheduledAt, { day: f.dayObj.label, time: f.slot });
  const name = who === 'tutor' ? studentName : tutor.name;
  const sub = who === 'tutor' ? f.course : `${f.course} · ${tutor.year}`;
  return (
    <Card flat style={{ padding: 12, flexDirection: 'row', alignItems: 'center', gap: 12, backgroundColor: t.surfaceAlt }}>
      <Avatar size={42} label={who === 'tutor' ? studentName[0] : undefined} uri={who === 'tutor' ? null : tutor.avatarUrl} />
      <View style={{ flex: 1 }}>
        <Text style={{ fontSize: 15, fontWeight: '600', color: t.text }}>{name}</Text>
        <Text style={{ fontSize: 13, color: t.text3 }}>{sub}</Text>
      </View>
      <View style={{ alignItems: 'flex-end' }}>
        <Text style={{ fontSize: 13, fontWeight: '600', color: t.text }}>{sessionTime.day}</Text>
        <Text style={{ fontSize: 12, color: t.text3 }}>{sessionTime.time}</Text>
      </View>
    </Card>
  );
}

export default function XTutorCancel() {
  const { booking } = useApp();
  if (!booking.tutor) return <NoSession />;
  return <XTutorCancelInner />;
}

function XTutorCancelInner() {
  const t = useTheme();
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { booking, patchBooking } = useApp();
  const student = useCounterpart(booking.studentId);
  const tutor = booking.tutor!;
  const cost = baseCost(booking, tutor);
  const [done, setDone] = useState(false);
  const [busy, setBusy] = useState(false);
  const [stoppingSeries, setStoppingSeries] = useState(false);
  const [cancelsThisMonth, setCancelsThisMonth] = useState<number | null>(null);
  const canStopSeries = !!booking.seriesId && !!booking.seriesWeeks &&
    (booking.seriesStatus === 'pending' || booking.seriesStatus === 'active');

  const stopSeries = () => Alert.alert(
    'Stop weekly sessions?',
    "Future weeks won't be booked. Sessions already booked stay on your calendar. Cancel them separately if needed.",
    [
      { text: 'Keep series', style: 'cancel' },
      {
        text: 'Stop weekly sessions',
        style: 'destructive',
        onPress: () => {
          void (async () => {
            setStoppingSeries(true);
            try {
              await api.bookings.stopSeries(booking.seriesId!);
              patchBooking({ seriesStatus: 'stopped' });
              if (booking.bookingId) {
                const refreshed = await api.bookings.get(booking.bookingId);
                if (refreshed) patchBooking(draftFromBooking(refreshed));
              }
            } catch (error) {
              Alert.alert('Could not stop weekly sessions', error instanceof Error ? error.message : 'Please try again.');
            } finally {
              setStoppingSeries(false);
            }
          })();
        },
      },
    ],
  );

  useEffect(() => {
    let active = true;
    api.bookings
      .myTutorCancelCount30d()
      .then((count) => {
        if (active) setCancelsThisMonth(count);
      })
      .catch(() => {
        if (active) setCancelsThisMonth(null);
      });
    return () => {
      active = false;
    };
  }, []);

  async function onConfirmCancel() {
    if (!booking.bookingId) {
      setDone(true);
      return;
    }
    try {
      setBusy(true);
      await api.bookings.cancel(booking.bookingId);
      setDone(true);
    } catch (e) {
      Alert.alert('Could not cancel session', e instanceof Error ? e.message : 'Please try again.');
    } finally {
      setBusy(false);
    }
  }

  if (done) {
    return (
      <Screen>
        <View style={{ height: insets.top, flexShrink: 0 }} />
        <Body pad={24}>
          <View style={styles.doneWrap}>
            <HeroIcon name="check" size={72} />
            <H1 style={{ fontSize: 25, marginTop: 20 }}>Session cancelled</H1>
            <Sub style={{ marginTop: 10, maxWidth: 260, textAlign: 'center' }}>
              {student.first} has been fully refunded {money(cost)}. The cancellation is recorded for admin review.
            </Sub>
          </View>
        </Body>
        <ActionBar>
          <Button kind="secondary" full label="Done" onPress={() => router.replace('/home')} />
        </ActionBar>
      </Screen>
    );
  }

  return (
    <Screen>
      <NavTop onBack={() => router.back()} title="Cancel session" />
      <Body pad={20}>
        <SessionStrip booking={booking} tutor={tutor} who="tutor" studentName={student.name} />
        {canStopSeries ? (
          <Card style={{ marginTop: 14, padding: 14, gap: 10 }}>
            <Text style={{ fontSize: 14, fontWeight: '600', color: t.text }}>
              Weekly · week {(booking.seriesIndex ?? 0) + 1} of {booking.seriesWeeks}
            </Text>
            <Button kind="secondary" full label="Stop weekly sessions" disabled={stoppingSeries} onPress={stopSeries} />
          </Card>
        ) : null}

        <Card style={{ marginTop: 16, padding: 16 }}>
          <View style={[styles.rowBetween, { marginBottom: 10 }]}>
            <Text style={{ fontSize: 14, color: t.text2 }}>{student.first} is refunded</Text>
            <Text style={{ fontSize: 14, fontWeight: '700', color: t.good }}>{money(cost)} · 100%</Text>
          </View>
          <View style={styles.rowBetween}>
            <Text style={{ fontSize: 14, color: t.text2 }}>You earn</Text>
            <Text style={{ fontSize: 14, fontWeight: '600', color: t.text3 }}>{money(0)}</Text>
          </View>
        </Card>

        <Card flat style={{ marginTop: 12, padding: 14, backgroundColor: t.accentWeak, borderWidth: 1, borderColor: t.accentBorder }}>
          <View style={styles.warnHead}>
            <Ic name="alert" size={17} color={t.accent} strokeWidth={1.9} />
            <Text style={{ fontSize: 14, fontWeight: '700', color: t.accentText }}>Cancellations are recorded</Text>
          </View>
          <Text style={{ fontSize: 13, color: t.text2, lineHeight: 19 }}>
            {cancelsThisMonth !== null ? (
              <>
                You&apos;ve cancelled{' '}
                <Text style={{ color: t.text, fontWeight: '700' }}>
                  {cancelsThisMonth} {cancelsThisMonth === 1 ? 'session' : 'sessions'}
                </Text>{' '}
                in the last 30 days.{' '}
              </>
            ) : null}
            Our team can review cancellations and no-shows. These counts do not automatically change your ranking or add penalties.
          </Text>
          <View style={styles.meterRow}>
            {[0, 1, 2].map((i) => (
              <View
                key={i}
                style={[
                  styles.meterBar,
                  { backgroundColor: i < Math.min(cancelsThisMonth ?? 0, 3) ? t.accent : t.surface2 },
                ]}
              />
            ))}
          </View>
        </Card>

        <Text style={{ fontSize: 13, color: t.text3, lineHeight: 19, marginTop: 14, paddingHorizontal: 2 }}>
          Can&apos;t make the time? Consider <Text style={{ color: t.accentText, fontWeight: '700' }}>proposing a reschedule</Text>{' '}
          instead — it keeps your payment and doesn&apos;t count against you.
        </Text>
      </Body>
      <ActionBar style={{ flexDirection: 'column', alignItems: 'stretch', gap: 8 }}>
        <Button kind="secondary" full label="Propose a reschedule instead" onPress={() => router.push('/xtr')} />
        <Button kind="primary" full label={`Cancel & refund ${student.first}`} disabled={busy} onPress={onConfirmCancel} />
      </ActionBar>
    </Screen>
  );
}

const styles = StyleSheet.create({
  doneWrap: { alignItems: 'center', paddingTop: 26 },
  rowBetween: { flexDirection: 'row', justifyContent: 'space-between' },
  warnHead: { flexDirection: 'row', alignItems: 'center', gap: 8, marginBottom: 8 },
  meterRow: { flexDirection: 'row', gap: 5, marginTop: 12 },
  meterBar: { flex: 1, height: 6, borderRadius: 3 },
});
