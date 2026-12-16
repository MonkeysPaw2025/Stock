import { useEffect, useState } from 'react';
import { Linking, Platform, StyleSheet, View } from 'react-native';

import { syncDailyReminder } from '@/services';
import type { Settings } from '@/shared/domain';
import { useProfileStore } from '@/state';
import { createThemedStyles } from '@/theme';
import { Banner, Card, Divider, Row, Section, Stepper, Text, ToggleRow } from '@/ui';

import { formatReminderTime, padTime, REMINDER_MINUTE_STEP, reminderNote } from './settingsLogic';
import type { ReminderProblem } from './settingsLogic';

type Reminder = Settings['dailyReminder'];

const IS_WEB = Platform.OS === 'web';

const useStyles = createThemedStyles((theme) =>
  StyleSheet.create({
    row: { paddingHorizontal: theme.spacing.lg },
    time: { gap: theme.spacing.lg, padding: theme.spacing.lg },
  }),
);

/**
 * The daily reminder: on or off, and when. The system has the last word on whether it can
 * actually be shown, so every change is synced with it and the section reports what came back:
 * scheduled, refused because notifications are off, or not possible on this device. In a
 * browser nothing can be scheduled at all, and the section says so instead of offering a
 * switch that would do nothing.
 */
export function ReminderSection() {
  const styles = useStyles();
  const reminder = useProfileStore((state) => state.settings.dailyReminder);
  const [problem, setProblem] = useState<ReminderProblem | null>(null);
  const [busy, setBusy] = useState(false);

  // A reminder that is on may have lost its permission since it was set. Find out once.
  useEffect(() => {
    if (IS_WEB) return undefined;
    const current = useProfileStore.getState().settings.dailyReminder;
    if (!current.enabled) return undefined;
    let active = true;
    void syncDailyReminder(current).then((result) => {
      if (active) setProblem(result.scheduled ? null : (result.reason ?? null));
    });
    return () => {
      active = false;
    };
  }, []);

  const apply = async (next: Reminder): Promise<void> => {
    setBusy(true);
    try {
      const result = await syncDailyReminder(next);
      if (next.enabled && !result.scheduled) {
        // Not scheduled: keep the switch honest and say why.
        setProblem(result.reason ?? 'unsupported');
        useProfileStore.getState().updateSettings({ dailyReminder: { ...next, enabled: false } });
        return;
      }
      setProblem(null);
      useProfileStore.getState().updateSettings({ dailyReminder: next });
    } finally {
      setBusy(false);
    }
  };

  const setTime = (patch: Partial<Reminder>): void => {
    const next = { ...reminder, ...patch };
    // The time is stored either way; the system is only told when a reminder is on.
    if (next.enabled && !IS_WEB) void apply(next);
    else useProfileStore.getState().updateSettings({ dailyReminder: next });
  };

  const note = reminderNote(reminder.enabled, problem, IS_WEB);
  const time = formatReminderTime(reminder.hour, reminder.minute);
  // A browser has nothing to switch on. A switch that is somehow on there can still be turned off.
  const switchDisabled = busy || (IS_WEB && !reminder.enabled);

  return (
    <Section
      title="Daily reminder"
      description="A notification once a day, when your outfits for the day are ready."
      testID="settings-reminder"
    >
      <Card padding="none">
        <View style={styles.row}>
          <ToggleRow
            label="Remind me each day"
            description={
              reminder.enabled
                ? `On, every day at ${time}.`
                : IS_WEB
                  ? 'Not available in a browser.'
                  : `Off. Would arrive at ${time}.`
            }
            icon="notifications-outline"
            value={reminder.enabled}
            disabled={switchDisabled}
            onValueChange={(enabled) => {
              if (IS_WEB)
                useProfileStore.getState().updateSettings({ dailyReminder: { ...reminder, enabled: false } });
              else void apply({ ...reminder, enabled });
            }}
            testID="settings-reminder-toggle"
          />
        </View>
        {IS_WEB ? null : (
          <>
            <Divider inset="lg" />
            <View style={styles.time}>
              <Row justify="between">
                <Text variant="bodyStrong">Time</Text>
                <Text variant="bodyStrong" tone="muted" testID="settings-reminder-time">
                  {time}
                </Text>
              </Row>
              <Stepper
                label="Hour"
                value={reminder.hour}
                onChange={(hour) => setTime({ hour })}
                min={0}
                max={23}
                wrap
                formatValue={padTime}
                testID="settings-reminder-hour"
              />
              <Stepper
                label="Minute"
                value={reminder.minute}
                onChange={(minute) => setTime({ minute })}
                min={0}
                max={60 - REMINDER_MINUTE_STEP}
                step={REMINDER_MINUTE_STEP}
                wrap
                formatValue={padTime}
                testID="settings-reminder-minute"
              />
            </View>
          </>
        )}
      </Card>
      {note ? (
        <Banner
          tone={note.tone}
          title={note.title ?? undefined}
          message={note.message}
          action={
            note.offerSystemSettings
              ? {
                  label: 'Open system settings',
                  onPress: () => void Linking.openSettings().catch(() => undefined),
                  testID: 'settings-reminder-system',
                }
              : undefined
          }
          testID="settings-reminder-note"
        />
      ) : null}
    </Section>
  );
}
