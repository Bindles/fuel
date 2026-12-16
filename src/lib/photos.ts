/**
 * Device-local progress photos. Photos live in IndexedDB, never in the diary
 * state, localStorage or the JSON backup. The UI downscales them before saving
 * so a year of weekly photos stays small.
 */
import { isDateKey } from './date';

export interface ProgressPhoto {
  id: string;
  /** Local YYYY-MM-DD. */
  date: string;
  note: string;
  createdAt: number;
  width: number;
  height: number;
  bytes: number;
  blob: Blob;
}

export interface PhotoInput {
  file: File;
  date: string;
  note?: string;
}

export const MAX_PHOTO_BYTES = 15 * 1024 * 1024;
export const MAX_PHOTO_EDGE = 1200;
export const MAX_PHOTO_NOTE = 200;
export const PHOTO_DB_OPEN_TIMEOUT_MS = 1_500;

const DB_NAME = 'fuel-photos';
const DB_VERSION = 1;
const STORE = 'photos';
const ALLOWED_TYPES = new Set(['image/jpeg', 'image/png', 'image/webp']);

const UNAVAILABLE = 'Photos are not available in this browser';
const OPEN_TIMEOUT = 'Photos took too long to open. Try again.';

/** Only raster formats the canvas can read and re-encode safely. */
export function isAllowedPhotoType(file: File): boolean {
  return ALLOWED_TYPES.has(String(file.type).toLowerCase());
}

/** Fit inside a square edge without upscaling; invalid input gives 0 × 0. */
export function fitPhoto(
  width: number,
  height: number,
  maxEdge = MAX_PHOTO_EDGE
): { width: number; height: number } {
  if (!Number.isFinite(width) || !Number.isFinite(height) || width <= 0 || height <= 0) {
    return { width: 0, height: 0 };
  }
  const edge = Number.isFinite(maxEdge) && maxEdge > 0 ? maxEdge : MAX_PHOTO_EDGE;
  const scale = Math.min(1, edge / Math.max(width, height));
  return {
    width: Math.max(1, Math.round(width * scale)),
    height: Math.max(1, Math.round(height * scale)),
  };
}

/** A real calendar date in the local diary format. */
export function isPhotoDate(value: string): boolean {
  return isDateKey(value);
}

/** Compact size in MB for a photo card. */
export function photoSizeLabel(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0.0 MB';
  if (bytes < 100 * 1024) return '<0.1 MB';
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function photoId(): string {
  try {
    if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
      return crypto.randomUUID();
    }
  } catch {
    /* Older embedded browsers can expose crypto without randomUUID. */
  }
  return `photo-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}

function openDb(): Promise<IDBDatabase> {
  if (typeof indexedDB === 'undefined') return Promise.reject(new Error(UNAVAILABLE));

  return new Promise((resolve, reject) => {
    let settled = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let request: IDBOpenDBRequest;
    const finish = (db: IDBDatabase): void => {
      if (settled) {
        db.close();
        return;
      }
      settled = true;
      if (timer !== undefined) clearTimeout(timer);
      db.onversionchange = () => db.close();
      resolve(db);
    };
    const fail = (message: string): void => {
      if (settled) return;
      settled = true;
      if (timer !== undefined) clearTimeout(timer);
      reject(new Error(message));
    };
    try {
      request = indexedDB.open(DB_NAME, DB_VERSION);
    } catch {
      fail(UNAVAILABLE);
      return;
    }
    // A wedged database can leave open() pending forever and hang the sheet.
    timer = setTimeout(() => fail(OPEN_TIMEOUT), PHOTO_DB_OPEN_TIMEOUT_MS);

    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(STORE)) {
        const store = db.createObjectStore(STORE, { keyPath: 'id' });
        store.createIndex('date', 'date');
      }
    };
    request.onsuccess = () => finish(request.result);
    request.onerror = () => fail(UNAVAILABLE);
    request.onblocked = () => fail('Close other Fuel tabs, then try again');
  });
}

function transactionDone(tx: IDBTransaction, message: string): Promise<void> {
  return new Promise((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(new Error(message));
    tx.onabort = () => reject(new Error(message));
  });
}

function isProgressPhoto(value: unknown): value is ProgressPhoto {
  if (!value || typeof value !== 'object') return false;
  const row = value as ProgressPhoto;
  return (
    typeof row.id === 'string' &&
    row.id.length > 0 &&
    isPhotoDate(row.date) &&
    typeof row.note === 'string' &&
    Number.isFinite(row.createdAt) &&
    Number.isFinite(row.width) &&
    Number.isFinite(row.height) &&
    Number.isFinite(row.bytes) &&
    typeof row.blob === 'object' &&
    row.blob !== null &&
    typeof row.blob.size === 'number' &&
    typeof row.blob.slice === 'function'
  );
}

/** Newest day first; two photos on one day keep the newest capture first. */
export function sortProgressPhotos(photos: ProgressPhoto[]): ProgressPhoto[] {
  return [...photos].sort((a, b) => {
    if (a.date !== b.date) return a.date < b.date ? 1 : -1;
    return b.createdAt - a.createdAt;
  });
}

export async function listProgressPhotos(): Promise<ProgressPhoto[]> {
  const db = await openDb();
  try {
    const tx = db.transaction(STORE, 'readonly');
    const finished = transactionDone(tx, 'Could not read saved photos');
    const rows = new Promise<ProgressPhoto[]>((resolve, reject) => {
      const request = tx.objectStore(STORE).getAll();
      request.onsuccess = () =>
        resolve((request.result as unknown[]).filter(isProgressPhoto) as ProgressPhoto[]);
      request.onerror = () => reject(new Error('Could not read saved photos'));
    });
    // Await both so a request error never leaves the transaction rejection
    // without a handler in browsers that report it separately.
    const [photos] = await Promise.all([rows, finished]);
    return sortProgressPhotos(photos);
  } finally {
    db.close();
  }
}

export async function deleteProgressPhoto(id: string): Promise<void> {
  const db = await openDb();
  try {
    const tx = db.transaction(STORE, 'readwrite');
    const finished = transactionDone(tx, 'Could not delete the photo');
    const request = tx.objectStore(STORE).delete(id);
    request.onerror = () => {
      /* transactionDone reports the failure */
    };
    await finished;
  } finally {
    db.close();
  }
}

type Decoded = ImageBitmap | HTMLImageElement;

async function decodePhoto(file: File): Promise<Decoded> {
  if (typeof createImageBitmap === 'function') {
    try {
      return await createImageBitmap(file, { imageOrientation: 'from-image' });
    } catch {
      /* Fall through to the <img> decoder for older browsers. */
    }
  }
  if (typeof Image === 'undefined') throw new Error(UNAVAILABLE);

  return new Promise<HTMLImageElement>((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const image = new Image();
    image.onload = () => {
      URL.revokeObjectURL(url);
      resolve(image);
    };
    image.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error('That image could not be read'));
    };
    image.src = url;
  });
}

function encodeJpeg(canvas: HTMLCanvasElement): Promise<Blob> {
  return new Promise((resolve, reject) => {
    if (typeof canvas.toBlob !== 'function') {
      reject(new Error('Photos are not available in this browser'));
      return;
    }
    canvas.toBlob(
      (blob) => {
        if (blob) resolve(blob);
        else reject(new Error('That image could not be read'));
      },
      'image/jpeg',
      0.82
    );
  });
}

/**
 * Validate, downscale and store one photo. The original file is never kept.
 * Throws a message that can be shown to the user as-is.
 */
export async function saveProgressPhoto(input: PhotoInput): Promise<ProgressPhoto> {
  const { file } = input;
  if (!isAllowedPhotoType(file)) throw new Error('Choose a JPEG, PNG or WebP image');
  if (file.size > MAX_PHOTO_BYTES) throw new Error('That image is larger than 15 MB');
  if (!isPhotoDate(input.date)) throw new Error('Choose a valid date');
  if (typeof document === 'undefined') throw new Error(UNAVAILABLE);

  const decoded = await decodePhoto(file);
  const sourceWidth = decoded.width;
  const sourceHeight = decoded.height;
  const fitted = fitPhoto(sourceWidth, sourceHeight);
  if (fitted.width <= 0 || fitted.height <= 0) throw new Error('That image could not be read');

  const canvas = document.createElement('canvas');
  canvas.width = fitted.width;
  canvas.height = fitted.height;
  const context = canvas.getContext('2d');
  if (!context) throw new Error(UNAVAILABLE);
  // JPEG has no alpha; a white base stops transparent PNGs turning black.
  context.fillStyle = '#ffffff';
  context.fillRect(0, 0, fitted.width, fitted.height);
  context.drawImage(decoded, 0, 0, fitted.width, fitted.height);
  if (typeof ImageBitmap !== 'undefined' && decoded instanceof ImageBitmap) decoded.close();

  const blob = await encodeJpeg(canvas);
  const photo: ProgressPhoto = {
    id: photoId(),
    date: input.date,
    note: String(input.note ?? '').trim().slice(0, MAX_PHOTO_NOTE),
    createdAt: Date.now(),
    width: fitted.width,
    height: fitted.height,
    bytes: blob.size,
    blob,
  };

  const db = await openDb();
  try {
    const tx = db.transaction(STORE, 'readwrite');
    const finished = transactionDone(tx, 'Could not save the photo. Device storage may be full.');
    const request = tx.objectStore(STORE).put(photo);
    request.onerror = () => {
      /* transactionDone reports the failure */
    };
    await finished;
  } finally {
    db.close();
  }
  return photo;
}
