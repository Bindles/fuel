import { describe, expect, test } from 'bun:test';
import { AUTO_BACKUP_STALE_DAYS, autoBackupWarning } from '../src/lib/backup-health';
import type { AutoBackupStatus } from '../src/lib/auto-backup';

const NOW = 1_700_000_000_000;
const DAY = 86_400_000;

type HealthStatus = Pick<
  AutoBackupStatus,
  'folderName' | 'permission' | 'lastAt' | 'error' | 'saving' | 'initialized' | 'locked'
>;

function status(overrides: Partial<HealthStatus> = {}): HealthStatus {
  return {
    folderName: 'Fuel backups',
    permission: 'granted',
    lastAt: NOW - DAY,
    error: null,
    saving: false,
    initialized: true,
    locked: false,
    ...overrides,
  };
}

describe('automatic backup warning', () => {
  test('an error wins over paused and stale', () => {
    const warning = autoBackupWarning(
      status({ error: 'disk full', permission: 'prompt', lastAt: 0 }),
      NOW
    );
    expect(warning).toEqual({
      kind: 'error',
      title: 'Automatic backup failed',
      message: 'disk full',
    });
  });

  test('stays quiet before init, without a folder, or while saving', () => {
    expect(autoBackupWarning(status({ initialized: false, error: 'x' }), NOW)).toBeNull();
    expect(autoBackupWarning(status({ folderName: null }), NOW)).toBeNull();
    expect(autoBackupWarning(status({ saving: true, lastAt: 0 }), NOW)).toBeNull();
  });

  test('warns when the folder needs a reconnect', () => {
    const warning = autoBackupWarning(status({ permission: 'prompt' }), NOW);
    expect(warning?.kind).toBe('paused');
    expect(warning?.title).toBe('Automatic backup paused');
    expect(warning?.message).toContain('reconnect');
  });

  test('asks for the passphrase when encryption is locked', () => {
    const warning = autoBackupWarning(
      status({ locked: true, error: 'Encrypted backups are locked.' }),
      NOW
    );
    expect(warning?.kind).toBe('locked');
    expect(warning?.title).toBe('Automatic backup locked');
    expect(warning?.message).toContain('passphrase');
  });

  test('warns at three days without a write', () => {
    const warning = autoBackupWarning(
      status({ lastAt: NOW - AUTO_BACKUP_STALE_DAYS * DAY }),
      NOW
    );
    expect(warning?.kind).toBe('stale');
    expect(warning?.title).toBe('Automatic backup is behind');
    expect(warning?.message).toContain(`${AUTO_BACKUP_STALE_DAYS} days`);
  });

  test('stays quiet under three days', () => {
    expect(
      autoBackupWarning(status({ lastAt: NOW - (AUTO_BACKUP_STALE_DAYS - 1) * DAY }), NOW)
    ).toBeNull();
  });

  test('warns when a folder exists but no file was written', () => {
    const warning = autoBackupWarning(status({ lastAt: null }), NOW);
    expect(warning?.kind).toBe('stale');
    expect(warning?.message).toContain('No automatic backup file');
  });
});
