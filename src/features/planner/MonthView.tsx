import { Pressable, StyleSheet, View } from 'react-native';

import {
  formatDayLong,
  formatMonthTitle,
  monthGrid,
  monthIndexOf,
  parseDayKey,
  weekdayLabels,
  yearOf,
} from '@/engine';
import { currentDateProps, pluralize, pressOpacity } from '@/features/common';
import type { PressState } from '@/features/common';
import type { DayKey } from '@/shared/domain';
import { createThemedStyles, HIT_TARGET } from '@/theme';
import { Button, Card, Divider, IconButton, Section, Text } from '@/ui';

import { DayRow } from './DayRow';
import { shiftMonth, summarizeDay } from './plannerLogic';
import type { PlannerData } from './plannerLogic';

/** Props for {@link MonthView}. */
export interface MonthViewProps {
  /** Any day of the month to show. */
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
    titles: { flex: 1, minWidth: 0 },
    arrows: { flexDirection: 'row', alignItems: 'center' },
    grid: { gap: theme.spacing.xs },
    week: { flexDirection: 'row' },
    head: { flex: 1, alignItems: 'center', paddingVertical: theme.spacing.xs },
    cell: {
      flex: 1,
      minHeight: HIT_TARGET + 10,
      alignItems: 'center',
      justifyContent: 'center',
      gap: 3,
      borderRadius: theme.radius.sm,
    },
    number: { minWidth: 30, height: 30, borderRadius: 15, alignItems: 'center', justifyContent: 'center' },
    today: { backgroundColor: theme.colors.accentSoft },
    marks: { flexDirection: 'row', gap: 3, height: 6 },
    mark: { width: 6, height: 6, borderRadius: 3 },
    planned: { backgroundColor: theme.colors.accent },
    worn: { backgroundColor: theme.colors.text },
    legend: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: theme.spacing.lg },
    legendItem: { flexDirection: 'row', alignItems: 'center', gap: theme.spacing.xs + 2 },
    rows: { paddingVertical: theme.spacing.xs },
  }),
);

/** Planned days listed under the calendar. */
const COMING_UP_SHOWN = 5;

/** The first day of a month as a day key. */
const firstOf = (year: number, monthIndex: number): DayKey =>
  `${String(year).padStart(4, '0')}-${String(monthIndex + 1).padStart(2, '0')}-01`;

/**
 * A month at a glance: a dot for a day with a plan, a darker one for a day something was worn.
 * Tapping a day opens it, the same as in the week.
 */
export function MonthView({ anchor, today, data, onAnchorChange, onOpenDay }: MonthViewProps) {
  const styles = useStyles();
  const year = yearOf(anchor);
  const monthIndex = monthIndexOf(anchor);
  const weeks = monthGrid(year, monthIndex);
  const isCurrent = year === yearOf(today) && monthIndex === monthIndexOf(today);

  const move = (delta: number): void => {
    const next = shiftMonth(year, monthIndex, delta);
    onAnchorChange(firstOf(next.year, next.monthIndex));
  };

  const cells = weeks.map((week) =>
    week.map((date) => {
      const summary = summarizeDay(date, today, data);
      return {
        summary,
        date,
        inMonth: monthIndexOf(date) === monthIndex,
        hasPlan: summary.planned !== null && summary.kind !== 'past',
        hasWorn: summary.worn.length > 0,
        kind: summary.kind,
      };
    }),
  );
  const ofMonth = cells.flat().filter((cell) => cell.inMonth);
  const plannedDays = ofMonth.filter((cell) => cell.hasPlan).length;
  const wornDays = ofMonth.filter((cell) => cell.hasWorn).length;
  // What the dots stand for, spelled out: the month's plans from today on.
  const comingUp = ofMonth.filter((cell) => cell.hasPlan && cell.kind !== 'past').slice(0, COMING_UP_SHOWN);

  return (
    <View style={styles.root} testID="planner-month">
      <View style={styles.nav}>
        <View style={styles.titles}>
          <Text variant="heading" accessibilityRole="header" aria-level={2} testID="planner-month-title">
            {formatMonthTitle(year, monthIndex)}
          </Text>
          <Text variant="caption" tone="muted" testID="planner-month-summary">
            {plannedDays + wornDays === 0
              ? 'Nothing planned or logged'
              : [
                  wornDays > 0 ? `Worn on ${pluralize(wornDays, 'day')}` : null,
                  plannedDays > 0 ? `${pluralize(plannedDays, 'day')} planned` : null,
                ]
                  .filter(Boolean)
                  .join(' · ')}
          </Text>
        </View>
        {isCurrent ? null : (
          <Button
            label="This month"
            variant="ghost"
            size="sm"
            onPress={() => onAnchorChange(today)}
            testID="planner-month-today"
          />
        )}
        <View style={styles.arrows}>
          <IconButton
            icon="chevron-back"
            accessibilityLabel="Previous month"
            onPress={() => move(-1)}
            testID="planner-month-previous"
          />
          <IconButton
            icon="chevron-forward"
            accessibilityLabel="Next month"
            onPress={() => move(1)}
            testID="planner-month-next"
          />
        </View>
      </View>

      <Card padding="sm">
        <View style={styles.grid}>
          <View style={styles.week}>
            {weekdayLabels().map((label) => (
              <View key={label} style={styles.head}>
                <Text variant="overline" tone="muted" allowFontScaling={false}>
                  {label}
                </Text>
              </View>
            ))}
          </View>
          {cells.map((week) => (
            <View key={week[0]?.date} style={styles.week}>
              {week.map(({ date, inMonth, hasPlan, hasWorn, kind }) => {
                const isToday = kind === 'today';
                const spoken = [
                  isToday ? `Today, ${formatDayLong(date)}` : formatDayLong(date),
                  hasWorn ? 'something worn' : null,
                  hasPlan ? 'has a plan' : null,
                ]
                  .filter(Boolean)
                  .join(', ');
                return (
                  <Pressable
                    key={date}
                    accessibilityRole="button"
                    accessibilityLabel={spoken}
                    {...currentDateProps(isToday)}
                    onPress={() => onOpenDay(date)}
                    style={(press: PressState) => [styles.cell, { opacity: pressOpacity(press) }]}
                    testID={`planner-month-day-${date}`}
                  >
                    <View style={[styles.number, isToday && styles.today]}>
                      <Text
                        variant={isToday ? 'bodyStrong' : 'body'}
                        tone={isToday ? 'accent' : inMonth ? 'default' : 'faint'}
                        allowFontScaling={false}
                      >
                        {parseDayKey(date).getDate()}
                      </Text>
                    </View>
                    <View style={styles.marks}>
                      {hasWorn ? (
                        <View style={[styles.mark, styles.worn]} testID={`planner-month-worn-${date}`} />
                      ) : null}
                      {hasPlan ? (
                        <View
                          style={[styles.mark, styles.planned]}
                          testID={`planner-month-planned-${date}`}
                        />
                      ) : null}
                    </View>
                  </Pressable>
                );
              })}
            </View>
          ))}
        </View>
      </Card>

      <View style={styles.legend}>
        <View style={styles.legendItem}>
          <View style={[styles.mark, styles.worn]} />
          <Text variant="caption" tone="muted">
            Worn
          </Text>
        </View>
        <View style={styles.legendItem}>
          <View style={[styles.mark, styles.planned]} />
          <Text variant="caption" tone="muted">
            Planned
          </Text>
        </View>
      </View>

      {comingUp.length > 0 ? (
        <Section title="Coming up" testID="planner-month-coming-up">
          <Card padding="none" style={styles.rows}>
            {comingUp.map((cell, position) => (
              <View key={cell.date}>
                {position > 0 ? <Divider inset="lg" /> : null}
                <DayRow
                  summary={cell.summary}
                  onPress={() => onOpenDay(cell.date)}
                  testIDPrefix="planner-month-row"
                />
              </View>
            ))}
          </Card>
        </Section>
      ) : null}
    </View>
  );
}
