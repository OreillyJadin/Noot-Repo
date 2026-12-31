import React, { useEffect, useState } from 'react';
import { ActivityIndicator, Platform, StyleSheet, View } from 'react-native';
import { Link, useLocalSearchParams, useRouter } from 'expo-router';
import { Body, Button, EmptyState, H1, Screen, Sub, WordmarkImage, useTheme } from '@noot/ui';
import { api, auth, type TutorSummary } from '@noot/core';
import { TutorProfileView } from '../b2';
import { useAuthGateOpen } from '../../lib/AuthGate';
import { toTutor } from '../../lib/data';
import { readPostAuthRoute } from '../../lib/postAuth';
import { useApp } from '../../lib/store';
import { tutorDeepLinkUrl } from '../../lib/tutorShare';
import { loadSharedTutor, rememberSharedTutor } from '../../lib/tutorShareRoute';
import { inviteCodeFromParam } from '../../lib/inviteClaim';

type TutorResult = Awaited<ReturnType<typeof loadSharedTutor<TutorSummary>>>;

export default function SharedTutorProfile() {
  const { id, ref } = useLocalSearchParams<{ id?: string; ref?: string | string[] }>();
  const inviteCode = inviteCodeFromParam(ref);
  const router = useRouter();
  const t = useTheme();
  const open = useAuthGateOpen();
  const { setBooking } = useApp();
  const [result, setResult] = useState<{ id: string; data: TutorResult }>();

  useEffect(() => {
    if (!id || !open) return;
    let active = true;
    const unsubscribe = auth.onAuthChange((change) => {
      if (change !== 'signed_out') return;
      active = false;
      setResult({ id, data: { status: 'signed-out' } });
    });
    void loadSharedTutor(
      id,
      auth.getSessionUserId,
      () => readPostAuthRoute({ requireActiveAccount: true }),
      api.tutors.getById,
    ).then((data) => {
      if (!active) return;
      if (data.status === 'gate') {
        rememberSharedTutor(id);
        router.replace(data.route);
        return;
      }
      setResult({ id, data });
    });
    return () => {
      active = false;
      unsubscribe();
    };
  }, [id, open, router]);

  const startAuth = (route: '/signin' | '/signup') => {
    if (id) rememberSharedTutor(id);
    router.replace(inviteCode ? { pathname: route, params: { ref: inviteCode } } : route);
  };
  const data = result?.id === id ? result?.data : undefined;
  const status = !id ? 'missing' : data?.status;

  if (data?.status === 'profile') {
    const tutor = toTutor(data.tutor);
    return (
      <TutorProfileView
        key={tutor.id}
        tutor={tutor}
        isPreview={data.isPreview}
        source="share"
        onBook={(course) => setBooking({ tutor, course })}
      />
    );
  }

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
                <Link href={tutorDeepLinkUrl(id, inviteCode)} style={{ color: t.accentText }}>Open in noot app</Link>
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
