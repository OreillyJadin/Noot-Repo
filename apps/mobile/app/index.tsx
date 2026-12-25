// O1 Landing — ported from screens-shared.jsx (Landing). Navigates to Sign Up.
import React from 'react';
import { View, Text, ScrollView, Pressable, StyleSheet } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useFocusEffect, useRouter } from 'expo-router';
import { Button, ListSection, ListRow, WordmarkImage, GeckoMark, Ic, useTheme, useLargeText, useWideLayout, TEXT_CAPS } from '@noot/ui';
import { clearSharedTutor } from '../lib/tutorShareRoute';

const COURSES = ['MGT 300', 'CH 101', 'MATH 125', 'BSC 114', 'EC 110'];

export default function Landing() {
  const t = useTheme();
  const router = useRouter();
  const large = useLargeText();
  const wide = useWideLayout();
  useFocusEffect(clearSharedTutor);
  // At large text the header scrolls with the page instead of pinning a third of the screen.
  const header = (
    <View style={[styles.header, wide && styles.headerWide, large && styles.headerInline]}>
      <WordmarkImage size={22} color={t.text} />
      <View style={styles.headerActions}>
        <Button label="Sign in" kind="ghost" onPress={() => router.push('/signin')} />
        <Button label="Sign up" onPress={() => router.push('/signup')} />
      </View>
    </View>
  );
  return (
    <SafeAreaView style={[styles.root, { backgroundColor: t.bg }]}>
      {large ? null : header}
      <ScrollView contentContainerStyle={[styles.body, wide && styles.bodyWide]}>
        {large ? header : null}
        <View style={[styles.intro, wide && styles.introWide]}>
        <View style={[styles.hero, { backgroundColor: t.accent }, wide && styles.heroWide]}>
          <Text style={[styles.badge, { color: t.onAccent, borderColor: t.onAccent }]}>.edu verified</Text>
          <Text maxFontSizeMultiplier={TEXT_CAPS.screenTitle} style={[styles.heroTitle, { color: t.onAccent, fontFamily: t.headingFont }, wide && styles.heroTitleWide, large && styles.heroTitleLarge]}>Peer tutoring.{'\n'}Built for campus life.</Text>
          <Text style={[styles.heroSub, { color: t.onAccent }, wide && styles.heroSubWide]}>
            Same classes, same professors, same syllabus — from students who already aced them.
          </Text>
          {wide ? <View style={styles.heroSignature}><GeckoMark size={100} style={{ tintColor: t.onAccent }} /><Text style={{ color: t.onAccent, fontSize: 14 }}>Your next breakthrough starts here.</Text></View> : null}
        </View>

        <View style={[styles.getStarted, wide && styles.getStartedWide]}>
          {wide ? <>
            <Text style={[styles.eyebrow, { color: t.accentText }]}>BETTER TOGETHER</Text>
            <Text style={[styles.startTitle, { color: t.text, fontFamily: t.headingFont }]}>Make room for your next “I get it.”</Text>
            <Text style={[styles.startSub, { color: t.text2 }]}>Find help for your courses, book a time that fits, and keep everything in one place.</Text>
          </> : null}
          <Button label="Sign up with .edu email" onPress={() => router.push('/signup')} />
          <Button label="I already have an account" kind="secondary" onPress={() => router.push('/signin')} />
          {wide ? <View style={styles.steps}>{(['Find your course', 'Choose a peer tutor', 'Book your session'] as const).map((step, i) => <View key={step} style={styles.step}><View style={[styles.stepNumber, { backgroundColor: t.accentWeak }]}><Text style={{ color: t.accentText, fontWeight: '700' }}>{i + 1}</Text></View><Text style={{ color: t.text2, fontSize: 15 }}>{step}</Text></View>)}</View> : null}
        </View>
        </View>

        {wide ? <View style={styles.courseSection}>
          <Text style={[styles.eyebrow, { color: t.text3 }]}>FIND YOUR STARTING POINT</Text>
          <Text style={[styles.coursesTitle, { color: t.text, fontFamily: t.headingFont }]}>Same campus. Same classes.</Text>
          <View style={styles.courseGrid}>
            {COURSES.map(code => (
              <Pressable
                key={code}
                accessibilityRole="button"
                accessibilityLabel={`${code}, find a tutor`}
                onPress={() => router.push('/signup')}
                style={({ pressed }) => [styles.courseCard, { backgroundColor: pressed ? t.surface2 : t.surface, borderColor: t.border }]}
              >
                <Ic name="cap" size={24} color={t.accent} />
                <Text style={{ color: t.text, fontSize: 18, fontWeight: '700' }}>{code}</Text>
                <Text style={{ color: t.text3, fontSize: 13 }}>Find a peer tutor →</Text>
              </Pressable>
            ))}
          </View>
        </View> : <ListSection label="Courses on campus">
          {COURSES.map((code) => (
            <ListRow key={code} title={code} subtitle="Find a tutor" onPress={() => router.push('/signup')} />
          ))}
        </ListSection>}

        <Text style={{ color: t.text3, fontSize: 13, textAlign: 'center', marginTop: 16 }}>
          Peer tutors at UA · grade-verified tutors marked ✓.
        </Text>
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  header: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 20, paddingVertical: 12 },
  headerInline: { paddingHorizontal: 0, paddingVertical: 0 },
  headerActions: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, flexShrink: 1 },
  body: { padding: 20, gap: 16 },
  headerWide: { paddingHorizontal: 40, paddingVertical: 20 },
  bodyWide: { paddingHorizontal: 40, paddingBottom: 32, gap: 36 },
  intro: { gap: 16 },
  introWide: { flexDirection: 'row', alignItems: 'stretch', gap: 36 },
  heroWide: { flex: 1.4, minWidth: 0, padding: 40, gap: 24, justifyContent: 'center', minHeight: 420, borderRadius: 28 },
  heroTitleWide: { fontSize: 48, lineHeight: 58, letterSpacing: -1.6 },
  heroSubWide: { fontSize: 18, lineHeight: 28, maxWidth: 450 },
  heroSignature: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 12 },
  getStarted: { gap: 10 },
  getStartedWide: { flex: 1, minWidth: 0, justifyContent: 'center', gap: 18, paddingVertical: 20 },
  eyebrow: { fontSize: 11, fontWeight: '700', letterSpacing: 0.2 },
  startTitle: { fontSize: 30, lineHeight: 40 },
  startSub: { fontSize: 16, lineHeight: 25 },
  steps: { gap: 12, marginTop: 8 },
  step: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  stepNumber: { width: 28, height: 28, borderRadius: 14, alignItems: 'center', justifyContent: 'center' },
  courseSection: { gap: 14 },
  coursesTitle: { fontSize: 26 },
  courseGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 16 },
  courseCard: { flexGrow: 1, flexBasis: 140, padding: 20, borderWidth: 1, borderRadius: 16, gap: 10 },
  hero: { borderRadius: 20, padding: 22, gap: 10 },
  badge: { alignSelf: 'flex-start', fontSize: 11, fontWeight: '700', borderWidth: 1, borderRadius: 999, paddingHorizontal: 10, paddingVertical: 4, opacity: 0.9 },
  heroTitle: { fontSize: 28, lineHeight: 34 },
  // A fixed lineHeight scales with the full font scale but the capped title doesn't, so drop it.
  heroTitleLarge: { lineHeight: undefined },
  heroSub: { fontSize: 14, lineHeight: 20, opacity: 0.92, maxWidth: 300 },
});
