/**
 * Backup files on native: write to the cache directory and open the share sheet; read through the
 * system document picker. The web implementation lives in `backupFiles.web.ts`.
 */
import * as DocumentPicker from 'expo-document-picker';
import { File, Paths } from 'expo-file-system';
import * as Sharing from 'expo-sharing';

import type { Backup } from '@/shared/domain';

import { BackupError, MAX_BACKUP_LENGTH, backupFileName, serializeBackup } from './backup';

/**
 * Writes the backup to a file and offers it through the system share sheet.
 *
 * @returns `true` once the share sheet has been shown (the user may still dismiss it), `false`
 * when this device cannot share files.
 * @throws BackupError `write_failed` when the file cannot be written or shared.
 */
export async function shareBackupFile(backup: Backup): Promise<boolean> {
  let file: File;
  try {
    file = new File(Paths.cache, backupFileName(backup));
    file.create({ overwrite: true, intermediates: true });
    await file.write(serializeBackup(backup));
  } catch (cause) {
    throw new BackupError('write_failed', { cause });
  }
  try {
    if (!(await Sharing.isAvailableAsync())) return false;
    await Sharing.shareAsync(file.uri, {
      mimeType: 'application/json',
      UTI: 'public.json',
      dialogTitle: 'Save your Stock backup',
    });
    return true;
  } catch (cause) {
    throw new BackupError('write_failed', { cause });
  }
}

/**
 * Lets the user choose a backup file and returns its text, ready for `parseBackup`.
 *
 * @returns The file's contents, or `null` when the user cancels.
 * @throws BackupError `read_failed` when the file cannot be opened, `too_large` when it is far
 * bigger than any backup.
 */
export async function pickBackupFile(): Promise<string | null> {
  let result: DocumentPicker.DocumentPickerResult;
  try {
    result = await DocumentPicker.getDocumentAsync({
      // Some file providers label .json as plain text or as an unknown binary type.
      type: ['application/json', 'text/plain', 'application/octet-stream'],
      copyToCacheDirectory: true,
      multiple: false,
    });
  } catch (cause) {
    throw new BackupError('read_failed', { cause });
  }
  if (result.canceled) return null;
  const asset = result.assets[0];
  if (!asset) return null;
  if (asset.size !== undefined && asset.size > MAX_BACKUP_LENGTH) throw new BackupError('too_large');
  try {
    return await new File(asset.uri).text();
  } catch (cause) {
    throw new BackupError('read_failed', { cause });
  }
}
