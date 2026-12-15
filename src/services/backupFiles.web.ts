/**
 * Backup files on web: download through a temporary link; read through a file input. The native
 * implementation lives in `backupFiles.ts`.
 */
import type { Backup } from '@/shared/domain';

import { BackupError, MAX_BACKUP_LENGTH, backupFileName, serializeBackup } from './backup';

/**
 * Starts a download of the backup file.
 *
 * @returns `true` once the download has been handed to the browser, `false` outside a browser.
 * @throws BackupError `write_failed` when the browser refuses to create the file.
 */
export async function shareBackupFile(backup: Backup): Promise<boolean> {
  if (typeof document === 'undefined') return false;
  try {
    const blob = new Blob([serializeBackup(backup)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = backupFileName(backup);
    link.rel = 'noopener';
    link.style.display = 'none';
    document.body.appendChild(link);
    link.click();
    link.remove();
    // Revoking right away can cancel the download in some browsers.
    setTimeout(() => URL.revokeObjectURL(url), 30_000);
    return true;
  } catch (cause) {
    throw new BackupError('write_failed', { cause });
  }
}

/**
 * Lets the user choose a backup file and returns its text, ready for `parseBackup`. Must be called
 * from a user gesture (a button press), or the browser will not open the chooser.
 *
 * @returns The file's contents, or `null` when the user cancels.
 * @throws BackupError `read_failed` when the file cannot be read, `too_large` when it is far
 * bigger than any backup.
 */
export function pickBackupFile(): Promise<string | null> {
  if (typeof document === 'undefined') return Promise.resolve(null);
  return new Promise<string | null>((resolve, reject) => {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = 'application/json,.json';
    input.style.display = 'none';

    let settled = false;
    const finish = (run: () => void): void => {
      if (settled) return;
      settled = true;
      input.remove();
      run();
    };

    input.addEventListener('change', () => {
      const file = input.files?.[0];
      if (!file) {
        finish(() => resolve(null));
        return;
      }
      if (file.size > MAX_BACKUP_LENGTH) {
        finish(() => reject(new BackupError('too_large')));
        return;
      }
      file.text().then(
        (text) => finish(() => resolve(text)),
        (cause: unknown) => finish(() => reject(new BackupError('read_failed', { cause }))),
      );
    });
    input.addEventListener('cancel', () => finish(() => resolve(null)));

    document.body.appendChild(input);
    input.click();
  });
}
