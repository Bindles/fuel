import { describe, expect, test } from 'bun:test';
import {
  BackupCryptoError,
  ENCRYPTED_BACKUP_FORMAT,
  decryptBackup,
  encryptBackup,
  isEncryptedBackup,
  verifyEncryptedBackup,
} from '../src/lib/backup-crypto';

const PLAIN = JSON.stringify({
  app: 'fuel',
  version: 3,
  exportedAt: '2026-12-11T10:00:00.000Z',
  state: {
    savedAt: 123,
    entries: [{ name: 'Café ☕', kcal: 42 }],
  },
});

describe('backup encryption', () => {
  test('round trips unicode text and keeps it out of the envelope', async () => {
    const encrypted = await encryptBackup(PLAIN, 'correct horse battery');

    expect(encrypted).not.toContain('Café');
    expect(encrypted).not.toContain('correct horse battery');
    const parsed = JSON.parse(encrypted) as {
      app: string;
      format: string;
      savedAt: number;
      entries: number;
      data: string;
    };
    expect(parsed.app).toBe('fuel');
    expect(parsed.format).toBe(ENCRYPTED_BACKUP_FORMAT);
    expect(parsed.savedAt).toBe(123);
    expect(parsed.entries).toBe(1);
    expect(parsed.data.length).toBeGreaterThan(16);
    expect(isEncryptedBackup(encrypted)).toBe(true);
    expect(verifyEncryptedBackup(encrypted).ok).toBe(true);
    expect(await decryptBackup(encrypted, 'correct horse battery')).toBe(PLAIN);
  }, 20_000);

  test('rejects a wrong passphrase', async () => {
    const encrypted = await encryptBackup(PLAIN, 'right passphrase');
    let caught: unknown;
    try {
      await decryptBackup(encrypted, 'wrong passphrase');
    } catch (error) {
      caught = error;
    }
    expect(caught).toBeInstanceOf(BackupCryptoError);
    expect((caught as BackupCryptoError).code).toBe('bad-passphrase');
  }, 20_000);

  test('rejects a tampered payload', async () => {
    const encrypted = await encryptBackup(PLAIN, 'right passphrase');
    const parsed = JSON.parse(encrypted) as Record<string, unknown> & { data: string };
    parsed.data = `${parsed.data[0] === 'A' ? 'B' : 'A'}${parsed.data.slice(1)}`;

    let caught: unknown;
    try {
      await decryptBackup(JSON.stringify(parsed), 'right passphrase');
    } catch (error) {
      caught = error;
    }
    expect(caught).toBeInstanceOf(BackupCryptoError);
    expect((caught as BackupCryptoError).code).toBe('bad-passphrase');
  }, 20_000);

  test('recognises only complete encrypted envelopes', async () => {
    const encrypted = await encryptBackup(PLAIN, 'right passphrase');
    const envelope = JSON.parse(encrypted) as Record<string, unknown>;

    expect(isEncryptedBackup(PLAIN)).toBe(false);
    expect(isEncryptedBackup(JSON.stringify({ format: ENCRYPTED_BACKUP_FORMAT }))).toBe(false);
    expect(verifyEncryptedBackup(PLAIN).ok).toBe(false);
    expect(verifyEncryptedBackup('not json').ok).toBe(false);
    expect(verifyEncryptedBackup(JSON.stringify({ ...envelope, data: '' })).ok).toBe(false);
    expect(verifyEncryptedBackup(JSON.stringify({ ...envelope, salt: undefined })).ok).toBe(
      false
    );
    expect(verifyEncryptedBackup(encrypted).ok).toBe(true);
  }, 20_000);
});
