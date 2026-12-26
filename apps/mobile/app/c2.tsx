// C2 · Student Rates Tutor — ported from screens-completion.jsx (C2).
// 1–5 stars, an optional public review (500 char cap), and a "did this happen
// as expected?" toggle that surfaces a dispute warning when answered "No".
import React, { useRef, useState } from 'react';
import { View, Text, Pressable, StyleSheet, Alert, Platform, type GestureResponderEvent } from 'react-native';
import { useRouter } from 'expo-router';
import { Screen, NavTop, Body, ActionBar, Button, Card, Field, Avatar, Ic, useTheme, useLargeText } from '@noot/ui';
import { api } from '@noot/core';
import { useApp } from '../lib/store';
import { NoSession } from '../lib/NoSession';

const RATING_WORDS = ['', 'Poor', 'Fair', 'Good', 'Great', 'Excellent'];
const REVIEW_MAX = 500;
const BODY_PAD = 20;

function useWebRadioKeys(count: number, checkedIndex: number, select: (index: number) => void) {
  const radios = useRef<Array<View | null>>([]);
  return (index: number) => {
    const onPress = (event: GestureResponderEvent) => {
      if (Platform.OS === 'web' && 'key' in event) {
        const keyEvent = event as GestureResponderEvent & KeyboardEvent;
        if (keyEvent.altKey || keyEvent.ctrlKey || keyEvent.metaKey) return;
      }
      select(index);
    };
    if (Platform.OS !== 'web') return { onPress };
    return {
      onPress,
      ref: (node: View | null) => { radios.current[index] = node; },
      tabIndex: index === Math.max(0, checkedIndex) ? 0 as const : -1 as const,
      onKeyDown: (event: React.KeyboardEvent) => {
        if (event.altKey || event.ctrlKey || event.metaKey || (event.shiftKey && event.key.startsWith('Arrow'))) return;
        let next: number;
        switch (event.key) {
          case ' ':
            next = index;
            break;
          case 'ArrowLeft':
          case 'ArrowUp':
            next = (index - 1 + count) % count;
            break;
          case 'ArrowRight':
          case 'ArrowDown':
            next = (index + 1) % count;
            break;
          default:
            return;
        }
        event.preventDefault();
        select(next);
        if (next !== index) radios.current[next]?.focus();
      },
    };
  };
}

const stars = [1, 2, 3, 4, 5];
const happenedQuestion = 'Did this session happen as expected?';

// Interactive 1–5 star rating. Defined locally (not shared) per porting guide.
function StarRating({ value, onChange, size = 40 }: { value: number; onChange: (n: number) => void; size?: number }) {
  const t = useTheme();
  const radioProps = useWebRadioKeys(stars.length, stars.indexOf(value), (index) => onChange(stars[index]!));
  return (
    <View style={styles.stars} {...(Platform.OS === 'web' ? { accessibilityRole: 'radiogroup', accessibilityLabel: 'Session rating' } : {})}>
      {stars.map((n, index) => {
        const on = n <= value;
        return (
          <Pressable
            key={n}
            {...radioProps(index)}
            accessibilityRole="radio"
            accessibilityState={{ checked: value === n }}
            aria-checked={value === n}
            accessibilityLabel={`${n} ${n === 1 ? 'star' : 'stars'}, ${RATING_WORDS[n]}`}
            hitSlop={4}
            style={styles.starTap}
          >
            <Ic name="star" size={size} color={on ? t.accent : t.borderStrong} strokeWidth={1.6} fill={on ? t.accent : 'none'} />
          </Pressable>
        );
      })}
    </View>
  );
}

type Happened = 'yes' | 'no' | null;

// Yes / No "did this happen as expected?" control. Defined locally per screen.
function HappenedToggle({ value, onChange }: { value: Happened; onChange: (v: 'yes' | 'no') => void }) {
  const t = useTheme();
  const options: Array<['yes' | 'no', string, 'check' | 'alert']> = [
    ['yes', 'Yes', 'check'],
    ['no', 'No', 'alert'],
  ];
  const radioProps = useWebRadioKeys(options.length, options.findIndex(([v]) => v === value), (index) => onChange(options[index]![0]));
  return (
    <View style={styles.toggleRow} {...(Platform.OS === 'web' ? { accessibilityRole: 'radiogroup', accessibilityLabel: happenedQuestion } : {})}>
      {options.map(([v, l, ic], index) => {
        const on = value === v;
        const danger = v === 'no';
        const color = on ? (danger ? t.accent : t.good) : t.text;
        return (
          <Pressable
            key={v}
            {...radioProps(index)}
            accessibilityRole="radio"
            accessibilityState={{ checked: on }}
            aria-checked={on}
            style={{
              flex: 1,
              flexDirection: 'row',
              alignItems: 'center',
              justifyContent: 'center',
              gap: 8,
              minHeight: 50,
              paddingVertical: 8,
              borderRadius: 14,
              borderWidth: 1.5,
              borderColor: on ? (danger ? t.accent : t.good) : t.borderStrong,
              backgroundColor: on ? (danger ? t.accentWeak : t.goodWeak) : t.surface,
            }}
          >
            <Ic name={ic} size={18} color={color} strokeWidth={2} />
            <Text style={{ fontSize: 15, fontWeight: '600', color }}>{l}</Text>
          </Pressable>
        );
      })}
    </View>
  );
}

export default function C2() {
  const { booking } = useApp();
  if (!booking.tutor) return <NoSession />;
  return <C2Inner />;
}

function C2Inner() {
  const t = useTheme();
  const large = useLargeText();
  const router = useRouter();
  const { booking } = useApp();
  const tutor = booking.tutor!;
  const [rating, setRating] = useState(0);
  const [review, setReview] = useState('');
  const [happened, setHappened] = useState<Happened>(null);
  const [submitting, setSubmitting] = useState(false);
  const ready = rating > 0 && happened != null;

  const submit = async () => {
    if (!ready || submitting) return;
    // Dev-launcher / no real booking: keep the original navigation-only demo behavior.
    if (!booking.bookingId) {
      router.push('/c4?role=student');
      return;
    }
    setSubmitting(true);
    try {
      await api.reviews.submit({
        bookingId: booking.bookingId,
        rating,
        comment: review || undefined,
        happened: happened === 'yes',
      });
      router.push('/c4?role=student');
    } catch (e) {
      Alert.alert('Couldn’t submit rating', e instanceof Error ? e.message : 'Please try again.');
    } finally {
      setSubmitting(false);
    }
  };

  const submitAction = (
    <ActionBar style={large ? styles.inlineActionBar : undefined}>
      <Button
        label={happened === 'no' ? 'Submit & open dispute' : 'Submit rating'}
        kind="primary"
        full
        disabled={!ready || submitting}
        onPress={submit}
      />
    </ActionBar>
  );

  return (
    <Screen>
      <NavTop title="Rate your session" onBack={() => router.back()} />
      <Body pad={BODY_PAD}>
        <View style={styles.header}>
          <Avatar size={72} uri={tutor.avatarUrl} />
          <Text style={[styles.h2, { color: t.text, fontFamily: t.headingFont }]}>{tutor.name}</Text>
          <Text style={[styles.headerMeta, { color: t.text3 }]}>{[booking.course, tutor.year].filter(Boolean).join(' · ')}</Text>
        </View>

        <View style={{ marginTop: 24, marginBottom: 8 }}>
          <StarRating value={rating} onChange={setRating} />
          <Text style={[styles.ratingWord, { color: rating ? t.accentText : t.text3 }]}>
            {RATING_WORDS[rating] || 'Tap to rate'}
          </Text>
        </View>

        <Text style={[styles.label, { color: t.text2 }]}>Add a review · optional</Text>
        <Field
          multiline
          value={review}
          maxLength={REVIEW_MAX}
          onChangeText={(v) => setReview(v.slice(0, REVIEW_MAX))}
          placeholder={`What stood out about your session with ${tutor.name.split(' ')[0]}?`}
          hint={`${review.length} / ${REVIEW_MAX}`}
        />

        <Card flat style={{ marginTop: 16, padding: 16, backgroundColor: t.surfaceAlt }}>
          <Text style={[styles.happenedTitle, { color: t.text }]}>{happenedQuestion}</Text>
          <HappenedToggle value={happened} onChange={setHappened} />
          {happened === 'no' ? (
            <View style={[styles.warnBox, { backgroundColor: t.accentWeak, borderColor: t.accentBorder }]}>
              <Ic name="alert" size={17} color={t.accent} strokeWidth={1.9} />
              <Text style={[styles.warnText, { color: t.text2 }]}>
                We&apos;ll open a dispute and pause the payout while our team reviews. Your card won&apos;t be charged until it&apos;s resolved.
              </Text>
            </View>
          ) : null}
        </Card>
        {large ? submitAction : null}
      </Body>
      {large ? null : submitAction}
    </Screen>
  );
}

const styles = StyleSheet.create({
  inlineActionBar: { marginHorizontal: -BODY_PAD },
  header: { alignItems: 'center' },
  h2: { fontSize: 19, marginTop: 12 },
  headerMeta: { fontSize: 13, marginTop: 2 },
  stars: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, justifyContent: 'center' },
  starTap: { padding: 2 },
  ratingWord: { textAlign: 'center', fontSize: 14, fontWeight: '600', marginTop: 12, minHeight: 18 },
  label: { fontSize: 12, fontWeight: '600', marginTop: 12, marginBottom: 6 },
  toggleRow: { flexDirection: 'row', gap: 10 },
  happenedTitle: { fontSize: 15, fontWeight: '600', marginBottom: 12 },
  warnBox: { flexDirection: 'row', alignItems: 'flex-start', gap: 8, marginTop: 12, padding: 12, borderRadius: 12, borderWidth: 1 },
  warnText: { flex: 1, fontSize: 13, lineHeight: 19 },
});
