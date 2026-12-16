// X3 Propose Reschedule — ported from screens-changes.jsx (XReschedulePropose).
// Day/time picker mirrors B3's day-scroller + slot-grid pattern. Sending a request
// keeps payment unchanged and hands off to the other party's Accept/Decline view (X4).
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { View, Text, ScrollView, Pressable, StyleSheet, Alert } from 'react-native';
import { useFocusEffect, useRouter } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Screen, NavTop, Body, ActionBar, Button, Card, Ic, H1, Sub, Label, HeroIcon, useTheme } from '@noot/ui';
import { tryCampusSlotISO, api, studentCancelRefundPercent, type BusyTime, type TutorAvailability } from '@noot/core';
import { LateCancelFeeWaiver } from '../lib/LateCancelFeeWaiver';
import { useSessionClock } from '../lib/useSessionClock';
import { useApp, type BookingDraft } from '../lib/store';
import { DAYS } from '../lib/data';
import { bookedSlots, bookingBusyRange, slotsFromWindows } from '../lib/availability';
import { useBookableDays } from '../lib/useBookableDays';
import { useMe } from '../lib/useMe';
import { useCounterpart } from '../lib/useCounterpart';
import { errText } from '../lib/errText';
import { formatSessionTime } from '../lib/formatSessionTime';

function sessionFacts(booking: BookingDraft) {
  const dayObj = DAYS.find((d) => d.i === booking.dayIndex) ?? DAYS[1]!;
  const slot = booking.slot ?? '3:00 PM';
  return { dayObj, slot };
}

export default function XReschedulePropose() {
  const t = useTheme();
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { booking, role } = useApp();
  const { me } = useMe();
  const student = useCounterpart(role === 'tutor' ? booking.studentId : undefined);
  const otherFirst = role === 'tutor' ? student.first : booking.tutor?.name.split(' ')[0] ?? 'your tutor';
  const availabilityTutorId = role === 'tutor' ? me?.id : booking.tutorId ?? booking.tutor?.id;
  const [windows, setWindows] = useState<TutorAvailability[]>([]);
  const [slotsLoading, setSlotsLoading] = useState(true);
  const [busy, setBusy] = useState<BusyTime[]>([]);
  const [busyLoading, setBusyLoading] = useState(true);
  const [dayKey, setDayKey] = useState<string>();
  const [pickedSlot, setSlot] = useState<string | null>(null);
  const [sentAt, setSentAt] = useState<string>();
  const [waiveLateFee, setWaiveLateFee] = useState(false);
  const now = useSessionClock();
  const days = useBookableDays(now);
  const refundPercent = studentCancelRefundPercent(
    booking.scheduledAt ? (Date.parse(booking.scheduledAt) - now) / 3600_000 : Infinity,
    booking.lockedRefundPercent ?? null,
  );
  const canWaive = role === 'tutor' && refundPercent < 100;
  const length = booking.lengthMin ?? 60;
  const slots = useMemo(() => slotsFromWindows(windows, length, new Date(now), 0, days), [windows, length, now, days]);
  const booked = useMemo(() => bookedSlots(slots, busy, days, length), [slots, busy, days, length]);
  const didInitialSnap = useRef(false);
  const busyRange = useMemo(() => bookingBusyRange(days), [days]);

  useEffect(() => {
    if (!availabilityTutorId) {
      setWindows([]);
      setSlotsLoading(false);
      return;
    }
    let active = true;
    setSlotsLoading(true);
    api.tutors
      .getAvailability(availabilityTutorId)
      .then((windows) => {
        if (!active) return;
        setWindows(windows);
      })
      .catch(() => { if (active) setWindows([]); })
      .finally(() => { if (active) setSlotsLoading(false); });
    return () => { active = false; };
  }, [availabilityTutorId]);

  useFocusEffect(useCallback(() => {
    if (!availabilityTutorId) {
      setBusy([]);
      setBusyLoading(false);
      return;
    }
    let active = true;
    setBusyLoading(true);
    api.tutors
      .getBusyTimes(availabilityTutorId, busyRange.from, busyRange.to, booking.bookingId)
      .then((ranges) => { if (active) setBusy(ranges); })
      .catch(() => { if (active) setBusy([]); })
      .finally(() => { if (active) setBusyLoading(false); });
    return () => { active = false; };
  }, [availabilityTutorId, booking.bookingId, busyRange]));

  useEffect(() => {
    if (!availabilityTutorId || slotsLoading || busyLoading || didInitialSnap.current) return;
    didInitialSnap.current = true;
    const first = days.find((d) =>
      (slots[d.i] ?? []).some((s) => !booked[d.i]?.has(s)),
    );
    if (first) setDayKey(first.key);
  }, [availabilityTutorId, booked, busyLoading, days, slots, slotsLoading]);

  const f = sessionFacts(booking);
  const dayObj = days.find((d) => d.key === dayKey) ?? days[0]!;
  const daySlots = slots[dayObj.i] ?? [];
  const dayBooked = booked[dayObj.i] ?? new Set<string>();
  const slot = dayObj.key === dayKey && pickedSlot && daySlots.includes(pickedSlot) && !dayBooked.has(pickedSlot)
    ? pickedSlot : null;
  useEffect(() => {
    if (!slotsLoading && !busyLoading && pickedSlot && !slot) setSlot(null);
  }, [busyLoading, pickedSlot, slot, slotsLoading]);
  const proposedAt = slot ? tryCampusSlotISO(dayObj.date, slot) : undefined;

  const send = async () => {
    if (!proposedAt || busyLoading) return;
    // Reached via the dev launcher with no real booking — keep the demo behavior.
    if (!booking.bookingId) {
      setSentAt(proposedAt);
      return;
    }
    try {
      await api.bookings.reschedule({
        bookingId: booking.bookingId,
        action: 'propose',
        newScheduledAt: proposedAt,
        waiveLateFee: canWaive && waiveLateFee,
      });
      setSentAt(proposedAt);
    } catch (e) {
      Alert.alert('Could not send request', errText(e, 'Please try again.'));
    }
  };

  if (sentAt) {
    return (
      <Screen>
        <View style={{ height: insets.top, flexShrink: 0 }} />
        <Body pad={24}>
          <View style={styles.doneWrap}>
            <HeroIcon name="clock" size={72} />
            <H1 style={{ fontSize: 24, marginTop: 20 }}>Request sent to {otherFirst}</H1>
            <Sub style={{ marginTop: 10, maxWidth: 260, textAlign: 'center' }}>
              They will get a notification to accept or decline your new time. Payment stays unchanged.
            </Sub>
          </View>
          <Card style={{ marginTop: 24, padding: 16 }}>
            <View style={styles.compareRow}>
              <View style={{ flex: 1 }}>
                <Text style={[styles.compareLabel, { color: t.text3 }]}>From</Text>
                <Text style={[styles.compareOld, { color: t.text3 }]}>
                  {booking.scheduledAt ? formatSessionTime(booking.scheduledAt) : `${f.dayObj.label} · ${f.slot}`}
                </Text>
              </View>
              <Ic name="arrow" size={18} color={t.accent} strokeWidth={2} />
              <View style={{ flex: 1, alignItems: 'flex-end' }}>
                <Text style={[styles.compareLabel, { color: t.text3 }]}>Proposed</Text>
                <Text style={{ fontSize: 14, fontWeight: '700', color: t.text }}>
                  {formatSessionTime(sentAt)}
                </Text>
              </View>
            </View>
          </Card>
        </Body>
        <ActionBar>
          <Button kind="primary" full label="Done" onPress={() => router.replace(role === 'tutor' ? '/tutor_home' : '/sessions')} />
        </ActionBar>
      </Screen>
    );
  }

  return (
    <Screen>
      <NavTop onBack={() => router.back()} title="Propose a new time" />
      <Body pad={20}>
        <Card flat style={{ padding: 12, backgroundColor: t.surfaceAlt, flexDirection: 'row', alignItems: 'center', gap: 10 }}>
          <Ic name="cal" size={17} color={t.text3} strokeWidth={1.8} />
          <Text style={{ fontSize: 13, color: t.text2 }}>
            Current:{' '}
            <Text style={{ color: t.text, fontWeight: '700' }}>
              {booking.scheduledAt ? formatSessionTime(booking.scheduledAt) : `${f.dayObj.label} · ${f.slot}`}
            </Text>
          </Text>
        </Card>

        <Label style={{ fontSize: 13, marginTop: 20, marginBottom: 10 }}>Pick a new day</Label>
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.dayRow}>
          {days.map((d) => {
            const has = !!(slots[d.i] && slots[d.i]!.length);
            const on = dayObj.key === d.key;
            return (
              <Pressable
                key={d.key}
                disabled={!has}
                onPress={() => {
                  didInitialSnap.current = true;
                  setDayKey(d.key);
                  setSlot(null);
                }}
                style={[
                  styles.dayCell,
                  { backgroundColor: on ? t.accent : t.surface, borderColor: on ? t.accent : t.border, opacity: has ? 1 : 0.4 },
                ]}
              >
                <Text style={{ fontSize: 11, fontWeight: '600', color: on ? t.onAccent : t.text3 }}>
                  {d.i === 0 ? 'Today' : d.dow}
                </Text>
                <Text style={{ fontSize: 19, fontWeight: '700', color: on ? t.onAccent : t.text, marginTop: 2 }}>{d.dom}</Text>
              </Pressable>
            );
          })}
        </ScrollView>

        <Label style={{ fontSize: 13, marginTop: 18, marginBottom: 10 }}>Available times · {dayObj.label}</Label>
        <View style={styles.slotGrid}>
          {daySlots.map((s) => {
            const isBooked = dayBooked.has(s);
            const on = slot === s && !isBooked;
            return (
              <Pressable
                key={s}
                disabled={isBooked}
                accessibilityLabel={isBooked ? `${s}, booked` : s}
                accessibilityState={{ disabled: isBooked }}
                onPress={() => { setDayKey(dayObj.key); setSlot(s); }}
                style={[
                  styles.slotCell,
                  {
                    backgroundColor: isBooked ? t.surface2 : on ? t.accent : t.surface,
                    borderColor: isBooked ? t.border : on ? t.accent : t.borderStrong,
                  },
                ]}
              >
                <Text
                  style={{
                    fontSize: 14,
                    fontWeight: '600',
                    color: isBooked ? t.text3 : on ? t.onAccent : t.text,
                    textDecorationLine: isBooked ? 'line-through' : 'none',
                  }}
                >
                  {s}
                </Text>
                {isBooked ? <Text style={{ fontSize: 10.5, color: t.text3 }}>Booked</Text> : null}
              </Pressable>
            );
          })}
        </View>
        {canWaive ? <LateCancelFeeWaiver feePercent={100 - refundPercent} waived={waiveLateFee} onChange={setWaiveLateFee} /> : null}
        {daySlots.length === 0 ? (
          <Text style={{ fontSize: 13, color: t.text3, paddingVertical: 4 }}>
            {slotsLoading || busyLoading ? 'Loading availability…' : 'No open times this day — try another.'}
          </Text>
        ) : null}
      </Body>
      <ActionBar>
        <Button
          kind="primary"
          full
          disabled={!proposedAt || busyLoading}
          label={slot ? `Send request to ${otherFirst}` : 'Pick a time'}
          onPress={send}
        />
      </ActionBar>
    </Screen>
  );
}

const styles = StyleSheet.create({
  doneWrap: { alignItems: 'center', paddingTop: 24 },
  compareRow: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  compareLabel: { fontSize: 12, marginBottom: 3 },
  compareOld: { fontSize: 14, textDecorationLine: 'line-through' },
  dayRow: { flexDirection: 'row', gap: 8, paddingVertical: 2 },
  dayCell: { width: 58, paddingVertical: 10, borderRadius: 14, alignItems: 'center', borderWidth: 1.5 },
  slotGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  slotCell: { width: '31%', minHeight: 58, paddingVertical: 8, alignItems: 'center', justifyContent: 'center', gap: 1, borderRadius: 13, borderWidth: 1.5 },
});
