import { useId } from 'react';
import { View } from 'react-native';
import Svg, { Circle, ClipPath, Defs, G, Path } from 'react-native-svg';

import type { Pattern, Subcategory } from '@/shared/taxonomy';
import { SUBCATEGORY_INFO } from '@/shared/taxonomy';
import { useTheme } from '@/theme';

import { contrastRatio, normalizeHex } from '../internal/color';
import { glyphPalette } from './glyphColor';
import { GLYPH_BOX, glyphFor } from './glyphs';
import { patternOverlay } from './patternOverlay';

/** Props for {@link GarmentGlyph}. */
export interface GarmentGlyphProps {
  subcategory: Subcategory;
  /** The garment's dominant colour, `#RRGGBB`. */
  color: string;
  /** The garment's second colour, used for stripes, checks and dots when it differs enough from the first. */
  secondaryColor?: string | null;
  /** Stripes, checks and dots are drawn over the fill; other patterns are drawn plain. Defaults to `solid`. */
  pattern?: Pattern;
  /** Edge length of the square drawing, in points. */
  size: number;
  /**
   * The colour the glyph sits on, used to pick an outline that stays visible. Defaults to the
   * theme's recessed surface, which is what garment tiles use.
   */
  background?: string;
  /**
   * Wash the garment out, for a piece that is not available right now (in the laundry). Only the
   * fill fades: the outline and inner lines keep their full contrast, so a navy or black piece
   * on the dark theme, or a white one on the light theme, is still there to see.
   */
  dimmed?: boolean;
  /** Names the drawing for screen readers. Without it the glyph is decorative. */
  accessibilityLabel?: string;
  testID?: string;
}

/** How much of a dimmed garment's fill is left. */
const DIMMED_FILL_OPACITY = 0.45;

const VIEW_BOX = `0 0 ${GLYPH_BOX} ${GLYPH_BOX}`;
/** A second colour this close to the first would make an invisible pattern. */
const MIN_PATTERN_CONTRAST = 1.25;

/**
 * An original flat-lay drawing of a garment, tinted with its colour: what the app shows for a
 * piece that has no photo. One silhouette per group of subcategories; white and black pieces
 * keep a visible outline on both themes; striped, checked and dotted pieces get an overlay.
 */
export function GarmentGlyph({
  subcategory,
  color,
  secondaryColor,
  pattern = 'solid',
  size,
  background,
  dimmed = false,
  accessibilityLabel,
  testID,
}: GarmentGlyphProps) {
  const theme = useTheme();
  const clipId = `glyph-${useId().replace(/[^a-zA-Z0-9]/g, '')}`;
  if (!(size > 0)) return null;

  const spec = glyphFor(subcategory);
  const palette = glyphPalette(color, background ?? theme.colors.surfaceAlt);
  const overlay = patternOverlay(pattern);
  const hasOverlay = overlay.lines !== null || overlay.dots.length > 0;
  const second = secondaryColor ? normalizeHex(secondaryColor) : null;
  const mark =
    second !== null && contrastRatio(second, palette.fill) >= MIN_PATTERN_CONTRAST ? second : palette.detail;
  // About 1 pt on thumbnails and 2 pt on heroes, whatever the scale of the drawing.
  const stroke = (GLYPH_BOX * (size < 40 ? 1 : size < 96 ? 1.5 : 2)) / size;
  const clip = `url(#${clipId})`;
  const fillOpacity = dimmed ? DIMMED_FILL_OPACITY : 1;
  const labelled = accessibilityLabel !== undefined;

  return (
    <View
      accessible={labelled}
      accessibilityRole={labelled ? 'image' : undefined}
      accessibilityLabel={accessibilityLabel ?? SUBCATEGORY_INFO[subcategory].label}
      aria-hidden={labelled ? undefined : true}
      importantForAccessibility={labelled ? 'yes' : 'no-hide-descendants'}
      style={{ width: size, height: size }}
      testID={testID}
    >
      <Svg width={size} height={size} viewBox={VIEW_BOX}>
        {hasOverlay ? (
          <Defs>
            <ClipPath id={clipId}>
              <Path d={spec.body} clipRule="evenodd" />
            </ClipPath>
          </Defs>
        ) : null}
        {/* The fill and its pattern fade together when dimmed; everything stroked stays crisp. */}
        <G opacity={fillOpacity}>
          <Path d={spec.body} fill={palette.fill} fillRule="evenodd" />
          {overlay.lines !== null ? (
            <Path d={overlay.lines} stroke={mark} strokeWidth={overlay.lineWidth} fill="none" clipPath={clip} />
          ) : null}
          {overlay.dots.length > 0 ? (
            <G clipPath={clip}>
              {overlay.dots.map(([x, y, radius]) => (
                <Circle key={`${x}-${y}`} cx={x} cy={y} r={radius} fill={mark} />
              ))}
            </G>
          ) : null}
        </G>
        <Path d={spec.body} fill="none" stroke={palette.outline} strokeWidth={stroke} strokeLinejoin="round" />
        {spec.trim ? (
          <Path
            d={spec.trim}
            fill={palette.trim}
            fillOpacity={fillOpacity}
            fillRule="evenodd"
            stroke={palette.outline}
            strokeWidth={stroke}
            strokeLinejoin="round"
          />
        ) : null}
        {spec.lines ? (
          <Path
            d={spec.lines}
            fill="none"
            stroke={palette.detail}
            strokeWidth={stroke * 0.85}
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        ) : null}
        {spec.dots?.map(([x, y, radius]) => (
          <Circle key={`${x}-${y}`} cx={x} cy={y} r={radius} fill={palette.detail} />
        ))}
      </Svg>
    </View>
  );
}
