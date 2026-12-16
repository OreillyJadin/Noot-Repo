// B3 Select Session — ported from screens-booking2.jsx (B3).
// Course, day/time, length, a required focus tag, an auto-drafted intro message,
// meeting spot. Saves the draft into useApp().booking
// and continues to payment.
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { View, Text, ScrollView, TextInput, Pressable, Modal, StyleSheet, type StyleProp, type ViewStyle } from 'react-native';
import { useFocusEffect, useRouter } from 'expo-router';
import { KeyboardAvoidingView } from 'react-native-keyboard-controller';
import {
  Screen,
  NavTop,
  Body,
  ActionBar,
  Button,
  Card,
  Avatar,
  Ic,
  Label,
  ListSection,
  useTheme,
  type IconName,
} from '@noot/ui';
import { campusDayKey, tryCampusSlotISO, MIN_BOOKING_LEAD_HOURS, api, type BusyTime, type TutorAvailability, type TutoringLocation } from '@noot/core';
import { useApp } from '../lib/store';
import { useMe, firstName } from '../lib/useMe';
import { bookedSlots, bookingBusyRange, slotsFromWindows } from '../lib/availability';
import { useBookableDays } from '../lib/useBookableDays';
import { useSessionClock } from '../lib/useSessionClock';
import { bookingMessageTemplate } from '../lib/bookingMessage';
import { defaultMeetingSpot, meetingSpotSections, OTHER_SPOT } from '../lib/meetingSpots';
import { NoSession } from '../lib/NoSession';
import { VerifiedBadge } from '../lib/VerifiedBadge';

// Keep in step with SESSION_LENGTHS in supabase/functions/_shared/booking.ts.
const LENGTHS: [number, string][] = [
  [30, '30 min'],
  [60, '1 hr'],
  [90, '1.5 hr'],
  [120, '2 hr'],
];

// Session focus tags (required) + auto-filled intro message templates.
const FOCUS_TAGS: [string, IconName][] = [
  ['General', 'chat'],
  ['Finish HW', 'edit'],
  ['Exam Study', 'cap'],
  ['Resume', 'doc'],
  ['Advising', 'user'],
];
// Not offered for now; kept (with their intro templates) so they can come back.
const HIDDEN_FOCUS_TAGS = new Set(['Resume', 'Advising']);
const VISIBLE_FOCUS_TAGS = FOCUS_TAGS.filter(([label]) => !HIDDEN_FOCUS_TAGS.has(label));

// Grades are verified per tutor (grades_verified_at); 0048 locks every course grade once set.
function gradeLabel(grade: string, verified: boolean): string {
  return verified ? `Grade ${grade} · verified` : `Grade ${grade} · self-reported`;
}

export default function B3() {
  const { booking } = useApp();
  if (!booking.tutor) return <NoSession />;
  return <B3Inner key={booking.tutor.id} />;
}

function B3Inner() {
  const t = useTheme();
  const router = useRouter();
  const { booking, patchBooking } = useApp();
  const { me } = useMe();
  const studentFirst = firstName(me, 'there');

  const tutor = booking.tutor!;
  // Real availability: the tutor's recurring weekly windows, mapped onto the 14-day
  // calendar (lib/availability). Empty until loaded / if the tutor has set none.
  const [windows, setWindows] = useState<TutorAvailability[]>([]);
  const [slotsLoading, setSlotsLoading] = useState(true);
  const [busy, setBusy] = useState<BusyTime[]>([]);
  const [busyLoading, setBusyLoading] = useState(true);

  const now = useSessionClock();
  const days = useBookableDays(now);
  const [dayKey, setDayKey] = useState(() => booking.selectedStartAt
    ? campusDayKey(booking.selectedStartAt)
    : days[booking.dayIndex ?? 0]?.key);
  const [pickedSlot, setSlot] = useState<string | null>(booking.slot ?? null);
  const [length, setLength] = useState<number>(booking.lengthMin ?? 60);
  const slots = useMemo(
    () => slotsFromWindows(windows, length, new Date(now), MIN_BOOKING_LEAD_HOURS * 60, days),
    [windows, length, now, days],
  );
  const booked = useMemo(() => bookedSlots(slots, busy, days, length), [slots, busy, days, length]);
  const hasWeeklySlots = days.some(
    (d) => (slots[d.i]?.length ?? 0) > 0,
  );
  const didInitialSnap = useRef(false);
  const [course, setCourse] = useState<string>(booking.course ?? tutor.courses[0]![0]);
  const [courseOpen, setCourseOpen] = useState(false);
  const [spotOpen, setSpotOpen] = useState(false);
  const [locations, setLocations] = useState<TutoringLocation[]>([]);
  const [spotsLoading, setSpotsLoading] = useState(true);
  const [tag, setTag] = useState<string | null>(
    // A draft carried over from an older booking may hold a focus that is no longer offered.
    booking.tag && !HIDDEN_FOCUS_TAGS.has(booking.tag) ? booking.tag : null,
  );
  const [customMessage, setCustomMessage] = useState<string | null>(
    booking.messageEdited ? booking.message ?? null : null,
  );
  const [bookingHistory, setBookingHistory] = useState<boolean | 'error' | null>(null);
  const [historyAttempt, setHistoryAttempt] = useState(0);
  const tutorFirst = tutor.name.split(' ')[0];

  const [sessionType, setSessionType] = useState<'in_person' | 'video'>(booking.sessionType ?? 'in_person');
  const [spot, setSpot] = useState<string | null>(
    booking.location?.startsWith('Online') ? null : booking.location ?? null,
  );
  const busyRange = useMemo(() => bookingBusyRange(days), [days]);

  useEffect(() => {
    let active = true;
    api.bookings.hasPreviousWithTutor(tutor.id)
      .then((hasPrevious) => { if (active) setBookingHistory(hasPrevious); })
      .catch(() => { if (active) setBookingHistory('error'); });
    return () => { active = false; };
  }, [tutor.id, historyAttempt]);

  // Load the tutor's real weekly availability.
  useEffect(() => {
    let active = true;
    setSlotsLoading(true);
    api.tutors
      .getAvailability(tutor.id)
      .then((fetchedWindows) => {
        if (!active) return;
        setWindows(fetchedWindows);
      })
      .catch(() => { if (active) setWindows([]); })
      .finally(() => { if (active) setSlotsLoading(false); });
    return () => { active = false; };
  }, [tutor.id]);

  useFocusEffect(useCallback(() => {
    let active = true;
    setBusyLoading(true);
    api.tutors
      .getBusyTimes(tutor.id, busyRange.from, busyRange.to)
      .then((ranges) => { if (active) setBusy(ranges); })
      .catch(() => { if (active) setBusy([]); })
      .finally(() => { if (active) setBusyLoading(false); });
    return () => { active = false; };
  }, [tutor.id, busyRange]));

  useEffect(() => {
    if (slotsLoading || busyLoading || didInitialSnap.current) return;
    didInitialSnap.current = true;
    if (booking.dayIndex != null && days.some((d) => d.key === dayKey)) return;
    const first = days.find((d) =>
      (slots[d.i] ?? []).some((s) => !booked[d.i]?.has(s)),
    );
    if (first) setDayKey(first.key);
  }, [booking.dayIndex, booked, busyLoading, dayKey, days, slots, slotsLoading]);

  useEffect(() => {
    let active = true;
    api.locations
      .list()
      .then((fetchedLocations) => {
        if (!active) return;
        setLocations(fetchedLocations);
        setSpot((current) => current ?? defaultMeetingSpot(fetchedLocations));
      })
      .catch(() => {
        if (!active) return;
        setLocations([]);
        setSpot((current) => current ?? defaultMeetingSpot([]));
      })
      .finally(() => { if (active) setSpotsLoading(false); });
    return () => { active = false; };
  }, []);

  const pickTag = (newTag: string) => {
    setTag(newTag);
    if (customMessage?.trim() === '') setCustomMessage(null);
  };

  const courseEntry = tutor.courses.find((c) => c[0] === course) ?? tutor.courses[0]!;
  const rate = courseEntry[2];
  const cost = ((rate * length) / 60).toFixed(2).replace(/\.00$/, '');
  const dayObj = days.find((d) => d.key === dayKey) ?? days[0]!;
  const daySlots = slots[dayObj.i] ?? [];
  const dayBooked = booked[dayObj.i] ?? new Set<string>();
  const fullyBooked = daySlots.length > 0 && daySlots.every((s) => dayBooked.has(s));
  const slot = dayObj.key === dayKey && pickedSlot && daySlots.includes(pickedSlot) && !dayBooked.has(pickedSlot)
    ? pickedSlot : null;
  useEffect(() => {
    if (!slotsLoading && !busyLoading && pickedSlot && !slot) setSlot(null);
  }, [busyLoading, pickedSlot, slot, slotsLoading]);
  const scheduledAt = slot ? tryCampusSlotISO(dayObj.date, slot) : undefined;
  const template = bookingMessageTemplate(
    tag, course, studentFirst, bookingHistory === 'error' ? null : bookingHistory, scheduledAt,
  );
  const msg = customMessage ?? template;
  const ready = !!scheduledAt && !busyLoading && !!tag && (sessionType === 'video' || !!spot) && msg.trim().length > 0;
  const messageHint = !tag ? 'Required'
    : bookingHistory === 'error' ? 'Couldn’t draft a message. Write your own or try again.'
    : bookingHistory === null ? 'Checking booking history…'
    : bookingHistory && !scheduledAt ? 'Pick a time to draft your message'
    : 'Auto-drafted — edit it to make it yours';

  const continueToPayment = () => {
    if (!ready) return;
    patchBooking({
      tutor,
      course,
      dayIndex: dayObj.i,
      selectedStartAt: scheduledAt,
      slot: slot ?? undefined,
      lengthMin: length,
      location: sessionType === 'video' ? undefined : spot ?? undefined,
      sessionType,
      tag: tag ?? undefined,
      message: msg.trim(),
      messageEdited: customMessage !== null,
    });
    router.push('/b4');
  };

  return (
    <Screen>
      <NavTop onBack={() => router.back()} title="Book a session" />
      <Body pad={20}>
        <Card style={styles.tutorMini}>
          <Avatar size={42} uri={tutor.avatarUrl} />
          <View style={{ flex: 1 }}>
            <Text style={[styles.tutorName, { color: t.text }]}>{tutor.name}</Text>
            <Text style={{ fontSize: 13, color: t.text3 }}>
              {tutor.year} · {tutor.major}
            </Text>
          </View>
          <VerifiedBadge verified={tutor.verified} />
        </Card>

        <FieldBlock label="Course">
          <Selectable
            onPress={() => setCourseOpen(true)}
            value={course}
            sub={
              courseEntry[4]
                ? `$${rate}/hr · Currently taking`
                : courseEntry[1]
                  ? `$${rate}/hr · ${gradeLabel(courseEntry[1], tutor.verified)}`
                  : `$${rate}/hr`
            }
          />
        </FieldBlock>

        <FieldBlock label="Session focus">
          <View style={styles.wrapRow}>
            {VISIBLE_FOCUS_TAGS.map(([label, ic]) => {
              const on = tag === label;
              return (
                <Pressable
                  key={label}
                  onPress={() => pickTag(label)}
                  style={[
                    styles.focusTag,
                    {
                      backgroundColor: on ? t.accent : t.surface,
                      borderColor: on ? t.accent : t.borderStrong,
                    },
                  ]}
                >
                  <Ic name={ic} size={15} color={on ? t.onAccent : t.text3} strokeWidth={1.8} />
                  <Text style={{ fontSize: 13.5, fontWeight: '600', color: on ? t.onAccent : t.text }}>{label}</Text>
                </Pressable>
              );
            })}
          </View>
          {!tag ? (
            <Text style={{ fontSize: 12, color: t.text3, marginTop: 9 }}>
              Pick one so {tutorFirst} can prep — we&apos;ll draft your message.
            </Text>
          ) : null}
        </FieldBlock>

        <FieldBlock label="Pick a day">
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.dayRow}>
            {days.map((d) => {
              const has = !!(slots[d.i] && slots[d.i]!.length);
              const allBooked = has && slots[d.i]!.every((s) => booked[d.i]?.has(s));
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
                    {
                      backgroundColor: on ? t.accent : t.surface,
                      borderColor: on ? t.accent : t.border,
                      opacity: has ? 1 : 0.4,
                    },
                  ]}
                >
                  <Text style={{ fontSize: 11, fontWeight: '600', color: on ? t.onAccent : t.text3 }}>
                    {d.i === 0 ? 'Today' : d.dow}
                  </Text>
                  <Text style={{ fontSize: 19, fontWeight: '700', color: on ? t.onAccent : t.text, marginTop: 2 }}>
                    {d.dom}
                  </Text>
                  <View
                    style={[
                      styles.dayDot,
                      { backgroundColor: has ? (allBooked ? t.text3 : on ? t.onAccent : t.good) : 'transparent' },
                    ]}
                  />
                </Pressable>
              );
            })}
          </ScrollView>
        </FieldBlock>

        <FieldBlock label={`Available times · ${dayObj.label}`}>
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
          <Text style={{ fontSize: 12, color: t.text3, marginTop: 8 }}>
            Sessions can be booked at least 2 hours ahead.
          </Text>
          {daySlots.length === 0 || fullyBooked ? (
            <Text style={{ fontSize: 13, color: t.text3, paddingVertical: 4 }}>
              {fullyBooked
                ? 'Fully booked this day — try another.'
                : slotsLoading || busyLoading
                ? 'Loading availability…'
                : !hasWeeklySlots
                  ? `${tutorFirst} hasn’t opened any times yet.`
                  : 'No open times this day — try another.'}
            </Text>
          ) : null}
        </FieldBlock>

        <FieldBlock label="Session length">
          <View style={[styles.segment, { backgroundColor: t.surface2 }]}>
            {LENGTHS.map(([v, l]) => {
              const on = length === v;
              return (
                <Pressable key={v} onPress={() => setLength(v)} style={[styles.segmentItem, on && { backgroundColor: t.surface }]}>
                  <Text style={{ fontSize: 13, fontWeight: '600', color: on ? t.text : t.text3 }}>{l}</Text>
                  {v === 60 ? (
                    <Text style={{ fontSize: 9, color: on ? t.accent : t.text3 }}>default</Text>
                  ) : null}
                </Pressable>
              );
            })}
          </View>
        </FieldBlock>

        <FieldBlock label="Where you'll meet">
          <View style={{ flexDirection: 'row', gap: 8, marginBottom: 10 }}>
            <Button label="In person" kind={sessionType === 'in_person' ? 'primary' : 'secondary'} size="sm"
              style={{ flex: 1 }} onPress={() => setSessionType('in_person')} />
            <Button label="Virtual" kind={sessionType === 'video' ? 'primary' : 'secondary'} size="sm"
              style={{ flex: 1 }} onPress={() => setSessionType('video')} />
          </View>
          {sessionType === 'video' ? (
            <Text style={{ color: t.text2, fontSize: 13, lineHeight: 19 }}>
              You&apos;ll get a private Noot video link 1 hour before your session, once your tutor accepts.
            </Text>
          ) : <Selectable
            onPress={() => setSpotOpen(true)}
            value={spot ?? 'Loading…'}
            icon="pin"
            sub={spot === OTHER_SPOT ? "You'll propose a spot in chat" : "You'll confirm the exact room in chat"}
          />}
        </FieldBlock>

        <FieldBlock label={`Message to ${tutorFirst}`}>
          <TextInput
            accessibilityLabel={`Message to ${tutorFirst}`}
            value={msg}
            onChangeText={setCustomMessage}
            placeholder={tag ? '' : "Pick a session focus above and we'll draft this for you…"}
            placeholderTextColor={t.text3}
            multiline
            numberOfLines={4}
            style={[
              styles.msgBox,
              { color: t.text, backgroundColor: t.surface, borderColor: t.borderStrong },
            ]}
          />
          <View style={styles.msgFooter}>
            <View style={styles.msgFooterLeft}>
              <Ic name="bolt" size={13} color={t.accent} strokeWidth={1.8} />
              <Text style={{ flexShrink: 1, fontSize: 12, color: t.text3 }}>
                {messageHint}
              </Text>
            </View>
            {bookingHistory === 'error' ? (
              <Text
                accessibilityRole="button"
                onPress={() => {
                  setBookingHistory(null);
                  setHistoryAttempt((attempt) => attempt + 1);
                }}
                style={{ fontSize: 12, fontWeight: '600', color: t.accent }}
              >
                Try again
              </Text>
            ) : tag && customMessage !== null ? (
              <Text
                accessibilityRole="button"
                onPress={() => setCustomMessage(null)}
                style={{ fontSize: 12, fontWeight: '600', color: t.accent }}
              >
                Reset to template
              </Text>
            ) : null}
          </View>
        </FieldBlock>
      </Body>

      <ActionBar style={{ flexDirection: 'column', alignItems: 'stretch', gap: 10 }}>
        <View style={styles.priceRow}>
          <Text style={{ fontSize: 14, color: t.text2 }}>
            {length === 30 ? '30 min' : `${length / 60} hr`} × ${rate}/hr
          </Text>
          <Text style={{ fontSize: 18, fontWeight: '700', color: t.text }}>${cost}</Text>
        </View>
        <Button
          label={!spot ? 'Loading meeting spots…' : !slot ? 'Pick a time to continue' : !tag ? 'Pick a session focus' : !msg.trim() ? 'Add a message to continue' : 'Continue to payment'}
          full
          disabled={!ready}
          iconRight="chevron"
          onPress={continueToPayment}
        />
      </ActionBar>

      <Sheet visible={courseOpen} onClose={() => setCourseOpen(false)} title="Choose course">
        <ListSection>
          {tutor.courses.map(([code, grade, r, , currentlyTaking]) => {
            const selected = course === code;
            const subtitle = currentlyTaking ? 'Currently taking' : grade ? gradeLabel(grade, tutor.verified) : undefined;
            return (
              <Pressable
                key={code}
                onPress={() => {
                  setCourse(code);
                  setCourseOpen(false);
                }}
                accessibilityRole="button"
                accessibilityLabel={`${code}${subtitle ? `, ${subtitle}` : ''}, $${r} per hour`}
                accessibilityState={{ selected }}
                style={({ pressed }) => [
                  styles.courseRow,
                  { backgroundColor: pressed ? t.surface2 : 'transparent' },
                ]}
              >
                <View style={{ flex: 1 }}>
                  <Text style={{ fontSize: 15, fontWeight: '600', color: t.text }}>{code}</Text>
                  {subtitle ? <Text style={{ fontSize: 12, color: t.text3 }}>{subtitle}</Text> : null}
                </View>
                <Text style={{ fontSize: 15, fontWeight: '700', color: t.text }}>${r}/hr</Text>
                {selected ? <Ic name="check" size={18} color={t.accent} strokeWidth={2.6} /> : null}
              </Pressable>
            );
          })}
        </ListSection>
      </Sheet>

      <SpotSheet
        visible={spotOpen}
        onClose={() => setSpotOpen(false)}
        locations={locations}
        loading={spotsLoading}
        selected={spot}
        onSelect={setSpot}
      />
    </Screen>
  );
}

function SpotSheet({
  visible,
  onClose,
  locations,
  loading,
  selected,
  onSelect,
}: {
  visible: boolean;
  onClose: () => void;
  locations: TutoringLocation[];
  loading: boolean;
  selected: string | null;
  onSelect: (spot: string) => void;
}) {
  const t = useTheme();
  const [query, setQuery] = useState('');
  const sections = useMemo(() => meetingSpotSections(locations, query), [locations, query]);
  const close = () => {
    setQuery('');
    onClose();
  };

  const choose = (name: string) => {
    onSelect(name);
    close();
  };

  return (
    <Sheet
      visible={visible}
      onClose={close}
      title="Meeting spot"
      tall
      header={
        <View style={{ marginBottom: 8 }}>
          <View style={[styles.spotSearch, { backgroundColor: t.surface, borderColor: t.borderStrong }]}>
            <Ic name="search" size={17} color={t.text3} strokeWidth={1.8} />
            <TextInput
              value={query}
              onChangeText={setQuery}
              placeholder="Search libraries and buildings"
              placeholderTextColor={t.text3}
              style={[styles.spotSearchInput, { color: t.text }]}
            />
          </View>
        </View>
      }
      contentStyle={styles.spotSheetContent}
      keyboardShouldPersistTaps="handled"
    >
      {loading ? (
        <Text style={[styles.spotEmpty, { color: t.text3 }]}>Loading…</Text>
      ) : (
        <>
          {sections.length === 0 && query.trim() ? (
            <Text style={[styles.spotEmpty, { color: t.text3 }]}>
              No matches — pick Other and suggest a spot in chat.
            </Text>
          ) : null}
          {sections.map((section) => (
            <ListSection key={section.title} label={section.title}>
              {section.items.map((name) => (
                <Pressable
                  key={name}
                  onPress={() => choose(name)}
                  accessibilityRole="button"
                  accessibilityLabel={name}
                  accessibilityState={{ selected: selected === name }}
                  style={({ pressed }) => [
                    styles.spotOption,
                    { backgroundColor: pressed ? t.surface2 : 'transparent' },
                  ]}
                >
                  <Ic name="pin" size={18} color={t.accent} strokeWidth={1.8} />
                  <Text style={[styles.spotOptionName, { color: t.text }]}>{name}</Text>
                  {selected === name ? <Ic name="check" size={18} color={t.accent} strokeWidth={2.6} /> : null}
                </Pressable>
              ))}
            </ListSection>
          ))}
        </>
      )}
      <ListSection>
        <Pressable
          onPress={() => choose(OTHER_SPOT)}
          accessibilityRole="button"
          accessibilityLabel={OTHER_SPOT}
          accessibilityState={{ selected: selected === OTHER_SPOT }}
          style={({ pressed }) => [
            styles.spotOption,
            { backgroundColor: pressed ? t.surface2 : 'transparent' },
          ]}
        >
          <Ic name="edit" size={18} color={t.accent} strokeWidth={1.8} />
          <Text style={[styles.spotOptionName, { color: t.text }]}>{OTHER_SPOT}</Text>
          {selected === OTHER_SPOT ? <Ic name="check" size={18} color={t.accent} strokeWidth={2.6} /> : null}
        </Pressable>
      </ListSection>
    </Sheet>
  );
}

function FieldBlock({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <View style={{ marginTop: 20 }}>
      <Label style={{ fontSize: 13, marginBottom: 10 }}>{label}</Label>
      {children}
    </View>
  );
}

function Selectable({
  value,
  sub,
  icon,
  onPress,
}: {
  value: string;
  sub?: string;
  icon?: IconName;
  onPress: () => void;
}) {
  const t = useTheme();
  return (
    <Pressable onPress={onPress} style={[styles.selectable, { borderColor: t.borderStrong, backgroundColor: t.surface }]}>
      {icon ? <Ic name={icon} size={18} color={t.accent} strokeWidth={1.8} /> : null}
      <View style={{ flex: 1 }}>
        <Text style={{ fontSize: 15, fontWeight: '600', color: t.text }}>{value}</Text>
        {sub ? <Text style={{ fontSize: 12, color: t.text3, marginTop: 1 }}>{sub}</Text> : null}
      </View>
      <Ic name="chevdown" size={18} color={t.text3} strokeWidth={1.8} />
    </Pressable>
  );
}

// Minimal bottom-sheet stand-in (the kit has no BottomSheet primitive on RN).
function Sheet({
  visible,
  onClose,
  title,
  children,
  contentStyle,
  keyboardShouldPersistTaps,
  tall,
  header,
}: {
  visible: boolean;
  onClose: () => void;
  title: string;
  children: React.ReactNode;
  contentStyle?: StyleProp<ViewStyle>;
  keyboardShouldPersistTaps?: 'always' | 'never' | 'handled';
  tall?: boolean;
  header?: React.ReactNode;
}) {
  const t = useTheme();
  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose}>
      <KeyboardAvoidingView style={{ flex: 1 }} behavior="padding">
      <Pressable style={styles.sheetBackdrop} onPress={onClose} />
      <View style={[styles.sheetBody, tall ? styles.sheetBodyTall : null, { backgroundColor: t.bg }]}>
        <Text style={[styles.sheetTitle, { color: t.text }]}>{title}</Text>
        {header ? <View>{header}</View> : null}
        <ScrollView
          style={styles.sheetScroll}
          contentContainerStyle={[{ gap: 8, paddingBottom: 24 }, contentStyle]}
          keyboardShouldPersistTaps={keyboardShouldPersistTaps}
          keyboardDismissMode="on-drag"
        >
          {children}
        </ScrollView>
      </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}

const styles = StyleSheet.create({
  tutorMini: { flexDirection: 'row', alignItems: 'center', gap: 12, padding: 12 },
  tutorName: { fontSize: 15, fontWeight: '600' },
  wrapRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  focusTag: { flexDirection: 'row', alignItems: 'center', gap: 7, paddingVertical: 9, paddingHorizontal: 13, borderRadius: 999, borderWidth: 1.5 },
  dayRow: { flexDirection: 'row', gap: 8, paddingVertical: 2 },
  dayCell: { width: 58, paddingVertical: 10, borderRadius: 14, alignItems: 'center', borderWidth: 1.5 },
  dayDot: { width: 4, height: 4, borderRadius: 2, marginTop: 5 },
  slotGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  slotCell: { width: '31%', minHeight: 58, paddingVertical: 8, alignItems: 'center', justifyContent: 'center', gap: 1, borderRadius: 13, borderWidth: 1.5 },
  segment: { flexDirection: 'row', gap: 6, padding: 4, borderRadius: 13 },
  segmentItem: { flex: 1, alignItems: 'center', paddingVertical: 9, borderRadius: 11 },
  segmentItemRow: { flex: 1, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6, paddingVertical: 10, borderRadius: 11 },
  noteCard: { marginTop: 10, flexDirection: 'row', gap: 10, padding: 12, borderWidth: 1 },
  msgBox: { minHeight: 96, borderRadius: 13, borderWidth: 1.5, padding: 13, fontSize: 14.5, lineHeight: 20, textAlignVertical: 'top' },
  msgFooter: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8, marginTop: 8 },
  msgFooterLeft: { flexDirection: 'row', alignItems: 'center', flexShrink: 1, gap: 6 },
  priceRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  selectable: { flexDirection: 'row', alignItems: 'center', gap: 10, minHeight: 52, paddingHorizontal: 14, borderRadius: 13, borderWidth: 1.5 },
  courseRow: { flexDirection: 'row', alignItems: 'center', gap: 12, padding: 14 },
  sheetScroll: { flexShrink: 1 },
  spotSheetContent: { gap: 0 },
  spotSearch: { height: 44, flexDirection: 'row', alignItems: 'center', gap: 9, paddingHorizontal: 12, borderRadius: 13, borderWidth: 1.5 },
  spotSearchInput: { flex: 1, height: 44, paddingVertical: 0, fontSize: 14 },
  spotEmpty: { fontSize: 13, paddingVertical: 14 },
  spotOption: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 13, paddingHorizontal: 14 },
  spotOptionName: { flex: 1, fontSize: 15 },
  sheetBackdrop: { flex: 1, backgroundColor: 'rgba(0,0,0,0.4)' },
  sheetBody: { maxHeight: '75%', borderTopLeftRadius: 20, borderTopRightRadius: 20, padding: 20 },
  sheetBodyTall: { height: '75%' },
  sheetTitle: { fontSize: 17, fontWeight: '700', marginBottom: 14 },
});
