// P3 Edit Tutor Profile — ported from screens-edit.jsx (EditTutorProfile). The
// public-facing tutor profile editor. "Preview" jumps to the student-facing
// Tutor Profile (B2). Wired to @noot/core: prefills from api.getMe →
// tutors.getById (display name from the user, "About you" from the tutor bio)
// and persists the bio via profile.updateTutorProfile(...). Display name is
// derived from the user's name (not editable through this method).
import React, { useEffect, useState } from 'react';
import { View, Text, Pressable, Alert, StyleSheet } from 'react-native';
import { useRouter } from 'expo-router';
import { Screen, NavTop, Body, ActionBar, Button, ListSection, ListRow, Field, Avatar, Ic, EmptyState, Skeleton, useTheme } from '@noot/ui';
import { api } from '@noot/core';
import { useApp } from '../lib/store';
import { toTutor, type Tutor } from '../lib/data';
import { pickAndUploadAvatar } from '../lib/avatar';
import { useMe } from '../lib/useMe';

export default function EditTutorProfile() {
  const t = useTheme();
  const router = useRouter();
  const { patchBooking } = useApp();
  const [about, setAbout] = useState('');
  // The photo is read live from useMe (see profile.tsx) rather than copied at mount.
  const avatarUrl = useMe().me?.avatarUrl ?? null;
  const [profileState, setProfileState] = useState<'loading' | 'ready' | 'error'>('loading');
  const [loadAttempt, setLoadAttempt] = useState(0);
  const [saving, setSaving] = useState(false);
  // The tutor's own profile, mapped to the same shape B2 renders — lets "Preview"
  // open B2 with real self data instead of an empty booking draft (NoSession).
  const [meTutor, setMeTutor] = useState<Tutor | null>(null);

  useEffect(() => {
    let active = true;
    api
      .getMe()
      .then(async (me) => {
        if (!active) return;
        if (!me) throw new Error('No signed-in user');
        const tutor = await api.tutors.getById(me.id);
        if (!active) return;
        if (!tutor) throw new Error('No tutor profile');
        setAbout(tutor.bio);
        setMeTutor(toTutor(tutor));
        setProfileState('ready');
      })
      .catch(() => {
        if (active) setProfileState('error');
      });
    return () => {
      active = false;
    };
  }, [loadAttempt]);

  const retry = () => {
    setProfileState('loading');
    setLoadAttempt((attempt) => attempt + 1);
  };
  const displayName = meTutor?.name ?? '';

  // Seed the booking draft with the tutor's own profile (reflecting the currently
  // edited bio) and open B2 in read-only preview mode.
  const preview = () => {
    if (!meTutor) return;
    patchBooking({ tutor: { ...meTutor, bio: about.trim() }, course: meTutor.courses[0]?.[0] });
    router.push('/b2?preview=1');
  };

  const save = async () => {
    if (saving || profileState !== 'ready') return;
    setSaving(true);
    try {
      await api.profile.updateTutorProfile({ bio: about.trim() });
      Alert.alert('Tutor profile updated');
      router.back();
    } catch {
      Alert.alert('Could not save', 'Please check your connection and try again.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <Screen>
      <NavTop title="Edit tutor profile" onBack={() => router.back()} />
      <Body>
        {profileState === 'loading' ? (
          <>
            <Skeleton width={78} height={78} radius={39} style={styles.avatarPlaceholder} />
            <Skeleton height={50} />
            <Skeleton height={88} />
          </>
        ) : profileState === 'error' ? (
          <EmptyState icon="user" title="Could not load your tutor profile" subtitle="Check your connection and try again." actionLabel="Try again" onAction={retry} />
        ) : (
          <>
            <Pressable onPress={() => void pickAndUploadAvatar()} accessibilityRole="button" accessibilityLabel="Change photo" style={styles.avatarWrap}>
              <View style={{ position: 'relative' }}>
                <Avatar size={78} label={displayName.charAt(0).toUpperCase() || '?'} uri={avatarUrl} />
                <View style={[styles.avatarEdit, { backgroundColor: t.accent, borderColor: t.surface }]}>
                  <Ic name="edit" size={12} color={t.onAccent} strokeWidth={2.2} />
                </View>
              </View>
              <Text style={[styles.changePhoto, { color: t.accentText }]}>
                Change photo
              </Text>
            </Pressable>

            <ListSection>
              <ListRow size="regular" title={displayName} subtitle="Display name shown to students" titleLines={0} />
            </ListSection>

            <Field
              label="About you"
              placeholder="Write a short intro"
              autoCapitalize="sentences"
              multiline
              value={about}
              onChangeText={setAbout}
              hint="e.g. I got an A in MATH 125 and tutor with practice problems from past exams."
            />

            <ListSection>
              <ListRow
                size="regular"
                icon="search"
                title="Preview your public profile"
                titleLines={0}
                subtitle="See what students see"
                onPress={preview}
              />
            </ListSection>

            <View style={styles.footNote}>
              <View style={{ marginTop: 1 }}>
                <Ic name="shield" size={14} color={t.good} strokeWidth={1.8} />
              </View>
              <Text style={[styles.footNoteText, { color: t.text3 }]}>
                Verified grades and session counts update automatically.
              </Text>
            </View>
          </>
        )}
      </Body>
      <ActionBar>
        <Button label={saving ? 'Saving…' : 'Save changes'} full onPress={save} disabled={saving || profileState !== 'ready'} />
      </ActionBar>
    </Screen>
  );
}

const styles = StyleSheet.create({
  avatarWrap: { alignItems: 'center', gap: 8, marginBottom: 6 },
  avatarPlaceholder: { alignSelf: 'center', marginBottom: 20 },
  avatarEdit: {
    position: 'absolute',
    bottom: -2,
    right: -2,
    width: 26,
    height: 26,
    borderRadius: 13,
    borderWidth: 2,
    alignItems: 'center',
    justifyContent: 'center',
  },
  changePhoto: { fontSize: 13, fontWeight: '600' },
  footNote: { flexDirection: 'row', alignItems: 'flex-start', gap: 8, marginTop: 14, paddingHorizontal: 2 },
  footNoteText: { flex: 1, fontSize: 12, lineHeight: 17.4 },
});
