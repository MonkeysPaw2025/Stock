import { useState } from 'react';
import { Platform, StyleSheet, View } from 'react-native';

import { useSampleWardrobe } from '@/features/common';
import {
  backupFileName,
  buildBackup,
  deleteImage,
  isBackupError,
  parseBackup,
  pickBackupFile,
  shareBackupFile,
  syncDailyReminder,
} from '@/services';
import { DEMO_GARMENTS } from '@/shared/demo';
import type { Backup } from '@/shared/domain';
import {
  applyBackup,
  collectBackupData,
  flushPersistence,
  migrateBackupDocument,
  useChatStore,
  useProfileStore,
  useSessionStore,
  useWardrobeStore,
} from '@/state';
import { createThemedStyles } from '@/theme';
import {
  Banner,
  Button,
  Card,
  Divider,
  Icon,
  ListRow,
  Row,
  Section,
  Sheet,
  Spinner,
  Text,
  TextField,
  useConfirm,
  useToast,
} from '@/ui';
import type { IconName } from '@/ui';

import {
  ERASE_WORD,
  eraseSummary,
  isEraseConfirmed,
  replaceWarning,
  restoredMessage,
  summarizeBackup,
} from './settingsLogic';
import type { DataCounts } from './settingsLogic';

const IS_WEB = Platform.OS === 'web';
const ROW_INSET = 50;

interface PendingRestore {
  backup: Backup;
  /** Records in the file that did not validate and were left out while reading it. */
  dropped: number;
}

const useStyles = createThemedStyles((theme) =>
  StyleSheet.create({
    sheet: { gap: theme.spacing.lg, paddingBottom: theme.spacing.sm },
    contents: { gap: theme.spacing.md },
    line: { flexDirection: 'row', alignItems: 'center', gap: theme.spacing.md },
    lineText: { flex: 1, minWidth: 0 },
    notes: { gap: theme.spacing.sm },
    grow: { flex: 1, minWidth: 0 },
    start: { alignSelf: 'flex-start' },
  }),
);

const CONTENT_ICONS: readonly IconName[] = [
  'shirt-outline',
  'albums-outline',
  'checkmark-done-outline',
  'calendar-outline',
];

/** The four kinds of record a backup can hold, as lines with an icon. Kinds with none are left out. */
function contentLines(counts: DataCounts): { icon: IconName; text: string }[] {
  const all: [number, string, string][] = [
    [counts.pieces, 'piece', 'pieces'],
    [counts.outfits, 'saved outfit', 'saved outfits'],
    [counts.wears, 'logged wear', 'logged wears'],
    [counts.plans, 'planned day', 'planned days'],
  ];
  const lines: { icon: IconName; text: string }[] = [];
  all.forEach(([count, one, many], index) => {
    if (count > 0)
      lines.push({
        icon: CONTENT_ICONS[index] ?? 'ellipse-outline',
        text: `${count} ${count === 1 ? one : many}`,
      });
  });
  return lines;
}

/**
 * Your data: take it out, put it back, or remove it.
 *
 * - Export writes one file with the wardrobe, history, plans, profile and settings (not photos).
 * - Import reads a file, shows what it holds and what it would replace, and only then replaces.
 *   Photos the old wardrobe used and the new one does not are deleted.
 * - The sample wardrobe can be loaded or removed, and the stylist conversation cleared.
 * - Erase everything asks for a typed word, so it cannot be tapped through by accident.
 */
export function DataSection() {
  const styles = useStyles();
  const toast = useToast();
  const confirm = useConfirm();
  const pieces = useWardrobeStore((state) => state.garments.length);
  const outfits = useWardrobeStore((state) => state.outfits.length);
  const wears = useWardrobeStore((state) => state.wearLogs.length);
  const plans = useWardrobeStore((state) => state.plans.length);
  const counts: DataCounts = { pieces, outfits, wears, plans };
  const sample = useSampleWardrobe();
  const demoCount = sample.count;
  const chatCount = useChatStore((state) => state.messages.length);
  const isPro = useProfileStore((state) => state.isPro);

  const [exporting, setExporting] = useState(false);
  const [importing, setImporting] = useState(false);
  const [importError, setImportError] = useState<string | null>(null);
  // Kept while the sheet closes, so its content does not vanish on the way out.
  const [pending, setPending] = useState<PendingRestore | null>(null);
  const [restoreOpen, setRestoreOpen] = useState(false);
  const [eraseOpen, setEraseOpen] = useState(false);
  const [eraseText, setEraseText] = useState('');
  /** The file name of a backup exported from inside the erase sheet, where a toast would be hidden. */
  const [exportedAs, setExportedAs] = useState<string | null>(null);

  const deleteImages = (refs: readonly string[]): void => {
    for (const ref of refs) void deleteImage(ref).catch(() => undefined);
  };

  /** @returns The file's name once it has been handed over, or `null` with the reason it was not. */
  const writeBackup = async (): Promise<{ name: string | null; problem: string | null }> => {
    try {
      const backup = buildBackup(collectBackupData());
      const shared = await shareBackupFile(backup);
      return shared
        ? { name: backupFileName(backup), problem: null }
        : { name: null, problem: 'This device cannot share files.' };
    } catch (error) {
      return { name: null, problem: isBackupError(error) ? error.message : 'The backup could not be saved.' };
    }
  };

  const exportBackup = async (): Promise<void> => {
    if (exporting) return;
    setExporting(true);
    const { name, problem } = await writeBackup();
    setExporting(false);
    if (problem !== null) toast.show({ message: problem, tone: 'danger' });
    // On a phone the share sheet is its own confirmation; a browser download is silent.
    else if (IS_WEB && name !== null) toast.show({ message: `Saved as ${name}`, tone: 'success' });
  };

  /** The same export from inside the erase sheet, which reports in place: a toast would sit under the sheet. */
  const exportBeforeErase = async (): Promise<void> => {
    if (exporting) return;
    setExporting(true);
    const { name, problem } = await writeBackup();
    setExporting(false);
    setExportedAs(problem ?? (name === null ? null : `Saved as ${name}.`));
  };

  // Called straight from the press: a browser only opens its file chooser from a tap.
  const importBackup = async (): Promise<void> => {
    if (importing) return;
    setImportError(null);
    setImporting(true);
    try {
      const text = await pickBackupFile();
      if (text === null) return;
      const parsed = parseBackup(text, { migrate: migrateBackupDocument });
      if (!parsed.ok) {
        setImportError(parsed.error.message);
        return;
      }
      setPending({ backup: parsed.backup, dropped: parsed.droppedRecords });
      setRestoreOpen(true);
    } catch (error) {
      setImportError(isBackupError(error) ? error.message : 'The file could not be opened.');
    } finally {
      setImporting(false);
    }
  };

  const restore = (): void => {
    if (pending === null) return;
    // Toasts sit under an open sheet: close first.
    setRestoreOpen(false);
    try {
      const result = applyBackup(pending.backup);
      deleteImages(result.orphanedImageRefs);
      // The time came from the file; whether a reminder is on is this device's own business.
      const reminder = useProfileStore.getState().settings.dailyReminder;
      if (reminder.enabled && !IS_WEB) void syncDailyReminder(reminder);
      void useSessionStore.getState().refreshWeather({ force: true });
      toast.show({
        message: restoredMessage(summarizeBackup(pending.backup), pending.dropped + result.droppedRecords),
        tone: 'success',
      });
    } catch {
      toast.show({ message: 'The backup could not be restored.', tone: 'danger' });
    }
  };

  const clearChat = async (): Promise<void> => {
    const confirmed = await confirm({
      title: 'Clear the conversation?',
      message: `${chatCount === 1 ? 'The one message' : `All ${chatCount} messages`} with the stylist will be removed from this device. Outfits you saved from it stay.`,
      confirmLabel: 'Clear',
      destructive: true,
    });
    if (!confirmed) return;
    useChatStore.getState().clear();
    toast.show('Conversation cleared');
  };

  const erase = (): void => {
    if (!isEraseConfirmed(eraseText)) return;
    setEraseOpen(false);
    setEraseText('');
    const result = useWardrobeStore.getState().clearAll();
    deleteImages(result.orphanedImageRefs);
    useChatStore.getState().clear();
    const reminder = useProfileStore.getState().settings.dailyReminder;
    if (!IS_WEB) void syncDailyReminder({ ...reminder, enabled: false });
    // Onboarding is no longer done after this, so the app leads back to the welcome by itself.
    useProfileStore.getState().resetAll();
    void flushPersistence();
    toast.show('Everything was erased from this device.');
  };

  const summary = pending ? summarizeBackup(pending.backup) : null;
  const fileLines = summary ? contentLines(summary.counts) : [];

  return (
    <>
      <Section
        title="Your data"
        description="Your wardrobe is stored on this device only. A backup is a file you keep yourself."
        testID="settings-data"
      >
        <Card padding="none">
          <ListRow
            title="Export a backup"
            subtitle="One file with your pieces, outfits, history, plans, profile and settings. Photos are not included."
            icon="download-outline"
            trailing={exporting ? <Spinner label="Exporting" /> : undefined}
            chevron={false}
            onPress={() => void exportBackup()}
            disabled={exporting}
            testID="settings-export"
          />
          <Divider inset={ROW_INSET} />
          <ListRow
            title="Import a backup"
            subtitle="Shows what the file holds before anything is replaced."
            icon="push-outline"
            trailing={importing ? <Spinner label="Reading the file" /> : undefined}
            chevron={false}
            onPress={() => void importBackup()}
            disabled={importing}
            testID="settings-import"
          />
        </Card>
        {importError ? (
          <Banner
            tone="danger"
            title="That file could not be used"
            message={`${importError} Nothing on this device was changed.`}
            action={{
              label: 'Choose another file',
              onPress: () => void importBackup(),
              testID: 'settings-import-retry',
            }}
            onDismiss={() => setImportError(null)}
            testID="settings-import-error"
          />
        ) : null}

        <Card padding="none">
          {demoCount === 0 ? (
            <ListRow
              title="Try the sample wardrobe"
              subtitle={`${DEMO_GARMENTS.length} ready-made pieces to try things with. They do not count towards the free plan.`}
              icon="shirt-outline"
              chevron={false}
              onPress={sample.load}
              testID="settings-sample-load"
            />
          ) : (
            <ListRow
              title="Remove the sample pieces"
              subtitle={`${demoCount} sample ${demoCount === 1 ? 'piece is' : 'pieces are'} in your wardrobe.`}
              icon="shirt-outline"
              chevron={false}
              onPress={() => void sample.remove()}
              testID="settings-sample-remove"
            />
          )}
          <Divider inset={ROW_INSET} />
          <ListRow
            title="Clear the conversation"
            subtitle={
              chatCount === 0
                ? 'There are no messages with the stylist.'
                : `${chatCount} ${chatCount === 1 ? 'message' : 'messages'} with the stylist on this device.`
            }
            icon="chatbubble-ellipses-outline"
            chevron={false}
            onPress={() => void clearChat()}
            disabled={chatCount === 0}
            testID="settings-clear-chat"
          />
        </Card>

        <Card padding="none">
          <ListRow
            title="Erase everything"
            subtitle="Wardrobe, photos, history, profile and settings. Asks you to confirm."
            icon="trash-outline"
            destructive
            onPress={() => {
              setEraseText('');
              setExportedAs(null);
              setEraseOpen(true);
            }}
            testID="settings-erase"
          />
        </Card>
      </Section>

      {/* ---- Restore a backup ---- */}
      <Sheet
        visible={restoreOpen}
        onClose={() => setRestoreOpen(false)}
        title="Restore this backup?"
        description={summary?.exportedOn ? `Exported on ${summary.exportedOn}` : 'A Stock backup file'}
        footer={
          <Row gap="sm">
            <Button
              label="Cancel"
              variant="secondary"
              onPress={() => setRestoreOpen(false)}
              style={styles.grow}
              testID="settings-restore-cancel"
            />
            <Button
              label="Replace my data"
              variant="danger"
              onPress={restore}
              style={styles.grow}
              testID="settings-restore-confirm"
            />
          </Row>
        }
        testID="settings-restore-sheet"
      >
        {summary ? (
          <View style={styles.sheet}>
            <Card variant="recessed">
              <View style={styles.contents} testID="settings-restore-contents">
                <Text variant="overline" tone="muted">
                  In the file
                </Text>
                {fileLines.length === 0 ? (
                  <Text variant="body" testID="settings-restore-empty">
                    No pieces, outfits or history. Restoring it leaves the wardrobe empty.
                  </Text>
                ) : (
                  fileLines.map((line) => (
                    <View key={line.text} style={styles.line}>
                      <Icon name={line.icon} size={18} tone="muted" />
                      <Text variant="bodyStrong" style={styles.lineText}>
                        {line.text}
                      </Text>
                    </View>
                  ))
                )}
                <View style={styles.line}>
                  <Icon name="person-outline" size={18} tone="muted" />
                  <Text variant="bodyStrong" style={styles.lineText}>
                    {summary.name ? `Profile and settings for ${summary.name}` : 'Profile and settings'}
                  </Text>
                </View>
              </View>
            </Card>
            {pending && pending.dropped > 0 ? (
              <Banner
                tone="warning"
                message={`${pending.dropped} ${pending.dropped === 1 ? 'record in the file could not be read and will be' : 'records in the file could not be read and will be'} left out.`}
                testID="settings-restore-dropped"
              />
            ) : null}
            <Text variant="body" testID="settings-restore-warning">
              {replaceWarning(counts)}
            </Text>
            <View style={styles.notes}>
              {summary.photoCount > 0 ? (
                <Text variant="caption" tone="muted" testID="settings-restore-photos">
                  {`Photos are not part of a backup. ${summary.photoCount === 1 ? 'One piece in the file had a photo: it shows' : `${summary.photoCount} pieces in the file had a photo: they show`} it only if the photo is still on this device.`}
                </Text>
              ) : null}
              <Text variant="caption" tone="muted">
                Two things stay as they are here: whether sending to the AI server is allowed, and whether the
                daily reminder is on.
              </Text>
            </View>
          </View>
        ) : null}
      </Sheet>

      {/* ---- Erase everything ---- */}
      <Sheet
        visible={eraseOpen}
        onClose={() => setEraseOpen(false)}
        title="Erase everything"
        description="From this device, for good."
        footer={
          <Row gap="sm">
            <Button
              label="Cancel"
              variant="secondary"
              onPress={() => setEraseOpen(false)}
              style={styles.grow}
              testID="settings-erase-cancel"
            />
            <Button
              label="Erase"
              variant="danger"
              accessibilityLabel="Erase everything"
              disabled={!isEraseConfirmed(eraseText)}
              onPress={erase}
              style={styles.grow}
              testID="settings-erase-confirm"
            />
          </Row>
        }
        testID="settings-erase-sheet"
      >
        <View style={styles.sheet}>
          <Text variant="body" testID="settings-erase-summary">
            {eraseSummary(counts, chatCount)}
            {isPro ? ' Pro, which is simulated in this build, is switched off as well.' : ''}
          </Text>
          <View style={styles.notes}>
            <View style={styles.start}>
              <Button
                label="Export a backup first"
                variant="secondary"
                size="sm"
                icon="download-outline"
                loading={exporting}
                onPress={() => void exportBeforeErase()}
                testID="settings-erase-export"
              />
            </View>
            {exportedAs ? (
              <Text
                variant="caption"
                tone="muted"
                accessibilityLiveRegion="polite"
                testID="settings-erase-exported"
              >
                {exportedAs}
              </Text>
            ) : null}
          </View>
          <TextField
            label={`Type ${ERASE_WORD.toUpperCase()} to confirm`}
            value={eraseText}
            onChangeText={setEraseText}
            placeholder={ERASE_WORD.toUpperCase()}
            autoCapitalize="characters"
            autoCorrect={false}
            autoComplete="off"
            returnKeyType="done"
            testID="settings-erase-input"
          />
        </View>
      </Sheet>
    </>
  );
}
