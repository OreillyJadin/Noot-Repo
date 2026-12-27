// Forgot password — sends a Supabase reset email. The reset link deep-links back to
// /auth-callback with a `flow=recovery` marker, which the callback uses to route the
// user into the set-password step (reset mode) rather than sign-up onboarding.
import React, { useState } from 'react';
import { Text, Pressable, StyleSheet, Platform } from 'react-native';
import { KeyboardAwareScrollView } from 'react-native-keyboard-controller';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';
import * as Linking from 'expo-linking';
import { Button, Field, useTheme } from '@noot/ui';
import { auth } from '@noot/core';
import { EmailCodeEntry } from '../lib/EmailCodeEntry';
import { authLinks } from '../lib/authLinks';
import { AuthNav } from '../lib/AuthNav';


const OPEN_LINK_HERE = Platform.OS === 'web' ? 'Open the link in this browser' : 'Tap the link on this phone';
export default function ForgotPassword() {
  const t = useTheme();
  const router = useRouter();
  const [email, setEmail] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [sent, setSent] = useState(false);

  const handleSend = async () => {
    const trimmed = email.trim();
    if (!trimmed) { setError('Enter your campus email.'); return; }
    setBusy(true); setError(null);
    try {
      // Distinct redirect so /auth-callback knows this is a recovery, not a sign-up.
      const redirectTo = Linking.createURL('/auth-callback', { queryParams: { flow: 'recovery' } });
      const res = await auth.sendPasswordReset(trimmed, redirectTo);
      if (res.ok) setSent(true);
      else setError(res.error ?? "Couldn't send a reset link. Try again.");
    } catch {
      setError("Couldn't reach noot. Check your connection and try again.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <SafeAreaView style={[styles.root, { backgroundColor: t.bg }]}>
      <AuthNav title="Reset password" fallback="/signin" />

      <KeyboardAwareScrollView
        contentContainerStyle={styles.body}
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode="on-drag"
        bottomOffset={24}
      >
        {!sent ? (
          <>
            <Text style={[styles.h1, { color: t.text, fontFamily: t.headingFont }]}>Forgot your password?</Text>
            <Text style={[styles.sub, { color: t.text2 }]}>
              Enter your campus email and we&apos;ll send you a link to set a new one.
            </Text>
            <Field
              label="Campus email"
              placeholder="yourname@crimson.ua.edu"
              value={email}
              onChangeText={(v) => { setEmail(v); if (error) setError(null); }}
              keyboardType="email-address"
            />
            {error ? <Text accessibilityRole="alert" accessibilityLiveRegion="polite" style={{ color: t.danger, fontSize: 14 }}>{error}</Text> : null}
            <Button label={busy ? 'Sending…' : 'Send reset link'} disabled={busy} onPress={handleSend} />
          </>
        ) : (
          <>
            <Text style={[styles.h1, { color: t.text, fontFamily: t.headingFont }]}>Check your inbox</Text>
            <Text style={[styles.sub, { color: t.text2 }]}>
              We sent a reset link and a code to {email}. {OPEN_LINK_HERE}, or enter the code below,
              to set a new password.
            </Text>
            <EmailCodeEntry
              email={email}
              kind="recovery"
              onVerified={async () => {
                // No link was used, so there is none for set_password to mark as finished.
                authLinks.setRecoveryLink({});
                router.replace('/set_password?mode=reset');
              }}
            />
            <Text onPress={() => setSent(false)} style={[styles.link, { color: t.accentText }]}>
              Didn&apos;t get it? Start over
            </Text>
          </>
        )}
        <Pressable accessibilityRole="button" onPress={() => router.dismissTo('/signin')}>
          <Text style={[styles.link, { color: t.accentText }]}>Back to sign in</Text>
        </Pressable>
      </KeyboardAwareScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  body: { padding: 20, gap: 16 },
  h1: { fontSize: 26 },
  sub: { fontSize: 15, lineHeight: 21 },
  link: { fontSize: 14, fontWeight: '600', textAlign: 'center', marginTop: 6 },
});
