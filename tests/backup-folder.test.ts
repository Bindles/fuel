import { describe, expect, test } from 'bun:test';
import {
  backupFileName,
  backupIsNewer,
  backupSavedAt,
  listBackupFiles,
  MAX_BACKUP_FILES,
  planBackupCleanup,
  readBackupText,
  safetyCopyName,
  verifyBackupText,
  withBackupLock,
  writeBackupFile,
  type BackupDirectoryEntry,
  type BackupDirectoryHandle,
  type BackupFileInfo,
} from '../src/lib/backup-folder';

const DAY = 86_400_000;

interface FakeEntry {
  name: string;
  kind?: string;
  size?: number;
  lastModified?: number;
  readable?: boolean;
}

function fakeDirectory(
  entries: FakeEntry[] = [],
  files = new Map<string, string>()
): BackupDirectoryHandle {
  return {
    name: 'Fuel backups',
    kind: 'directory',
    async getFileHandle(name, options) {
      const existing = files.get(name);
      if (!options?.create && existing === undefined) throw new Error('not found');
      return {
        async createWritable() {
          return {
            async write(data) {
              files.set(name, typeof data === 'string' ? data : await data.text());
            },
            async close() {},
            async abort() {},
          };
        },
        async getFile() {
          const text = files.get(name) ?? '';
          return {
            text: async () => text,
            size: text.length,
            lastModified: 1,
          };
        },
      };
    },
    async *values() {
      for (const entry of entries) {
        const item: BackupDirectoryEntry = {
          name: entry.name,
          kind: entry.kind ?? 'file',
          async createWritable() {
            throw new Error('not used');
          },
        };
        if (entry.readable !== false) {
          item.getFile = async () => ({
            text: async () => '',
            size: entry.size ?? 0,
            lastModified: entry.lastModified ?? 0,
          });
        }
        yield item;
      }
    },
  };
}

describe('backup file helpers', () => {
  test('names daily and safety files without unsafe characters', () => {
    expect(backupFileName('2026-12-11')).toBe('fuel-2026-12-11.json');

    const at = new Date(2026, 11, 11, 9, 5, 7);
    expect(safetyCopyName('Erase entries', at)).toBe(
      'fuel-2026-12-11-090507-before-erase-entries.json'
    );
    expect(safetyCopyName('../Erase ALL!', at)).toBe(
      'fuel-2026-12-11-090507-before-erase-all.json'
    );
    expect(safetyCopyName('before-replace', at)).toBe(
      'fuel-2026-12-11-090507-before-replace.json'
    );
  });

  test('accepts a wrapped Fuel backup and rejects a missing shape', () => {
    const text = JSON.stringify({
      app: 'fuel',
      version: 3,
      state: { entries: [{ id: 'a' }] },
    });
    const ok = verifyBackupText(text, 1);
    expect(ok).toEqual({
      ok: true,
      entries: 1,
      bytes: new TextEncoder().encode(text).byteLength,
    });
    expect(ok.bytes).toBeGreaterThan(0);
  });

  test('rejects bad JSON, a missing marker, missing entries and a count mismatch', () => {
    const badJson = verifyBackupText('{');
    expect(badJson.ok).toBe(false);
    expect(badJson.reason).toContain('not valid JSON');

    const noMarker = verifyBackupText(JSON.stringify({ state: { entries: [] } }));
    expect(noMarker.ok).toBe(false);
    expect(noMarker.reason).toContain('Fuel marker');

    const noEntries = verifyBackupText(JSON.stringify({ app: 'fuel', state: {} }));
    expect(noEntries.ok).toBe(false);
    expect(noEntries.reason).toContain('food entries list');

    const mismatch = verifyBackupText(
      JSON.stringify({ app: 'fuel', state: { entries: [{ id: 'a' }] } }),
      2
    );
    expect(mismatch.ok).toBe(false);
    expect(mismatch.entries).toBe(1);
    expect(mismatch.reason).toContain('instead of 2');

    const empty = verifyBackupText('null');
    expect(empty.ok).toBe(false);
    expect(empty.reason).toContain('empty or unreadable');
  });

  test('reads savedAt from plain state and from an encrypted envelope', () => {
    expect(backupSavedAt(JSON.stringify({ state: { savedAt: 123 } }))).toBe(123);
    expect(backupSavedAt(JSON.stringify({ savedAt: 456 }))).toBe(456);
    expect(
      backupSavedAt(JSON.stringify({ exportedAt: '2026-12-11T10:00:00.000Z' }))
    ).toBe(Date.parse('2026-12-11T10:00:00.000Z'));
    expect(backupSavedAt('not json')).toBeNull();
  });

  test('compares a file only when it is strictly newer', () => {
    const plain = JSON.stringify({ state: { savedAt: 200 } });
    expect(backupIsNewer(plain, 100)).toBe(true);
    expect(backupIsNewer(plain, 200)).toBe(false);
    expect(backupIsNewer(plain, 300)).toBe(false);

    expect(backupIsNewer(JSON.stringify({ savedAt: 300 }), 200)).toBe(true);
    expect(backupIsNewer('not json', 0)).toBe(false);
  });

  test('lists backup files newest first and ignores other entries', async () => {
    const folder = fakeDirectory([
      { name: 'fuel-2026-12-09.json', size: 30, lastModified: 3 },
      { name: 'fuel-2026-12-10.json', size: 20, lastModified: 2 },
      {
        name: 'fuel-2026-12-11-090507-before-erase.json',
        size: 50,
        lastModified: 5,
      },
      { name: 'notes.txt', size: 90, lastModified: 9 },
      { name: 'sub', kind: 'directory', size: 0, lastModified: 9 },
      { name: 'fuel-2026-12-08.json', size: 99, lastModified: 1, readable: false },
    ]);

    const files = await listBackupFiles(folder);

    expect(files.map((file) => file.name)).toEqual([
      'fuel-2026-12-11-090507-before-erase.json',
      'fuel-2026-12-09.json',
      'fuel-2026-12-10.json',
      'fuel-2026-12-08.json',
    ]);
    expect(files.map((file) => file.size)).toEqual([50, 30, 20, 0]);
  });

  test('caps the listing after sorting so the newest files win', async () => {
    const entries: FakeEntry[] = Array.from({ length: MAX_BACKUP_FILES + 1 }, (_, index) => ({
      name: `fuel-2026-12-11-${String(index).padStart(6, '0')}-before-test.json`,
      size: 10,
      lastModified: index + 1,
    }));

    const files = await listBackupFiles(fakeDirectory(entries));

    expect(files).toHaveLength(MAX_BACKUP_FILES);
    expect(files[0]?.name).toBe('fuel-2026-12-11-000500-before-test.json');
    expect(files.some((file) => file.name.includes('000000-before-test'))).toBe(false);
  });

  test('keeps recent files, the newest of each old month and safety copies', () => {
    const now = Date.UTC(2026, 11, 11, 12);
    const at = (days: number): number => now - days * DAY;
    const files: BackupFileInfo[] = [
      { name: 'fuel-2026-12-01.json', size: 10, lastModified: at(10) },
      { name: 'fuel-2026-11-20.json', size: 20, lastModified: at(21) },
      { name: 'fuel-2026-10-20.json', size: 40, lastModified: at(52) },
      { name: 'fuel-2026-10-01.json', size: 30, lastModified: at(71) },
      { name: 'fuel-2026-09-10.json', size: 50, lastModified: at(92) },
      { name: 'fuel-2026-09-01.json', size: 60, lastModified: at(101) },
      { name: 'fuel-2026-08-01.json', size: 70, lastModified: at(132) },
      {
        name: 'fuel-2026-08-01-090000-before-erase.json',
        size: 80,
        lastModified: at(132),
      },
    ];

    const plan = planBackupCleanup(files, now);

    expect(plan.remove.map((file) => file.name)).toEqual([
      'fuel-2026-10-01.json',
      'fuel-2026-09-01.json',
    ]);
    expect(plan.bytes).toBe(90);
    expect(plan.keep.map((file) => file.name)).toEqual([
      'fuel-2026-12-01.json',
      'fuel-2026-11-20.json',
      'fuel-2026-10-20.json',
      'fuel-2026-09-10.json',
      'fuel-2026-08-01.json',
    ]);
    expect(plan.keep.some((file) => file.name.includes('before'))).toBe(false);
    expect(plan.remove.some((file) => file.name.includes('before'))).toBe(false);
  });

  test('uses the filename date when a file has no timestamp', () => {
    const now = new Date(2026, 0, 31, 12).getTime();
    const plan = planBackupCleanup(
      [
        { name: 'fuel-2026-01-31.json', size: 10, lastModified: 0 },
        { name: 'fuel-2026-01-01.json', size: 20, lastModified: 1 },
        { name: 'fuel-2026-01-02.json', size: 30, lastModified: 2 },
      ],
      now
    );

    expect(plan.remove.map((file) => file.name)).toEqual(['fuel-2026-01-01.json']);
    expect(plan.keep.map((file) => file.name)).toEqual([
      'fuel-2026-01-31.json',
      'fuel-2026-01-02.json',
    ]);
  });

  test('writes and reads the same text back', async () => {
    const files = new Map<string, string>();
    const folder = fakeDirectory([], files);
    const name = backupFileName('2026-12-11');
    const text = '{"hello":"café"}';

    await writeBackupFile(folder, text, name);

    expect(files.get(name)).toBe(text);
    await expect(readBackupText(folder, name)).resolves.toBe(text);
    await expect(readBackupText(folder, 'missing.json')).rejects.toThrow('not found');
  });

  test('runs a locked task once and returns its value', async () => {
    let runs = 0;
    const value = await withBackupLock(async () => {
      runs++;
      return 42;
    });
    expect(value).toBe(42);
    expect(runs).toBe(1);
  });

  test('does not replay a failing task', async () => {
    let runs = 0;
    await expect(
      withBackupLock(async () => {
        runs++;
        throw new Error('disk full');
      })
    ).rejects.toThrow('disk full');
    expect(runs).toBe(1);
  });
});
