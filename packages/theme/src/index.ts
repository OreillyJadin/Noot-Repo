// @noot/theme — noot design tokens, based on the design handoff
// (design_handoff_noot_app/app/theme.jsx). Two visual directions × light/dark.
//
// The handoff emits CSS custom properties (web prototype). Here we export the raw
// typed token objects plus `resolveTheme(direction, dark)` which returns a flat
// token map — consumable by React Native (StyleSheet), RN Web, and Next.js alike.
//
// Brand: sage #7EA072 · sand #D7C5A2 · charcoal #2D342E.

export type Direction = 'sage' | 'crimson';

export interface DirectionMeta {
  id: Direction;
  name: string;
  blurb: string;
}

export const DIRECTIONS: DirectionMeta[] = [
  { id: 'sage', name: 'Sage', blurb: 'Calm · natural · the noot default' },
  { id: 'crimson', name: 'Crimson', blurb: 'Crimson & graphite · University of Alabama' },
];

export const BODY_FONT =
  '-apple-system, "SF Pro Text", system-ui, "Segoe UI", Roboto, sans-serif';
export const HEADING_FONT = 'NootHeading-Bold';
export const HEADING_FONT_SEMIBOLD = 'NootHeading-SemiBold';

/** Color + surface tokens for one direction at one light/dark mode. */
export interface ColorTokens {
  bg: string;
  surface: string;
  surface2: string;
  surfaceAlt: string;
  text: string;
  text2: string;
  text3: string;
  border: string;
  borderStrong: string;
  accent: string;
  /** Accent foreground for text on neutral and softly tinted surfaces. */
  accentText: string;
  accentPress: string;
  accentWeak: string;
  accentBorder: string;
  onAccent: string;
  good: string;
  goodWeak: string;
  /** Destructive text (Sign out, Delete account). Semantic, so it doesn't follow the brand. */
  danger: string;
  dangerWeak: string;
  band: string;
  onBand: string;
  bandWordmark: string;
  bandStatusDark: boolean;
  shadow: string;
  shadowSm: string;
  statusDark: boolean;
}

/** Shape/typography tokens shared across a direction's light + dark ramps. */
export interface ShapeTokens {
  headingFont: string;
  headingFontSemi: string;
  headingWeight: number;
  headingTracking: string;
  btnRadius: string;
  chipRadius: string;
  cardRadius: string;
  fieldRadius: string;
}

export interface ThemeDirection extends ShapeTokens {
  light: ColorTokens;
  dark: ColorTokens;
}

export const THEMES: Record<Direction, ThemeDirection> = {
  // ── 1 · SAGE (default) ────────────────────────────────────────────────
  sage: {
    headingFont: HEADING_FONT,
    headingFontSemi: HEADING_FONT_SEMIBOLD,
    headingWeight: 700,
    headingTracking: '-0.01em',
    btnRadius: '999px',
    chipRadius: '999px',
    cardRadius: '14px',
    fieldRadius: '10px',
    light: {
      bg: '#F4F2EC', surface: '#FAF8F3', surface2: '#EBE8DF', surfaceAlt: '#F7F5EF',
      text: '#2D342E', text2: '#505950', text3: '#5D655B',
      border: 'rgba(45,52,46,0.12)', borderStrong: 'rgba(45,52,46,0.24)',
      accent: '#7EA072', accentText: '#3F5839', accentPress: '#8BA980', accentWeak: '#E8EFE3', accentBorder: 'rgba(126,160,114,0.4)',
      onAccent: '#202621', good: '#4F8A4A', goodWeak: '#E5F0E2', danger: '#D23F31', dangerWeak: 'rgba(210,63,49,0.12)',
      band: '#7EA072', onBand: '#202621', bandWordmark: '#2D342E', bandStatusDark: false,
      shadow: '0 1px 2px rgba(40,48,40,0.05), 0 10px 28px rgba(40,48,40,0.07)',
      shadowSm: '0 1px 2px rgba(40,48,40,0.06)',
      statusDark: false,
    },
    dark: {
      bg: '#2D342E', surface: '#373E38', surface2: '#414A42', surfaceAlt: '#323A33',
      text: '#F1F0E8', text2: '#D1D5CB', text3: '#C1C9BF',
      border: 'rgba(181,190,179,0.18)', borderStrong: 'rgba(181,190,179,0.34)',
      accent: '#7EA072', accentText: '#B9CFB1', accentPress: '#8BA980', accentWeak: '#485646', accentBorder: 'rgba(126,160,114,0.4)',
      onAccent: '#202621', good: '#7FC079', goodWeak: 'rgba(127,192,121,0.16)', danger: '#FF6B5E', dangerWeak: 'rgba(255,107,94,0.16)',
      band: '#7EA072', onBand: '#202621', bandWordmark: '#2D342E', bandStatusDark: false,
      shadow: '0 1px 2px rgba(0,0,0,0.4), 0 12px 32px rgba(0,0,0,0.5)',
      shadowSm: '0 1px 3px rgba(0,0,0,0.45)',
      statusDark: true,
    },
  },

  // ── 2 · CRIMSON (school colors — University of Alabama) ────────────────
  // A genuinely separate direction, not sage-with-a-red-button. It previously reused
  // sage's surfaces/text/borders verbatim and swapped only the four accent* tokens, which
  // is exactly why it read as "the same app with a different button colour".
  //
  // Identity: CRIMSON + GRAY. The neutrals are cool, slightly crimson-tinted grays — no
  // warm cream, no green in the text — so the whole surface reads as steel/graphite and the
  // UA crimson (#9E1B32) lands as the single loud colour against it. The buttons are more
  // compactly rounded than sage's (10 vs 12), and the headings are tighter, so the mode is
  // recognisable in a glance even in a greyscale screenshot.
  // `good` stays green: semantic colours must not follow the brand.
  crimson: {
    headingFont: HEADING_FONT,
    headingFontSemi: HEADING_FONT_SEMIBOLD,
    headingWeight: 700,
    headingTracking: '-0.022em',
    btnRadius: '10px',
    chipRadius: '999px',
    cardRadius: '14px',
    fieldRadius: '10px',
    light: {
      bg: '#F1F2F4', surface: '#FFFFFF', surface2: '#E4E6EA', surfaceAlt: '#F8F9FA',
      text: '#1B1D21', text2: '#545A62', text3: '#8A9199',
      border: 'rgba(27,29,33,0.13)', borderStrong: 'rgba(27,29,33,0.28)',
      accent: '#9E1B32', accentText: '#9E1B32', accentPress: '#7B1426', accentWeak: '#F7E6E9', accentBorder: 'rgba(158,27,50,0.42)',
      onAccent: '#FFFFFF', good: '#4F8A4A', goodWeak: '#E5F0E2', danger: '#D23F31', dangerWeak: 'rgba(210,63,49,0.12)',
      band: '#9E1B32', onBand: '#FFFFFF', bandWordmark: '#FFFFFF', bandStatusDark: true,
      shadow: '0 1px 2px rgba(27,29,33,0.06), 0 10px 26px rgba(27,29,33,0.09)',
      shadowSm: '0 1px 2px rgba(27,29,33,0.08)',
      statusDark: false,
    },
    dark: {
      bg: '#131417', surface: '#1C1E22', surface2: '#282B31', surfaceAlt: '#17191C',
      text: '#F2F3F5', text2: 'rgba(242,243,245,0.66)', text3: 'rgba(242,243,245,0.42)',
      border: 'rgba(214,220,228,0.14)', borderStrong: 'rgba(214,220,228,0.3)',
      accent: '#CF3B52', accentText: '#F68C9C', accentPress: '#B23146', accentWeak: 'rgba(207,59,82,0.18)', accentBorder: 'rgba(207,59,82,0.45)',
      onAccent: '#FFFFFF', good: '#7FC079', goodWeak: 'rgba(127,192,121,0.16)', danger: '#FF6B5E', dangerWeak: 'rgba(255,107,94,0.16)',
      band: '#6E1526', onBand: '#F2F3F5', bandWordmark: '#FFFFFF', bandStatusDark: true,
      shadow: '0 1px 2px rgba(0,0,0,0.45), 0 12px 32px rgba(0,0,0,0.55)',
      shadowSm: '0 1px 3px rgba(0,0,0,0.5)',
      statusDark: true,
    },
  },
};

/** Flat, resolved token map for one direction + mode. */
export type Theme = ColorTokens & ShapeTokens & {
  bodyFont: string;
};

/**
 * Resolve a direction + light/dark into a single flat token object.
 * Mirrors `themeStyle()` in the handoff, minus the CSS-variable wrapping.
 */
export function resolveTheme(direction: Direction = 'sage', dark = false): Theme {
  const t = THEMES[direction] ?? THEMES.sage;
  const c = dark ? t.dark : t.light;
  return {
    ...c,
    headingFont: t.headingFont,
    headingFontSemi: t.headingFontSemi,
    headingWeight: t.headingWeight,
    headingTracking: t.headingTracking,
    btnRadius: t.btnRadius,
    chipRadius: t.chipRadius,
    cardRadius: t.cardRadius,
    fieldRadius: t.fieldRadius,
    bodyFont: BODY_FONT,
  };
}

export function statusIsDark(direction: Direction = 'sage', dark = false): boolean {
  const t = THEMES[direction] ?? THEMES.sage;
  return (dark ? t.dark : t.light).statusDark;
}
