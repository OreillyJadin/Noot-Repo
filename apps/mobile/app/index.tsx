// O1 Landing — ported from screens-shared.jsx (Landing). Navigates to Sign Up.
import React from 'react';
import { View, Text, ScrollView, Pressable, StyleSheet } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useFocusEffect, useRouter } from 'expo-router';
import { Button, ListSection, ListRow, WordmarkImage, GeckoMark, Ic, useTheme, useLargeText, useWideLayout, TEXT_CAPS } from '@noot/ui';
import { clearSharedTutor } from '../lib/tutorShareRoute';

const COURSES = [
  { code: 'MGT 300', icon: 'handshake' },
  { code: 'CH 101', icon: 'flask' },
  { code: 'MATH 125', icon: 'calculator' },
  { code: 'BSC 114', icon: 'leaf' },
  { code: 'EC 110', icon: 'dollar' },
] as const;

const HERO_SAGE = '#7EA072';
const HERO_CHARCOAL = '#2D342E';
const HERO_WHITE = '#FFFFFF';
const COURSE_ACTION = 'Get started';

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
        <View style={[styles.intro, { backgroundColor: t.statusDark ? t.bg : HERO_CHARCOAL }, wide && styles.introWide]}>
          <View style={[styles.hero, wide && styles.heroWide]}>
            <Text style={styles.badge}>.edu verified</Text>
            <Text accessibilityRole="header" maxFontSizeMultiplier={TEXT_CAPS.screenTitle} style={[styles.heroTitle, { fontFamily: t.headingFont }, wide && styles.heroTitleWide, large && styles.heroTitleLarge]}>Great Minds Grow Together</Text>
            <Text style={[styles.heroSub, wide && styles.heroSubWide]}>Connect with tutors or become one yourself.</Text>
            {wide ? <View style={styles.heroSignature}><GeckoMark size={100} style={{ tintColor: HERO_SAGE }} /><Text style={{ color: HERO_WHITE, fontSize: 14 }}>Your next breakthrough starts here.</Text></View> : null}
          </View>
          {wide ? <View style={styles.getStartedWide}>
            <Text style={[styles.eyebrow, { color: HERO_SAGE }]}>BETTER TOGETHER</Text>
            <Text style={[styles.startTitle, { color: HERO_WHITE, fontFamily: t.headingFont }]}>Make room for your next “I get it.”</Text>
            <Text style={[styles.startSub, { color: HERO_WHITE }]}>Find help for your courses, book a time that fits, and keep everything in one place.</Text>
            <View style={styles.steps}>{(['Find your course', 'Choose a peer tutor', 'Book your session'] as const).map((step, i) => <View key={step} style={styles.step}><View style={styles.stepNumber}><Text style={{ color: HERO_CHARCOAL, fontWeight: '700' }}>{i + 1}</Text></View><Text style={{ color: HERO_WHITE, fontSize: 15 }}>{step}</Text></View>)}</View>
          </View> : null}
        </View>

        {wide ? <View style={styles.courseSection}>
          <Text style={[styles.eyebrow, { color: t.text3 }]}>FIND YOUR STARTING POINT</Text>
          <Text style={[styles.coursesTitle, { color: t.text, fontFamily: t.headingFont }]}>Same campus. Same classes.</Text>
          <View style={styles.courseGrid}>
            {COURSES.map(({ code, icon }) => (
              <Pressable
                key={code}
                accessibilityRole="button"
                accessibilityLabel={`${code}, ${COURSE_ACTION}`}
                onPress={() => router.push('/signup')}
                style={({ pressed }) => [styles.courseCard, { backgroundColor: pressed ? t.surface2 : t.surface, borderColor: t.border }]}
              >
                <Ic name={icon} size={24} color={t.accent} />
                <Text style={{ color: t.text, fontSize: 18, fontWeight: '700' }}>{code}</Text>
                <Text style={{ color: t.text2, fontSize: 13 }}>{COURSE_ACTION}</Text>
              </Pressable>
            ))}
          </View>
        </View> : <ListSection label="Courses on campus">
          {COURSES.map(({ code, icon }) => (
            <ListRow key={code} title={code} icon={icon} subtitle={COURSE_ACTION} onPress={() => router.push('/signup')} />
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
  headerInline: { paddingHorizontal: 0, paddingTop: 20, paddingBottom: 0 },
  headerActions: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, flexShrink: 1 },
  body: { paddingHorizontal: 20, paddingBottom: 20, gap: 16 },
  headerWide: { paddingHorizontal: 40, paddingVertical: 20 },
  bodyWide: { paddingHorizontal: 40, paddingBottom: 32, gap: 36 },
  intro: { marginHorizontal: -20, paddingHorizontal: 20, paddingVertical: 24 },
  introWide: { flexDirection: 'row', marginHorizontal: -40, paddingHorizontal: 40, paddingVertical: 36, gap: 36 },
  heroWide: { flex: 1.4, minWidth: 0, gap: 20, justifyContent: 'center' },
  heroTitleWide: { fontSize: 58, lineHeight: 66 },
  heroSubWide: { fontSize: 24, lineHeight: 32 },
  heroSignature: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 12 },
  getStartedWide: { flex: 1, minWidth: 0, justifyContent: 'center', gap: 18, paddingVertical: 20 },
  eyebrow: { fontSize: 11, fontWeight: '700', letterSpacing: 0.2 },
  startTitle: { fontSize: 30, lineHeight: 40 },
  startSub: { fontSize: 16, lineHeight: 25 },
  steps: { gap: 12, marginTop: 8 },
  step: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  stepNumber: { width: 28, height: 28, borderRadius: 14, backgroundColor: HERO_SAGE, alignItems: 'center', justifyContent: 'center' },
  courseSection: { gap: 14 },
  coursesTitle: { fontSize: 26 },
  courseGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 16 },
  courseCard: { flexGrow: 1, flexBasis: 140, padding: 20, borderWidth: 1, borderRadius: 16, gap: 10 },
  hero: { gap: 12 },
  badge: { alignSelf: 'flex-start', color: HERO_WHITE, borderColor: HERO_WHITE, fontSize: 11, fontWeight: '700', borderWidth: 1, borderRadius: 999, paddingHorizontal: 10, paddingVertical: 4 },
  heroTitle: { color: HERO_WHITE, fontSize: 36, lineHeight: 42 },
  // A fixed lineHeight scales with the full font scale but the capped title doesn't, so drop it.
  heroTitleLarge: { lineHeight: undefined },
  heroSub: { color: HERO_SAGE, fontSize: 20, lineHeight: 28 },
});
