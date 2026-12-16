/**
 * Optional encryption for automatic backup files. The passphrase is never
 * stored. The file stays readable JSON so a user can see that it is a Fuel
 * backup, but the diary inside needs the passphrase.
 */

export const ENCRYPTED_BACKUP_FORMAT = 'fuel-encrypted';
export const PBKDF2_ITERATIONS = 210_000;

export type BackupCryptoCode = 'bad-passphrase' | 'invalid' | 'unsupported';

export class BackupCryptoError extends Error {
  readonly code: BackupCryptoCode;

  constructor(code: BackupCryptoCode, message: string) {
    super(message);
    this.name = 'BackupCryptoError';
    this.code = code;
  }
}

interface EncryptedPayload {
  app: 'fuel';
  format: typeof ENCRYPTED_BACKUP_FORMAT;
  version: 1;
  kdf: 'PBKDF2-SHA256';
  iterations: number;
  salt: string;
  iv: string;
  data: string;
  savedAt?: number;
  entries?: number;
  createdAt: string;
}

function subtleCrypto(): SubtleCrypto {
  const subtle = globalThis.crypto?.subtle;
  if (!subtle) {
    throw new BackupCryptoError('unsupported', 'This browser cannot encrypt backups.');
  }
  return subtle;
}

function bytesToBase64(bytes: Uint8Array): string {
  let binary = '';
  const chunk = 0x8000;
  for (let index = 0; index < bytes.length; index += chunk) {
    binary += String.fromCharCode(...bytes.subarray(index, index + chunk));
  }
  return btoa(binary);
}

function base64ToBytes(value: string): Uint8Array<ArrayBuffer> {
  const binary = atob(value);
  const bytes = new Uint8Array(binary.length);
  for (let index = 0; index < binary.length; index++) bytes[index] = binary.charCodeAt(index);
  return bytes;
}

async function deriveKey(
  passphrase: string,
  salt: Uint8Array<ArrayBuffer>,
  iterations: number
): Promise<CryptoKey> {
  const subtle = subtleCrypto();
  const base = await subtle.importKey(
    'raw',
    new TextEncoder().encode(passphrase),
    'PBKDF2',
    false,
    ['deriveKey']
  );
  return subtle.deriveKey(
    { name: 'PBKDF2', salt, iterations, hash: 'SHA-256' },
    base,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt']
  );
}

export function isEncryptedBackup(text: string): boolean {
  try {
    const parsed = JSON.parse(text) as { format?: unknown; data?: unknown };
    return parsed.format === ENCRYPTED_BACKUP_FORMAT && typeof parsed.data === 'string';
  } catch {
    return false;
  }
}

/** Structural check only. It proves the envelope is complete, not the passphrase. */
export function verifyEncryptedBackup(text: string): { ok: boolean; reason?: string } {
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    return { ok: false, reason: 'The encrypted backup is not valid JSON.' };
  }
  if (!parsed || typeof parsed !== 'object') {
    return { ok: false, reason: 'The encrypted backup is empty.' };
  }
  const payload = parsed as Partial<EncryptedPayload>;
  if (payload.format !== ENCRYPTED_BACKUP_FORMAT || payload.app !== 'fuel') {
    return { ok: false, reason: 'The file is not an encrypted Fuel backup.' };
  }
  if (typeof payload.data !== 'string' || payload.data.length < 16) {
    return { ok: false, reason: 'The encrypted backup has no data.' };
  }
  if (typeof payload.salt !== 'string' || typeof payload.iv !== 'string') {
    return { ok: false, reason: 'The encrypted backup is missing its key data.' };
  }
  if (
    !Number.isFinite(payload.iterations) ||
    (payload.iterations ?? 0) < 10_000 ||
    (payload.iterations ?? 0) > 1_000_000
  ) {
    return { ok: false, reason: 'The encrypted backup has invalid settings.' };
  }
  return { ok: true };
}

export async function encryptBackup(text: string, passphrase: string): Promise<string> {
  if (!passphrase) {
    throw new BackupCryptoError('invalid', 'The backup passphrase is empty.');
  }
  const subtle = subtleCrypto();
  const salt: Uint8Array<ArrayBuffer> = crypto.getRandomValues(new Uint8Array(16));
  const iv: Uint8Array<ArrayBuffer> = crypto.getRandomValues(new Uint8Array(12));
  const key = await deriveKey(passphrase, salt, PBKDF2_ITERATIONS);
  const encrypted = await subtle.encrypt(
    { name: 'AES-GCM', iv },
    key,
    new TextEncoder().encode(text)
  );

  let savedAt: number | undefined;
  let entries: number | undefined;
  try {
    const parsed = JSON.parse(text) as { state?: { savedAt?: unknown; entries?: unknown } };
    if (typeof parsed.state?.savedAt === 'number' && Number.isFinite(parsed.state.savedAt)) {
      savedAt = parsed.state.savedAt;
    }
    if (Array.isArray(parsed.state?.entries)) entries = parsed.state.entries.length;
  } catch {
    /* the backup writer always produces valid JSON; metadata is optional */
  }

  const payload: EncryptedPayload = {
    app: 'fuel',
    format: ENCRYPTED_BACKUP_FORMAT,
    version: 1,
    kdf: 'PBKDF2-SHA256',
    iterations: PBKDF2_ITERATIONS,
    salt: bytesToBase64(salt),
    iv: bytesToBase64(iv),
    data: bytesToBase64(new Uint8Array(encrypted)),
    savedAt,
    entries,
    createdAt: new Date().toISOString(),
  };
  return JSON.stringify(payload, null, 2);
}

export async function decryptBackup(text: string, passphrase: string): Promise<string> {
  const check = verifyEncryptedBackup(text);
  if (!check.ok) {
    throw new BackupCryptoError('invalid', check.reason ?? 'The encrypted backup is invalid.');
  }
  if (!passphrase) {
    throw new BackupCryptoError('bad-passphrase', 'The backup passphrase is empty.');
  }
  const payload = JSON.parse(text) as EncryptedPayload;
  const subtle = subtleCrypto();
  try {
    const salt = base64ToBytes(payload.salt);
    const iv = base64ToBytes(payload.iv);
    const data = base64ToBytes(payload.data);
    const key = await deriveKey(passphrase, salt, payload.iterations);
    const decrypted = await subtle.decrypt({ name: 'AES-GCM', iv }, key, data);
    return new TextDecoder().decode(decrypted);
  } catch {
    throw new BackupCryptoError(
      'bad-passphrase',
      'That passphrase did not unlock the backup.'
    );
  }
}
