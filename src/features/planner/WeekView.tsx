import { StyleSheet, View } from 'react-native';

import { addDays, startOfWeek, weekOf } from '@/engine';
import type { DayKey } from '@/shared/domain';
import { createThemedStyles } from '@/theme';
import { Button, Card, Divider, IconButton, Text } from '@/ui';

import { DayRow } from './DayRow';
import { summarizeDays, weekLabel, weekTitle } from './plannerLogic';
import type { PlannerData } from './plannerLogic';

/** Props for {@link WeekView}. */
export interface WeekViewProps {
  /** Any day of the week to show. */
  anchor: DayKey;
  today: DayKey;
  data: PlannerData;
  onAnchorChange: (day: DayKey) => void;
  onOpenDay: (day: DayKey) => void;
}

const useStyles = createThemedStyles((theme) =>
  StyleSheet.create({
    root: { gap: theme.spacing.md },
    nav: { flexDirection: 'row', alignItems: 'center', gap: theme.spacing.sm },
    titles: { flex: 1, minWidth: 0, gap: 0 },
    arrows: { flexDirection: 'row', alignItems: 'center' },
    rows: { paddingVertical: theme.spacing.xs },
  }),
);

/**
 * A week at a glance, Monday to Sunday: seven rows, each with its plan or what was worn and the
 * forecast, with arrows to the weeks around it.
 */
export function WeekView({ anchor, today, data, onAnchorChange, onOpenDay }: WeekViewProps) {
  const styles = useStyles();
  const days = weekOf(anchor);
  const start = startOfWeek(anchor);
  const current = startOfWeek(today);
  const label = weekLabel(start, current);
  const summaries = summarizeDays(days, today, data);

  return (
    <View style={styles.root} testID="planner-week">
      <View style={styles.nav}>
        <View style={styles.titles}>
          <Text variant="heading" accessibilityRole="header" aria-level={2} testID="planner-week-title">
            {weekTitle(days, today)}
          </Text>
          {label ? (
            <Text variant="caption" tone="muted" testID="planner-week-label">
              {label}
            </Text>
          ) : null}
        </View>
        {start !== current ? (
          <Button
            label="This week"
            variant="ghost"
            size="sm"
            onPress={() => onAnchorChange(today)}
            testID="planner-week-today"
          />
        ) : null}
        <View style={styles.arrows}>
          <IconButton
            icon="chevron-back"
            accessibilityLabel="Previous week"
            onPress={() => onAnchorChange(addDays(start, -7))}
            testID="planner-week-previous"
          />
          <IconButton
            icon="chevron-forward"
            accessibilityLabel="Next week"
            onPress={() => onAnchorChange(addDays(start, 7))}
            testID="planner-week-next"
          />
        </View>
      </View>
      <Card padding="none" style={styles.rows}>
        {summaries.map((summary, position) => (
          <View key={summary.date}>
            {position > 0 ? <Divider inset="lg" /> : null}
            <DayRow summary={summary} onPress={() => onOpenDay(summary.date)} />
          </View>
        ))}
      </Card>
    </View>
  );
}
