import { toKey, todayKey } from '../lib/date';
import {
  clearEntries,
  coachSafety,
  getState,
  importState,
  loadSampleDay,
  mergeState,
  microTargets,
  previewMerge,
  setManual,
  setManualTargets,
  targets,
  updateHabits,
} from '../lib/store';
import { backupAge } from '../lib/backup';
import { EXTRA_MICRO_KEYS } from '../lib/nutrition';
import { exportCsv, exportJson, exportRecipes, shareBackup } from '../lib/export';
import {
  autoBackupStatus,
  backupCleanupPlan,
  backupFileName,
  backupNow,
  chooseAutoBackupFolder,
  cleanupStoredBackups,
  disableBackupEncryption,
  ensureBackupFolderAccess,
  initAutoBackup,
  listStoredBackups,
  lockAutoBackup,
  MIN_PASSPHRASE_LENGTH,
  openStoredBackup,
  reconnectAutoBackup,
  setBackupPassphrase,
  stopAutoBackup,
  subscribeAutoBackup,
  unlockAutoBackup,
  writeSafetyCopy,
  type AutoBackupStatus,
} from '../lib/auto-backup';
import { BackupCryptoError, decryptBackup, isEncryptedBackup } from '../lib/backup-crypto';
import {
  persistenceStatus,
  requestPersistence,
  storageLabel,
  storageUsage,
} from '../lib/db';
import { perfSummary } from '../lib/perf';
import { escapeHtml, kcal as fmtKcal } from '../lib/format';
import { canInstall, isStandalone, promptInstall } from '../lib/install';
import { confirmSheet, icon, openSheet, toast } from '../ui/dom';
import { readTheme, setTheme, type ThemePreference } from '../lib/theme';
import { mountProfileForm, targetsMarkup } from '../ui/profile-form';
import { openFoodsSheet } from '../ui/sheets/foods';
import { openCsvImportSheet } from '../ui/sheets/import';
import { openProductImportSheet } from '../ui/sheets/product-import';
import { openRecipeImportSheet } from '../ui/sheets/recipe-import';
import { openHealthImportSheet } from '../ui/sheets/health-import';
import { openGoalPresetSheet } from '../ui/sheets/goals';
import { openMicroTargetSheet } from '../ui/sheets/micro-targets';
import { CUSTOM_LIMITS } from '../lib/goal-presets';
import { openCoachSetupSheet } from '../ui/sheets/coach';
import { ALLERGEN_LABEL, DIET_LABEL } from '../lib/coach/types';
import { APP_VERSION } from '../lib/version';
import {
  BackupParseError,
  MAX_BACKUP_BYTES,
  parseBackup,
} from '../lib/backup-import';

/** Manual editing keeps the app's lower 800 kcal allowance but shares the
 * same upper bounds as the custom-goal sheet, so the two forms cannot drift. */
const MANUAL_LIMITS = {
  kcal: { min: 800, max: CUSTOM_LIMITS.kcal.max },
  protein: { min: 0, max: CUSTOM_LIMITS.protein.max },
  carbs: { min: 0, max: CUSTOM_LIMITS.carbs.max },
  fat: { min: 0, max: CUSTOM_LIMITS.fat.max },
  fiber: { min: 0, max: CUSTOM_LIMITS.fiber.max },
} as const;

let stopAutoStatus: (() => void) | null = null;
let folderMetaLoading = false;

function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 KB';
  if (bytes < 1_000_000) return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  if (bytes < 1_000_000_000) return `${(bytes / 1_000_000).toFixed(1)} MB`;
  return `${(bytes / 1_000_000_000).toFixed(1)} GB`;
}

function backupLine(lastExportAt: number, entries: { date: string }[]): string {
  const earliest = entries.length
    ? entries.reduce((min, entry) => (entry.date < min ? entry.date : min), entries[0].date)
    : null;
  const age = backupAge(lastExportAt, earliest, Date.now());
  if (!age) return 'No backup yet — this device is the only copy.';
  if (age.since === 'export') {
    return age.days === 0
      ? 'Last backup today.'
      : age.days === 1
        ? 'Last backup yesterday.'
        : `Last backup ${age.days} days ago.`;
  }
  return `Never backed up. Your diary started ${age.days} ${age.days === 1 ? 'day' : 'days'} ago and lives only on this device.`;
}

function autoBackupWhen(at: number | null): string {
  if (!at) return 'No automatic backup written yet.';
  const date = new Date(at);
  const time = date.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  return toKey(date) === todayKey()
    ? `Last automatic backup today at ${time}.`
    : `Last automatic backup on ${date.toLocaleDateString([], { day: 'numeric', month: 'short' })} at ${time}.`;
}

function shortWhen(at: number): string {
  const date = new Date(at);
  const time = date.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  return toKey(date) === todayKey()
    ? `today at ${time}`
    : `${date.toLocaleDateString([], { day: 'numeric', month: 'short' })} at ${time}`;
}

function verifiedLine(auto: AutoBackupStatus): string {
  if (!auto.lastVerifiedAt) return 'Not verified yet.';
  const parts = [`Verified ${shortWhen(auto.lastVerifiedAt)}`];
  if (auto.lastBytes) parts.push(formatBytes(auto.lastBytes));
  if (auto.lastEntryCount !== null) {
    parts.push(
      `${auto.lastEntryCount} ${auto.lastEntryCount === 1 ? 'entry' : 'entries'}`
    );
  }
  return `${parts.join(' · ')}.`;
}

function folderMetaText(auto: AutoBackupStatus): string {
  if (auto.folderFiles === null) return '';
  return `${auto.folderFiles} ${auto.folderFiles === 1 ? 'file' : 'files'} · ${formatBytes(auto.folderBytes ?? 0)}`;
}

function autoBackupMarkup(auto: AutoBackupStatus): string {
  const file = backupFileName();
  const head = (label: string, stateClass: string): string => `
    <div class="auto-backup__head">
      <b>Automatic backup</b>
      <span class="auto-backup__state ${stateClass}">${label}</span>
    </div>`;
  const share = `<button class="btn btn--ghost btn--block" type="button" id="auto-backup-share">${icon('download', 16)} Save backup</button>`;

  if (!auto.supported) {
    return `
      <div class="auto-backup" id="auto-backup">
        ${head('Off', 'is-off')}
        <p class="fine fine--warn">This browser cannot write to a folder. Use Save backup to store a copy outside the browser, or Export JSON after changes.</p>
        ${share}
      </div>`;
  }

  if (!auto.initialized) {
    return `
      <div class="auto-backup" id="auto-backup">
        ${head('Checking…', 'is-off')}
        <p class="fine fine--dim">Checking for a saved backup folder…</p>
      </div>`;
  }

  if (!auto.folderName) {
    const encryptionReset = auto.encrypted
      ? `<p class="fine fine--warn">Encryption was on for the previous folder. ${
          auto.locked
            ? 'Unlock it, or turn encryption off, before choosing a new folder.'
            : 'The new folder will receive encrypted files.'
        }</p>
         <div class="auto-backup__actions">
           ${
             auto.locked
               ? '<button class="btn btn--ghost" type="button" id="auto-backup-unlock">Unlock</button>'
               : ''
           }
           <button class="btn btn--ghost btn--danger-text" type="button" id="auto-backup-encrypt-off">Turn off encryption</button>
         </div>`
      : '';
    return `
      <div class="auto-backup" id="auto-backup">
        ${head('Off', 'is-off')}
        <p class="fine">Choose a folder once. Fuel writes <code>${escapeHtml(file)}</code> there after each change. It replaces that day's file; older days stay. Fuel does not upload it.</p>
        <button class="btn btn--ghost btn--block" type="button" id="auto-backup-choose">
          ${icon('download', 16)} Choose backup folder
        </button>
        ${share}
        ${encryptionReset}
        <p class="fine fine--dim">If folder access is unavailable, Save backup or Export JSON is the manual fallback.</p>
      </div>`;
  }

  const paused = auto.permission !== 'granted';
  const locked = auto.locked;
  const label = locked ? 'Locked' : paused ? 'Access needed' : 'On';
  const remembered = auto.remembered
    ? ''
    : `<p class="fine fine--warn">This browser could not remember the folder. You may need to choose it again after a reload.</p>`;
  const access =
    paused && !locked
      ? `<p class="fine fine--warn">Folder access needs a reconnect before Fuel can write again.</p>`
      : '';
  const lockMessage = locked && auto.error ? auto.error.includes('Encrypted backups are locked') : false;
  const error = auto.error && !lockMessage ? `<p class="fine fine--warn">${escapeHtml(auto.error)}</p>` : '';
  const verified = verifiedLine(auto);
  const folderMeta = auto.canList
    ? `<p class="fine fine--dim" id="auto-backup-folder-meta">${folderMetaText(auto)}</p>`
    : `<p class="fine fine--dim">This browser cannot list the folder. Use Import backup to choose a file.</p>`;
  const encryption = locked
    ? `<p class="fine fine--warn">Encrypted backups are locked. Enter the passphrase to write the next backup. If you lost it, turn encryption off and start a new plain backup.</p>
       <button class="btn btn--ghost btn--block" type="button" id="auto-backup-unlock">Unlock encrypted backups</button>
       <button class="btn btn--ghost btn--danger-text btn--block" type="button" id="auto-backup-encrypt-off">Turn off encryption</button>`
    : auto.encrypted
      ? `<p class="fine">Encrypted for this visit. The passphrase stays in memory only; a lost passphrase means a lost backup.</p>
         <div class="auto-backup__actions">
           <button class="btn btn--ghost" type="button" id="auto-backup-lock">Lock now</button>
           <button class="btn btn--ghost btn--danger-text" type="button" id="auto-backup-encrypt-off">Turn off encryption</button>
         </div>`
      : `<p class="fine fine--dim">New backups are readable JSON in the folder. Encrypt them if the folder syncs to a cloud drive.</p>
         <button class="btn btn--ghost btn--block" type="button" id="auto-backup-encrypt">Encrypt backups</button>`;
  const primary = locked
    ? ''
    : paused
      ? `<div class="auto-backup__actions">
           <button class="btn btn--ghost" type="button" id="auto-backup-reconnect">Reconnect folder</button>
           <button class="btn btn--ghost" type="button" id="auto-backup-change">Change folder</button>
         </div>`
      : `<div class="auto-backup__actions">
           <button class="btn btn--ghost" type="button" id="auto-backup-now" ${auto.saving ? 'disabled' : ''}>${auto.saving ? 'Backing up…' : 'Back up now'}</button>
           <button class="btn btn--ghost" type="button" id="auto-backup-change">Change folder</button>
         </div>`;
  const tools = auto.canList
    ? `<div class="auto-backup__actions">
         <button class="btn btn--ghost" type="button" id="auto-backup-restore">Restore from folder</button>
         <button class="btn btn--ghost" type="button" id="auto-backup-clean">Clean old backups</button>
       </div>`
    : '';

  return `
    <div class="auto-backup" id="auto-backup">
      ${head(label, locked || paused ? 'is-paused' : 'is-on')}
      <p class="auto-backup__folder">
        <b>${escapeHtml(auto.folderName)}</b>
        <span>${escapeHtml(file)}</span>
      </p>
      <p class="fine fine--dim">${autoBackupWhen(auto.lastAt)}${auto.saving ? ' Writing now…' : ''}</p>
      <p class="fine fine--dim">${escapeHtml(verified)}</p>
      ${folderMeta}
      <p class="fine fine--dim">After a change Fuel replaces today's file. Files from earlier days stay.</p>
      ${remembered}
      ${access}
      ${error}
      ${encryption}
      ${auto.encrypted ? '<p class="fine fine--dim">Save backup and Export JSON stay readable files for portability.</p>' : ''}
      ${primary}
      ${tools}
      ${share}
      <button class="btn btn--ghost btn--danger-text btn--block" type="button" id="auto-backup-stop">Stop automatic backup</button>
      <p class="fine fine--dim">If this folder cannot be written, Save backup or Export JSON is the manual fallback.</p>
    </div>`;
}

function paintFolderMeta(host: HTMLElement): void {
  const node = host.querySelector<HTMLElement>('#auto-backup-folder-meta');
  if (!node) return;
  node.textContent = folderMetaText(autoBackupStatus());
}

function refreshFolderMeta(host: HTMLElement): void {
  void listStoredBackups()
    .then(() => paintFolderMeta(host))
    .catch(() => undefined);
}

function loadFolderMeta(host: HTMLElement): void {
  if (folderMetaLoading) return;
  const auto = autoBackupStatus();
  if (!auto.folderName || !auto.canList || auto.folderFiles !== null) return;
  if (auto.permission !== 'granted' || auto.saving) return;
  folderMetaLoading = true;
  void listStoredBackups()
    .then(() => paintFolderMeta(host))
    .catch(() => undefined)
    .finally(() => {
      folderMetaLoading = false;
    });
}

function repaintBackupLine(host: HTMLElement): void {
  const line = host.querySelector<HTMLElement>('#backup-age');
  if (!line) return;
  const state = getState();
  line.textContent = backupLine(state.lastExportAt, state.entries);
  line.classList.toggle('fine--warn', !state.lastExportAt);
}

function refreshBackupViews(host: HTMLElement): void {
  repaintAutoBackupCard(host);
  repaintBackupLine(host);
}

function repaintAutoBackupCard(host: HTMLElement): void {
  const current = host.querySelector('#auto-backup');
  if (!current) return;
  const template = document.createElement('div');
  template.innerHTML = autoBackupMarkup(autoBackupStatus());
  const next = template.firstElementChild;
  if (!next) return;
  current.replaceWith(next);
  bindAutoBackupActions(host);
  paintFolderMeta(host);
  loadFolderMeta(host);
}

function bindAutoBackupActions(host: HTMLElement): void {
  host.querySelector('#auto-backup-choose')?.addEventListener('click', () => {
    void chooseBackupFolder(host);
  });
  host.querySelector('#auto-backup-change')?.addEventListener('click', () => {
    void chooseBackupFolder(host);
  });
  host.querySelector('#auto-backup-reconnect')?.addEventListener('click', () => {
    void reconnectBackup(host);
  });
  host.querySelector('#auto-backup-now')?.addEventListener('click', () => {
    void backupNowFromSettings(host);
  });
  host.querySelector('#auto-backup-stop')?.addEventListener('click', () => {
    void stopBackup(host);
  });
  host.querySelector('#auto-backup-share')?.addEventListener('click', () => {
    void saveBackupCopy();
  });
  host.querySelector('#auto-backup-encrypt')?.addEventListener('click', () => {
    void encryptBackupFolder(host);
  });
  host.querySelector('#auto-backup-unlock')?.addEventListener('click', () => {
    void unlockBackupFolder(host);
  });
  host.querySelector('#auto-backup-lock')?.addEventListener('click', () => {
    lockAutoBackup();
    refreshBackupViews(host);
    toast('Encrypted backups locked');
  });
  host.querySelector('#auto-backup-encrypt-off')?.addEventListener('click', () => {
    void turnOffEncryption(host);
  });
  host.querySelector('#auto-backup-restore')?.addEventListener('click', () => {
    void restoreFromFolder(host);
  });
  host.querySelector('#auto-backup-clean')?.addEventListener('click', () => {
    void cleanBackupFolder(host);
  });
}

interface PassphraseOptions {
  title: string;
  body: string;
  confirm: string;
  confirmField?: boolean;
  minimum?: number;
}

function askPassphrase(options: PassphraseOptions): Promise<string | null> {
  return new Promise((resolve) => {
    let settled = false;
    const { panel, close } = openSheet({
      label: options.title,
      className: 'sheet--confirm',
      onClose: () => {
        if (!settled) {
          settled = true;
          resolve(null);
        }
      },
    });
    panel.innerHTML = `
      <header class="sheet__head">
        <h2 class="sheet__title">${escapeHtml(options.title)}</h2>
        <button class="iconbtn" type="button" data-close aria-label="Close">${icon('close')}</button>
      </header>
      <div class="sheet__body">
        <p class="sheet__copy">${escapeHtml(options.body)}</p>
        <label class="field">
          <span class="field__label">Passphrase</span>
          <input class="field__input" type="password" autocomplete="new-password" data-passphrase />
        </label>
        ${
          options.confirmField
            ? `<label class="field">
                 <span class="field__label">Confirm passphrase</span>
                 <input class="field__input" type="password" autocomplete="new-password" data-confirm-passphrase />
               </label>`
            : ''
        }
        <p class="fine fine--warn" data-passphrase-error hidden></p>
        <div class="row row--end">
          <button class="btn btn--ghost" type="button" data-cancel>Cancel</button>
          <button class="btn btn--primary" type="button" data-save>${escapeHtml(options.confirm)}</button>
        </div>
      </div>`;
    const first = panel.querySelector<HTMLInputElement>('[data-passphrase]');
    const second = panel.querySelector<HTMLInputElement>('[data-confirm-passphrase]');
    const error = panel.querySelector<HTMLElement>('[data-passphrase-error]');
    const fail = (message: string): void => {
      if (!error) return;
      error.textContent = message;
      error.hidden = false;
    };
    const submit = (): void => {
      if (settled) return;
      const value = first?.value ?? '';
      if (options.minimum && value.length < options.minimum) {
        fail(`Use at least ${options.minimum} characters.`);
        return;
      }
      if (!value) {
        fail('Enter the passphrase.');
        return;
      }
      if (options.confirmField && value !== (second?.value ?? '')) {
        fail('The passphrases do not match.');
        return;
      }
      settled = true;
      close();
      resolve(value);
    };
    panel.querySelector('[data-cancel]')?.addEventListener('click', close);
    panel.querySelector('[data-save]')?.addEventListener('click', submit);
    first?.addEventListener('keydown', (event) => {
      if (event.key !== 'Enter') return;
      event.preventDefault();
      submit();
    });
    second?.addEventListener('keydown', (event) => {
      if (event.key !== 'Enter') return;
      event.preventDefault();
      submit();
    });
    first?.focus();
  });
}

function downloadCopy(): void {
  exportJson();
  toast('Backup downloaded');
}

async function writeSafetyCopyBefore(label: string): Promise<boolean> {
  try {
    const copy = await writeSafetyCopy(label);
    if (copy.ok) return true;
    toast(copy.error || 'Could not write a safety copy');
  } catch {
    toast('Could not write a safety copy');
  }
  return false;
}

async function saveBackupCopy(): Promise<void> {
  try {
    const result = await shareBackup();
    if (result === 'shared') toast('Backup shared');
    else if (result === 'downloaded') toast('Backup saved');
  } catch {
    toast('Could not save the backup');
  }
}

async function encryptBackupFolder(host: HTMLElement): Promise<void> {
  const pass = await askPassphrase({
    title: 'Encrypt automatic backups',
    body: `Choose a passphrase of at least ${MIN_PASSPHRASE_LENGTH} characters. Fuel keeps it in memory for this visit only. If you lose it, the encrypted backups cannot be read.`,
    confirm: 'Encrypt backups',
    confirmField: true,
    minimum: MIN_PASSPHRASE_LENGTH,
  });
  if (!pass) return;
  try {
    const ok = await setBackupPassphrase(pass);
    refreshBackupViews(host);
    toast(ok ? 'Automatic backups are encrypted' : autoBackupStatus().error ?? 'Could not encrypt the backup');
  } catch {
    toast('Could not encrypt the backup');
  }
}

async function unlockBackupFolder(host: HTMLElement): Promise<void> {
  const pass = await askPassphrase({
    title: 'Unlock encrypted backups',
    body: 'Enter the passphrase used for this folder. It stays in memory for this visit.',
    confirm: 'Unlock',
    minimum: MIN_PASSPHRASE_LENGTH,
  });
  if (!pass) return;
  try {
    const ok = await unlockAutoBackup(pass);
    refreshBackupViews(host);
    toast(
      ok
        ? 'Encrypted backups unlocked for this visit'
        : autoBackupStatus().error ?? 'That passphrase did not unlock the backup'
    );
  } catch {
    toast('Could not unlock the backup');
  }
}

async function turnOffEncryption(host: HTMLElement): Promise<void> {
  const ok = await confirmSheet({
    title: 'Turn off encryption?',
    body: 'The next automatic backup will be readable JSON. Files already written stay encrypted until you replace them or clean them up.',
    confirm: 'Turn off encryption',
    danger: true,
  });
  if (!ok) return;
  try {
    const written = await disableBackupEncryption();
    refreshBackupViews(host);
    toast(
      written
        ? 'Encryption off. Backups are readable again.'
        : autoBackupStatus().error ?? 'Could not write a plain backup'
    );
  } catch {
    toast('Could not turn encryption off');
  }
}

async function chooseBackupFolder(host: HTMLElement): Promise<void> {
  try {
    const result = await chooseAutoBackupFolder();
    if (result.reason === 'cancelled') return;
    refreshBackupViews(host);
    const status = autoBackupStatus();
    if (result.ok) {
      toast(status.remembered ? 'Automatic backup on' : 'Automatic backup on for this visit');
      refreshFolderMeta(host);
    } else if (result.reason === 'unsupported') {
      toast('This browser cannot write to a folder');
    } else if (result.reason === 'denied') {
      toast('Folder access was not granted');
    } else {
      toast(status.error ?? 'Could not write the backup');
    }
  } catch {
    toast('Could not choose the backup folder');
  }
}

async function reconnectBackup(host: HTMLElement): Promise<void> {
  try {
    const ok = await reconnectAutoBackup();
    refreshBackupViews(host);
    toast(ok ? 'Automatic backup connected' : autoBackupStatus().error ?? 'Folder access was not granted');
    if (ok) {
      refreshFolderMeta(host);
    }
  } catch {
    toast('Could not reconnect the backup folder');
  }
}

async function backupNowFromSettings(host: HTMLElement): Promise<void> {
  const button = host.querySelector<HTMLButtonElement>('#auto-backup-now');
  if (button) {
    button.disabled = true;
    button.textContent = 'Backing up…';
  }
  try {
    const ok = await backupNow();
    refreshBackupViews(host);
    if (ok) {
      refreshFolderMeta(host);
    }
    toast(ok ? 'Backup written and verified' : autoBackupStatus().error ?? 'Could not write the backup');
  } catch {
    toast('Could not write the backup');
  }
}

async function stopBackup(host: HTMLElement): Promise<void> {
  const status = autoBackupStatus();
  const ok = await confirmSheet({
    title: 'Stop automatic backup?',
    body: status.encrypted
      ? 'Fuel will forget the folder and the passphrase. Files already written stay in the folder and stay encrypted. You can turn the folder back on later.'
      : 'Fuel will stop writing to the folder. Files already written stay there. You can turn the folder back on later.',
    confirm: 'Stop backup',
    danger: true,
  });
  if (!ok) return;
  try {
    await stopAutoBackup();
    refreshBackupViews(host);
    toast('Automatic backup off');
  } catch {
    toast('Could not stop automatic backup');
  }
}

async function cleanBackupFolder(host: HTMLElement): Promise<void> {
  try {
    const allowed = await ensureBackupFolderAccess();
    if (!allowed) {
      toast('Reconnect the backup folder first');
      return;
    }
    const plan = await backupCleanupPlan();
    paintFolderMeta(host);
    if (!plan || !plan.remove.length) {
      toast('No old backups to remove');
      return;
    }
    const label = plan.remove.length === 1 ? 'backup' : 'backups';
    const ok = await confirmSheet({
      title: 'Remove old backup files?',
      body: `This removes ${plan.remove.length} old ${label} (${formatBytes(plan.bytes)}). It keeps the last 30 days, the newest file from each older month, the newest file overall, and every before-erase or before-replace copy.`,
      confirm: `Remove ${plan.remove.length} ${label}`,
      danger: true,
    });
    if (!ok) return;
    const result = await cleanupStoredBackups();
    repaintAutoBackupCard(host);
    toast(
      result.removed
        ? `${result.removed} old ${result.removed === 1 ? 'backup' : 'backups'} removed`
        : 'No old backups removed'
    );
  } catch {
    toast('Could not clean the backup folder');
  }
}

function fileWhen(at: number): string {
  if (!at) return 'Date unknown';
  return new Date(at).toLocaleString([], {
    day: 'numeric',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
  });
}

async function restoreFromFolder(host: HTMLElement): Promise<void> {
  try {
    const allowed = await ensureBackupFolderAccess();
    if (!allowed) {
      toast('Reconnect the backup folder first');
      return;
    }
    const listing = await listStoredBackups();
    paintFolderMeta(host);
    if (!listing.files.length) {
      toast('No backup files in that folder');
      return;
    }
    const files = listing.files.slice(0, 10);
    const { panel, close } = openSheet({
      label: 'Restore from backup folder',
      className: 'sheet--confirm',
    });
    panel.innerHTML = `
      <header class="sheet__head">
        <h2 class="sheet__title">Restore from folder</h2>
        <button class="iconbtn" type="button" data-close aria-label="Close">${icon('close')}</button>
      </header>
      <div class="sheet__body">
        <p class="sheet__copy">Choose a backup file. Fuel shows what it contains before anything changes.</p>
        <ul class="steps">
          ${files
            .map(
              (file) => `<li>
                <button class="linkbtn" type="button" data-restore="${escapeHtml(file.name)}">${escapeHtml(file.name)}</button><br />
                <span class="fine fine--dim">${escapeHtml(fileWhen(file.lastModified))} · ${formatBytes(file.size)}</span>
              </li>`
            )
            .join('')}
        </ul>
        ${
          listing.files.length > files.length
            ? `<p class="fine fine--dim">Showing the newest ${files.length} of ${listing.files.length} files.</p>`
            : ''
        }
        <div class="row row--end">
          <button class="btn btn--ghost" type="button" data-cancel>Cancel</button>
        </div>
      </div>`;
    panel.querySelector('[data-cancel]')?.addEventListener('click', close);
    panel.querySelectorAll<HTMLButtonElement>('[data-restore]').forEach((button) => {
      button.addEventListener('click', () => {
        const name = button.dataset.restore;
        if (!name) return;
        close();
        void openRestoreFile(name);
      });
    });
  } catch {
    toast('Could not list the backup folder');
  }
}

async function readStoredWithPassphrase(name: string): Promise<string | null> {
  let result = await openStoredBackup(name);
  if (result.ok && result.text !== undefined) return result.text;
  if (result.reason === 'locked' || result.reason === 'bad-passphrase') {
    const pass = await askPassphrase({
      title: 'Unlock this backup',
      body:
        result.reason === 'bad-passphrase'
          ? 'This file may use a different passphrase. Enter the one used when it was written.'
          : 'This file is encrypted. Enter the passphrase used when it was written.',
      confirm: 'Unlock',
    });
    if (!pass) return null;
    result = await openStoredBackup(name, pass);
  }
  if (result.ok && result.text !== undefined) return result.text;
  if (result.reason === 'bad-passphrase') toast('That passphrase did not unlock the backup');
  else if (result.reason === 'denied') toast('Folder access was not granted');
  else toast('Could not read that backup');
  return null;
}

function openBackupText(text: string, sourceName: string): void {
  try {
    const payload = parseBackup(text, new TextEncoder().encode(text).byteLength);
    openImportPreview(payload, sourceName);
  } catch (error) {
    toast(
      error instanceof BackupParseError && error.code === 'too-large'
        ? 'That backup is larger than 25 MB'
        : 'That file is not a Fuel export'
    );
  }
}

async function openRestoreFile(name: string): Promise<void> {
  try {
    const text = await readStoredWithPassphrase(name);
    if (text) openBackupText(text, name);
  } catch {
    toast('Could not read that backup');
  }
}

function openImportPreview(payload: Record<string, unknown>, sourceName: string): void {
  const counts = previewMerge(payload);
  const entries = Array.isArray(payload.entries) ? payload.entries.length : 0;
  const local = getState();
  const localSessions = local.workouts.length + local.strength.length;
  const folder = autoBackupStatus().folderName;
  let closedByUser = false;
  let finished = false;
  const { panel, close } = openSheet({
    label: 'Import a backup',
    className: 'sheet--confirm',
    onClose: () => {
      if (!finished) closedByUser = true;
    },
  });
  panel.innerHTML = `
    <header class="sheet__head">
      <h2 class="sheet__title">Import this backup?</h2>
      <button class="iconbtn" type="button" data-close aria-label="Close">${icon('close')}</button>
    </header>
    <div class="sheet__body">
      <p class="sheet__copy"><b>${escapeHtml(sourceName)}</b> contains ${entries} food ${entries === 1 ? 'entry' : 'entries'}.</p>
      <p class="sheet__copy">Merge keeps everything already on this device and adds what is missing. Food entries with the same id keep the newest copy.</p>
      <ul class="import-counts">
        <li><b>${counts.added}</b><span>new food ${counts.added === 1 ? 'entry' : 'entries'}</span></li>
        <li><b>${counts.updated}</b><span>newer copies of existing entries</span></li>
        <li><b>${counts.skipped}</b><span>already up to date</span></li>
        <li><b>${counts.other}</b><span>other records (weigh-ins, water, training, notes, foods, plates)</span></li>
      </ul>
      <p class="fine fine--warn">Replace will delete ${local.entries.length} food ${local.entries.length === 1 ? 'entry' : 'entries'}, ${localSessions} training ${localSessions === 1 ? 'session' : 'sessions'}, ${local.weights.length} ${local.weights.length === 1 ? 'weigh-in' : 'weigh-ins'}, ${local.notes.length} ${local.notes.length === 1 ? 'note' : 'notes'}, plus water, fasts, measurements and vitals on this device.</p>
      <p class="fine fine--dim">${
        folder
          ? `A safety copy will be written to ${escapeHtml(folder)} before replacing.`
          : 'No backup folder is connected. Download a copy first if this history matters.'
      }</p>
      <div class="row row--end row--wrap">
        <button class="btn btn--ghost" type="button" data-cancel>Cancel</button>
        <button class="btn btn--ghost" type="button" data-download>Download a copy first</button>
        <button class="btn btn--ghost btn--danger-text" type="button" data-replace>Replace everything</button>
        <button class="btn btn--primary" type="button" data-merge>Merge backup</button>
      </div>
    </div>`;
  const actionButtons = [...panel.querySelectorAll<HTMLButtonElement>('button')];
  const setBusy = (busy: boolean): void => {
    for (const button of actionButtons) button.disabled = busy;
  };
  panel.querySelector('[data-cancel]')?.addEventListener('click', close);
  panel.querySelector('[data-download]')?.addEventListener('click', downloadCopy);
  panel.querySelector('[data-merge]')?.addEventListener('click', () => {
    finished = true;
    close();
    const result = mergeState(payload);
    toast(`${result.added} added · ${result.updated} updated · ${result.skipped} already here`);
  });
  panel.querySelector('[data-replace]')?.addEventListener('click', async () => {
    const button = panel.querySelector<HTMLButtonElement>('[data-replace]');
    setBusy(true);
    if (button) button.textContent = 'Writing safety copy…';
    if (folder && !(await writeSafetyCopyBefore('before-replace'))) {
      setBusy(false);
      if (button) button.textContent = 'Replace everything';
      return;
    }
    // Escape or a backdrop click can close the sheet while the copy is
    // writing. That is a cancel, not a confirmation.
    if (closedByUser) return;
    finished = true;
    close();
    importState(payload);
    toast('Data imported');
  });
}

async function handleBackupText(text: string, sourceName: string): Promise<void> {
  let plain = text;
  if (isEncryptedBackup(text)) {
    const pass = await askPassphrase({
      title: 'Unlock this backup',
      body: 'This backup is encrypted. Enter the passphrase used when it was written.',
      confirm: 'Unlock',
    });
    if (!pass) return;
    try {
      plain = await decryptBackup(text, pass);
    } catch (error) {
      if (error instanceof BackupCryptoError) {
        toast(
          error.code === 'unsupported'
            ? 'This browser cannot open encrypted backups'
            : error.code === 'invalid'
              ? 'That encrypted backup is damaged'
              : 'That passphrase did not unlock the backup'
        );
      } else {
        toast('That passphrase did not unlock the backup');
      }
      return;
    }
  }
  openBackupText(plain, sourceName || 'This backup');
}

function importData(): void {
  const input = document.createElement('input');
  input.type = 'file';
  input.accept = 'application/json,.json';
  input.hidden = true;
  document.body.append(input);
  input.addEventListener('change', () => {
    const file = input.files?.[0];
    if (!file) {
      input.remove();
      return;
    }
    if (file.size > MAX_BACKUP_BYTES) {
      input.remove();
      toast('That backup is larger than 25 MB');
      return;
    }
    const reader = new FileReader();
    reader.onerror = reader.onabort = () => {
      input.remove();
      toast('Could not read that backup');
    };
    reader.onload = () => {
      input.remove();
      if (typeof reader.result !== 'string') {
        toast('Could not read that backup');
        return;
      }
      void handleBackupText(reader.result, file.name);
    };
    reader.readAsText(file);
  });
  input.click();
}

function confirmErase(): Promise<boolean> {
  return new Promise((resolve) => {
    let settled = false;
    const { panel, close } = openSheet({
      label: 'Erase all entries',
      className: 'sheet--confirm',
      onClose: () => {
        if (!settled) {
          settled = true;
          resolve(false);
        }
      },
    });
    const folder = autoBackupStatus().folderName;
    panel.innerHTML = `
      <header class="sheet__head">
        <h2 class="sheet__title">Erase all entries?</h2>
        <button class="iconbtn" type="button" data-close aria-label="Close">${icon('close')}</button>
      </header>
      <div class="sheet__body">
        <p class="sheet__copy">Every food entry, activity, strength session, water log, fast, weigh-in, measurement, vitals check-in, daily note and planned meal will be deleted. Your profile, targets, custom foods, recipes and plates stay. This cannot be undone.</p>
        <p class="fine ${folder ? 'fine--warn' : 'fine--dim'}">${
          folder
            ? `A safety copy will be written to ${escapeHtml(folder)} before anything is erased.`
            : 'No backup folder is connected. Download a copy first if this history matters.'
        }</p>
        <div class="row row--end row--wrap">
          <button class="btn btn--ghost" type="button" data-cancel>Cancel</button>
          <button class="btn btn--ghost" type="button" data-download>Download copy</button>
          <button class="btn btn--danger" type="button" data-ok>Erase entries</button>
        </div>
      </div>`;
    const okButton = panel.querySelector<HTMLButtonElement>('[data-ok]');
    panel.querySelector('[data-cancel]')?.addEventListener('click', close);
    panel.querySelector('[data-download]')?.addEventListener('click', downloadCopy);
    okButton?.addEventListener('click', async () => {
      if (folder) {
        okButton.disabled = true;
        okButton.textContent = 'Writing safety copy…';
        if (!(await writeSafetyCopyBefore('before-erase'))) {
          okButton.disabled = false;
          okButton.textContent = 'Erase entries';
          return;
        }
      }
      if (settled) return;
      settled = true;
      close();
      resolve(true);
    });
  });
}

export function renderSettings(host: HTMLElement): void {
  stopAutoStatus?.();
  stopAutoStatus = null;
  const state = getState();
  const auto = autoBackupStatus();
  const manual = state.settings.manual;
  const current = targets();
  const customMicroCount = Object.keys(microTargets()).length;
  const microSummary =
    customMicroCount === 0
      ? 'all reference'
      : `${customMicroCount} of ${EXTRA_MICRO_KEYS.length} custom`;
  const perf = perfSummary();
  const firstRender = perf.readyMs ?? perf.loadMs;
  const entryCount = state.entries.length;
  const recipeCount = state.recipes.length;
  const customCount = state.customFoods.length;
  const habits = state.settings.habits;
  const coach = state.settings.coach;
  const coachGate = coachSafety();
  const coachRules = [
    ...(coach.restrictions.diet === 'none' ? [] : [DIET_LABEL[coach.restrictions.diet]]),
    ...coach.restrictions.allergens.map((allergen) => ALLERGEN_LABEL[allergen]),
  ];
  const coachStatusLabel =
    coach.status === 'unset'
      ? 'Not set up'
      : coach.status === 'blocked' || !coachGate.allowed
        ? 'Safety hold'
        : coach.status === 'active'
          ? 'On'
          : coach.status === 'paused'
            ? 'Paused'
            : coach.status;
  const installed = isStandalone();
  const installable = canInstall();
  const backup = backupLine(state.lastExportAt, state.entries);
  const theme = readTheme();
  const splitTotal = habits.mealSplit.reduce((sum, value) => sum + value, 0);

  host.innerHTML = `
    <header class="head">
      <div class="head__line">
        <h1 class="head__title">Settings</h1>
        <span class="chip chip--static">v${APP_VERSION}</span>
      </div>
    </header>

    <section class="card" aria-label="Targets">
      <div class="card__head">
        <h2 class="card__title">Your daily target</h2>
        <label class="switch">
          <input type="checkbox" id="manual-toggle" ${manual ? 'checked' : ''} />
          <span>Manual</span>
        </label>
      </div>
      <div id="targets-summary">${targetsMarkup()}</div>
      ${
        manual
          ? `<div class="pf__grid pf__grid--tight" id="manual-fields">
               <label class="field"><span class="field__label">Calories</span><input class="field__input" type="number" inputmode="numeric" min="${MANUAL_LIMITS.kcal.min}" max="${MANUAL_LIMITS.kcal.max}" step="10" value="${current.kcal}" data-target="kcal" /></label>
               <label class="field"><span class="field__label">Protein g</span><input class="field__input" type="number" inputmode="numeric" min="${MANUAL_LIMITS.protein.min}" max="${MANUAL_LIMITS.protein.max}" step="1" value="${current.protein}" data-target="protein" /></label>
               <label class="field"><span class="field__label">Carbs total g</span><input class="field__input" type="number" inputmode="numeric" min="${MANUAL_LIMITS.carbs.min}" max="${MANUAL_LIMITS.carbs.max}" step="1" value="${current.carbs}" data-target="carbs" /></label>
               <label class="field"><span class="field__label">Fat g</span><input class="field__input" type="number" inputmode="numeric" min="${MANUAL_LIMITS.fat.min}" max="${MANUAL_LIMITS.fat.max}" step="1" value="${current.fat}" data-target="fat" /></label>
               <label class="field"><span class="field__label">Fibre g</span><input class="field__input" type="number" inputmode="numeric" min="${MANUAL_LIMITS.fiber.min}" max="${MANUAL_LIMITS.fiber.max}" step="1" value="${current.fiber}" data-target="fiber" /></label>
             </div>
             <p class="fine fine--dim">Manual mode ignores your profile. Carbs are entered as total grams; net mode subtracts fibre only for display. Turn it off to go back to automatic targets.</p>`
          : ''
      }
      <button class="btn btn--ghost btn--block" type="button" id="goal-presets">Goal presets</button>
      <p class="fine fine--dim">Targets are a starting point. Adjust from real weekly results, not daily noise.</p>
    </section>

    <section class="card" aria-label="Micronutrient targets">
      <div class="card__head"><h2 class="card__title">Micronutrient targets</h2><span class="card__meta">${microSummary}</span></div>
      <p class="fine">Optional daily goals for the ${EXTRA_MICRO_KEYS.length} extra vitamins and minerals in the nutrient report. A blank field uses the reference for your age and sex.</p>
      <button class="btn btn--ghost btn--block" type="button" id="micro-targets">${icon('sliders', 16)} ${customMicroCount ? 'Edit micronutrient targets' : 'Set micronutrient targets'}</button>
    </section>

    <section class="card" aria-label="Your details">
      <div class="card__head"><h2 class="card__title">Your details</h2></div>
      <div id="profile-form"></div>
    </section>

    <section class="card" aria-label="Daily habits">
      <div class="card__head"><h2 class="card__title">Daily habits</h2><span class="card__meta">on-device only</span></div>
      <div class="pf__grid pf__grid--tight">
        <label class="field"><span class="field__label">Water target (ml)</span><input class="field__input" type="number" inputmode="numeric" min="500" max="6000" step="100" value="${habits.waterMl}" data-habit="waterMl" /></label>
        <label class="field"><span class="field__label">Fasting goal (hours)</span><input class="field__input" type="number" inputmode="numeric" min="10" max="48" step="1" value="${habits.fastHours}" data-habit="fastHours" /></label>
      </div>
      <div class="prefs">
        <label class="pref">
          <span><b>Net carbs</b><small>Subtract fibre from carb totals and the carb target.</small></span>
          <input type="checkbox" data-pref="netCarbs" ${habits.netCarbs ? 'checked' : ''} />
        </label>
        <label class="pref">
          <span><b>Add exercise to budget</b><small>Credit cardio and strength burn to today's calorie allowance.</small></span>
          <input type="checkbox" data-pref="exerciseCredit" ${habits.exerciseCredit ? 'checked' : ''} />
        </label>
      </div>
      <p class="fine fine--dim">Sets the water bar, fasting quick-start and how Today counts carbs and training. Fasting is a timer, not a medical prescription.</p>
    </section>

    <section class="card" aria-label="Food coach">
      <div class="card__head">
        <h2 class="card__title">Food coach</h2>
        <span class="card__meta">${coachStatusLabel}</span>
      </div>
      <p class="fine">Diet and allergen rules for “What fits?”. Suggestions use up to three realistic servings and never change your target.</p>
      <div class="chips chips--wrap">
        ${coachRules.length ? coachRules.map((rule) => `<span class="chip chip--static">${escapeHtml(rule)}</span>`).join('') : '<span class="chip chip--static">No rules selected</span>'}
      </div>
      ${coachGate.blocks.length ? `<p class="fine fine--warn">${escapeHtml(coachGate.blocks[0].message)}</p>` : ''}
      ${!coachGate.blocks.length && coachGate.cautions.length ? `<p class="fine fine--warn">${escapeHtml(coachGate.cautions[0].message)}</p>` : ''}
      <button class="btn btn--ghost btn--block" type="button" data-coach-setup>${coach.status === 'unset' ? 'Set up food coach' : 'Edit food rules'}</button>
    </section>

    <section class="card" aria-label="Meals and budget">
      <div class="card__head"><h2 class="card__title">Meals &amp; budget</h2><span class="card__meta">${splitTotal}%</span></div>
      <div class="seg seg--wide seg--two" role="group" aria-label="Budget type">
        <button class="seg__btn ${habits.budgetMode === 'daily' ? 'is-on' : ''}" type="button" data-budget="daily">Daily target</button>
        <button class="seg__btn ${habits.budgetMode === 'weekly' ? 'is-on' : ''}" type="button" data-budget="weekly">Weekly budget</button>
      </div>
      <p class="fine fine--dim">${habits.budgetMode === 'weekly' ? `Today shows a rolling seven-day balance as well as the daily ring. The window is capped at seven days, so a deficit never rolls forward forever.${habits.exerciseCredit ? ' Training credit is included in the weekly target.' : ''}` : 'A daily target keeps the ring as the single measure. Switch to weekly to see a rolling seven-day balance.'}</p>
      <p class="section-label">Calorie share by meal</p>
      <div class="pf__grid pf__grid--tight split-grid">
        ${['Breakfast', 'Lunch', 'Dinner', 'Snacks']
          .map(
            (label, index) => `<label class="field"><span class="field__label">${label} %</span><input class="field__input" type="number" inputmode="numeric" min="0" max="100" step="1" value="${habits.mealSplit[index]}" data-meal-share="${index}" /></label>`
          )
          .join('')}
      </div>
      <p class="fine ${splitTotal === 100 ? '' : 'fine--warn'}" id="split-total">Meal shares total ${splitTotal}%${splitTotal === 100 ? '' : ' — adjust to 100%'}.</p>
      <p class="fine fine--dim">Each meal header compares its calories with its share of the budget. Meals are a guide, not a hard limit; the daily ring remains the total.</p>
    </section>

    <section class="card" aria-label="Appearance">
      <div class="card__head"><h2 class="card__title">Appearance</h2><span class="card__meta">on this device</span></div>
      <div class="seg seg--wide" role="group" aria-label="Theme">
        ${(['system', 'dark', 'light'] as ThemePreference[])
          .map(
            (option) => `<button class="seg__btn ${theme === option ? 'is-on' : ''}" type="button" data-theme-pref="${option}">${option[0].toUpperCase()}${option.slice(1)}</button>`
          )
          .join('')}
      </div>
      <p class="fine fine--dim">System follows your device's light or dark preference. This is a display choice and is not stored in the diary.</p>
    </section>

    <section class="card" aria-label="My foods">
      <div class="card__head"><h2 class="card__title">My foods</h2><span class="card__meta">${customCount} saved</span></div>
      <p class="fine">Custom foods use your own serving size and stay searchable offline. Edit or remove them without touching logged history.</p>
      <button class="btn btn--ghost btn--block" type="button" id="manage-foods">${icon('list', 16)} Manage custom foods</button>
    </section>

    <section class="card" aria-label="Data">
      <div class="card__head"><h2 class="card__title">Data</h2><span class="card__meta">on this device only</span></div>
      ${autoBackupMarkup(auto)}
      <div class="settings-actions">
        <button class="btn btn--ghost" type="button" id="export">${icon('download', 16)} Export JSON</button>
        <button class="btn btn--ghost" type="button" id="share">${icon('download', 16)} Save backup</button>
        <button class="btn btn--ghost" type="button" id="export-csv">${icon('download', 16)} Export CSV</button>
        <button class="btn btn--ghost" type="button" id="import">${icon('upload', 16)} Import backup</button>
        <button class="btn btn--ghost" type="button" id="import-csv-tracker">${icon('upload', 16)} Import tracker CSV</button>
        <button class="btn btn--ghost" type="button" id="import-products">${icon('upload', 16)} Import products</button>
        <button class="btn btn--ghost" type="button" id="import-recipes">${icon('upload', 16)} Import recipes</button>
        <button class="btn btn--ghost" type="button" id="export-recipes">${icon('download', 16)} Export recipes</button>
        <button class="btn btn--ghost" type="button" id="import-health">${icon('upload', 16)} Import health CSV</button>
        <button class="btn btn--ghost" type="button" id="sample">Load sample day</button>
        <button class="btn btn--ghost btn--danger-text" type="button" id="erase">${icon('trash', 16)} Erase entries</button>
      </div>
      <p class="fine ${state.lastExportAt ? '' : 'fine--warn'}" id="backup-age">${escapeHtml(backup)}</p>
      <p class="fine fine--dim">
        No account exists. Automatic backup writes to the folder you choose and checks each
        file after writing. Restore from that folder, or import a JSON file on any
        device to pick up where you left off. If automatic backup is off or cannot write, Save
        backup or Export JSON is the manual fallback. A MyFitnessPal, Cronometer or generic
        diary CSV imports as meal entries; a product CSV or JSON file adds custom foods and
        optional barcodes; a recipe CSV or JSON file adds recipes made from your local
        foods, and Export recipes writes a portable recipe file; a health CSV adds weigh-ins
        and fills empty vital fields. All of them are read on this device only.
      </p>
    </section>

    <section class="card" aria-label="Install">
      <div class="card__head"><h2 class="card__title">Install</h2></div>
      ${
        installed
          ? `<p class="fine">Running installed. It launches full screen and works with no signal.</p>`
          : `<p class="fine">Add Fuel to your home screen and it behaves like an app: full screen, instant start, offline logs.</p>
             <ul class="steps">
               <li><b>Android</b> — Chrome menu ⋮ → <i>Add to Home screen</i>.</li>
               <li><b>iPhone / iPad</b> — Safari share button → <i>Add to Home Screen</i>.</li>
             </ul>
             ${installable ? `<button class="btn btn--primary btn--block" type="button" id="install">Install Fuel</button>` : ''}`
      }
    </section>

    <section class="card" aria-label="About">
      <div class="card__head"><h2 class="card__title">Engine</h2><span class="card__meta">measured, this session</span></div>
      <dl class="diagnostics">
        <div><dt>First render</dt><dd>${firstRender === null ? '—' : `${Math.round(firstRender)} ms`}</dd></div>
        <div><dt>Search engine (median)</dt><dd>${perf.search === null ? 'not run yet' : `${perf.search.toFixed(2)} ms`}${perf.searchSamples ? `<i> ${perf.searchSamples} ${perf.searchSamples === 1 ? 'sample' : 'samples'}</i>` : ''}</dd></div>
        <div><dt>Log → DOM (median)</dt><dd>${perf.log === null ? 'not run yet' : `${perf.log.toFixed(2)} ms`}${perf.logSamples ? `<i> ${perf.logSamples} ${perf.logSamples === 1 ? 'sample' : 'samples'}</i>` : ''}</dd></div>
        <div><dt>Storage</dt><dd>${escapeHtml(storageLabel())}</dd></div>
        <div><dt>Storage used</dt><dd id="storage-used">…</dd></div>
        <div><dt>Eviction protection</dt><dd id="storage-persist">…</dd></div>
        <div><dt>Data sent</dt><dd>0 bytes</dd></div>
      </dl>
      <p class="fine fine--dim">
        Everything is computed on your device. There is no server, no account and no analytics.
        The only bytes that ever move are the ones the browser caches for offline use.
      </p>
    </section>

    <p class="fine fine--dim page-note">Fuel v${APP_VERSION} · ${entryCount} ${entryCount === 1 ? 'entry' : 'entries'} · ${recipeCount} ${recipeCount === 1 ? 'recipe' : 'recipes'} · ${customCount} custom ${customCount === 1 ? 'food' : 'foods'} stored</p>`;

  bindAutoBackupActions(host);
  paintFolderMeta(host);
  if (host.querySelector('#auto-backup')) {
    stopAutoStatus = subscribeAutoBackup(() => {
      if (!host.querySelector('#auto-backup')) {
        stopAutoStatus?.();
        stopAutoStatus = null;
        return;
      }
      refreshBackupViews(host);
    });
  }
  if (auto.supported && !auto.initialized) {
    void initAutoBackup()
      .then(() => {
        repaintAutoBackupCard(host);
        repaintBackupLine(host);
      })
      .catch(() => undefined);
  } else {
    loadFolderMeta(host);
  }

  const summaryHost = host.querySelector<HTMLElement>('#targets-summary');
  const refreshSummary = () => {
    if (summaryHost) summaryHost.innerHTML = targetsMarkup();
  };

  const profileHost = host.querySelector<HTMLElement>('#profile-form');
  if (profileHost) mountProfileForm(profileHost, refreshSummary);

  host.querySelector<HTMLInputElement>('#manual-toggle')?.addEventListener('change', (event) => {
    setManual((event.target as HTMLInputElement).checked);
    renderSettings(host);
  });
  host.querySelector('#goal-presets')?.addEventListener('click', () =>
    openGoalPresetSheet(() => renderSettings(host))
  );
  host.querySelector('#micro-targets')?.addEventListener('click', () =>
    openMicroTargetSheet(() => renderSettings(host))
  );

  host.querySelectorAll<HTMLInputElement>('[data-target]').forEach((input) => {
    input.addEventListener('change', () => {
      const key = input.dataset.target as 'kcal' | 'protein' | 'carbs' | 'fat' | 'fiber';
      const value = Number(input.value);
      const limit = MANUAL_LIMITS[key];
      if (!Number.isFinite(value) || value < limit.min || value > limit.max) {
        input.value = String(targets()[key]);
        return;
      }
      setManualTargets({ [key]: Math.round(value) } as Partial<{
        kcal: number;
        protein: number;
        carbs: number;
        fat: number;
        fiber: number;
      }>);
      refreshSummary();
      toast('Target updated');
    });
  });

  host.querySelector('#export')?.addEventListener('click', () => {
    exportJson();
    toast('Backup saved as JSON');
  });
  host.querySelector('#share')?.addEventListener('click', () => {
    void saveBackupCopy();
  });
  host.querySelector('#export-csv')?.addEventListener('click', () => {
    exportCsv();
    toast('CSV exported');
  });
  host.querySelector('#import')?.addEventListener('click', importData);
  host.querySelector('#import-csv-tracker')?.addEventListener('click', () => {
    openCsvImportSheet({ onImported: () => renderSettings(host) });
  });
  host.querySelector('#import-products')?.addEventListener('click', () => {
    openProductImportSheet({ onImported: () => renderSettings(host) });
  });
  host.querySelector('#import-recipes')?.addEventListener('click', () => {
    openRecipeImportSheet({ onImported: () => renderSettings(host) });
  });
  host.querySelector('#export-recipes')?.addEventListener('click', () => {
    exportRecipes();
    toast('Recipes exported');
  });
  host.querySelector('#import-health')?.addEventListener('click', () => {
    openHealthImportSheet({ onImported: () => renderSettings(host) });
  });
  host.querySelector('#manage-foods')?.addEventListener('click', () => openFoodsSheet());
  host.querySelector('[data-coach-setup]')?.addEventListener('click', openCoachSetupSheet);

  host.querySelectorAll<HTMLInputElement>('[data-habit]').forEach((input) => {
    input.addEventListener('change', () => {
      const key = input.dataset.habit as 'waterMl' | 'fastHours';
      const value = Number(input.value);
      if (!Number.isFinite(value)) return;
      updateHabits({ [key]: value });
      input.value = String(getState().settings.habits[key]);
      toast('Habit target updated');
    });
  });

  host.querySelectorAll<HTMLButtonElement>('[data-budget]').forEach((button) => {
    button.addEventListener('click', () => {
      const mode = button.dataset.budget === 'weekly' ? 'weekly' : 'daily';
      updateHabits({ budgetMode: mode });
      host.querySelectorAll<HTMLButtonElement>('[data-budget]').forEach((option) => {
        option.classList.toggle('is-on', option.dataset.budget === mode);
      });
      toast(mode === 'weekly' ? 'Weekly budget on' : 'Daily target on');
    });
  });

  host.querySelectorAll<HTMLInputElement>('[data-meal-share]').forEach((input) => {
    input.addEventListener('change', () => {
      const values = [...host.querySelectorAll<HTMLInputElement>('[data-meal-share]')].map(
        (field) => Number(field.value) || 0
      );
      updateHabits({ mealSplit: values });
      const next = getState().settings.habits.mealSplit;
      host.querySelectorAll<HTMLInputElement>('[data-meal-share]').forEach((field, index) => {
        field.value = String(next[index]);
      });
      const total = next.reduce((sum, value) => sum + value, 0);
      const totalNode = host.querySelector<HTMLElement>('#split-total');
      if (totalNode) {
        totalNode.textContent = `Meal shares total ${total}%.`;
        totalNode.classList.remove('fine--warn');
      }
      toast('Meal shares updated');
    });
  });

  host.querySelectorAll<HTMLButtonElement>('[data-theme-pref]').forEach((button) => {
    button.addEventListener('click', () => {
      const preference = button.dataset.themePref as ThemePreference;
      setTheme(preference);
      host.querySelectorAll<HTMLButtonElement>('[data-theme-pref]').forEach((option) => {
        option.classList.toggle('is-on', option.dataset.themePref === preference);
      });
      toast(preference === 'system' ? 'Following your device appearance' : `${preference[0].toUpperCase()}${preference.slice(1)} theme on`);
    });
  });

  host.querySelectorAll<HTMLInputElement>('[data-pref]').forEach((input) => {
    input.addEventListener('change', () => {
      const key = input.dataset.pref as 'netCarbs' | 'exerciseCredit';
      updateHabits({ [key]: input.checked });
      refreshSummary();
      toast(key === 'netCarbs' ? 'Carb display updated' : 'Exercise budget updated');
    });
  });

  host.querySelector('#sample')?.addEventListener('click', async () => {
    const date = todayKey();
    const state = getState();
    const hasToday =
      state.entries.some((entry) => entry.date === date) ||
      state.workouts.some((workout) => workout.date === date) ||
      state.weights.some((log) => log.date === date) ||
      state.water.some((log) => log.date === date) ||
      state.strength.some((session) => session.date === date) ||
      state.measurements.some((log) => log.date === date) ||
      state.vitals.some((log) => log.date === date) ||
      state.notes.some((note) => note.date === date);
    if (hasToday) {
      const ok = await confirmSheet({
        title: 'Replace today with a sample day?',
        body: 'Food, training, water, vitals, notes and measurements already logged today will be replaced by the sample entries.',
        confirm: 'Replace today',
      });
      if (!ok) return;
    }
    loadSampleDay(date);
    toast('Sample day loaded');
  });

  host.querySelector('#erase')?.addEventListener('click', async () => {
    const ok = await confirmErase();
    if (!ok) return;
    clearEntries();
    toast(`All entries erased · target ${fmtKcal(targets().kcal)} kcal`);
  });

  host.querySelector('#install')?.addEventListener('click', async () => {
    const outcome = await promptInstall();
    if (outcome === 'accepted') toast('Installing Fuel');
    if (outcome === 'unavailable') toast('Use your browser menu to add it to the home screen');
  });

  // Storage figures are async; fill them in place and never rebuild the view.
  const usedNode = host.querySelector<HTMLElement>('#storage-used');
  void storageUsage().then((usage) => {
    if (!usedNode || !host.contains(usedNode)) return;
    usedNode.textContent = usage
      ? `${formatBytes(usage.usage)}${usage.quota ? ` of ${formatBytes(usage.quota)}` : ''}`
      : 'not reported';
  });
  const persistNode = host.querySelector<HTMLElement>('#storage-persist');
  if (persistNode) {
    const paint = (status: string | null): void => {
      if (!host.contains(persistNode)) return;
      persistNode.textContent =
        status === 'granted'
          ? 'persistent'
          : status === 'denied'
            ? 'best effort'
            : status === 'unsupported'
              ? 'not supported'
              : 'checking…';
    };
    const known = persistenceStatus();
    if (known) paint(known);
    else void requestPersistence().then(paint);
  }
}
