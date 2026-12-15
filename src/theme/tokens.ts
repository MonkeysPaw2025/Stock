/**
 * Design tokens. The only place raw colour, spacing, radius and type values are defined.
 * Components read these through `useTheme()`; never hard-code a colour in a screen.
 *
 * Identity: quiet neutral surfaces so garment photos carry the colour, one warm clay accent,
 * heavy tight sans headings. No serif display type.
 */

/** The colour roles of a theme. Every colour a component draws with comes from one of these. */
export interface ThemeColors {
  /** App background. */
  bg: string;
  /** Cards, sheets, inputs. */
  surface: string;
  /** Recessed areas: garment tiles, chips, skeletons. */
  surfaceAlt: string;
  /** Primary text and icons. */
  text: string;
  /** Secondary text. */
  textMuted: string;
  /** Tertiary text, placeholders, disabled. */
  textFaint: string;
  /** Hairlines and input borders. */
  border: string;
  /** Brand accent: primary buttons, active tab, key highlights. */
  accent: string;
  /** Text or icons placed on `accent`. */
  onAccent: string;
  /** Tinted accent background for selected chips and callouts. */
  accentSoft: string;
  /** Solid inverse block (dark on light theme, light on dark theme) for hero buttons. */
  inverse: string;
  onInverse: string;
  success: string;
  successSoft: string;
  warning: string;
  warningSoft: string;
  danger: string;
  dangerSoft: string;
  /** Modal backdrop. */
  scrim: string;
}

/** Colours of the light theme. */
export const lightColors: ThemeColors = {
  bg: '#F6F6F3',
  surface: '#FFFFFF',
  surfaceAlt: '#ECECE7',
  text: '#16161A',
  textMuted: '#5E5E68',
  textFaint: '#9A9AA3',
  border: '#E1E1DB',
  accent: '#C2502F',
  onAccent: '#FFFFFF',
  accentSoft: '#F7E4DC',
  inverse: '#16161A',
  onInverse: '#FFFFFF',
  success: '#2F7D55',
  successSoft: '#DDEFE4',
  warning: '#A86A12',
  warningSoft: '#F7EBCF',
  danger: '#B3261E',
  dangerSoft: '#F9DEDC',
  scrim: 'rgba(10, 10, 14, 0.45)',
};

/** Colours of the dark theme. */
export const darkColors: ThemeColors = {
  bg: '#0E0E11',
  surface: '#18181D',
  surfaceAlt: '#232329',
  text: '#F3F3F0',
  textMuted: '#A9A9B3',
  textFaint: '#6C6C76',
  border: '#2C2C34',
  accent: '#E2785A',
  onAccent: '#1A0D08',
  accentSoft: '#3A211A',
  inverse: '#F3F3F0',
  onInverse: '#16161A',
  success: '#62B98A',
  successSoft: '#17301F',
  warning: '#E0A84A',
  warningSoft: '#33270F',
  danger: '#F2867E',
  dangerSoft: '#3B1614',
  scrim: 'rgba(0, 0, 0, 0.6)',
};

/** 4-point spacing scale. */
export const spacing = {
  none: 0,
  xxs: 2,
  xs: 4,
  sm: 8,
  md: 12,
  lg: 16,
  xl: 20,
  xxl: 24,
  xxxl: 32,
  huge: 48,
} as const;
/** A step of the spacing scale, by name. */
export type SpacingKey = keyof typeof spacing;

/** Corner radii. `pill` rounds any height into a capsule. */
export const radius = {
  sm: 8,
  md: 12,
  lg: 16,
  xl: 24,
  pill: 999,
} as const;

/** Type ramp. Font family is the platform system sans. */
export const typography = {
  display: { fontSize: 34, lineHeight: 38, fontWeight: '800', letterSpacing: -0.8 },
  title: { fontSize: 26, lineHeight: 31, fontWeight: '800', letterSpacing: -0.5 },
  heading: { fontSize: 20, lineHeight: 25, fontWeight: '700', letterSpacing: -0.3 },
  subheading: { fontSize: 17, lineHeight: 22, fontWeight: '700', letterSpacing: -0.2 },
  body: { fontSize: 16, lineHeight: 23, fontWeight: '400', letterSpacing: 0 },
  bodyStrong: { fontSize: 16, lineHeight: 23, fontWeight: '600', letterSpacing: 0 },
  label: { fontSize: 14, lineHeight: 19, fontWeight: '600', letterSpacing: 0 },
  caption: { fontSize: 13, lineHeight: 18, fontWeight: '400', letterSpacing: 0 },
  overline: { fontSize: 11, lineHeight: 14, fontWeight: '700', letterSpacing: 1.1 },
} as const;
/** A step of the type ramp, by name. */
export type TypographyVariant = keyof typeof typography;

/** Minimum touch target edge, in points. */
export const HIT_TARGET = 44;

/** Content never grows wider than this on tablets and web. */
export const MAX_CONTENT_WIDTH = 560;

/** Everything a component styles itself with. Read it through `useTheme()`. */
export interface Theme {
  scheme: 'light' | 'dark';
  colors: ThemeColors;
  spacing: typeof spacing;
  radius: typeof radius;
  typography: typeof typography;
}

/** The light theme. One stable object, so it can key caches. */
export const lightTheme: Theme = { scheme: 'light', colors: lightColors, spacing, radius, typography };
/** The dark theme. One stable object, so it can key caches. */
export const darkTheme: Theme = { scheme: 'dark', colors: darkColors, spacing, radius, typography };
