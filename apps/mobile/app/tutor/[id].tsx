import React, { useEffect, useState } from 'react';
import { ActivityIndicator, Platform, StyleSheet, View } from 'react-native';
import { Link, useLocalSearchParams, useRouter } from 'expo-router';
import { Body, Button, EmptyState, H1, Screen, Sub, WordmarkImage, useTheme } from '@noot/ui';
import { api, auth } from '@noot/core';
import { useAuthGateOpen } from '../../lib/AuthGate';
import { toTutor } from '../../lib/data';
import { useApp } from '../../lib/store';
import { tutorDeepLinkUrl } from '../../lib/tutorShare';
import { rememberSharedTutor } from '../../lib/tutorShareRoute';

export default function SharedTutorProfile() {
  const { id } = useLocalSearchParams<{ id?: string }>();
  const router = useRouter();
  const t = useTheme();
  const open = useAuthGateOpen();
  const { setBooking } = useApp();
  const [result, setResult] = useState<{ id: string; status: 'signed-out' | 'missing' | 'error' }>();

  useEffect(() => {
    if (!id || !open) return;
    let active = true;
    const loadTutor = async () => {
      const userId = await auth.getSessionUserId();
      if (!active) return;
      if (!userId) {
        setResult({ id, status: 'signed-out' });
        return;
      }
      const row = await api.tutors.getById(id);
      if (!active) return;
      if (!row) {
        setResult({ id, status: 'missing' });
        return;
      }
      setBooking({ tutor: toTutor(row), course: row.courses[0]?.courseCode });
      router.replace(id === userId ? '/b2?preview=1&source=share' : '/b2?source=share');
    };
    void loadTutor().catch(() => {
      if (active) setResult({ id, status: 'error' });
    });
    return () => { active = false; };
  }, [id, open, router, setBooking]);

  const startAuth = (route: '/signin' | '/signup') => {
    if (id) rememberSharedTutor(id);
    router.replace(route);
  };
  const status = !id ? 'missing' : result?.id === id ? result?.status : undefined;

  return (
    <Screen>
      <Body pad={24} contentStyle={styles.body}>
        <View style={styles.content}>
          {status === 'signed-out' && id ? (
            <>
              <WordmarkImage size={36} color={t.text} />
              <H1 style={styles.center}>View this tutor on noot</H1>
              <Sub style={styles.center}>Sign in or create an account to view this tutor’s profile and book a session.</Sub>
              <View style={styles.actions}>
                <Button label="Sign in" onPress={() => startAuth('/signin')} />
                <Button label="Create account" kind="secondary" onPress={() => startAuth('/signup')} />
              </View>
              {Platform.OS === 'web' ? (
                <Link href={tutorDeepLinkUrl(id)} style={{ color: t.accent }}>Open in noot app</Link>
              ) : null}
            </>
          ) : status ? (
            <EmptyState
              title={status === 'missing' ? 'Tutor profile unavailable' : 'Could not load tutor profile'}
              subtitle={status === 'missing' ? 'This profile may no longer be available.' : 'Check your connection and try opening the link again.'}
              actionLabel="Go to home"
              onAction={() => router.replace('/home')}
            />
          ) : (
            <ActivityIndicator color={t.accent} accessibilityLabel="Loading tutor profile" />
          )}
        </View>
      </Body>
    </Screen>
  );
}

const styles = StyleSheet.create({
  body: { flexGrow: 1, justifyContent: 'center', alignItems: 'center' },
  content: { width: '100%', maxWidth: 360, alignItems: 'center', gap: 14 },
  center: { textAlign: 'center' },
  actions: { width: '100%', gap: 8, marginVertical: 4 },
});
