// Layout primitives — ported from app/kit.jsx (Screen/NavTop/Body/ActionBar).
// The prototype used fixed TOP_INSET/BOT_INSET; here we use real safe-area insets.
import React from 'react';
import { View, Text, ScrollView, Platform, Pressable, RefreshControl, StatusBar, StyleSheet, useWindowDimensions, type ViewStyle } from 'react-native';
import { KeyboardAwareScrollView, type KeyboardAwareScrollViewRef } from 'react-native-keyboard-controller';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Svg, { Defs, LinearGradient, Rect, Stop } from 'react-native-svg';
import { useTheme } from './ThemeProvider';
import { WordmarkImage } from './Brand';
import { Ic } from './Icon';
import { PullToRefreshIndicator } from './PullToRefreshIndicator';
import { MIN_REFRESH_MS, pullProgress } from './pullToRefresh';
import { TEXT_CAPS, useLargeText } from './textScale';
import { useDesktopLayout } from './responsive';

export function Screen({ children, style }: { children: React.ReactNode; style?: ViewStyle }) {
  const t = useTheme();
  return <View style={[styles.screen, { backgroundColor: t.bg }, style]}>{children}</View>;
}

/** Desktop dashboards keep related sections together; native and small web stay linear. */
export function DesktopColumns({ children, aside }: { children: React.ReactNode; aside: React.ReactNode }) {
  const desktop = useDesktopLayout();
  if (!desktop) return <>{children}{aside}</>;
  return <View testID="desktop-columns" style={styles.desktopColumns}>
    <View style={styles.desktopMain}>{children}</View>
    <View style={styles.desktopAside}>{aside}</View>
  </View>;
}

export interface NavTopProps {
  title?: string;
  onBack?: () => void;
  trailing?: React.ReactNode;
}

export function NavTop({ title, onBack, trailing }: NavTopProps) {
  const t = useTheme();
  const insets = useSafeAreaInsets();
  const { fontScale } = useWindowDimensions();
  const large = useLargeText();
  const side = large ? styles.navSideLarge : null;
  // Wraps at word boundaries once text is enlarged instead of truncating ("Ambassad…").
  const titleLines = large ? 3 : fontScale > 1 ? 2 : 1;
  return (
    <View style={[styles.navWrap, { paddingTop: insets.top + 4, backgroundColor: t.bg }]}>
      <View style={styles.navRow}>
        <View style={[styles.navSide, side]}>
          {onBack ? (
            <Pressable onPress={onBack} hitSlop={8}>
              <Ic name="back" size={24} color={t.accent} strokeWidth={2.4} />
            </Pressable>
          ) : null}
        </View>
        <Text
          numberOfLines={titleLines}
          maxFontSizeMultiplier={TEXT_CAPS.screenTitle}
          style={[styles.navTitle, { color: t.text }]}
        >
          {title}
        </Text>
        <View style={[styles.navSide, side, { alignItems: 'flex-end' }]}>{trailing}</View>
      </View>
    </View>
  );
}

const BAND_PADDING_BOTTOM = 38;
const BAND_FADE_BODY_DEPTH = 64;

function BandGradient({ top, headerDepth }: { top: number; headerDepth: number }) {
  const t = useTheme();
  const id = `band-${React.useId().replace(/[^\w-]/g, '')}`;
  const height = headerDepth + BAND_FADE_BODY_DEPTH;
  const seam = headerDepth / height;
  const headerBlend = 0.4;
  const slope = Math.min(headerBlend / seam, (1 - headerBlend) / (1 - seam));
  const from = Number.parseInt(t.band.slice(1), 16);
  const to = Number.parseInt(t.bg.slice(1), 16);
  const colorAt = (blend: number) => {
    const rgb = [16, 8, 0].map((shift) => {
      const start = (from >> shift) & 255;
      const end = (to >> shift) & 255;
      return Math.round(start + (end - start) * blend).toString(16).padStart(2, '0');
    });
    return `#${rgb.join('')}`;
  };
  const stops = Array.from({ length: 17 }, (_, i) => {
    const after = i > 8;
    const u = after ? (i - 8) / 8 : i / 8;
    const span = after ? 1 - seam : seam;
    const ease = u * u * (3 - 2 * u);
    const tangent = after ? u * (1 - u) ** 2 : -u * u * (1 - u);
    const blend = (after ? headerBlend + (1 - headerBlend) * ease : headerBlend * ease) + slope * span * tangent;
    return <Stop key={i} offset={(after ? seam : 0) + span * u} stopColor={colorAt(blend)} />;
  });
  return (
    <View pointerEvents="none" style={[styles.bandGradient, { top }]}>
      <Svg width="100%" height={height}>
        <Defs>
          <LinearGradient id={id} x1="0" y1="0" x2="0" y2="1">
            {stops}
          </LinearGradient>
        </Defs>
        <Rect width="100%" height="100%" fill={`url(#${id})`} />
      </Svg>
    </View>
  );
}

export interface BandHeaderProps {
  wordmark?: boolean;
  title: string;
  /** Small line above the title, e.g. the date. */
  subtitle?: string;
  /** Right side of the title row (bell, avatar…). */
  trailing?: React.ReactNode;
  /** Content inside the band under the title (search field, identity block). */
  children?: React.ReactNode;
  /** Extra band height at the bottom so the first body element can overlap it with a negative marginTop. */
  overlap?: number;
}

export function BandHeader({ title, subtitle, trailing, children, overlap, wordmark = false }: BandHeaderProps) {
  const t = useTheme();
  const insets = useSafeAreaInsets();
  const large = useLargeText();
  const [titleBottom, setTitleBottom] = React.useState(0);
  const [height, setHeight] = React.useState(0);
  return (
    <View
      onLayout={({ nativeEvent: { layout } }) => setHeight(layout.height)}
      style={[styles.bandHeader, { backgroundColor: t.band, paddingTop: insets.top + 8, paddingBottom: BAND_PADDING_BOTTOM + (overlap ?? 0) }]}
    >
      <View pointerEvents="none" style={[styles.bandOverscroll, { backgroundColor: t.band }]} />
      {titleBottom > 0 && height > titleBottom ? <BandGradient top={titleBottom} headerDepth={height - titleBottom} /> : null}
      <StatusBar barStyle={t.bandStatusDark ? 'light-content' : 'dark-content'} />
      <View
        onLayout={({ nativeEvent: { layout } }) => setTitleBottom(layout.y + layout.height)}
        style={[styles.bandTitleRow, large && styles.bandTitleRowLarge]}
      >
        <View style={styles.bandTitleText}>
          {subtitle ? <Text style={[styles.bandSubtitle, wordmark && styles.bandWordmarkSubtitle, { color: t.onBand }]}>{subtitle}</Text> : null}
          {wordmark ? (
            <View accessible accessibilityRole="header" accessibilityLabel={title}>
              <WordmarkImage size={33} color={t.bandWordmark} />
            </View>
          ) : <Text
            accessibilityRole="header"
            maxFontSizeMultiplier={TEXT_CAPS.screenTitle}
            style={[styles.bandTitle, { color: t.onBand, fontFamily: t.headingFont }, large && styles.bandTitleAutoLine]}
          >
            {title}
          </Text>}
        </View>
        {trailing}
      </View>
      {children ? <View style={styles.bandChildren}>{children}</View> : null}
    </View>
  );
}

export interface BodyProps {
  children: React.ReactNode;
  pad?: number;
  contentStyle?: ViewStyle;
  /** Full-bleed element at the top of the scroll content (e.g. <BandHeader/>), outside the padding. */
  header?: React.ReactNode;
  /** Refresh indicator colour; defaults to t.accent. Pass t.onBand when `header` is a BandHeader. */
  refreshTint?: string;
  /** Enables pull-to-refresh. The spinner shows until the returned promise settles. */
  onRefresh?: () => Promise<unknown> | void;
  scrollEnabled?: React.ComponentProps<typeof ScrollView>['scrollEnabled'];
  directionalLockEnabled?: React.ComponentProps<typeof ScrollView>['directionalLockEnabled'];
  onScroll?: React.ComponentProps<typeof ScrollView>['onScroll'];
}

// forwardRef exposes the inner ScrollView so callers (e.g. the tab bar's
// "reselect" action) can scroll the page back to top. See lib/useTabNav.
// KeyboardAwareScrollView keeps the focused field, and the caret of a growing multiline
// field, above the keyboard on iOS and Android.
export const Body = React.forwardRef<ScrollView, BodyProps>(function Body(
  { children, pad = 20, contentStyle, header, refreshTint, onRefresh, scrollEnabled, directionalLockEnabled, onScroll },
  ref,
) {
  const t = useTheme();
  const insets = useSafeAreaInsets();
  const tint = refreshTint ?? t.accent;
  const showPullIndicator = Platform.OS === 'ios' && !!onRefresh;
  const [progress, setProgress] = React.useState(0);
  const [refreshing, setRefreshing] = React.useState(false);
  const refreshInFlight = React.useRef(false);
  const didRefreshThisDrag = React.useRef(false);
  const pull = React.useCallback(async () => {
    if (!onRefresh || refreshInFlight.current) return;
    refreshInFlight.current = true;
    didRefreshThisDrag.current = true;
    setProgress(0);
    setRefreshing(true);
    try {
      await Promise.allSettled([
        Promise.resolve().then(onRefresh),
        new Promise((resolve) => setTimeout(resolve, MIN_REFRESH_MS)),
      ]);
    } finally {
      refreshInFlight.current = false;
      setRefreshing(false);
    }
  }, [onRefresh]);
  const handleScroll: NonNullable<BodyProps['onScroll']> = (event) => {
    if (!refreshInFlight.current && !didRefreshThisDrag.current) {
      setProgress(pullProgress(event.nativeEvent.contentOffset.y));
    }
    onScroll?.(event);
  };
  return (
    <View style={styles.bodyRoot}>
      <KeyboardAwareScrollView
        ref={ref as React.Ref<KeyboardAwareScrollViewRef>}
        refreshControl={
          onRefresh ? (
            <RefreshControl
              refreshing={refreshing}
              onRefresh={pull}
              tintColor={showPullIndicator ? 'transparent' : tint}
              colors={Platform.OS === 'android' ? [tint] : undefined}
              progressBackgroundColor={Platform.OS === 'android' ? (header ? t.band : t.surface) : undefined}
              progressViewOffset={Platform.OS === 'android' ? (header ? insets.top : 0) : undefined}
            />
          ) : undefined
        }
        style={styles.bodyScroll}
        scrollEnabled={scrollEnabled}
        directionalLockEnabled={directionalLockEnabled}
        onScroll={showPullIndicator ? handleScroll : onScroll}
        onScrollBeginDrag={showPullIndicator ? () => { didRefreshThisDrag.current = false; } : undefined}
        scrollEventThrottle={onRefresh || onScroll ? 16 : undefined}
        contentContainerStyle={[{ padding: pad, paddingTop: 4, gap: 14 }, contentStyle]}
        // persistTaps: a control under the keyboard responds on the FIRST tap instead of the
        // tap being swallowed to dismiss. dismissMode: scrolling the page puts the keyboard
        // away, so a search list can be browsed without reaching for "done".
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode="on-drag"
        bottomOffset={24}
      >
        {header ? (
          <View style={{ marginHorizontal: -pad, marginTop: -4 }}>
            {header}
          </View>
        ) : null}
        {children}
      </KeyboardAwareScrollView>
      {header ? (
        <View
          pointerEvents="none"
          style={{ position: 'absolute', top: 0, left: 0, right: 0, height: insets.top, backgroundColor: t.band }}
        />
      ) : null}
      {showPullIndicator ? (
        <PullToRefreshIndicator progress={progress} refreshing={refreshing} tint={tint} top={(header ? insets.top : 0) + 8} />
      ) : null}
    </View>
  );
});

export interface AdaptiveRowProps {
  children: React.ReactNode;
  /** The row's own style (gap, margins…). Its flexDirection is overridden when stacked. */
  style?: ViewStyle | ViewStyle[];
}

/**
 * A row that stacks into a column at large text sizes (see useLargeText), for side-by-side
 * items that can't share the width once their text grows: button pairs, stat cards, a name
 * next to a price. Default-size layout is exactly the row it replaces.
 */
export function AdaptiveRow({ children, style }: AdaptiveRowProps) {
  const large = useLargeText();
  if (!large) return <View style={[styles.adaptiveRow, style]}>{children}</View>;
  // Each child gets its own row so a child's `flex: 1` keeps stretching it across the width
  // instead of acting vertically (where it would drop the child's natural height).
  return (
    <View style={[styles.adaptiveRow, style, styles.adaptiveStacked]}>
      {React.Children.toArray(children).map((child, i) => (
        <View key={React.isValidElement(child) && child.key != null ? child.key : i} style={styles.adaptiveCell}>
          {child}
        </View>
      ))}
    </View>
  );
}

export function ActionBar({ children, style }: { children: React.ReactNode; style?: ViewStyle }) {
  const t = useTheme();
  const insets = useSafeAreaInsets();
  return (
    <View
      style={[
        styles.actionBar,
        { paddingBottom: insets.bottom + 12, backgroundColor: t.bg, borderTopColor: t.border },
        style,
      ]}
    >
      {children}
    </View>
  );
}

const styles = StyleSheet.create({
  desktopColumns: { flexDirection: 'row', alignItems: 'flex-start', gap: 24 },
  desktopMain: { flex: 1.6, minWidth: 0, gap: 20 },
  desktopAside: { flex: 1, minWidth: 0, gap: 20 },
  screen: { flex: 1 },
  navWrap: { zIndex: 4 },
  navRow: { flexDirection: 'row', alignItems: 'center', minHeight: 44, paddingHorizontal: 8, gap: 4 },
  navSide: { width: 64, justifyContent: 'center' },
  navSideLarge: { width: undefined, minWidth: 44, flexShrink: 0 },
  navTitle: { flex: 1, textAlign: 'center', fontSize: 17, fontWeight: '600' },
  bodyRoot: { flex: 1, position: 'relative' },
  bodyScroll: { flex: 1 },
  adaptiveRow: { flexDirection: 'row' },
  adaptiveStacked: { flexDirection: 'column', alignItems: 'stretch' },
  adaptiveCell: { flexDirection: 'row' },
  bandHeader: { position: 'relative', paddingHorizontal: 20 },
  bandGradient: { position: 'absolute', left: 0, right: 0 },
  bandOverscroll: { position: 'absolute', left: 0, right: 0, top: -1000, height: 1000 },
  bandTitleRow: { flexDirection: 'row', alignItems: 'flex-end', justifyContent: 'space-between', gap: 12 },
  bandTitleRowLarge: { flexDirection: 'column', alignItems: 'stretch' },
  bandTitleText: { flex: 1, minWidth: 0 },
  bandTitle: { fontSize: 34, lineHeight: 41, letterSpacing: -0.6 },
  bandTitleAutoLine: { lineHeight: undefined },
  bandSubtitle: { fontSize: 13, fontWeight: '400', marginBottom: 2 },
  bandWordmarkSubtitle: { marginBottom: 6 },
  bandChildren: { marginTop: 12 },
  actionBar: { paddingHorizontal: 20, paddingTop: 12, borderTopWidth: 1, flexDirection: 'row', gap: 10, alignItems: 'center' },
});
