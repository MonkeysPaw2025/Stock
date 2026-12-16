import { Pressable, StyleSheet, View } from 'react-native';

import { checkedProps, pressOpacity, spaceKey } from '@/features/common';
import type { PressState } from '@/features/common';
import { createThemedStyles, HIT_TARGET } from '@/theme';
import { Icon } from '@/ui';

/** Props for {@link RatingStars}. */
export interface RatingStarsProps {
  /** 1 to 5, or `null` for not rated. */
  value: number | null;
  /** Called with the new rating, or `null` when the current one is pressed again. */
  onChange: (rating: number | null) => void;
  testID?: string;
}

const LABELS = ['Not for me', 'It was fine', 'Good', 'Very good', 'Loved it'] as const;
const STARS = [1, 2, 3, 4, 5] as const;

const useStyles = createThemedStyles(() =>
  StyleSheet.create({
    root: { flexDirection: 'row', marginLeft: -10 },
    star: { width: HIT_TARGET, height: HIT_TARGET, alignItems: 'center', justifyContent: 'center' },
  }),
);

/** The words for a rating, for the line beside the stars. */
export function ratingLabel(rating: number | null): string {
  return rating === null ? 'Not rated' : (LABELS[rating - 1] ?? 'Not rated');
}

/**
 * Five stars for how a worn outfit felt. A radio group: each star is a full-size target, and
 * pressing the current rating clears it.
 */
export function RatingStars({ value, onChange, testID = 'rating' }: RatingStarsProps) {
  const styles = useStyles();
  return (
    <View accessibilityRole="radiogroup" accessibilityLabel="Rating" style={styles.root} testID={testID}>
      {STARS.map((star) => {
        const filled = value !== null && star <= value;
        const press = (): void => onChange(value === star ? null : star);
        return (
          <Pressable
            key={star}
            accessibilityRole="radio"
            accessibilityLabel={`${star} of 5, ${LABELS[star - 1].toLowerCase()}`}
            {...checkedProps(value === star)}
            {...spaceKey(press)}
            onPress={press}
            style={(state: PressState) => [styles.star, { opacity: pressOpacity(state) }]}
            testID={`${testID}-${star}`}
          >
            <Icon name={filled ? 'star' : 'star-outline'} size={26} tone={filled ? 'accent' : 'muted'} />
          </Pressable>
        );
      })}
    </View>
  );
}
