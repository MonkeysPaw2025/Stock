import { useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';

import { WEEKDAY_NAMES } from '@/engine';
import {
  normalizeWeek,
  occasionLabel,
  OccasionPicker,
  pressOpacity,
  setWeekdayOccasion,
  WEEKDAY_DISPLAY_ORDER,
  WORKDAYS,
} from '@/features/common';
import type { PressState, WeekdayIndex } from '@/features/common';
import type { Occasion } from '@/shared/taxonomy';
import { createThemedStyles, HIT_TARGET } from '@/theme';
import { Button, Icon, Text } from '@/ui';

import { withWorkdays, workdaysAre } from './profileLogic';

/** Props for {@link WeekEditor}. */
export interface WeekEditorProps {
  /** Seven occasions, Sunday first, as the profile stores them. */
  value: readonly Occasion[];
  /** Called with the whole week after every change. */
  onChange: (week: Occasion[]) => void;
  testID?: string;
}

const useStyles = createThemedStyles((theme) =>
  StyleSheet.create({
    root: {
      borderRadius: theme.radius.lg,
      borderWidth: StyleSheet.hairlineWidth,
      borderColor: theme.colors.border,
      backgroundColor: theme.colors.bg,
      overflow: 'hidden',
    },
    rule: {
      height: StyleSheet.hairlineWidth,
      backgroundColor: theme.colors.border,
      marginLeft: theme.spacing.lg,
    },
    row: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: theme.spacing.md,
      minHeight: HIT_TARGET + 4,
      paddingHorizontal: theme.spacing.lg,
    },
    day: { flex: 1, minWidth: 0 },
    panel: {
      gap: theme.spacing.md,
      paddingHorizontal: theme.spacing.lg,
      paddingTop: theme.spacing.xs,
      paddingBottom: theme.spacing.lg,
    },
    start: { alignSelf: 'flex-start' },
  }),
);

/**
 * The usual week, one row per day with what it normally calls for. A row opens in place to
 * change its occasion; only one is open at a time, so the list never turns into a wall of
 * chips. From a weekday, one more tap copies the choice to Monday through Friday.
 */
export function WeekEditor({ value, onChange, testID = 'week-editor' }: WeekEditorProps) {
  const styles = useStyles();
  const week = normalizeWeek(value);
  const [open, setOpen] = useState<WeekdayIndex | null>(null);

  return (
    <View style={styles.root} testID={testID}>
      {WEEKDAY_DISPLAY_ORDER.map((day, index) => {
        const occasion = week[day] ?? 'everyday';
        const expanded = open === day;
        const name = WEEKDAY_NAMES[day];
        const isWorkday = WORKDAYS.includes(day);
        return (
          <View key={day}>
            {index > 0 ? <View style={styles.rule} /> : null}
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={`${name}: ${occasionLabel(occasion)}`}
              accessibilityHint={expanded ? 'Closes the choices' : 'Shows the choices'}
              accessibilityState={{ expanded }}
              aria-expanded={expanded}
              onPress={() => setOpen(expanded ? null : day)}
              style={(state: PressState) => [styles.row, { opacity: pressOpacity(state) }]}
              testID={`${testID}-day-${day}`}
            >
              <Text variant="bodyStrong" style={styles.day}>
                {name}
              </Text>
              <Text variant="body" tone={expanded ? 'accent' : 'muted'} testID={`${testID}-value-${day}`}>
                {occasionLabel(occasion)}
              </Text>
              <Icon name={expanded ? 'chevron-up' : 'chevron-down'} size={18} tone="faint" />
            </Pressable>
            {expanded ? (
              <View style={styles.panel}>
                <OccasionPicker
                  value={occasion}
                  onChange={(next) => onChange(setWeekdayOccasion(week, day, next))}
                  layout="wrap"
                  showHint
                  accessibilityLabel={`${name}s usually call for`}
                  testID={`${testID}-occasion`}
                />
                {isWorkday && !workdaysAre(week, occasion) ? (
                  <View style={styles.start}>
                    <Button
                      label={`Use ${occasionLabel(occasion).toLowerCase()} Monday to Friday`}
                      variant="secondary"
                      size="sm"
                      onPress={() => onChange(withWorkdays(week, occasion))}
                      testID={`${testID}-copy-workdays`}
                    />
                  </View>
                ) : null}
              </View>
            ) : null}
          </View>
        );
      })}
    </View>
  );
}
