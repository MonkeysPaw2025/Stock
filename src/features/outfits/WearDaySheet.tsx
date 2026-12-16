import { useState } from 'react';

import { formatDayLong, formatDayRelative, formatDayShort, outfitKey } from '@/engine';
import { dayInSentence, useToday } from '@/features/common';
import type { DayKey } from '@/shared/domain';
import { useWardrobeStore } from '@/state';
import { Button, ChipGroup, Sheet, Stack, Text } from '@/ui';
import type { ChipOption } from '@/ui';

import { recentDays } from './outfitLogic';

/** Props for {@link WearDaySheet}. */
export interface WearDaySheetProps {
  visible: boolean;
  onClose: () => void;
  /** The pieces to log. Used to say whether a day already has them. */
  itemIds: readonly string[];
  /** Called with the chosen day. Close the sheet here, then log. */
  onConfirm: (date: DayKey) => void;
  testID?: string;
}

/** How far back a wear can be logged from here. Older days are reached through the planner. */
const DAYS_BACK = 7;

/**
 * Picks the day an outfit was worn: today or one of the last few days. Logging something that
 * was worn earlier keeps the wear counts honest.
 */
export function WearDaySheet({
  visible,
  onClose,
  itemIds,
  onConfirm,
  testID = 'wear-day-sheet',
}: WearDaySheetProps) {
  const today = useToday();
  const [date, setDate] = useState<DayKey>(today);
  const [wasVisible, setWasVisible] = useState(visible);
  if (visible !== wasVisible) {
    setWasVisible(visible);
    if (visible) setDate(today);
  }

  const key = outfitKey(itemIds);
  const alreadyLogged = useWardrobeStore((state) =>
    state.wearLogs.some((log) => log.date === date && outfitKey(log.itemIds) === key),
  );

  const options: ChipOption<DayKey>[] = recentDays(today, DAYS_BACK).map((day, index) => ({
    value: day,
    label: index < 2 ? formatDayRelative(day, today) : formatDayShort(day),
    testID: `${testID}-day-${index}`,
  }));

  return (
    <Sheet
      visible={visible}
      onClose={onClose}
      title="When did you wear it?"
      description={formatDayLong(date)}
      footer={
        <Button
          label={
            alreadyLogged
              ? `Already logged for ${dayInSentence(date, today)}`
              : `Log for ${dayInSentence(date, today)}`
          }
          icon="checkmark"
          fullWidth
          disabled={alreadyLogged}
          onPress={() => onConfirm(date)}
          testID={`${testID}-confirm`}
        />
      }
      testID={testID}
    >
      <Stack gap="md">
        <ChipGroup
          options={options}
          value={date}
          onChange={(next) => {
            if (next !== null) setDate(next);
          }}
          accessibilityLabel="Day worn"
          testID={`${testID}-days`}
        />
        <Text variant="caption" tone="muted">
          Earlier days can be logged from the planner.
        </Text>
      </Stack>
    </Sheet>
  );
}
