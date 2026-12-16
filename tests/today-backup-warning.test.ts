import { afterEach, beforeEach, describe, expect, test } from 'bun:test';
import { Window } from 'happy-dom';
import { autoBackupWarning, type BackupWarning } from '../src/lib/backup-health';
import { emptyState, hydrate } from '../src/lib/store';
import {
  autoBackupStatus,
  chooseAutoBackupFolder,
  stopAutoBackup,
  subscribeAutoBackup,
} from '../src/lib/auto-backup';
import { renderToday } from '../src/views/today';

let window: Window;

function installDom(): void {
  window = new Window({ url: 'http://localhost/' });
  const runtime = globalThis as unknown as Record<string, unknown>;
  runtime.window = window;
  runtime.document = window.document;
  Object.defineProperty(globalThis, 'navigator', {
    configurable: true,
    writable: true,
    value: window.navigator,
  });
  runtime.localStorage = window.localStorage;
  runtime.getComputedStyle = window.getComputedStyle.bind(window);
  runtime.requestAnimationFrame = (callback: (time: number) => void) =>
    setTimeout(() => callback(performance.now()), 0);
  runtime.cancelAnimationFrame = (id: number) => clearTimeout(id);
}

function seedOldDiary(): void {
  const state = emptyState();
  state.entries = [
    {
      id: 'old-entry',
      date: '2026-01-01',
      meal: 'breakfast',
      name: 'Old entry',
      kcal: 100,
      p: 1,
      c: 1,
      f: 1,
      fiber: 0,
      at: Date.parse('2026-01-01T08:00:00Z'),
    },
  ];
  state.lastExportAt = 0;
  hydrate(state);
}

beforeEach(() => {
  installDom();
  hydrate(emptyState());
});

afterEach(() => {
  window.close();
});

describe('Today automatic-backup warning', () => {
  test('shows the failure, an export action and a Settings link', () => {
    const host = document.createElement('div');
    document.body.append(host);
    const warning: BackupWarning = {
      kind: 'error',
      title: 'Automatic backup failed',
      message: 'Could not write the backup file. Use Export JSON as the fallback.',
    };

    renderToday(host, '2026-12-01', () => undefined, warning);

    const notice = host.querySelector('[data-auto-backup-warning]');
    expect(notice).not.toBeNull();
    expect(notice?.getAttribute('data-kind')).toBe('error');
    expect(notice?.textContent).toContain('Automatic backup failed');
    expect(notice?.textContent).toContain('Could not write the backup file');
    expect(notice?.textContent).toContain('Your diary is still on this device');
    expect(host.querySelector('[data-auto-backup-export]')).not.toBeNull();
    expect(host.querySelector('a[href="#settings"]')).not.toBeNull();
  });

  test('explains a paused folder without calling it a failure', () => {
    const host = document.createElement('div');
    document.body.append(host);
    const warning = autoBackupWarning({
      initialized: true,
      folderName: 'Fuel backups',
      permission: 'prompt',
      lastAt: Date.now(),
      error: null,
      saving: false,
      locked: false,
    });

    expect(warning?.kind).toBe('paused');
    renderToday(host, '2026-12-01', () => undefined, warning);

    const notice = host.querySelector('[data-auto-backup-warning]');
    expect(notice?.getAttribute('data-kind')).toBe('paused');
    expect(notice?.textContent).toContain('Automatic backup paused');
    expect(notice?.textContent).toContain('reconnect the backup folder');
    expect(notice?.textContent).toContain('Export JSON');
    expect(host.querySelector('a[href="#settings"]')).not.toBeNull();
  });

  test('asks for the passphrase instead of calling a lock a failure', () => {
    const host = document.createElement('div');
    document.body.append(host);
    const warning: BackupWarning = {
      kind: 'locked',
      title: 'Automatic backup locked',
      message: 'Encrypted backups need the passphrase in Settings.',
    };

    renderToday(host, '2026-12-01', () => undefined, warning);

    const notice = host.querySelector('[data-auto-backup-warning]');
    expect(notice?.getAttribute('data-kind')).toBe('locked');
    expect(notice?.textContent).toContain('Automatic backup locked');
    expect(notice?.textContent).toContain('unlock the folder in Settings');
  });

  test('shows a stale backup with its age', () => {
    const host = document.createElement('div');
    document.body.append(host);
    const warning = autoBackupWarning({
      initialized: true,
      folderName: 'Fuel backups',
      permission: 'granted',
      lastAt: Date.now() - 6 * 86_400_000,
      error: null,
      saving: false,
      locked: false,
    });

    expect(warning?.kind).toBe('stale');
    renderToday(host, '2026-12-01', () => undefined, warning);

    const notice = host.querySelector('[data-auto-backup-warning]');
    expect(notice?.getAttribute('data-kind')).toBe('stale');
    expect(notice?.textContent).toContain('Automatic backup is behind');
    expect(notice?.textContent).toContain('6 days ago');
  });

  test('stays out of the way when the last backup succeeded', () => {
    const host = document.createElement('div');
    document.body.append(host);
    const warning = autoBackupWarning({
      initialized: true,
      folderName: 'Fuel backups',
      permission: 'granted',
      lastAt: Date.now(),
      error: null,
      saving: false,
      locked: false,
    });

    expect(warning).toBeNull();
    renderToday(host, '2026-12-01', () => undefined, warning);

    expect(host.querySelector('[data-auto-backup-warning]')).toBeNull();
  });

  test('replaces the 30-day nudge instead of showing both', () => {
    seedOldDiary();
    const warning: BackupWarning = {
      kind: 'stale',
      title: 'Automatic backup is behind',
      message: 'The last automatic backup ran 12 days ago.',
    };

    const withWarning = document.createElement('div');
    document.body.append(withWarning);
    renderToday(withWarning, '2026-12-01', () => undefined, warning);
    expect(withWarning.querySelector('[data-auto-backup-warning]')).not.toBeNull();
    expect(withWarning.querySelector('[data-nudge]')).toBeNull();

    const withoutWarning = document.createElement('div');
    document.body.append(withoutWarning);
    renderToday(withoutWarning, '2026-12-01', () => undefined, null);
    expect(withoutWarning.querySelector('[data-nudge]')).not.toBeNull();
  });

  test('a failed folder write sets the status error and notifies listeners', async () => {
    let notices = 0;
    const off = subscribeAutoBackup(() => {
      notices++;
    });
    const folder = {
      name: 'Broken folder',
      kind: 'directory',
      async getFileHandle() {
        return {
          async createWritable() {
            return {
              async write() {
                throw new Error('disk full');
              },
              async close() {},
              async abort() {},
            };
          },
        };
      },
    };
    (window as unknown as { showDirectoryPicker: () => Promise<typeof folder> }).showDirectoryPicker =
      async () => folder;

    const result = await chooseAutoBackupFolder();

    expect(result.ok).toBe(false);
    expect(result.reason).toBe('failed');
    expect(autoBackupStatus().error).toContain('Could not write the backup file');
    expect(notices).toBeGreaterThan(0);

    off();
    await stopAutoBackup();
  });
});
