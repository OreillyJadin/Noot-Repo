// B4 Payment — ported from screens-booking2.jsx (B4). Stripe Payment Element
// look: wallet buttons on top, card fields below, held-payment + cancellation
// policy notes. Reads the booking draft from useApp() with safe fallbacks so
// nothing renders undefined if a student lands here without going through B3.
import React, { useEffect, useState } from 'react';
import { View, Text, Pressable, Switch, ActivityIndicator, StyleSheet, Alert, Platform, Modal } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';
import { Screen, NavTop, Body, ActionBar, Button, Card, H2, Eyebrow, Divider, Ic, AdaptiveRow, useLargeText, useTheme } from '@noot/ui';
import { useStripe } from '@stripe/stripe-react-native';
import Constants from 'expo-constants';
import { formatCampusTime, campusSlotISO, tryCampusSlotISO, api, bookingQuote, FunctionError, STUDENT_UNDER_AGE_MESSAGE, SHORT_NOTICE_HOURS } from '@noot/core';
import { useApp } from '../lib/store';
import { useMe } from '../lib/useMe';
import { DAYS, MONTHS } from '../lib/data';
import { NoSession } from '../lib/NoSession';
import { applePayCartItems } from '../lib/applePaySummary';
import { DateOfBirthPicker } from '../lib/DateOfBirthPicker';
import { isValidDob } from '../lib/age';
import { isDeferredCheckout } from '../lib/paymentTiming';

const SHORT_NOTICE_MS = SHORT_NOTICE_HOURS * 60 * 60 * 1000;

type Status = 'idle' | 'processing';

const POLICY_ROWS: [string, string, 'good' | 'neutral'][] = [
  ['12h+ before', 'Full refund', 'good'],
  ['2–12h before', '50% refund', 'neutral'],
  ['Under 2h', 'No refund', 'neutral'],
];

export default function B4() {
  const { booking } = useApp();
  if (!booking.tutor) return <NoSession />;
  return <B4Inner />;
}

function B4Inner() {
  const large = useLargeText();
  const t = useTheme();
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { booking, patchBooking } = useApp();
  // Admins book for free (TUT-4). Display only: the server decides again from is_admin().
  const { isAdmin } = useMe();

  const tutor = booking.tutor!;
  const dayObj = DAYS.find((d) => d.i === booking.dayIndex) ?? DAYS[1] ?? DAYS[0]!;
  const lengthMin = booking.lengthMin ?? 60;
  const lenLabel = lengthMin === 30 ? '30 min' : `${lengthMin / 60} hr`;
  const slot = booking.slot ?? '3:00 PM';
  const campusDay = { year: dayObj.year, month: MONTHS.indexOf(dayObj.month) + 1, day: dayObj.dom };
  const previewScheduledAt = tryCampusSlotISO(campusDay, slot);
  const location = booking.sessionType === 'video' ? 'Virtual' : booking.location ?? 'Gorgas Library, Fl 2';
  const course = booking.course ?? tutor.courses[0]![0];
  const rate = (tutor.courses.find((c) => c[0] === course) ?? tutor.courses[0]!)[2];
  const dollars = (cents: number) => (cents / 100).toFixed(2).replace(/\.00$/, '');
  // Noot credit comes off the session price plus service fee. Display only —
  // create-payment-intent applies the same rules to the real balance and the real role.
  const [balanceCents, setBalanceCents] = useState(0);
  useEffect(() => {
    let alive = true;
    api.credits.balance().then((b) => { if (alive) setBalanceCents(b); }).catch(() => {});
    return () => { alive = false; };
  }, []);
  const quote = bookingQuote({ hourlyRate: rate, durationMinutes: lengthMin, creditBalanceCents: balanceCents, adminFree: isAdmin });
  const { feeCents, creditCents, free } = quote;
  const [repeatEnabled, setRepeatEnabled] = useState(false);
  const [repeatWeeks, setRepeatWeeks] = useState(4);
  const repeatEligible = !free && !!previewScheduledAt &&
    new Date(previewScheduledAt).getTime() >= Date.now() + 24 * 60 * 60 * 1000;
  const repeating = repeatEligible && repeatEnabled;
  const [serverDeferred, setServerDeferred] = useState<boolean | null>(null);
  const deferred = !free && (repeating || (serverDeferred ?? isDeferredCheckout(previewScheduledAt)));
  const cost = dollars(quote.priceCents);
  const due = dollars(quote.dueCents);

  const rows: [string, string][] = [
    ['Tutor', tutor.name],
    ['Course', course],
    ['Date', dayObj.label],
    ['Time', `${previewScheduledAt ? formatCampusTime(previewScheduledAt) : slot} · ${lenLabel}`],
    ['Location', location],
    ...(repeating ? [['Weekly sessions', `${repeatWeeks} weeks`] as [string, string]] : []),
  ];

  const { initPaymentSheet, presentPaymentSheet, isPlatformPaySupported } = useStripe();
  const [status, setStatus] = useState<Status>('idle');
  const [policyOpen, setPolicyOpen] = useState(false);
  const [walletSupported, setWalletSupported] = useState(false);
  const [ageSheetOpen, setAgeSheetOpen] = useState(false);
  const [dateOfBirth, setDateOfBirth] = useState<string | null>(null);
  const [dobError, setDobError] = useState<string | null>(null);
  const [dobBusy, setDobBusy] = useState(false);

  useEffect(() => {
    if (Constants.appOwnership === 'expo' || Platform.OS !== 'android') return;
    let active = true;
    isPlatformPaySupported()
      .then((supported) => { if (active) setWalletSupported(supported); })
      .catch(() => { if (active) setWalletSupported(false); });
    return () => { active = false; };
  }, [isPlatformPaySupported]);

  const paymentMethodLabel = Platform.OS === 'ios'
    ? 'Card or Apple Pay'
    : Platform.OS === 'android' && walletSupported
      ? 'Card or Google Pay'
      : 'Card';

  const computeScheduledAt = (): string => campusSlotISO(campusDay, slot);

  // The server chooses immediate payment or card setup; both finish through PaymentSheet.
  const pay = async () => {
    if (status === 'processing') return;
    if (!booking.tutor) { setTimeout(() => router.push('/b5'), 600); return; }
    setStatus('processing');
    try {
      // The server derives the amount from the tutor's rate for this course (T5) — we
      // send only what identifies the session. `rate`/`cost` above are display only.
      const scheduledAt = computeScheduledAt();
      const pi = await api.createPaymentIntent({
        tutorId: booking.tutor.id,
        courseCode: course,
        durationMinutes: lengthMin,
        scheduledAt,
        repeatWeeks: repeating ? repeatWeeks : undefined,
        cardOnly: Platform.OS === 'web' ? true : undefined,
      });
      setServerDeferred(!!pi.deferred);

      // The screen said $0 (admin role) but the server priced it: the admin session isn't
      // MFA-verified, so is_admin() is false there. Never open a card sheet under a "$0" screen.
      if (free && !pi.free) {
        setStatus('idle');
        Alert.alert(
          'Verify your admin session first',
          `Admin bookings are free only in a session verified with your authenticator. Right now this session would cost $${dollars(pi.amountCents - pi.creditCents)}. Open the Admin tab to verify, then come back.`,
        );
        return;
      }
      // A free (admin) booking has no PaymentIntent and nothing to present.
      if (!pi.simulated && !pi.free) {
        // PaymentSheet needs the native SDK — absent in Expo Go. Guide the user to the dev build.
        if (Constants.appOwnership === 'expo') {
          setStatus('idle');
          Alert.alert('Use the Noot dev build', 'Card payment isn’t available in Expo Go — open the app from the dev/TestFlight build to pay.');
          return;
        }
        const { error: initErr } = await initPaymentSheet({
          merchantDisplayName: 'Noot',
          ...(pi.deferred
            ? { setupIntentClientSecret: pi.setupIntentClientSecret! }
            : { paymentIntentClientSecret: pi.paymentIntentClientSecret! }),
          customerId: pi.customerId ?? undefined,
          customerEphemeralKeySecret: pi.ephemeralKeySecret ?? undefined,
          applePay: {
            merchantCountryCode: 'US',
            cartItems: applePayCartItems({
              sessionLabel: `${lenLabel} session with ${booking.tutor.name.split(' ')[0]}`,
              amountCents: pi.amountCents,
              studentFeeCents: pi.studentFeeCents,
              creditCents: pi.creditCents,
              chargeCents: pi.chargeCents,
            }),
          },
          // testEnv must be false in a release build or Google Pay stays in test mode.
          googlePay: { merchantCountryCode: 'US', currencyCode: 'USD', testEnv: __DEV__, ...(pi.deferred ? { amount: (pi.chargeCents / 100).toFixed(2) } : {}) },
          returnURL: 'noot://stripe-redirect',
        });
        if (initErr) throw new Error(initErr.message);
        const { error: presentErr } = await presentPaymentSheet();
        if (presentErr) {
          if (presentErr.code === 'Canceled') { setStatus('idle'); return; } // user dismissed the sheet
          throw new Error(presentErr.message);
        }
      }

      // Set explicitly in B3, which only offers in-person for launch. The old code
      // re-derived this from the location's display string, which broke as soon as that
      // copy changed. Existing 'video' rows still render — we just don't sell them.
      const sessionType: 'video' | 'in_person' = booking.sessionType ?? 'in_person';
      const { bookingId, acceptBy, seriesId } = await api.bookings.confirm({
        tutorId: booking.tutor.id,
        courseCode: course,
        scheduledAt,
        durationMinutes: lengthMin,
        sessionType,
        location: sessionType === 'video' ? undefined : location,
        meetingLink: undefined,
        message: booking.message,
        paymentIntentId: pi.paymentIntentId ?? undefined,
        setupIntentId: pi.setupIntentId ?? undefined,
        repeatWeeks: repeating ? repeatWeeks : undefined,
      });
      patchBooking({
        bookingId, acceptBy, scheduledAt,
        ...(seriesId ? { seriesId, seriesIndex: 0, seriesStatus: 'pending' as const, seriesWeeks: repeatWeeks } : {}),
      });
      router.push('/b5');
    } catch (err) {
      setStatus('idle');
      const message = err instanceof Error ? err.message : 'Something went wrong — please try again.';
      if (err instanceof FunctionError && err.code === 'age_required') {
        setDobError(null);
        setAgeSheetOpen(true);
        return;
      }
      if (
        err instanceof FunctionError &&
        err.code === 'under_age' &&
        message === STUDENT_UNDER_AGE_MESSAGE
      ) {
        router.replace('/under_age');
        return;
      }
      if (/just booked/i.test(message)) {
        Alert.alert('That time was just booked', message, [
          { text: 'Pick another time', onPress: () => router.back() },
        ]);
      } else {
        Alert.alert(free ? 'Booking failed' : 'Payment failed', message);
      }
    }
  };

  const continueWithDateOfBirth = async () => {
    if (dobBusy) return;
    if (!dateOfBirth || !isValidDob(dateOfBirth)) {
      setDobError('Select your date of birth.');
      return;
    }
    setDobBusy(true);
    setDobError(null);
    try {
      const adult = await api.profile.confirmDateOfBirth(dateOfBirth);
      if (!adult) {
        setAgeSheetOpen(false);
        router.replace('/under_age');
        return;
      }
      setAgeSheetOpen(false);
      setDateOfBirth(null);
      await pay();
    } catch (err) {
      setDobError(err instanceof Error ? err.message : 'Something went wrong — please try again.');
    } finally {
      setDobBusy(false);
    }
  };

  const scheduledAtDate = new Date(previewScheduledAt ?? NaN);
  const nowMs = Date.now();
  const startsSoon = scheduledAtDate.getTime() >= nowMs && scheduledAtDate.getTime() - nowMs < SHORT_NOTICE_MS;

  return (
    <Screen>
      <NavTop onBack={() => router.back()} title={free || deferred ? 'Confirm booking' : 'Confirm & pay'} />
      <Body pad={20}>
        <Card raised style={{ padding: 16 }}>
          <Eyebrow style={{ color: t.text3, marginBottom: 12 }}>Session summary</Eyebrow>
          <View style={{ gap: 10 }}>
            {rows.map(([k, v]) => (
              <AdaptiveRow key={k} style={styles.rowBetween}>
                <Text style={{ fontSize: 14, color: t.text3 }}>{k}</Text>
                <Text style={{ flexShrink: 1, fontSize: 14, fontWeight: '600', color: t.text, textAlign: large ? 'left' : 'right' }}>{v}</Text>
              </AdaptiveRow>
            ))}
          </View>
          <Divider style={{ marginVertical: 14 }} />
          <View style={styles.rowBetween}>
            <Text style={{ fontSize: 14, color: t.text2 }}>Session · {lenLabel}</Text>
            <Text style={{ fontSize: 14, fontWeight: '600', color: t.text }}>${cost}</Text>
          </View>
          <View style={styles.rowBetween}>
            <Text style={{ fontSize: 14, color: t.text2 }}>Service fee</Text>
            <Text style={{ fontSize: 14, fontWeight: '600', color: t.text }}>${dollars(feeCents)}</Text>
          </View>
          {creditCents > 0 ? (
            <View style={[styles.rowBetween, { marginTop: 10 }]}>
              <Text style={{ fontSize: 14, color: t.good }}>Noot credit</Text>
              <Text style={{ fontSize: 14, fontWeight: '600', color: t.good }}>−${dollars(creditCents)}</Text>
            </View>
          ) : null}
          <Divider style={{ marginVertical: 14 }} />
          <View style={styles.rowBetween}>
            <Text style={{ fontSize: 16, fontWeight: '700', color: t.text }}>Total</Text>
            <Text style={{ fontSize: 22, fontWeight: '800', color: t.accent }}>${due}</Text>
          </View>
        </Card>

        {repeatEligible ? (
          <Card style={{ marginTop: 14, padding: 14 }}>
            <View style={styles.repeatRow}>
              <Text style={{ flex: 1, fontSize: 15, fontWeight: '600', color: t.text }}>Repeat weekly</Text>
              <Switch value={repeatEnabled} onValueChange={setRepeatEnabled} />
            </View>
            {repeatEnabled ? (
              <View style={{ gap: 12, marginTop: 12 }}>
                <AdaptiveRow style={styles.repeatRow}>
                  <Text style={{ fontSize: 14, color: t.text2 }}>Total sessions</Text>
                  <View style={styles.stepper}>
                    <Pressable
                      accessibilityRole="button"
                      accessibilityLabel="Fewer weekly sessions"
                      disabled={repeatWeeks <= 2}
                      onPress={() => setRepeatWeeks((weeks) => Math.max(2, weeks - 1))}
                      style={[styles.stepButton, { borderColor: t.border, opacity: repeatWeeks <= 2 ? 0.4 : 1 }]}
                    ><Text style={{ color: t.text, fontSize: 18 }}>−</Text></Pressable>
                    <Text style={{ color: t.text, fontSize: 15, fontWeight: '600' }}>{repeatWeeks}</Text>
                    <Pressable
                      accessibilityRole="button"
                      accessibilityLabel="More weekly sessions"
                      disabled={repeatWeeks >= 12}
                      onPress={() => setRepeatWeeks((weeks) => Math.min(12, weeks + 1))}
                      style={[styles.stepButton, { borderColor: t.border, opacity: repeatWeeks >= 12 ? 0.4 : 1 }]}
                    ><Text style={{ color: t.text, fontSize: 18 }}>+</Text></Pressable>
                  </View>
                </AdaptiveRow>
                <Text style={{ color: t.text2, fontSize: 12.5, lineHeight: 19 }}>
                  Your card is saved and each week is held 2 days before that session.{'\n'}
                  The tutor accepts once.{'\n'}
                  Credit applies to the first session only.{'\n'}
                  You can stop the series anytime.
                </Text>
              </View>
            ) : null}
          </Card>
        ) : null}

        {startsSoon ? (
          <Card flat style={{ marginTop: 14, padding: 12, backgroundColor: t.accentWeak, borderColor: t.accentBorder, flexDirection: 'row', gap: 9 }}>
            <Ic name="alert" size={16} color={t.accent} strokeWidth={1.8} />
            <Text style={{ flex: 1, color: t.text2, fontSize: 12.5, lineHeight: 18 }}>
              Short notice: {booking.tutor?.name.split(' ')[0] ?? 'Your tutor'} has until 1 hour before the session to accept. If they don&apos;t, you won&apos;t be charged.
            </Text>
          </Card>
        ) : null}

        <H2 style={{ fontSize: 18, color: t.text, marginTop: 24, marginBottom: 12 }}>Payment</H2>
        {free ? (
          <View style={styles.heldRow}>
            <View style={{ marginTop: 1 }}>
              <Ic name="shield" size={18} color={t.good} strokeWidth={1.8} />
            </View>
            <Text style={{ flex: 1, fontSize: 13, color: t.text2, lineHeight: 19 }}>
              Admin booking — nothing to pay. No card is needed and your tutor isn&apos;t paid for this session.
            </Text>
          </View>
        ) : (
          <>
            <Card style={{ padding: 16, flexDirection: 'row', alignItems: 'center', gap: 12 }}>
              <Ic name="card" size={20} color={t.accent} strokeWidth={1.8} />
              <View style={{ flex: 1, minWidth: 0 }}>
                <Text style={{ fontSize: 14.5, fontWeight: '600', color: t.text }}>{paymentMethodLabel}</Text>
                <Text style={{ fontSize: 12.5, color: t.text3, marginTop: 2 }}>
                  You&apos;ll enter payment in a secure Stripe sheet when you confirm.
                </Text>
              </View>
              <View style={styles.securedRow}>
                <Ic name="lock" size={12} color={t.text3} strokeWidth={1.8} />
                <Text style={{ fontSize: 11, color: t.text3 }}>Stripe</Text>
              </View>
            </Card>

            <View style={styles.heldRow}>
              <View style={{ marginTop: 1 }}>
                <Ic name="lock" size={18} color={t.good} strokeWidth={1.8} />
              </View>
              <Text style={{ flex: 1, fontSize: 13, color: t.text2, lineHeight: 19 }}>
                {deferred
                  ? "You won't be charged now. We'll save your card and confirm it 2 days before the session. Payment goes to your tutor after the session is complete."
                  : 'Your card is confirmed securely now. Payment goes to your tutor after your session is complete.'}
              </Text>
            </View>
          </>
        )}

        <Card style={styles.policyCard}>
          <Pressable
            onPress={() => setPolicyOpen((o) => !o)}
            accessibilityRole="button"
            accessibilityState={{ expanded: policyOpen }}
            aria-expanded={policyOpen}
            style={styles.policyHead}
          >
            <Ic name="shield" size={17} color={t.good} strokeWidth={1.8} />
            <Text style={{ flex: 1, fontSize: 13, color: t.text2 }}>
              Free cancellation up to <Text style={{ color: t.text, fontWeight: '700' }}>12 hours</Text> before.
            </Text>
            <View style={styles.policyToggle}>
              <Text style={{ fontSize: 13, fontWeight: '600', color: t.accent }}>{policyOpen ? 'Hide' : 'View policy'}</Text>
              <Ic name="chevdown" size={15} color={t.accent} strokeWidth={2} />
            </View>
          </Pressable>
          {policyOpen ? (
            <View style={[styles.policyBody, { borderTopColor: t.border }]}>
              {POLICY_ROWS.map(([when, amt, tone]) => (
                <View key={when} style={styles.rowBetween}>
                  <Text style={{ fontSize: 13, color: t.text2 }}>{when}</Text>
                  <Text style={{ fontSize: 13, fontWeight: '600', color: tone === 'good' ? t.good : t.text2, textAlign: 'right' }}>{amt}</Text>
                </View>
              ))}
              <Text style={{ fontSize: 11, color: t.text3, marginTop: 2 }}>
                Refunds are processed to your original payment method via Stripe. Any Noot credit you used comes back as credit, in the same proportion.
              </Text>
            </View>
          ) : null}
        </Card>
      </Body>

      <ActionBar>
        <Button label={free ? 'Confirm booking' : repeating ? 'Save card & request sessions' : deferred ? 'Save card & request session' : `Confirm & pay $${due}`} full onPress={pay} disabled={status === 'processing'} />
      </ActionBar>

      <Modal
        visible={ageSheetOpen}
        transparent
        animationType="slide"
        onRequestClose={() => setAgeSheetOpen(false)}
      >
        <View style={styles.ageSheetRoot}>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Dismiss date of birth prompt"
            onPress={() => setAgeSheetOpen(false)}
            style={styles.ageSheetBackdrop}
          />
          <View
            style={[
              styles.ageSheet,
              {
                backgroundColor: t.surface,
                borderColor: t.border,
                paddingBottom: Math.max(insets.bottom, 20),
              },
            ]}
          >
            <Text style={{ fontSize: 21, fontWeight: '700', color: t.text }}>Date of birth</Text>
            <Text style={{ fontSize: 15, lineHeight: 22, color: t.text2 }}>
              Add your date of birth to book. You must be 18 or older.
            </Text>
            <DateOfBirthPicker
              value={dateOfBirth}
              onChange={(value) => {
                setDateOfBirth(value);
                setDobError(null);
              }}
            />
            {dobError ? <Text style={[styles.ageSheetError, { color: t.danger }]}>{dobError}</Text> : null}
            <Button
              label={dobBusy ? 'Checking…' : 'Continue'}
              full
              disabled={dobBusy}
              onPress={continueWithDateOfBirth}
            />
          </View>
        </View>
      </Modal>

      {/* Processing overlay — brief window while the sheet opens / booking is created. */}
      {status === 'processing' ? (
        <View style={[styles.processingOverlay, { backgroundColor: t.bg }]}>
          <ActivityIndicator size="large" color={t.accent} />
          <View style={{ alignItems: 'center' }}>
            <Text style={{ fontSize: 17, fontWeight: '600', color: t.text }}>{free ? 'Booking your session…' : deferred ? 'Saving your card…' : 'Processing payment…'}</Text>
            <Text style={{ fontSize: 13, color: t.text3, marginTop: 4 }}>Please don&apos;t close this screen.</Text>
          </View>
        </View>
      ) : null}
    </Screen>
  );
}

const styles = StyleSheet.create({
  rowBetween: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'baseline', gap: 12 },
  repeatRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 12 },
  stepper: { flexDirection: 'row', alignItems: 'center', gap: 14 },
  stepButton: { width: 32, height: 32, alignItems: 'center', justifyContent: 'center', borderWidth: 1, borderRadius: 16 },
  securedRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6 },
  heldRow: { flexDirection: 'row', alignItems: 'flex-start', gap: 10, marginTop: 16, paddingHorizontal: 2 },
  policyCard: { marginTop: 14, padding: 14 },
  policyHead: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  policyToggle: { flexDirection: 'row', alignItems: 'center', gap: 2 },
  policyBody: { marginTop: 12, paddingTop: 12, borderTopWidth: 1, gap: 8 },
  ageSheetRoot: { flex: 1, justifyContent: 'flex-end' },
  ageSheetBackdrop: { ...StyleSheet.absoluteFill, backgroundColor: 'rgba(0, 0, 0, 0.4)' },
  ageSheet: {
    gap: 16,
    paddingHorizontal: 20,
    paddingTop: 24,
    borderTopLeftRadius: 20,
    borderTopRightRadius: 20,
    borderTopWidth: 1,
  },
  ageSheetError: { fontSize: 14, lineHeight: 20 },
  processingOverlay: { position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, alignItems: 'center', justifyContent: 'center', gap: 18 },
});
