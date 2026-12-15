/**
 * Maps the kit's semantic tones onto theme colours. Internal to `src/ui`.
 */
import type { Theme } from '@/theme';

/** Foreground tones for text and icons. */
export type Tone =
  | 'default'
  | 'muted'
  | 'faint'
  | 'accent'
  | 'danger'
  | 'success'
  | 'warning'
  | 'onAccent'
  | 'onInverse';

/** The theme colour for a foreground tone. */
export function toneColor(theme: Theme, tone: Tone): string {
  const { colors } = theme;
  switch (tone) {
    case 'default':
      return colors.text;
    case 'muted':
      return colors.textMuted;
    case 'faint':
      return colors.textFaint;
    case 'accent':
      return colors.accent;
    case 'danger':
      return colors.danger;
    case 'success':
      return colors.success;
    case 'warning':
      return colors.warning;
    case 'onAccent':
      return colors.onAccent;
    case 'onInverse':
      return colors.onInverse;
  }
}

/** Status tones shared by banners, badges, bars and toasts. */
export type StatusTone = 'neutral' | 'accent' | 'success' | 'warning' | 'danger';

/** A status tone's strong colour and its tinted background. */
export function statusColors(theme: Theme, tone: StatusTone): { strong: string; soft: string } {
  const { colors } = theme;
  switch (tone) {
    case 'neutral':
      return { strong: colors.textMuted, soft: colors.surfaceAlt };
    case 'accent':
      return { strong: colors.accent, soft: colors.accentSoft };
    case 'success':
      return { strong: colors.success, soft: colors.successSoft };
    case 'warning':
      return { strong: colors.warning, soft: colors.warningSoft };
    case 'danger':
      return { strong: colors.danger, soft: colors.dangerSoft };
  }
}
