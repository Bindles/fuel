import { describe, expect, mock, test } from 'bun:test';
import {
  autoBackupStatus,
  backupCleanupPlan,
  backupFileName,
  backupNow,
  chooseAutoBackupFolder,
  cleanupStoredBackups,
  disableBackupEncryption,
  isBackupFileName,
  listStoredBackups,
  lockAutoBackup,
  openStoredBackup,
  safetyCopyName,
  setBackupPassphrase,
  stopAutoBackup,
  subscribeAutoBackup,
  unlockAutoBackup,
  writeBackupFile,
  writeSafetyCopy,
  type BackupDirectoryHandle,
} from '../src/lib/auto-backup';
import { encryptBackup } from '../src/lib/backup-crypto';
import { parseBackup } from '../src/lib/backup-import';
import { FOODS } from '../src/data/foods';
import { backupJson } from '../src/lib/export';
import { flush } from '../src/lib/db';
import {
  addEntryFromFood,
  emptyState,
  getState,
  hydrate,
  importState,
  markExported,
  mergeState,
  subscribe,
  subscribeCommits,
  updateHabits,
} from '../src/lib/store';

interface MemoryFolderOptions {
  ignoreWrites?: () => boolean;
  corruptEncrypted?: () => boolean;
  beforeWriteClose?: (name: string) => Promise<void> | void;
}

function memoryFolder(options: MemoryFolderOptions = {}) {
  const files = new Map<string, { text: string; lastModified: number }>();
  const folder: BackupDirectoryHandle = {
    name: 'Fuel backups',
    kind: 'directory',
    async getFileHandle(name, createOptions) {
      if (!createOptions?.create && !files.has(name)) {
        throw Object.assign(new Error('not found'), { name: 'NotFoundError' });
      }
      return {
        async createWritable() {
          let buffer = '';
          return {
            async write(data) {
              buffer = typeof data === 'string' ? data : await data.text();
            },
            async close() {
              await options.beforeWriteClose?.(name);
              if (options.ignoreWrites?.()) return;
              let text = buffer;
              if (options.corruptEncrypted?.() && text.includes('fuel-encrypted')) {
                const envelope = JSON.parse(text) as { data: string };
                envelope.data =
                  (envelope.data[0] === 'A' ? 'B' : 'A') + envelope.data.slice(1);
                text = JSON.stringify(envelope);
              }
              files.set(name, { text, lastModified: Date.now() });
            },
            async abort() {},
          };
        },
        async getFile() {
          const file = files.get(name);
          const text = file?.text ?? '';
          return {
            text: async () => text,
            size: text.length,
            lastModified: file?.lastModified ?? 0,
          };
        },
      };
    },
    async removeEntry(name) {
      files.delete(name);
    },
    async *values() {
      for (const [name, file] of files) {
        yield {
          name,
          kind: 'file',
          async createWritable() {
            throw new Error('not used');
          },
          async getFile() {
            return {
              text: async () => file.text,
              size: file.text.length,
              lastModified: file.lastModified,
            };
          },
        };
      }
    },
    async queryPermission() {
      return 'granted';
    },
    async requestPermission() {
      return 'granted';
    },
  };
  return { files, folder };
}

function installFakeFolder(options: MemoryFolderOptions = {}) {
  const { files, folder } = memoryFolder(options);
  const target = globalThis as {
    window?: { showDirectoryPicker?: () => Promise<BackupDirectoryHandle> };
    localStorage?: Storage;
    sessionStorage?: Storage;
  };
  const previousWindow = target.window;
  const previousStorage = target.localStorage;
  const previousSession = target.sessionStorage;
  const storage = new Map<string, string>();
  // Tab storage is separate: a reload keeps it, another tab never reads it.
  const session = new Map<string, string>();
  target.window = { showDirectoryPicker: async () => folder };
  target.localStorage = {
    getItem: (key: string) => storage.get(key) ?? null,
    setItem: (key: string, value: string) => {
      storage.set(key, value);
    },
    removeItem: (key: string) => {
      storage.delete(key);
    },
  } as Storage;
  target.sessionStorage = {
    getItem: (key: string) => session.get(key) ?? null,
    setItem: (key: string, value: string) => {
      session.set(key, value);
    },
    removeItem: (key: string) => {
      session.delete(key);
    },
  } as Storage;
  return {
    files,
    folder,
    setIgnoreWrites(value: boolean) {
      options.ignoreWrites = () => value;
    },
    setCorruptEncrypted(value: boolean) {
      options.corruptEncrypted = () => value;
    },
    setBeforeWriteClose(block?: (name: string) => Promise<void> | void) {
      options.beforeWriteClose = block;
    },
    restore() {
      if (previousWindow === undefined) delete target.window;
      else target.window = previousWindow;
      if (previousStorage === undefined) delete target.localStorage;
      else target.localStorage = previousStorage;
      if (previousSession === undefined) delete target.sessionStorage;
      else target.sessionStorage = previousSession;
    },
  };
}

async function resetBackupTest(): Promise<void> {
  await stopAutoBackup();
  hydrate(emptyState());
  flush();
}

function holdNextWrite(env: ReturnType<typeof installFakeFolder>) {
  let release!: () => void;
  const blocked = new Promise<void>((resolve) => {
    release = () => resolve();
  });
  let started!: () => void;
  const writeStarted = new Promise<void>((resolve) => {
    started = () => resolve();
  });
  env.setBeforeWriteClose(async () => {
    started();
    await blocked;
  });
  return { writeStarted, release };
}

function folderThatWrites(files: Map<string, string>) {
  const closes: string[] = [];
  const folder: BackupDirectoryHandle = {
    name: 'Fuel backups',
    kind: 'directory',
    async getFileHandle(name, options) {
      expect(options).toEqual({ create: true });
      return {
        async createWritable() {
          return {
            async write(data) {
              files.set(name, typeof data === 'string' ? data : await data.text());
            },
            async close() {
              closes.push(name);
            },
            async abort() {
              throw new Error('abort should not run');
            },
          };
        },
      };
    },
  };
  return { folder, closes };
}

describe('automatic local backup', () => {
  test('uses one dated JSON file per local day', () => {
    expect(backupFileName('2026-12-11')).toBe('fuel-2026-12-11.json');
    expect(backupFileName('2026-12-11')).toBe(backupFileName('2026-12-11'));
  });

  test('names a safety copy without replacing the daily file', () => {
    const name = safetyCopyName('Erase entries', new Date(2026, 11, 11, 9, 5, 7));
    expect(name).toBe('fuel-2026-12-11-090507-before-erase-entries.json');
    expect(name).not.toBe(backupFileName('2026-12-11'));
    expect(isBackupFileName(name)).toBe(true);
    expect(isBackupFileName('notes.txt')).toBe(false);
  });

  test('writes in place and closes the file', async () => {
    const files = new Map<string, string>();
    const { folder, closes } = folderThatWrites(files);

    await writeBackupFile(folder, '{"version":1}', 'fuel-2026-12-11.json');
    await writeBackupFile(folder, '{"version":2}', 'fuel-2026-12-11.json');

    expect(files.get('fuel-2026-12-11.json')).toBe('{"version":2}');
    expect(closes).toEqual(['fuel-2026-12-11.json', 'fuel-2026-12-11.json']);
  });

  test('aborts a failed write and rejects', async () => {
    let aborted = false;
    let closed = false;
    const folder: BackupDirectoryHandle = {
      name: 'Fuel backups',
      kind: 'directory',
      async getFileHandle() {
        return {
          async createWritable() {
            return {
              async write() {
                throw new Error('disk full');
              },
              async close() {
                closed = true;
              },
              async abort() {
                aborted = true;
              },
            };
          },
        };
      },
    };

    await expect(writeBackupFile(folder, '{}')).rejects.toThrow('disk full');
    expect(aborted).toBe(true);
    expect(closed).toBe(false);
  });

  test('shares the manual export shape and omits local coach data', () => {
    const state = emptyState();
    state.settings.coach.medicalCaution = true;
    state.customFoods = [
      {
        id: 'custom-test',
        name: 'Test food',
        kcal: 100,
        p: 1,
        c: 2,
        f: 3,
        fiber: 1,
        sg: 100,
        sl: '100 g',
        cat: 'snacks',
        restrictions: { diet: 'vegan', allergens: { gluten: 'free' } },
      },
    ];
    state.recipes = [
      {
        id: 'recipe-test',
        name: 'Test recipe',
        servings: 1,
        ingredients: [{ foodId: 'banana', grams: 100 }],
        createdAt: 0,
        restrictionTrust: 'complete',
      },
    ];
    const parsed = JSON.parse(backupJson(state, new Date('2026-12-11T10:00:00Z'))) as {
      app: string;
      version: number;
      exportedAt: string;
      state: {
        entries: unknown[];
        customFoods: { restrictions?: unknown }[];
        recipes: { restrictionTrust?: unknown }[];
        settings: { coach?: unknown; profile?: unknown };
      };
    };

    expect(parsed.app).toBe('fuel');
    expect(parsed.version).toBe(3);
    expect(parsed.exportedAt).toBe('2026-12-11T10:00:00.000Z');
    expect(parsed.state.entries).toEqual([]);
    expect(parsed.state.settings.profile).toBeDefined();
    expect(parsed.state.settings.coach).toBeUndefined();
    expect(parsed.state.customFoods[0].restrictions).toBeUndefined();
    expect(parsed.state.recipes[0].restrictionTrust).toBeUndefined();
  });

  test('silent setting changes still wake background commits', () => {
    hydrate(emptyState());
    let commits = 0;
    const off = subscribeCommits(() => {
      commits++;
    });

    // Settings changes are deliberately silent so the form is not rebuilt.
    updateHabits({ netCarbs: true });
    off();

    expect(commits).toBe(1);
    hydrate(emptyState());
    flush();
  });

  test('a silent export mark wakes backups without rebuilding the UI', () => {
    hydrate(emptyState());
    let views = 0;
    let commits = 0;
    const offView = subscribe(() => {
      views++;
    });
    const offCommit = subscribeCommits(() => {
      commits++;
    });

    markExported({ silent: true });
    offView();
    offCommit();

    expect(views).toBe(0);
    expect(commits).toBe(1);
    hydrate(emptyState());
    flush();
  });

  test('a write that is not persisted fails verification', async () => {
    const env = installFakeFolder();
    try {
      hydrate(emptyState());
      expect((await chooseAutoBackupFolder()).ok).toBe(true);
      const verifiedAt = autoBackupStatus().lastVerifiedAt;
      const state = getState();
      state.savedAt = Date.now() + 1000;
      env.setIgnoreWrites(true);

      const ok = await backupNow();

      expect(ok).toBe(false);
      expect(autoBackupStatus().error).toContain('did not match');
      expect(autoBackupStatus().lastVerifiedAt).toBe(verifiedAt);
    } finally {
      await resetBackupTest();
      env.restore();
    }
  });

  test('an encrypted write that cannot be decrypted fails verification', async () => {
    const env = installFakeFolder();
    try {
      hydrate(emptyState());
      expect((await chooseAutoBackupFolder()).ok).toBe(true);
      env.setCorruptEncrypted(true);

      const ok = await setBackupPassphrase('correct horse battery');

      expect(ok).toBe(false);
      expect(autoBackupStatus().encrypted).toBe(false);
      expect(autoBackupStatus().error).toContain('did not decrypt');
      const name = [...env.files.keys()].find((file) => file.endsWith('.json'));
      expect(name).toBeDefined();
      expect((await openStoredBackup(name!, 'correct horse battery')).ok).toBe(false);
    } finally {
      await resetBackupTest();
      env.restore();
    }
  });

  test('an encrypted write is decrypted and verified', async () => {
    const env = installFakeFolder();
    try {
      hydrate(emptyState());
      expect((await chooseAutoBackupFolder()).ok).toBe(true);
      const name = [...env.files.keys()].find((file) => file.endsWith('.json'))!;

      expect(await setBackupPassphrase('correct horse battery')).toBe(true);
      expect(autoBackupStatus().encrypted).toBe(true);
      expect(autoBackupStatus().lastVerifiedAt).not.toBeNull();
      expect(env.files.get(name)?.text).toContain('fuel-encrypted');
      expect((await openStoredBackup(name, 'correct horse battery')).ok).toBe(true);

      expect(await disableBackupEncryption()).toBe(true);
      expect(autoBackupStatus().encrypted).toBe(false);
      expect(env.files.get(name)?.text).not.toContain('fuel-encrypted');
    } finally {
      await resetBackupTest();
      env.restore();
    }
  });

  test('a backup requested during another write still runs', async () => {
    const env = installFakeFolder();
    let unsubscribe = (): void => {};
    try {
      hydrate(emptyState());
      expect((await chooseAutoBackupFolder()).ok).toBe(true);
      expect(await backupNow()).toBe(true);
      const savingStates: boolean[] = [];
      unsubscribe = subscribeAutoBackup(() => {
        savingStates.push(autoBackupStatus().saving);
      });
      const { writeStarted, release } = holdNextWrite(env);

      const first = backupNow();
      await writeStarted;
      const second = backupNow();
      release();

      expect(await first).toBe(true);
      expect(await second).toBe(true);
      expect(savingStates[savingStates.length - 1]).toBe(false);
      expect(savingStates.slice(0, -1).every(Boolean)).toBe(true);
    } finally {
      unsubscribe();
      await resetBackupTest();
      env.restore();
    }
  });

  test('an encryption change waits for a backup in progress', async () => {
    const env = installFakeFolder();
    try {
      hydrate(emptyState());
      expect((await chooseAutoBackupFolder()).ok).toBe(true);
      const { writeStarted, release } = holdNextWrite(env);

      const first = backupNow();
      await writeStarted;
      const encrypting = setBackupPassphrase('correct horse battery');
      release();

      expect(await first).toBe(true);
      expect(await encrypting).toBe(true);
      expect(autoBackupStatus().encrypted).toBe(true);
      const name = backupFileName();
      expect(env.files.get(name)?.text).toContain('fuel-encrypted');
      expect((await openStoredBackup(name, 'correct horse battery')).ok).toBe(true);
    } finally {
      await resetBackupTest();
      env.restore();
    }
  });

  test('turning encryption off waits for a backup in progress', async () => {
    const env = installFakeFolder();
    try {
      hydrate(emptyState());
      expect((await chooseAutoBackupFolder()).ok).toBe(true);
      expect(await setBackupPassphrase('correct horse battery')).toBe(true);
      const { writeStarted, release } = holdNextWrite(env);

      const first = backupNow();
      await writeStarted;
      const disabling = disableBackupEncryption();
      release();

      expect(await first).toBe(true);
      expect(await disabling).toBe(true);
      expect(autoBackupStatus().encrypted).toBe(false);
      const name = backupFileName();
      expect(env.files.get(name)?.text).not.toContain('fuel-encrypted');
      expect((await openStoredBackup(name)).ok).toBe(true);
    } finally {
      await resetBackupTest();
      env.restore();
    }
  });

  test('a failed queued encryption change does not undo a later stop', async () => {
    const env = installFakeFolder();
    try {
      hydrate(emptyState());
      expect((await chooseAutoBackupFolder()).ok).toBe(true);
      expect(await setBackupPassphrase('correct horse battery')).toBe(true);
      const { writeStarted, release } = holdNextWrite(env);

      const first = backupNow();
      await writeStarted;
      const disabling = disableBackupEncryption();
      await stopAutoBackup();
      release();

      expect(await first).toBe(false);
      expect(await disabling).toBe(false);
      expect(autoBackupStatus().encrypted).toBe(false);
      expect(autoBackupStatus().saving).toBe(false);
      expect(localStorage.getItem('fuel.backup.encrypt')).toBe('0');
    } finally {
      await resetBackupTest();
      env.restore();
    }
  });

  test('unlocking checks the newest encrypted file when a newer plain file exists', async () => {
    const env = installFakeFolder();
    try {
      hydrate(emptyState());
      expect((await chooseAutoBackupFolder()).ok).toBe(true);
      expect(await setBackupPassphrase('correct horse battery')).toBe(true);
      const encryptedName = backupFileName();
      const encryptedText = env.files.get(encryptedName)!.text;
      expect(encryptedText).toContain('fuel-encrypted');

      lockAutoBackup();
      env.files.set(safetyCopyName('newer-plain'), {
        text: backupJson(emptyState()),
        lastModified: Date.now() + 60_000,
      });

      expect(await unlockAutoBackup('wrong horse battery')).toBe(false);
      expect(autoBackupStatus().error).toContain('did not unlock');
      expect(env.files.get(encryptedName)?.text).toBe(encryptedText);
    } finally {
      await resetBackupTest();
      env.restore();
    }
  });

  test('a newer file blocks an encryption change', async () => {
    const env = installFakeFolder();
    try {
      hydrate(emptyState());
      expect((await chooseAutoBackupFolder()).ok).toBe(true);
      const name = [...env.files.keys()].find((file) => file.endsWith('.json'))!;
      const newer = JSON.parse(backupJson(getState())) as { state: { savedAt: number } };
      newer.state.savedAt = Date.now() + 100_000;
      env.files.set(name, { text: JSON.stringify(newer), lastModified: Date.now() });

      const ok = await setBackupPassphrase('correct horse battery');

      expect(ok).toBe(false);
      expect(autoBackupStatus().encrypted).toBe(false);
      expect(env.files.get(name)?.text).not.toContain('fuel-encrypted');
    } finally {
      await resetBackupTest();
      env.restore();
    }
  });

  test('a stale tab does not replace another tab file', async () => {
    const env = installFakeFolder();
    try {
      hydrate(emptyState());
      expect((await chooseAutoBackupFolder()).ok).toBe(true);
      const name = [...env.files.keys()].find((file) => file.endsWith('.json'))!;
      const other = {
        app: 'fuel',
        version: 3,
        state: { savedAt: Date.now() - 1000, entries: [{ id: 'other-tab-entry' }] },
      };
      env.files.set(name, { text: JSON.stringify(other), lastModified: Date.now() });
      const state = getState();
      state.entries = [];
      state.savedAt = Date.now() + 1000;

      const ok = await backupNow();

      expect(ok).toBe(false);
      expect(autoBackupStatus().error).toContain('after this tab last checked');
      expect(env.files.get(name)?.text).toContain('other-tab-entry');
    } finally {
      await resetBackupTest();
      env.restore();
    }
  });

  test('a later write is kept even when its data is older', async () => {
    const env = installFakeFolder();
    try {
      hydrate(emptyState());
      expect((await chooseAutoBackupFolder()).ok).toBe(true);
      const name = [...env.files.keys()].find((file) => file.endsWith('.json'))!;
      const state = getState();
      state.savedAt = Date.now();
      expect(await backupNow()).toBe(true);
      const checked = env.files.get(name)!.lastModified;

      const other = {
        app: 'fuel',
        version: 3,
        state: { savedAt: Date.now() - 60_000, entries: [{ id: 'other-tab-entry' }] },
      };
      env.files.set(name, { text: JSON.stringify(other), lastModified: checked + 1 });
      state.savedAt = Date.now() + 60_000;

      // A reload restores this revision from the daily file. Any later write
      // must survive even when the other tab's diary timestamp is older.
      const ok = await backupNow();

      expect(ok).toBe(false);
      expect(autoBackupStatus().error).toContain('after this tab last checked');
      expect(env.files.get(name)?.text).toContain('other-tab-entry');
    } finally {
      await resetBackupTest();
      env.restore();
    }
  });

  test('a reloaded tab keeps a later same-size write', async () => {
    const env = installFakeFolder();
    const modulePath = require.resolve('../src/lib/auto-backup.ts');
    let fresh: typeof import('../src/lib/auto-backup') | null = null;
    try {
      hydrate(emptyState());
      const name = backupFileName();
      env.files.set(name, { text: backupJson(getState()), lastModified: Date.now() - 1000 });
      localStorage.setItem('fuel.backup.auto.enabled', '1');
      localStorage.setItem('fuel.backup.auto.last', String(Date.now()));

      // A real reload starts a new module instance and reads the stored handle.
      const dbPath = require.resolve('../src/lib/db.ts');
      mock.module(dbPath, () => ({
        readKv: async () => env.folder,
        writeKv: async () => true,
        deleteKv: async () => true,
      }));
      delete require.cache[modulePath];
      fresh = require(modulePath) as typeof import('../src/lib/auto-backup');
      await fresh.initAutoBackup();

      // This succeeds only when init remembered the file revision. Otherwise
      // the existing file would look foreign and block the write.
      expect(await fresh.backupNow()).toBe(true);
      const current = env.files.get(name)!;
      const foreign = current.text.replace('"version": 3', '"version": 4');
      expect(foreign.length).toBe(current.text.length);
      env.files.set(name, { text: foreign, lastModified: current.lastModified });
      getState().savedAt = Date.now() + 60_000;

      expect(await fresh.backupNow()).toBe(false);
      expect(fresh.autoBackupStatus().error).toContain('after this tab last checked');
      expect(env.files.get(name)?.text).toBe(foreign);
    } finally {
      if (fresh) await fresh.stopAutoBackup();
      mock.restore();
      delete require.cache[modulePath];
      await resetBackupTest();
      env.restore();
    }
  });

  test('a reloaded tab keeps a write made while the prompt waited', async () => {
    const env = installFakeFolder();
    const modulePath = require.resolve('../src/lib/auto-backup.ts');
    let fresh: typeof import('../src/lib/auto-backup') | null = null;
    try {
      hydrate(emptyState());
      expect((await chooseAutoBackupFolder()).ok).toBe(true);
      const name = backupFileName();
      const checked = env.files.get(name)!;
      localStorage.setItem('fuel.backup.auto.enabled', '1');

      // The reload asks for a click before it can write again.
      let allowed: PermissionState = 'prompt';
      const waiting: BackupDirectoryHandle = {
        ...env.folder,
        async queryPermission() {
          return allowed;
        },
        async requestPermission() {
          allowed = 'granted';
          return allowed;
        },
      };
      const dbPath = require.resolve('../src/lib/db.ts');
      mock.module(dbPath, () => ({
        readKv: async () => waiting,
        writeKv: async () => true,
        deleteKv: async () => true,
      }));
      delete require.cache[modulePath];
      fresh = require(modulePath) as typeof import('../src/lib/auto-backup');
      await fresh.initAutoBackup();
      expect(fresh.autoBackupStatus().permission).toBe('prompt');

      // Another tab writes while this tab waits. The content change keeps the
      // same size and time, so only the remembered revision can catch it.
      const foreign = checked.text.replace('"version": 3', '"version": 4');
      expect(foreign.length).toBe(checked.text.length);
      env.files.set(name, { text: foreign, lastModified: checked.lastModified });
      getState().savedAt = Date.now() + 60_000;

      expect(await fresh.reconnectAutoBackup()).toBe(false);
      expect(fresh.autoBackupStatus().error).toContain('after this tab last checked');
      expect(env.files.get(name)?.text).toBe(foreign);
    } finally {
      if (fresh) await fresh.stopAutoBackup();
      mock.restore();
      delete require.cache[modulePath];
      await resetBackupTest();
      env.restore();
    }
  });

  test('a new tab adopts the file when reconnect has no saved check', async () => {
    const env = installFakeFolder();
    const modulePath = require.resolve('../src/lib/auto-backup.ts');
    let fresh: typeof import('../src/lib/auto-backup') | null = null;
    try {
      hydrate(emptyState());
      const name = backupFileName();
      const older = backupJson(getState());
      env.files.set(name, { text: older, lastModified: Date.now() - 60_000 });
      localStorage.setItem('fuel.backup.auto.enabled', '1');
      // This tab has no saved check: it is new, not a reload.
      expect(sessionStorage.getItem('fuel.backup.auto.revision')).toBeNull();

      let allowed: PermissionState = 'prompt';
      const waiting: BackupDirectoryHandle = {
        ...env.folder,
        async queryPermission() {
          return allowed;
        },
        async requestPermission() {
          allowed = 'granted';
          return allowed;
        },
      };
      const dbPath = require.resolve('../src/lib/db.ts');
      mock.module(dbPath, () => ({
        readKv: async () => waiting,
        writeKv: async () => true,
        deleteKv: async () => true,
      }));
      delete require.cache[modulePath];
      fresh = require(modulePath) as typeof import('../src/lib/auto-backup');
      await fresh.initAutoBackup();
      expect(fresh.autoBackupStatus().permission).toBe('prompt');
      getState().savedAt = Date.now() + 60_000;

      // With no stored revision, reconnect must read the file and write.
      expect(await fresh.reconnectAutoBackup()).toBe(true);
      expect(env.files.get(name)?.text).not.toBe(older);
    } finally {
      if (fresh) await fresh.stopAutoBackup();
      mock.restore();
      delete require.cache[modulePath];
      await resetBackupTest();
      env.restore();
    }
  });

  test('an encrypted reload keeps a write made while the prompt waited', async () => {
    const pass = 'correct horse battery';
    const env = installFakeFolder();
    const modulePath = require.resolve('../src/lib/auto-backup.ts');
    let fresh: typeof import('../src/lib/auto-backup') | null = null;
    try {
      hydrate(emptyState());
      expect((await chooseAutoBackupFolder()).ok).toBe(true);
      expect(await setBackupPassphrase(pass)).toBe(true);
      const name = backupFileName();
      const carried = getState().savedAt ?? Date.now();

      const other = emptyState();
      other.savedAt = carried - 60_000;
      const foreign = await encryptBackup(backupJson(other), pass);

      let allowed: PermissionState = 'prompt';
      const waiting: BackupDirectoryHandle = {
        ...env.folder,
        async queryPermission() {
          return allowed;
        },
        async requestPermission() {
          allowed = 'granted';
          return allowed;
        },
      };
      const dbPath = require.resolve('../src/lib/db.ts');
      mock.module(dbPath, () => ({
        readKv: async () => waiting,
        writeKv: async () => true,
        deleteKv: async () => true,
      }));
      delete require.cache[modulePath];
      fresh = require(modulePath) as typeof import('../src/lib/auto-backup');
      await fresh.initAutoBackup();
      expect(fresh.autoBackupStatus().locked).toBe(true);

      // Another tab writes while this tab waits at the prompt. Unlock is the
      // only write button a locked folder offers after a reload.
      const checked = env.files.get(name)!;
      env.files.set(name, { text: foreign, lastModified: checked.lastModified + 1 });
      getState().savedAt = carried + 60_000;

      expect(await fresh.unlockAutoBackup(pass)).toBe(false);
      expect(fresh.autoBackupStatus().error).toContain('after this tab last checked');
      expect(env.files.get(name)?.text).toBe(foreign);
    } finally {
      if (fresh) await fresh.stopAutoBackup();
      mock.restore();
      delete require.cache[modulePath];
      await resetBackupTest();
      env.restore();
    }
  });

  test('a safety copy contains the same snapshot', async () => {
    const env = installFakeFolder();
    try {
      hydrate(emptyState());
      expect((await chooseAutoBackupFolder()).ok).toBe(true);

      const copy = await writeSafetyCopy('before-erase');

      expect(copy.ok).toBe(true);
      expect(copy.fileName).toContain('before-erase');
      const parsed = JSON.parse(env.files.get(copy.fileName!)?.text ?? '') as {
        app: string;
        state: { savedAt: number };
      };
      expect(parsed.app).toBe('fuel');
      expect(parsed.state.savedAt).toBe(getState().savedAt ?? 0);
    } finally {
      await resetBackupTest();
      env.restore();
    }
  });
});

describe('folder restore and cleanup', () => {
  const PASS = 'correct horse battery';
  const DAY = 86_400_000;

  test('restores a plain and an encrypted file from the folder', async () => {
    const env = installFakeFolder();
    try {
      hydrate(emptyState());
      const entry = addEntryFromFood(FOODS[0], 120, '2026-12-10', 'lunch');
      const sourceState = getState();
      sourceState.weights.push({ date: '2026-12-10', kg: 75 });
      sourceState.notes.push({ date: '2026-12-10', text: 'Restored note', at: Date.now() });
      const source = backupJson(sourceState, new Date('2026-12-10T12:00:00Z'));
      hydrate(emptyState());
      expect((await chooseAutoBackupFolder()).ok).toBe(true);

      const plainName = backupFileName('2026-12-10');
      const encryptedName = backupFileName('2026-12-09');
      env.files.set(plainName, { text: source, lastModified: Date.now() - 3_600_000 });
      env.files.set(encryptedName, {
        text: await encryptBackup(source, PASS),
        lastModified: Date.now() - 7_200_000,
      });

      const listing = await listStoredBackups();
      expect(listing.files.map((file) => file.name)).toEqual([
        backupFileName(),
        plainName,
        encryptedName,
      ]);

      const plain = await openStoredBackup(plainName);
      expect(plain.ok).toBe(true);
      const plainPayload = parseBackup(
        plain.text!,
        new TextEncoder().encode(plain.text).byteLength
      );
      const merged = mergeState(plainPayload);
      expect(merged.added).toBe(1);
      expect(merged.other).toBe(2);
      expect(getState().entries.some((row) => row.id === entry.id)).toBe(true);
      expect(getState().weights.some((row) => row.date === '2026-12-10')).toBe(true);
      expect(getState().notes.some((row) => row.text === 'Restored note')).toBe(true);

      hydrate(emptyState());
      const encrypted = await openStoredBackup(encryptedName, PASS);
      expect(encrypted.ok).toBe(true);
      const encryptedPayload = parseBackup(
        encrypted.text!,
        new TextEncoder().encode(encrypted.text).byteLength
      );
      importState(encryptedPayload);
      expect(getState().entries.some((row) => row.id === entry.id)).toBe(true);
      expect(getState().weights.some((row) => row.date === '2026-12-10')).toBe(true);
      expect(getState().notes.some((row) => row.text === 'Restored note')).toBe(true);

      hydrate(emptyState());
      const locked = await openStoredBackup(encryptedName);
      expect(locked).toEqual({ ok: false, reason: 'locked' });
      const wrong = await openStoredBackup(encryptedName, 'wrong horse battery');
      expect(wrong).toEqual({ ok: false, reason: 'bad-passphrase' });
      expect(getState().entries).toEqual([]);
    } finally {
      await resetBackupTest();
      env.restore();
    }
  });

  test('cleanup deletes old daily files and keeps encrypted files and safety copies', async () => {
    const env = installFakeFolder();
    try {
      hydrate(emptyState());
      expect((await chooseAutoBackupFolder()).ok).toBe(true);
      const text = backupJson(getState());
      const old = (days: number): number => Date.now() - days * DAY;
      const files: Array<[string, string, number]> = [
        ['fuel-2026-12-01.json', await encryptBackup(text, PASS), old(10)],
        ['fuel-2026-09-01.json', await encryptBackup(text, PASS), old(101)],
        ['fuel-2026-09-02.json', text, old(100)],
        ['fuel-2026-08-01.json', await encryptBackup(text, PASS), old(132)],
        ['fuel-2026-08-02.json', text, old(131)],
        ['fuel-2026-09-01-090000-before-erase.json', await encryptBackup(text, PASS), old(101)],
        ['fuel-2026-08-01-090000-before-replace.json', text, old(132)],
      ];
      for (const [name, content, lastModified] of files) {
        env.files.set(name, { text: content, lastModified });
      }

      const plan = await backupCleanupPlan();
      expect(plan).not.toBeNull();
      const remove = plan!.remove.map((file) => file.name).sort();
      expect(remove).toEqual(['fuel-2026-08-01.json', 'fuel-2026-09-01.json']);
      const removedBytes = plan!.remove.reduce((sum, file) => sum + file.size, 0);

      const result = await cleanupStoredBackups();
      expect(result).toEqual({ removed: 2, bytes: removedBytes });
      for (const name of remove) expect(env.files.has(name)).toBe(false);
      for (const [name] of files) {
        if (!remove.includes(name)) expect(env.files.has(name)).toBe(true);
      }
      expect(env.files.has(backupFileName())).toBe(true);
      expect(autoBackupStatus().folderFiles).toBe(env.files.size);
      expect(autoBackupStatus().folderBytes).toBe(
        [...env.files.values()].reduce((sum, file) => sum + file.text.length, 0)
      );

      expect(await openStoredBackup('fuel-2026-12-01.json', PASS)).toEqual({
        ok: true,
        text,
      });
      expect(
        await openStoredBackup('fuel-2026-09-01-090000-before-erase.json', PASS)
      ).toEqual({ ok: true, text });
      expect(
        await openStoredBackup('fuel-2026-08-01-090000-before-replace.json')
      ).toEqual({ ok: true, text });
    } finally {
      await resetBackupTest();
      env.restore();
    }
  });

  test('cleanup keeps a file replaced after the confirmation plan', async () => {
    const env = installFakeFolder();
    try {
      hydrate(emptyState());
      expect((await chooseAutoBackupFolder()).ok).toBe(true);
      const old = (days: number): number => Date.now() - days * DAY;
      const replacedName = 'fuel-2026-08-01.json';
      const otherName = 'fuel-2026-08-02.json';
      const original = backupJson(getState());
      env.files.set(replacedName, { text: original, lastModified: old(132) });
      env.files.set(otherName, { text: original, lastModified: old(131) });

      const plan = await backupCleanupPlan();
      expect(plan?.remove.map((file) => file.name)).toEqual([replacedName]);

      const replacement = `${original}\n`;
      env.files.set(replacedName, { text: replacement, lastModified: Date.now() });
      const result = await cleanupStoredBackups();

      expect(result).toEqual({ removed: 0, bytes: 0 });
      expect(env.files.get(replacedName)?.text).toBe(replacement);
      expect(env.files.has(otherName)).toBe(true);
    } finally {
      await resetBackupTest();
      env.restore();
    }
  });
});
