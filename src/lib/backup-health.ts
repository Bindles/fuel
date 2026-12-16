/** Decide when Today should speak about automatic backup. Pure and testable. */

import type { AutoBackupStatus } from './auto-backup';

/** A backup that has not run for three days is worth a quiet notice. */
export const AUTO_BACKUP_STALE_DAYS = 3;

export type BackupWarningKind = 'error' | 'paused' | 'stale' | 'locked';

export interface BackupWarning {
  kind: BackupWarningKind;
  title: string;
  message: string;
}

const DAY_MS = 86_400_000;

export function autoBackupWarning(
  status: Pick<
    AutoBackupStatus,
    'folderName' | 'permission' | 'lastAt' | 'error' | 'saving' | 'initialized' | 'locked'
  >,
  now = Date.now()
): BackupWarning | null {
  // Before the stored folder is restored there is nothing honest to say.
  if (!status.initialized) return null;
  if (!status.folderName) return null;
  if (status.saving) return null;
  if (status.locked) {
    return {
      kind: 'locked',
      title: 'Automatic backup locked',
      message: 'Encrypted backups need the passphrase in Settings.',
    };
  }
  if (status.error) {
    return {
      kind: 'error',
      title: 'Automatic backup failed',
      message: status.error,
    };
  }

  if (status.permission !== 'granted') {
    return {
      kind: 'paused',
      title: 'Automatic backup paused',
      message: 'The browser needs you to reconnect the backup folder in Settings.',
    };
  }

  if (!status.lastAt) {
    return {
      kind: 'stale',
      title: 'Automatic backup is behind',
      message: 'No automatic backup file has been written yet.',
    };
  }

  const days = Math.max(0, Math.floor((now - status.lastAt) / DAY_MS));
  if (days < AUTO_BACKUP_STALE_DAYS) return null;
  return {
    kind: 'stale',
    title: 'Automatic backup is behind',
    message: `The last automatic backup ran ${days} ${days === 1 ? 'day' : 'days'} ago.`,
  };
}
