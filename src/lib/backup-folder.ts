/**
 * File System Access helpers for folder backups. This module does not schedule
 * writes; it only names, writes, reads, verifies and lists backup files.
 */

import { toKey, todayKey } from './date';

export interface BackupWritable {
  write(data: string | Blob): Promise<void>;
  close(): Promise<void>;
  abort?(): Promise<void>;
}

export interface BackupFileReader {
  text(): Promise<string>;
  size: number;
  lastModified: number;
}

export interface BackupFileHandle {
  createWritable(): Promise<BackupWritable>;
  getFile?(): Promise<BackupFileReader>;
}

export interface BackupDirectoryEntry extends BackupFileHandle {
  name: string;
  kind: string;
}

export interface BackupDirectoryHandle {
  name: string;
  kind: string;
  queryPermission?(options?: { mode?: 'read' | 'readwrite' }): Promise<PermissionState>;
  requestPermission?(options?: { mode?: 'read' | 'readwrite' }): Promise<PermissionState>;
  getFileHandle(name: string, options?: { create?: boolean }): Promise<BackupFileHandle>;
  removeEntry?(name: string): Promise<void>;
  values?(): AsyncIterable<BackupDirectoryEntry>;
}

export interface BackupFileInfo {
  name: string;
  size: number;
  lastModified: number;
}

export interface BackupFileRead {
  text: string;
  size: number;
  lastModified: number;
}

export interface BackupVerification {
  ok: boolean;
  reason?: string;
  entries: number;
  bytes: number;
}

export interface BackupCleanupPlan {
  remove: BackupFileInfo[];
  keep: BackupFileInfo[];
  bytes: number;
}

export const MAX_BACKUP_FILES = 500;
export const CLEANUP_KEEP_DAYS = 30;

const DAY_MS = 86_400_000;
const DAILY_FILE = /^fuel-(\d{4}-\d{2}-\d{2})\.json$/;
const SAFETY_FILE = /^fuel-(\d{4}-\d{2}-\d{2})-\d{6}-before-[a-z0-9-]+\.json$/;

/** The one dated file this folder gets per local day. */
export function backupFileName(date = todayKey()): string {
  return `fuel-${date}.json`;
}

/** A copy written before a destructive action, with a time so two never collide. */
export function safetyCopyName(label: string, at = new Date()): string {
  const safe =
    label
      .toLowerCase()
      .replace(/[^a-z0-9-]+/g, '-')
      .replace(/^-+|-+$/g, '') || 'change';
  const time = [at.getHours(), at.getMinutes(), at.getSeconds()]
    .map((value) => String(value).padStart(2, '0'))
    .join('');
  // Callers pass either a plain label ('erase') or the final prefix
  // ('before-replace'). Do not double the prefix.
  const base = safe.startsWith('before-') ? safe : `before-${safe}`;
  return `fuel-${toKey(at)}-${time}-${base}.json`;
}

export function isBackupFileName(name: string): boolean {
  return DAILY_FILE.test(name) || SAFETY_FILE.test(name);
}

export function isDailyBackupName(name: string): boolean {
  return DAILY_FILE.test(name);
}

/** Write through a File System Access handle. */
export async function writeBackupFile(
  directory: BackupDirectoryHandle,
  text: string,
  name = backupFileName()
): Promise<void> {
  const file = await directory.getFileHandle(name, { create: true });
  const writable = await file.createWritable();
  try {
    await writable.write(text);
    await writable.close();
  } catch (error) {
    try {
      await writable.abort?.();
    } catch {
      /* the original failure is the useful one */
    }
    throw error;
  }
}

/** Read a written backup and its file revision. */
export async function readBackupFile(
  directory: BackupDirectoryHandle,
  name: string
): Promise<BackupFileRead> {
  const handle = await directory.getFileHandle(name);
  if (!handle.getFile) throw new Error('This browser cannot read the backup back.');
  const file = await handle.getFile();
  return { text: await file.text(), size: file.size, lastModified: file.lastModified };
}

/** Read a written backup back. A write is not proved until this succeeds. */
export async function readBackupText(
  directory: BackupDirectoryHandle,
  name: string
): Promise<string> {
  return (await readBackupFile(directory, name)).text;
}

/**
 * Check the wrapped Fuel backup shape. `expectedEntries` catches a write that
 * completed but lost rows. Manual exports and automatic files share the shape.
 */
export function verifyBackupText(text: string, expectedEntries?: number): BackupVerification {
  const bytes = new TextEncoder().encode(text).byteLength;
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    return { ok: false, reason: 'The backup file is not valid JSON.', entries: 0, bytes };
  }
  if (!parsed || typeof parsed !== 'object') {
    return { ok: false, reason: 'The backup file is empty or unreadable.', entries: 0, bytes };
  }
  const payload = parsed as { app?: unknown; state?: unknown };
  if (payload.app !== 'fuel') {
    return { ok: false, reason: 'The backup file is missing the Fuel marker.', entries: 0, bytes };
  }
  if (!payload.state || typeof payload.state !== 'object') {
    return { ok: false, reason: 'The backup file has no diary data.', entries: 0, bytes };
  }
  const entries = (payload.state as { entries?: unknown }).entries;
  if (!Array.isArray(entries)) {
    return { ok: false, reason: 'The backup file has no food entries list.', entries: 0, bytes };
  }
  if (expectedEntries !== undefined && entries.length !== expectedEntries) {
    return {
      ok: false,
      reason: `The backup has ${entries.length} entries instead of ${expectedEntries}.`,
      entries: entries.length,
      bytes,
    };
  }
  return { ok: true, entries: entries.length, bytes };
}

/**
 * The savedAt time in a plain or encrypted backup. Encrypted envelopes carry
 * it outside the ciphertext so another tab can compare without the passphrase.
 */
export function backupSavedAt(text: string): number | null {
  try {
    const parsed = JSON.parse(text) as {
      savedAt?: unknown;
      exportedAt?: unknown;
      state?: { savedAt?: unknown };
    };
    const direct = parsed.savedAt ?? parsed.state?.savedAt;
    if (typeof direct === 'number' && Number.isFinite(direct)) return direct;
    if (typeof parsed.exportedAt === 'string') {
      const at = Date.parse(parsed.exportedAt);
      return Number.isFinite(at) ? at : null;
    }
    return null;
  } catch {
    return null;
  }
}

/** True when the file on disk describes a newer state than this tab holds. */
export function backupIsNewer(text: string, savedAt: number): boolean {
  const stored = backupSavedAt(text);
  return stored !== null && stored > savedAt;
}

/** Recent files first. A missing reader leaves size 0 rather than failing the list. */
export async function listBackupFiles(
  directory: BackupDirectoryHandle
): Promise<BackupFileInfo[]> {
  if (!directory.values) return [];
  const files: BackupFileInfo[] = [];
  try {
    for await (const entry of directory.values()) {
      if (entry.kind !== 'file' || !isBackupFileName(entry.name)) continue;
      let size = 0;
      let lastModified = 0;
      try {
        const file = await entry.getFile?.();
        if (file) {
          size = file.size;
          lastModified = file.lastModified;
        }
      } catch {
        /* the file may vanish between listing and reading */
      }
      files.push({ name: entry.name, size, lastModified });
      if (files.length >= MAX_BACKUP_FILES) break;
    }
  } catch {
    return [];
  }
  return files.sort((a, b) => b.lastModified - a.lastModified || b.name.localeCompare(a.name));
}

export async function removeBackupFile(
  directory: BackupDirectoryHandle,
  name: string
): Promise<void> {
  if (!directory.removeEntry) throw new Error('This browser cannot remove backup files.');
  await directory.removeEntry(name);
}

export function totalBackupBytes(files: BackupFileInfo[]): number {
  return files.reduce((sum, file) => sum + (Number.isFinite(file.size) ? file.size : 0), 0);
}

/**
 * A file's time for cleanup. Missing metadata falls back to the date in the
 * name, so a recent file with an unreadable timestamp is not treated as old.
 */
function cleanupTime(file: BackupFileInfo): number {
  if (Number.isFinite(file.lastModified) && file.lastModified > 0) return file.lastModified;
  const match = /^fuel-(\d{4})-(\d{2})-(\d{2})/.exec(file.name);
  if (!match) return 0;
  const value = new Date(
    Number(match[1]),
    Number(match[2]) - 1,
    Number(match[3])
  ).getTime();
  return Number.isFinite(value) ? value : 0;
}

/**
 * Keep everything from the last 30 days, the newest file from each older month,
 * and always the newest file overall. Safety copies before erase/replace are
 * never removed automatically.
 */
export function planBackupCleanup(
  files: BackupFileInfo[],
  now = Date.now(),
  keepDays = CLEANUP_KEEP_DAYS
): BackupCleanupPlan {
  const daily = files.filter((file) => isDailyBackupName(file.name));
  const keep = new Set<string>();
  let newest: BackupFileInfo | null = null;
  for (const file of daily) {
    if (!newest || cleanupTime(file) > cleanupTime(newest)) newest = file;
  }
  if (newest) keep.add(newest.name);

  const cutoff = now - keepDays * DAY_MS;
  const byMonth = new Map<string, BackupFileInfo>();
  for (const file of daily) {
    if (cleanupTime(file) >= cutoff) {
      keep.add(file.name);
      continue;
    }
    const month = file.name.slice(5, 12);
    const current = byMonth.get(month);
    if (!current || cleanupTime(file) > cleanupTime(current)) byMonth.set(month, file);
  }
  for (const file of byMonth.values()) keep.add(file.name);

  const remove = daily.filter((file) => !keep.has(file.name));
  return {
    remove,
    keep: daily.filter((file) => keep.has(file.name)),
    bytes: totalBackupBytes(remove),
  };
}

interface LockManagerLike {
  request<T>(name: string, task: () => Promise<T>): Promise<T>;
}

/**
 * Serialize folder writes between tabs where the Web Locks API exists. The
 * `locked` flag keeps a task failure from causing a second execution.
 */
export async function withBackupLock<T>(task: () => Promise<T>): Promise<T> {
  const locks =
    typeof navigator !== 'undefined'
      ? (navigator as Navigator & { locks?: LockManagerLike }).locks
      : undefined;
  if (!locks) return task();
  let locked = false;
  try {
    return await locks.request('fuel-backup-folder', async () => {
      locked = true;
      return task();
    });
  } catch (error) {
    if (locked) throw error;
    // A browser that offers Web Locks but fails to acquire one must not write
    // the daily file without protection. The caller can retry the backup.
    throw new Error('The browser could not lock the backup folder. Try again.');
  }
}
