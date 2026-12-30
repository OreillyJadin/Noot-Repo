// Root layout — initializes Supabase and wraps the app in the theme.
// expo-router: this file is the nav root. Model the handoff's stack here
// (tabs-as-roots, onboarding locked after completion — ARCHITECTURE.md §12).
import React, { useEffect } from 'react';
import { Platform } from 'react-native';
import { Stack, usePathname } from 'expo-router';
import { useFonts } from 'expo-font';
import * as SplashScreen from 'expo-splash-screen';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { KeyboardProvider } from 'react-native-keyboard-controller';
import { StatusBar } from 'expo-status-bar';
import { ThemeProvider, WideShell } from '@noot/ui';
import { StripeProvider } from '@stripe/stripe-react-native';
import Constants from 'expo-constants';
import { initSupabase } from '@noot/core';
import { AppProvider } from '../lib/store';
import { MeProvider } from '../lib/useMe';
import { AuthGate } from '../lib/AuthGate';
import { SignedOutGuard } from '../lib/SignedOutGuard';
import { PushRegistrar } from '../lib/PushRegistrar';
import { PushOpener } from '../lib/PushOpener';
import { BookingConfirmedHost } from '../lib/BookingConfirmedHost';
import { PayoutSetupHost } from '../lib/PayoutSetupHost';
import { WebAlertHost } from '../lib/WebAlertHost';
import { largeSecureStore } from '../lib/secureStorage';
import { ThemePrefProvider, useThemePref } from '../lib/themePref';
import { themeDirectionForRoute } from '../lib/signedOutRoutes';
import { initSentry, trackSentryUser } from '../lib/sentry';

void SplashScreen.preventAutoHideAsync();

initSentry();

const url = process.env.EXPO_PUBLIC_SUPABASE_URL;
const anonKey = process.env.EXPO_PUBLIC_SUPABASE_ANON_KEY;
if (url && anonKey) {
  // Native persists the session + PKCE verifier in the OS keystore (encrypted, via
  // LargeSecureStore) so a magic link opened after the app was backgrounded still
  // resolves — and tokens never sit in plaintext. Web uses localStorage.
  initSupabase({
    url,
    anonKey,
    storage: Platform.OS === 'web' ? undefined : largeSecureStore,
  });
  trackSentryUser();
}

// Reads the persisted theme preferences and feeds them into the theme + status bar.
// `school` swaps the accent to crimson (the "school colors" theme) — a colour choice, not
// a university mark.
function ThemedApp() {
  const { dark, school } = useThemePref();
  const pathname = usePathname();
  // Give dashboards room to breathe, without stretching booking/payment forms or chat.
  const workspace = ['/home', '/student_home', '/sessions', '/tutor_home', '/tutor_sessions', '/profile', '/tutor_profile', '/tutor_calendar', '/admin_calendar'].includes(pathname);
  const authScreen = ['/signin', '/signup', '/forgot_password', '/set_password'].includes(pathname);
  const desktopLayout = pathname === '/' ? 'landing' : authScreen ? 'auth' : workspace ? 'workspace' : 'focused';
  // @stripe/stripe-react-native's native module isn't in Expo Go, so mounting
  // StripeProvider there would crash the whole app. Only mount it in a real build
  // (dev-client / standalone); Expo Go keeps working for everything except PaymentSheet.
  const inExpoGo = Constants.appOwnership === 'expo';
  const tree = (
    <AppProvider>
      <MeProvider>
        <StatusBar style={dark ? 'light' : 'dark'} />
        <PushRegistrar />
        <SignedOutGuard />
        <AuthGate>
          <PushOpener />
          <BookingConfirmedHost />
          {/* Tab roots switch instantly; tab bars provide press-scale feedback.
              Drill-down screens (booking, edit, etc.) keep the default push slide. */}
          <WideShell layout={desktopLayout}>
          <Stack screenOptions={{ headerShown: false }}>
            <Stack.Screen name="guidelines" options={{ gestureEnabled: false }} />
            <Stack.Screen name="age_gate" options={{ gestureEnabled: false }} />
            <Stack.Screen name="under_age" options={{ gestureEnabled: false }} />
            <Stack.Screen name="video_call" options={{ gestureEnabled: false }} />
            <Stack.Screen name="home" options={{ animation: 'none', gestureEnabled: false }} />
            <Stack.Screen name="student_home" options={{ animation: 'none', gestureEnabled: false }} />
            <Stack.Screen name="sessions" options={{ animation: 'none', gestureEnabled: false }} />
            <Stack.Screen name="chats" options={{ animation: 'none', gestureEnabled: false }} />
            <Stack.Screen name="saved" options={{ animation: 'none', gestureEnabled: false }} />
            <Stack.Screen name="profile" options={{ animation: 'none', gestureEnabled: false }} />
            <Stack.Screen name="tutor_home" options={{ animation: 'none', gestureEnabled: false }} />
            <Stack.Screen name="tutor_calendar" options={{ animation: 'none', gestureEnabled: false }} />
            <Stack.Screen name="tutor_sessions" options={{ animation: 'none', gestureEnabled: false }} />
            <Stack.Screen name="tutor_profile" options={{ animation: 'none', gestureEnabled: false }} />
            <Stack.Screen name="ambassador_home" options={{ animation: 'none', gestureEnabled: false }} />
            <Stack.Screen name="ambassador_referrals" options={{ animation: 'none', gestureEnabled: false }} />
            <Stack.Screen name="admin_home" options={{ animation: 'none', gestureEnabled: false }} />
            <Stack.Screen name="admin_calendar" options={{ animation: 'none', gestureEnabled: false }} />
            <Stack.Screen name="admin_tutors" options={{ animation: 'none', gestureEnabled: false }} />
            <Stack.Screen name="admin_users" options={{ animation: 'none', gestureEnabled: false }} />
            <Stack.Screen name="admin_ambassadors" options={{ animation: 'none', gestureEnabled: false }} />
            <Stack.Screen name="admin_bookings" options={{ animation: 'none', gestureEnabled: false }} />
            <Stack.Screen name="admin_reviews" options={{ animation: 'none', gestureEnabled: false }} />
            <Stack.Screen name="admin_reports" options={{ animation: 'none', gestureEnabled: false }} />
            {/* The only replace INTO a tutor-application step is its back arrow after
                resuming a draft (lib/stepBack.ts), so it slides the way a back does. */}
            {['t2', 't3', 't4', 't5', 't6', 't7', 't8'].map((name) => (
              <Stack.Screen key={name} name={name} options={{ animationTypeForReplace: 'pop' }} />
            ))}
          </Stack>
          </WideShell>
        </AuthGate>
        {/* Stripe's in-app payout form. Needs the native Stripe module, so not in Expo Go. */}
        {inExpoGo ? null : <PayoutSetupHost />}
        <WebAlertHost />
      </MeProvider>
    </AppProvider>
  );
  return (
    <ThemeProvider direction={themeDirectionForRoute(pathname, school)} dark={dark}>
      {inExpoGo ? (
        tree
      ) : (
        <StripeProvider
          publishableKey={process.env.EXPO_PUBLIC_STRIPE_PUBLISHABLE_KEY ?? ''}
          merchantIdentifier="merchant.com.watchmenventures.noot"
          urlScheme="noot"
        >
          {tree}
        </StripeProvider>
      )}
    </ThemeProvider>
  );
}

export default function RootLayout() {
  const [loaded, error] = useFonts({
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    'NootHeading-Bold': require('../assets/fonts/Montserrat-Bold.ttf'),
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    'NootHeading-SemiBold': require('../assets/fonts/Montserrat-SemiBold.ttf'),
  });

  useEffect(() => {
    if (loaded || error) void SplashScreen.hideAsync();
  }, [loaded, error]);

  if (!loaded && !error) return null;

  return (
    <SafeAreaProvider>
      <KeyboardProvider>
        <ThemePrefProvider>
          <ThemedApp />
        </ThemePrefProvider>
      </KeyboardProvider>
    </SafeAreaProvider>
  );
}
