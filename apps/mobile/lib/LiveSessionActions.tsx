import React, { useCallback, useState } from 'react';
import { Text, View } from 'react-native';
import { useFocusEffect } from 'expo-router';
import { useStripe } from '@stripe/stripe-react-native';
import { api, sessionCountdown, type Booking } from '@noot/core';
import { Button, useTheme } from '@noot/ui';
import { applePayCartItems } from './applePaySummary';

type Options = Awaited<ReturnType<typeof api.bookings.extensionOptions>>;

function priceLabel(cents: number) {
  return cents === 0 ? 'Free' : `$${(cents / 100).toFixed(2)}`;
}

type LiveSessionActionsProps = {
  booking: Booking;
  onDuration: (id: string, minutes: number) => void;
} & (
  | { role: 'student'; extensionOnly: true; onComplete?: never; onNoShow?: never }
  | { role: 'student' | 'tutor'; extensionOnly?: false; onComplete: () => void; onNoShow: () => void }
);

export function LiveSessionActions({
  booking, role, onDuration, onComplete, onNoShow, extensionOnly,
}: LiveSessionActionsProps) {
  const t = useTheme();
  const { initPaymentSheet, presentPaymentSheet } = useStripe();
  const [now, setNow] = useState(() => Date.now());
  const [options, setOptions] = useState<Options | null>(null);
  const [loadFailed, setLoadFailed] = useState(false);
  const [expanded, setExpanded] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const { id } = booking;

  const applyOptions = useCallback((next: Options) => {
    setOptions(next);
    setLoadFailed(false);
    if (next.durationMinutes != null) onDuration(id, next.durationMinutes);
  }, [id, onDuration]);

  useFocusEffect(useCallback(() => {
    let active = true;
    const tick = () => setNow(Date.now());
    const fetchOptions = () => {
      void api.bookings.extensionOptions(id)
        .then((next) => { if (active) applyOptions(next); })
        .catch(() => { if (active) setLoadFailed(true); });
    };
    tick();
    fetchOptions();
    const clock = setInterval(tick, 1_000);
    const polling = setInterval(fetchOptions, 5_000);
    return () => {
      active = false;
      clearInterval(clock);
      clearInterval(polling);
    };
  }, [applyOptions, id]));

  const awaiting = options?.request;
  const choices = options?.options ?? [];
  const { seconds, label, showExtensionPrompt } = sessionCountdown(booking, now);
  const ended = seconds === 0;
  const student = role === 'student';
  const hasChoice = choices.length > 0 || awaiting?.status === 'authorizing';
  const isPaidExtension = awaiting ? awaiting.amountCents > 0 : choices.some((c) => c.amountCents > 0);
  const hint = { fontSize: 13, lineHeight: 19, color: t.text2 };

  async function run(action: () => Promise<void>) {
    if (busy) return;
    setBusy(true);
    setError(null);
    try {
      await action();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not update extra time. Try again.');
    } finally {
      try { applyOptions(await api.bookings.extensionOptions(id)); } catch { /* Polling will retry. */ }
      setBusy(false);
    }
  }

  async function request(minutes: 30 | 60) {
    const hold = await api.bookings.startExtension(id, minutes);
    if (!hold.authorized && hold.clientSecret) {
      const { error: initError } = await initPaymentSheet({
        merchantDisplayName: 'Noot',
        paymentIntentClientSecret: hold.clientSecret,
        applePay: {
          merchantCountryCode: 'US',
          cartItems: applePayCartItems({
            sessionLabel: `${minutes} minutes of extra time`,
            amountCents: hold.amountCents,
            studentFeeCents: 0,
            creditCents: 0,
            chargeCents: hold.amountCents,
          }),
        },
        returnURL: 'noot://stripe-redirect',
      });
      if (initError) throw new Error(initError.message);
      const { error: paymentError } = await presentPaymentSheet();
      if (paymentError?.code === 'Canceled') {
        await api.bookings.updateExtension(id, hold.id, 'abandon');
        return;
      }
      if (paymentError) throw new Error(paymentError.message);
    }
    await api.bookings.updateExtension(id, hold.id, 'submit');
    setExpanded(false);
  }

  return (
    <View style={{ gap: 8, marginTop: extensionOnly ? 0 : 12 }}>
      {!extensionOnly ? (
        <Text style={{ color: t.text, fontSize: 20, fontWeight: '700', fontVariant: ['tabular-nums'] }}>
          {label} remaining
        </Text>
      ) : null}
      {student && showExtensionPrompt && hasChoice ? (
        <Text style={{ ...hint, color: t.accentText, fontWeight: '600' }}>15 minutes or less remaining. Would you like to extend?</Text>
      ) : null}
      {!extensionOnly ? (
        <>
          <Button label="Session completed" kind="secondary" size="sm" full disabled={!ended} onPress={onComplete} />
          <Button label="Report no-show" kind="secondary" size="sm" full disabled={!ended} onPress={onNoShow} />
          {!ended ? <Text style={hint}>Completion and no-show reporting are available after the scheduled end.</Text> : null}
        </>
      ) : null}
      {student ? (
        <>
          <Button label={extensionOnly ? 'Extend Time' : 'Extend time'} kind="tint" size="sm" full disabled={ended || busy || !hasChoice}
            onPress={() => setExpanded((open) => !open)} />
          {awaiting?.status === 'pending' ? (
            <Text style={hint}>Waiting for your tutor to approve {awaiting.minutes} extra minutes.</Text>
          ) : !options && loadFailed && !ended ? (
            <Text style={hint}>Couldn’t check extra time right now. Retrying…</Text>
          ) : options && !hasChoice && !ended ? (
            <Text style={hint}>No extra time is available for this session.</Text>
          ) : null}
          {expanded && !ended && hasChoice ? (
            <>
              <Text style={hint}>
                {isPaidExtension
                  ? 'We’ll hold the extra amount on your card. You’re charged only if the tutor approves and the session is completed.'
                  : 'Your tutor will be asked to approve the extra time.'}
              </Text>
              {awaiting?.status === 'authorizing' ? (
                <>
                  <Button label={`Continue · ${awaiting.minutes} min · ${priceLabel(awaiting.amountCents)}`}
                    kind="tint" size="sm" full disabled={busy} onPress={() => void run(() => request(awaiting.minutes))} />
                  <Button label="Cancel extension request" kind="secondary" size="sm" full disabled={busy}
                    onPress={() => void run(async () => { await api.bookings.updateExtension(id, awaiting.id, 'abandon'); })} />
                </>
              ) : choices.map((choice) => (
                <Button key={choice.minutes} label={`Add ${choice.minutes} min · ${priceLabel(choice.amountCents)}`}
                  kind="tint" size="sm" full disabled={busy} onPress={() => void run(() => request(choice.minutes))} />
              ))}
            </>
          ) : null}
        </>
      ) : awaiting?.status === 'pending' && !ended ? (
        <>
          <Text style={hint}>Your student requested {awaiting.minutes} extra minutes.</Text>
          <Button label="Approve extra time" kind="tint" size="sm" full disabled={busy}
            onPress={() => void run(async () => { await api.bookings.updateExtension(id, awaiting.id, 'approve'); })} />
          <Button label="Deny extra time" kind="secondary" size="sm" full disabled={busy}
            onPress={() => void run(async () => { await api.bookings.updateExtension(id, awaiting.id, 'deny'); })} />
        </>
      ) : null}
      {error ? <Text accessibilityRole="alert" style={hint}>{error}</Text> : null}
    </View>
  );
}
