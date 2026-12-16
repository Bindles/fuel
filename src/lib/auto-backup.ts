/**
 * Optional automatic backup. The user chooses a folder once; the browser
 * keeps that folder handle in IndexedDB. After a store change Fuel writes a
 * dated JSON file in the folder and reads it back to prove it is readable.
 * Nothing is uploaded and the handle never leaves this browser origin.
 */

import { deleteKv, readKv, writeKv } from './db';
import { backupJson } from './export';
import { getState, markExported, subscribeCommits } from './store';
import {
  backupFileName,
  backupIsNewer,
  backupSavedAt,
  isBackupFileName,
  listBackupFiles,
  planBackupCleanup,
  readBackupFile,
  readBackupText,
  removeBackupFile,
  safetyCopyName,
  totalBackupBytes,
  verifyBackupText,
  withBackupLock,
  writeBackupFile,
  type BackupCleanupPlan,
  type BackupDirectoryHandle,
  type BackupFileInfo,
  type BackupFileRead,
  type BackupVerification,
} from './backup-folder';
import {
  BackupCryptoError,
  decryptBackup,
  encryptBackup,
  isEncryptedBackup,
  verifyEncryptedBackup,
} from './backup-crypto';

export type {
  BackupCleanupPlan,
  BackupDirectoryHandle,
  BackupFileHandle,
  BackupFileInfo,
  BackupWritable,
} from './backup-folder';
export {
  backupFileName,
  isBackupFileName,
  listBackupFiles,
  planBackupCleanup,
  safetyCopyName,
  verifyBackupText,
  writeBackupFile,
} from './backup-folder';

export type AutoBackupPermission = 'granted' | 'prompt' | 'denied' | 'unsupported';

export interface AutoBackupStatus {
  supported: boolean;
  initialized: boolean;
  folderName: string | null;
  /** True when the folder handle is stored in IndexedDB, not only in memory. */
  remembered: boolean;
  permission: AutoBackupPermission;
  lastAt: number | null;
  error: string | null;
  saving: boolean;
  /** The folder can be listed, so restore and cleanup are available. */
  canList: boolean;
  encrypted: boolean;
  /** Encryption is on but the passphrase is not in memory this visit. */
  locked: boolean;
  lastVerifiedAt: number | null;
  lastBytes: number | null;
  lastEntryCount: number | null;
  folderBytes: number | null;
  folderFiles: number | null;
}

export interface AutoBackupChoice {
  ok: boolean;
  reason?: 'unsupported' | 'cancelled' | 'denied' | 'failed';
  remembered: boolean;
}

export interface BackupFolderListing {
  files: BackupFileInfo[];
  bytes: number;
}

export interface SafetyCopyResult {
  ok: boolean;
  fileName?: string;
  error?: string;
}

export interface BackupCleanupResult {
  removed: number;
  bytes: number;
}

export interface StoredBackupResult {
  ok: boolean;
  text?: string;
  reason?: 'missing' | 'locked' | 'bad-passphrase' | 'denied';
}

export const AUTO_BACKUP_DELAY_MS = 1_500;
export const MIN_PASSPHRASE_LENGTH = 8;

const FOLDER_KEY = 'backup-folder';
const LAST_KEY = 'fuel.backup.auto.last';
const ENABLED_KEY = 'fuel.backup.auto.enabled';
const ENCRYPT_KEY = 'fuel.backup.encrypt';
const VERIFIED_KEY = 'fuel.backup.auto.verified';
const BYTES_KEY = 'fuel.backup.auto.bytes';
const COUNT_KEY = 'fuel.backup.auto.entries';
const REVISION_KEY = 'fuel.backup.auto.revision';
const LOCKED_MESSAGE = 'Encrypted backups are locked. Enter the passphrase in Settings.';
const CONFLICT_MESSAGE =
  'Another tab changed the backup file after this tab last checked. Reload Fuel before writing, or choose another folder.';

let folder: BackupDirectoryHandle | null = null;
let folderName: string | null = null;
let remembered = false;
let permission: AutoBackupPermission = supportsAutoBackup() ? 'prompt' : 'unsupported';
let initialized = false;
let lastAt: number | null = readNumber(LAST_KEY);
let lastVerifiedAt: number | null = readNumber(VERIFIED_KEY);
let lastBytes: number | null = readNumber(BYTES_KEY);
let lastEntryCount: number | null = readNumber(COUNT_KEY);
let folderBytes: number | null = null;
let folderFiles: number | null = null;
interface FileRevision {
  lastModified: number;
  size: number;
  digest: string;
}

/** A revision belongs to one file name on one browser tab. */
interface StoredRevision extends FileRevision {
  name: string;
}

/** Two fast hashes make an accidental same-size, same-time write detectable. */
function textDigest(text: string): string {
  let a = 2166136261;
  let b = 5381;
  for (let index = 0; index < text.length; index++) {
    const code = text.charCodeAt(index);
    a = Math.imul(a ^ code, 16777619);
    b = Math.imul(b, 33) ^ code;
  }
  return `${text.length}:${a >>> 0}:${b >>> 0}`;
}

function revisionOf(
  file: Pick<BackupFileRead, 'text' | 'size' | 'lastModified'>
): FileRevision {
  return {
    lastModified: file.lastModified,
    size: file.size,
    digest: textDigest(file.text),
  };
}

/**
 * Keep the daily file revision in this tab's session storage. It survives a
 * reload, but another tab never reads it. So a tab that reloads and waits at
 * the permission prompt still knows what it checked last.
 */
function rememberRevision(name: string, revision: FileRevision): void {
  if (name !== backupFileName()) return;
  lastSeenFile = { name, ...revision };
  writeSession(REVISION_KEY, JSON.stringify(lastSeenFile));
}

function forgetRevision(): void {
  lastSeenFile = null;
  removeSession(REVISION_KEY);
}

function readStoredRevision(): StoredRevision | null {
  try {
    const raw = readSession(REVISION_KEY);
    if (!raw) return null;
    const value = JSON.parse(raw) as Partial<StoredRevision>;
    if (
      typeof value.name !== 'string' ||
      typeof value.lastModified !== 'number' ||
      typeof value.size !== 'number' ||
      typeof value.digest !== 'string'
    ) {
      return null;
    }
    return {
      name: value.name,
      lastModified: value.lastModified,
      size: value.size,
      digest: value.digest,
    };
  } catch {
    return null;
  }
}

/** The daily file revision this tab wrote or saw last. */
let lastSeenFile: StoredRevision | null = readStoredRevision();
let lastError: string | null = null;
let saving = false;
let encrypted = readFlag(ENCRYPT_KEY);
let passphrase: string | null = null;
let encryptionVersion = 0;
let initPromise: Promise<void> | null = null;
let unsubscribe: (() => void) | null = null;
let timer: ReturnType<typeof setTimeout> | null = null;
let backupQueue: Promise<void> = Promise.resolve();
let pendingBackups = 0;
let marking = false;
let flushBound = false;
const statusListeners = new Set<() => void>();

interface DirectoryPicker {
  (options?: { id?: string; mode?: 'read' | 'readwrite' }): Promise<BackupDirectoryHandle>;
}

function directoryPicker(): DirectoryPicker | null {
  if (typeof window === 'undefined') return null;
  const picker = (window as Window & { showDirectoryPicker?: DirectoryPicker })
    .showDirectoryPicker;
  return typeof picker === 'function' ? picker : null;
}

export function supportsAutoBackup(): boolean {
  return directoryPicker() !== null;
}

export function autoBackupStatus(): AutoBackupStatus {
  const supported = supportsAutoBackup();
  return {
    supported,
    initialized,
    folderName,
    remembered,
    permission: supported ? permission : 'unsupported',
    lastAt,
    error: lastError,
    saving,
    canList: Boolean(folder && typeof folder.values === 'function'),
    encrypted,
    locked: encrypted && !passphrase,
    lastVerifiedAt,
    lastBytes,
    lastEntryCount,
    folderBytes,
    folderFiles,
  };
}

/** Observe status changes so a visible Settings card can repaint in place. */
export function subscribeAutoBackup(listener: () => void): () => void {
  statusListeners.add(listener);
  return () => statusListeners.delete(listener);
}

function emitStatus(): void {
  for (const listener of statusListeners) listener();
}

/**
 * Restore the stored folder after a reload. A browser may change the handle
 * permission to `prompt`; in that case the Settings screen offers a reconnect
 * button, because permission requests need a user gesture.
 */
export function initAutoBackup(): Promise<void> {
  if (initPromise) return initPromise;
  initPromise = (async () => {
    try {
      if (!supportsAutoBackup()) {
        permission = 'unsupported';
        return;
      }
      bindFlush();
      if (readEnabled() === false) {
        permission = 'prompt';
        await clearStoredFolder();
        return;
      }
      const stored = await readStoredFolder();
      if (!stored) {
        permission = 'prompt';
        return;
      }
      folder = stored;
      folderName = stored.name || 'Backup folder';
      remembered = true;
      permission = await checkPermission(stored);
      if (permission === 'granted') await adoptFolderRevision();
      if (encrypted && !passphrase) {
        // The files stay encrypted and untouched until the user unlocks them.
        lastError = LOCKED_MESSAGE;
        return;
      }
      watch();
      if (permission === 'granted') {
        const state = getState();
        // A closed tab can leave the final change unwritten. Catch it up once.
        if (!lastAt || (state.savedAt ?? 0) > lastAt) schedule(1_200);
      }
    } finally {
      initialized = true;
      emitStatus();
    }
  })();
  return initPromise;
}

export async function chooseAutoBackupFolder(): Promise<AutoBackupChoice> {
  const picker = directoryPicker();
  if (!picker) {
    return { ok: false, reason: 'unsupported', remembered: false };
  }
  if (encrypted && !passphrase) {
    lastError = LOCKED_MESSAGE;
    emitStatus();
    return { ok: false, reason: 'failed', remembered: false };
  }
  try {
    const handle = await picker({
      id: 'fuel-backup',
      mode: 'readwrite',
    });
    let allowed = await checkPermission(handle);
    if (allowed !== 'granted') allowed = await checkPermission(handle, true);
    if (allowed !== 'granted') {
      permission = allowed;
      lastError = 'Folder access was not granted. Export JSON remains the fallback.';
      emitStatus();
      return { ok: false, reason: 'denied', remembered: false };
    }

    folder = handle;
    folderName = handle.name || 'Backup folder';
    permission = 'granted';
    lastError = null;
    clearFolderSummary();
    await adoptFolderRevision();
    remembered = await storeStoredFolder(handle);
    setEnabled(true);
    emitStatus();
    watch();
    const ok = await runBackup();
    return { ok, reason: ok ? undefined : 'failed', remembered };
  } catch (error) {
    if (error instanceof Error && error.name === 'AbortError') {
      return { ok: false, reason: 'cancelled', remembered: false };
    }
    lastError = backupErrorMessage(error);
    emitStatus();
    return { ok: false, reason: 'failed', remembered: false };
  }
}

/** Re-request permission from a click, then write immediately. */
export async function reconnectAutoBackup(): Promise<boolean> {
  if (!folder) return false;
  if (encrypted && !passphrase) {
    lastError = LOCKED_MESSAGE;
    emitStatus();
    return false;
  }
  const allowed = await checkPermission(folder, true);
  permission = allowed;
  if (allowed !== 'granted') {
    lastError = 'Folder access was not granted. Use Export JSON as the fallback.';
    emitStatus();
    return false;
  }
  lastError = null;
  emitStatus();
  await keepKnownRevision();
  watch();
  return runBackup();
}

export async function backupNow(): Promise<boolean> {
  await initAutoBackup();
  return runBackup();
}

/**
 * Turn on encryption with a passphrase that is kept only in memory. The next
 * write immediately proves the folder can hold an encrypted file.
 */
export async function setBackupPassphrase(next: string): Promise<boolean> {
  if (!folder) {
    lastError = 'Choose a backup folder first.';
    emitStatus();
    return false;
  }
  if (next.length < MIN_PASSPHRASE_LENGTH) {
    lastError = `Use at least ${MIN_PASSPHRASE_LENGTH} characters for the backup passphrase.`;
    emitStatus();
    return false;
  }
  const previousPassphrase = passphrase;
  const wasEncrypted = encrypted;
  applyEncryption(next, true);
  const version = encryptionVersion;
  lastError = null;
  emitStatus();
  const ok = await backupNow();
  if (!ok) restoreEncryption(previousPassphrase, wasEncrypted, version);
  return ok;
}

/** Write one plain backup, then keep writing plain files. */
export async function disableBackupEncryption(): Promise<boolean> {
  const previousPassphrase = passphrase;
  const wasEncrypted = encrypted;
  applyEncryption(null, false);
  const version = encryptionVersion;
  lastError = null;
  emitStatus();
  // A reload while locked never reached watch(); attach it before the plain
  // write so later changes schedule normally.
  watch();
  const ok = folder ? await backupNow() : true;
  if (!ok) restoreEncryption(previousPassphrase, wasEncrypted, version);
  return ok;
}

function applyEncryption(nextPassphrase: string | null, nextEncrypted: boolean): void {
  passphrase = nextPassphrase;
  encrypted = nextEncrypted;
  writeFlag(ENCRYPT_KEY, nextEncrypted);
  encryptionVersion += 1;
}

function restoreEncryption(
  previous: string | null,
  wasEncrypted: boolean,
  version: number
): void {
  // A later stop or encryption change owns the current state. A failed write
  // from an older call must not restore what that call replaced.
  if (encryptionVersion !== version) return;
  applyEncryption(previous, wasEncrypted);
  emitStatus();
}

/** Drop the passphrase from memory. The next write pauses until an unlock. */
export function lockAutoBackup(): void {
  if (!encrypted) return;
  clearScheduled();
  applyEncryption(null, true);
  lastError = LOCKED_MESSAGE;
  emitStatus();
}

/**
 * Accept a passphrase after checking it against the newest encrypted file.
 * When the folder has no encrypted file yet, the next write establishes it.
 */
export async function unlockAutoBackup(next: string): Promise<boolean> {
  if (!next) return false;
  if (next.length < MIN_PASSPHRASE_LENGTH) {
    lastError = `Use at least ${MIN_PASSPHRASE_LENGTH} characters for the backup passphrase.`;
    emitStatus();
    return false;
  }
  applyEncryption(next, true);

  let rejected = false;
  if (folder) {
    const allowed = await checkPermission(folder, true);
    permission = allowed;
    if (allowed !== 'granted') {
      applyEncryption(null, true);
      lastError = 'Folder access was not granted. Use Export JSON as the fallback.';
      emitStatus();
      return false;
    }
    // A locked folder has no Reconnect button, so Unlock is the write that
    // follows a reload. Keep the revision this tab knew before the reload.
    await keepKnownRevision();
    try {
      const files = await listBackupFiles(folder);
      for (const file of files) {
        let raw: string;
        try {
          raw = await readBackupText(folder, file.name);
        } catch {
          continue;
        }
        if (!isEncryptedBackup(raw)) continue;
        try {
          await decryptBackup(raw, next);
        } catch {
          rejected = true;
        }
        break;
      }
    } catch {
      /* an unreadable folder is reported by the write below */
    }
  }

  if (rejected) {
    applyEncryption(null, true);
    lastError = 'That passphrase did not unlock the newest backup.';
    emitStatus();
    return false;
  }
  lastError = null;
  emitStatus();
  if (!folder) {
    // There is no file to check against yet. Keep the passphrase for the
    // folder the user chooses next; chooseAutoBackupFolder will write at once.
    return true;
  }
  watch();
  return runBackup();
}

/**
 * Stop scheduling writes without deleting any file. The folder handle is
 * removed from this browser, but the JSON files already written stay where
 * the user put them.
 */
export async function stopAutoBackup(): Promise<void> {
  setEnabled(false);
  clearScheduled();
  unwatch();
  folder = null;
  folderName = null;
  remembered = false;
  permission = 'prompt';
  lastError = null;
  applyEncryption(null, false);
  clearFolderSummary();
  // Repaint before the IndexedDB delete so a slow or failed delete cannot
  // leave the card looking enabled. The tombstone already blocks a reload.
  emitStatus();
  await clearStoredFolder();
}

/** Write a pending debounced change before the page hides, when possible. */
export async function flushAutoBackup(): Promise<void> {
  if (timer === null || !folder || permission !== 'granted') return;
  clearScheduled();
  await runBackup();
}

/**
 * A dated copy before an action that cannot be undone. It never replaces the
 * regular daily file and it is verified before the action continues.
 */
export async function writeSafetyCopy(label: string): Promise<SafetyCopyResult> {
  await initAutoBackup();
  if (!folder) return { ok: false, error: 'No backup folder is connected.' };
  if (encrypted && !passphrase) return { ok: false, error: LOCKED_MESSAGE };
  const dir = folder;
  const allowed = await checkPermission(dir, true);
  permission = allowed;
  if (allowed !== 'granted') {
    emitStatus();
    return { ok: false, error: 'Reconnect the backup folder in Settings.' };
  }
  const name = safetyCopyName(label);
  try {
    const snapshot = await payloadSnapshot();
    const { check } = await withBackupLock(() =>
      writeAndVerifyBackup(dir, name, snapshot)
    );
    if (!check.ok) {
      return { ok: false, error: check.reason ?? 'The safety copy could not be verified.' };
    }
    // The new file is not the daily file, so the folder summary would keep the
    // old count until a later listing. Update it now when it is known.
    if (folderFiles !== null) folderFiles += 1;
    if (folderBytes !== null) folderBytes += check.bytes;
    emitStatus();
    return { ok: true, fileName: name };
  } catch (error) {
    return { ok: false, error: backupErrorMessage(error) };
  }
}

/** Ask for folder access from a click, without writing anything. */
export async function ensureBackupFolderAccess(): Promise<boolean> {
  await initAutoBackup();
  if (!folder) return false;
  const allowed = await checkPermission(folder, true);
  permission = allowed;
  emitStatus();
  return allowed === 'granted';
}

/** List the files in the stored folder. Never asks for permission by itself. */
export async function listStoredBackups(): Promise<BackupFolderListing> {
  await initAutoBackup();
  if (!folder) return { files: [], bytes: 0 };
  const allowed = await checkPermission(folder);
  permission = allowed;
  if (allowed !== 'granted') {
    // The permission field already drives the paused warning. Do not leave a
    // stale error behind after a later reconnect.
    emitStatus();
    return { files: [], bytes: 0 };
  }
  const files = await listBackupFiles(folder);
  const bytes = totalBackupBytes(files);
  folderBytes = bytes;
  folderFiles = files.length;
  emitStatus();
  return { files, bytes };
}

/**
 * Read one file from the stored folder, decrypting it when needed. A passphrase
 * supplied by the caller is used only for this read.
 */
export async function openStoredBackup(
  name: string,
  pass: string | null = null
): Promise<StoredBackupResult> {
  await initAutoBackup();
  if (!folder || !isBackupFileName(name)) return { ok: false, reason: 'missing' };
  const allowed = await checkPermission(folder, true);
  permission = allowed;
  if (allowed !== 'granted') {
    emitStatus();
    return { ok: false, reason: 'denied' };
  }
  try {
    const raw = await readBackupText(folder, name);
    if (!isEncryptedBackup(raw)) return { ok: true, text: raw };
    const key = pass ?? passphrase;
    if (!key) return { ok: false, reason: 'locked' };
    return { ok: true, text: await decryptBackup(raw, key) };
  } catch (error) {
    if (error instanceof BackupCryptoError) return { ok: false, reason: 'bad-passphrase' };
    return { ok: false, reason: 'missing' };
  }
}

/** The files a cleanup would remove, so Settings can confirm before deleting. */
export async function backupCleanupPlan(): Promise<BackupCleanupPlan | null> {
  const listing = await listStoredBackups();
  if (!listing.files.length) return null;
  return planBackupCleanup(listing.files);
}

/** Re-list at deletion time so a file replaced after confirmation is kept. */
export async function cleanupStoredBackups(): Promise<BackupCleanupResult> {
  const plan = await backupCleanupPlan();
  if (!plan || !plan.remove.length || !folder) return { removed: 0, bytes: 0 };
  const dir = folder;
  let removed = 0;
  let bytes = 0;
  for (const file of plan.remove) {
    try {
      await removeBackupFile(dir, file.name);
      removed++;
      bytes += file.size;
    } catch {
      /* one protected file must not stop the rest */
    }
  }
  const files = await listBackupFiles(dir);
  folderBytes = totalBackupBytes(files);
  folderFiles = files.length;
  emitStatus();
  return { removed, bytes };
}

/**
 * Run each backup after the one before it. A caller that changes encryption
 * must wait for its own write, not get a false "busy" result that rolls the
 * change back while a retry is queued.
 */
function runBackup(): Promise<boolean> {
  pendingBackups += 1;
  const next = backupQueue.then(() => performBackup());
  backupQueue = next.then(
    () => undefined,
    () => undefined
  );
  return next.finally(() => {
    pendingBackups -= 1;
    if (pendingBackups === 0 && saving) {
      saving = false;
      emitStatus();
    }
  });
}

async function performBackup(): Promise<boolean> {
  if (!folder) return false;
  if (encrypted && !passphrase) {
    lastError = LOCKED_MESSAGE;
    emitStatus();
    return false;
  }
  clearScheduled();
  saving = true;
  emitStatus();
  const dir = folder;
  try {
    const allowed = await checkPermission(dir);
    permission = allowed;
    if (allowed !== 'granted') {
      lastError =
        allowed === 'denied'
          ? 'Folder access is blocked. Choose the folder again or use Export JSON.'
          : 'Folder access needs a reconnect before the next backup.';
      return false;
    }

    const name = backupFileName();
    const snapshot = await payloadSnapshot();
    const result = await withBackupLock(() =>
      writeDatedBackup(dir, name, snapshot)
    );

    // A folder change while this write was in flight must not stamp the new
    // folder with the old folder's file or error.
    if (dir !== folder) return false;

    if (!result.ok) {
      lastError = result.reason;
      return false;
    }

    rememberRevision(name, result.revision);
    if (folderFiles !== null && !result.hadFile) folderFiles += 1;
    if (folderBytes !== null) {
      folderBytes = Math.max(0, folderBytes - result.previousBytes + result.bytes);
    }
    lastError = null;
    const now = Date.now();
    lastAt = now;
    lastVerifiedAt = now;
    lastBytes = result.bytes;
    lastEntryCount = result.entries;
    saveNumber(LAST_KEY, lastAt);
    saveNumber(VERIFIED_KEY, lastVerifiedAt);
    saveNumber(BYTES_KEY, lastBytes);
    saveNumber(COUNT_KEY, lastEntryCount);
    // A background write must not rebuild the whole screen. Record the
    // timestamp silently; the status listener repaints the visible card.
    // The `marking` guard stops this commit from scheduling another write.
    marking = true;
    markExported({ silent: true });
    lastAt = Math.max(lastAt, getState().savedAt ?? 0, Date.now());
    saveNumber(LAST_KEY, lastAt);
    return true;
  } catch (error) {
    if (dir === folder) {
      const name = error && typeof error === 'object' ? (error as { name?: string }).name : '';
      if (name === 'NotAllowedError' || name === 'NotFoundError') permission = 'prompt';
      lastError = backupErrorMessage(error);
    }
    return false;
  } finally {
    marking = false;
    if (pendingBackups <= 1) saving = false;
    emitStatus();
  }
}

interface BackupSnapshot {
  /** The bytes written to the file: plain JSON or an encrypted envelope. */
  text: string;
  /** The exact plain snapshot the file must contain after decryption. */
  plain: string;
  savedAt: number;
  /** The passphrase used for this write, or null for a plain file. */
  key: string | null;
}

async function payloadSnapshot(): Promise<BackupSnapshot> {
  const state = getState();
  const plain = backupJson(state);
  if (!encrypted) {
    return {
      text: plain,
      plain,
      savedAt: state.savedAt ?? 0,
      key: null,
    };
  }
  if (!passphrase) throw new Error(LOCKED_MESSAGE);
  return {
    text: await encryptBackup(plain, passphrase),
    plain,
    savedAt: state.savedAt ?? 0,
    key: passphrase,
  };
}

async function writeAndVerifyBackup(
  directory: BackupDirectoryHandle,
  name: string,
  snapshot: BackupSnapshot
): Promise<{ check: BackupVerification; revision: FileRevision }> {
  await writeBackupFile(directory, snapshot.text, name);
  const file = await readBackupFile(directory, name);
  return {
    check: await verifyWrittenBackup(file.text, snapshot.plain, snapshot.key),
    revision: revisionOf(file),
  };
}

type DatedWriteResult =
  | {
      ok: true;
      entries: number;
      bytes: number;
      previousBytes: number;
      hadFile: boolean;
      revision: FileRevision;
    }
  | { ok: false; reason: string };

async function writeDatedBackup(
  directory: BackupDirectoryHandle,
  name: string,
  snapshot: BackupSnapshot
): Promise<DatedWriteResult> {
  let existing: BackupFileRead | null = null;
  try {
    existing = await readBackupFile(directory, name);
  } catch {
    /* the first write of the day has no file to compare */
  }
  const previousBytes = existing?.size ?? 0;
  if (existing) {
    const current = revisionOf(existing);
    // A revision of another day's file says nothing about this file.
    const known = lastSeenFile && lastSeenFile.name === name ? lastSeenFile : null;
    const changedSinceCheck =
      known !== null &&
      (current.lastModified !== known.lastModified ||
        current.size !== known.size ||
        current.digest !== known.digest);
    if (
      backupIsNewer(existing.text, snapshot.savedAt) ||
      backupSavedAt(existing.text) === null ||
      known === null ||
      changedSinceCheck
    ) {
      // Another tab wrote after this tab last looked. Do not replace it with
      // this tab's snapshot, even when a local edit made its own savedAt newer.
      return { ok: false, reason: CONFLICT_MESSAGE };
    }
  }

  const { check, revision } = await writeAndVerifyBackup(directory, name, snapshot);
  if (!check.ok) {
    return {
      ok: false,
      reason: check.reason ?? 'The backup file could not be verified.',
    };
  }
  return {
    ok: true,
    entries: check.entries,
    bytes: check.bytes,
    previousBytes,
    hadFile: existing !== null,
    revision,
  };
}

/**
 * A write is verified only when the exact snapshot comes back. A plain file
 * must match byte for byte; an encrypted file must decrypt to the same text.
 */
async function verifyWrittenBackup(
  stored: string,
  expectedPlain: string,
  key: string | null
): Promise<BackupVerification> {
  const bytes = new TextEncoder().encode(stored).byteLength;
  const encryptedStored = isEncryptedBackup(stored);

  if (!key) {
    if (encryptedStored) {
      return {
        ok: false,
        reason: 'The backup was encrypted when a plain file was expected.',
        entries: 0,
        bytes,
      };
    }
    if (stored !== expectedPlain) {
      return {
        ok: false,
        reason: 'The backup file did not match the snapshot that was written.',
        entries: 0,
        bytes,
      };
    }
    const check = verifyBackupText(stored);
    return { ...check, bytes };
  }

  if (!encryptedStored) {
    return {
      ok: false,
      reason: 'The backup was written as plain JSON instead of encrypted.',
      entries: 0,
      bytes,
    };
  }
  const envelope = verifyEncryptedBackup(stored);
  if (!envelope.ok) {
    return {
      ok: false,
      reason: envelope.reason ?? 'The encrypted backup could not be verified.',
      entries: 0,
      bytes,
    };
  }
  let plain: string;
  try {
    plain = await decryptBackup(stored, key);
  } catch {
    return {
      ok: false,
      reason: 'The encrypted backup did not decrypt with the current passphrase.',
      entries: 0,
      bytes,
    };
  }
  if (plain !== expectedPlain) {
    return {
      ok: false,
      reason: 'The encrypted backup did not match the snapshot that was written.',
      entries: 0,
      bytes,
    };
  }
  const check = verifyBackupText(plain);
  return { ...check, bytes };
}

/**
 * Take the file on disk as this tab's base. Use this only when the user picks
 * the folder, or when a reload already holds write permission.
 */
async function adoptFolderRevision(): Promise<void> {
  if (!folder) {
    forgetRevision();
    return;
  }
  const name = backupFileName();
  try {
    rememberRevision(name, revisionOf(await readBackupFile(folder, name)));
  } catch {
    forgetRevision();
  }
}

/**
 * A reconnect can follow a reload that waited at the permission prompt. Keep
 * the revision this tab knew before the reload, so a write another tab made
 * while the prompt waited is not taken as this tab's own last check.
 */
async function keepKnownRevision(): Promise<void> {
  if (lastSeenFile && lastSeenFile.name === backupFileName()) return;
  await adoptFolderRevision();
}

function schedule(delay = AUTO_BACKUP_DELAY_MS): void {
  if (!folder || permission !== 'granted') return;
  if (encrypted && !passphrase) return;
  clearScheduled();
  timer = setTimeout(() => {
    timer = null;
    void runBackup();
  }, delay);
}

function clearScheduled(): void {
  if (timer !== null) {
    clearTimeout(timer);
    timer = null;
  }
}

function watch(): void {
  if (unsubscribe) return;
  unsubscribe = subscribeCommits(() => {
    if (marking) return;
    schedule();
  });
}

function unwatch(): void {
  if (!unsubscribe) return;
  unsubscribe();
  unsubscribe = null;
}

function bindFlush(): void {
  if (flushBound) return;
  if (typeof window === 'undefined' || typeof window.addEventListener !== 'function') return;
  if (typeof document === 'undefined' || typeof document.addEventListener !== 'function') return;
  flushBound = true;
  window.addEventListener('pagehide', () => {
    void flushAutoBackup();
  });
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') void flushAutoBackup();
  });
}

async function checkPermission(
  handle: BackupDirectoryHandle,
  request = false
): Promise<PermissionState> {
  try {
    if (request && handle.requestPermission) {
      return await handle.requestPermission({ mode: 'readwrite' });
    }
    if (handle.queryPermission) return await handle.queryPermission({ mode: 'readwrite' });
    return 'granted';
  } catch {
    return 'denied';
  }
}

function backupErrorMessage(error: unknown): string {
  if (error instanceof Error && error.message === LOCKED_MESSAGE) return LOCKED_MESSAGE;
  if (error instanceof BackupCryptoError) {
    if (error.code === 'unsupported') {
      return 'This browser cannot encrypt backups. Turn encryption off or use Export JSON.';
    }
    if (error.code === 'bad-passphrase') {
      return 'The backup passphrase is wrong. Unlock it in Settings.';
    }
    return 'The encrypted backup could not be written. Use Export JSON.';
  }
  const name = error && typeof error === 'object' ? (error as { name?: string }).name : '';
  if (name === 'NotAllowedError') return 'Folder access expired. Reconnect in Settings.';
  if (name === 'NotFoundError') return 'That backup folder is gone. Choose another folder.';
  if (name === 'QuotaExceededError') return 'The backup folder is full. Export JSON instead.';
  return 'Could not write the backup file. Use Export JSON as the fallback.';
}

function readStorage(key: string): string | null {
  try {
    if (typeof localStorage === 'undefined') return null;
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}

function readSession(key: string): string | null {
  try {
    if (typeof sessionStorage === 'undefined') return null;
    return sessionStorage.getItem(key);
  } catch {
    return null;
  }
}

function writeSession(key: string, value: string): void {
  try {
    sessionStorage.setItem(key, value);
  } catch {
    /* the in-memory revision still guards this visit */
  }
}

function removeSession(key: string): void {
  try {
    sessionStorage.removeItem(key);
  } catch {
    /* the in-memory reset is enough for this visit */
  }
}

function writeStorage(key: string, value: string): void {
  try {
    localStorage.setItem(key, value);
  } catch {
    /* the in-memory value is still correct for this visit */
  }
}

function removeStorage(key: string): void {
  try {
    localStorage.removeItem(key);
  } catch {
    /* the in-memory reset is enough for this visit */
  }
}

function readNumber(key: string): number | null {
  const raw = readStorage(key);
  const value = raw ? Number(raw) : NaN;
  return Number.isFinite(value) && value > 0 ? value : null;
}

function saveNumber(key: string, value: number): void {
  writeStorage(key, String(value));
}

function clearNumber(key: string): void {
  removeStorage(key);
}

function readFlag(key: string): boolean {
  return readStorage(key) === '1';
}

function writeFlag(key: string, value: boolean): void {
  writeStorage(key, value ? '1' : '0');
}

/**
 * A local tombstone makes Stop survive a failed IndexedDB delete. Without it
 * a reload could silently restore a folder the user has switched off.
 */
function readEnabled(): boolean | null {
  const raw = readStorage(ENABLED_KEY);
  return raw === '1' ? true : raw === '0' ? false : null;
}

function setEnabled(enabled: boolean): void {
  writeStorage(ENABLED_KEY, enabled ? '1' : '0');
}

function clearFolderSummary(): void {
  lastAt = null;
  lastVerifiedAt = null;
  lastBytes = null;
  lastEntryCount = null;
  folderBytes = null;
  folderFiles = null;
  forgetRevision();
  clearNumber(LAST_KEY);
  clearNumber(VERIFIED_KEY);
  clearNumber(BYTES_KEY);
  clearNumber(COUNT_KEY);
}

async function readStoredFolder(): Promise<BackupDirectoryHandle | null> {
  const value = await readKv<BackupDirectoryHandle>(FOLDER_KEY);
  return value && typeof value.getFileHandle === 'function' ? value : null;
}

async function storeStoredFolder(handle: BackupDirectoryHandle): Promise<boolean> {
  return writeKv(FOLDER_KEY, handle);
}

async function clearStoredFolder(): Promise<void> {
  await deleteKv(FOLDER_KEY);
}
