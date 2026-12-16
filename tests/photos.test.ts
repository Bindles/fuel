import { describe, expect, jest, test } from 'bun:test';
import {
  PHOTO_DB_OPEN_TIMEOUT_MS,
  fitPhoto,
  isAllowedPhotoType,
  isPhotoDate,
  listProgressPhotos,
  photoSizeLabel,
  sortProgressPhotos,
  type ProgressPhoto,
} from '../src/lib/photos';

function fakePhoto(id: string, date: string, createdAt: number): ProgressPhoto {
  return {
    id,
    date,
    note: '',
    createdAt,
    width: 10,
    height: 10,
    bytes: 100,
    blob: new Blob(['x']),
  };
}

describe('progress photo helpers', () => {
  test('fits landscape, portrait and square photos inside the 1200 px edge', () => {
    expect(fitPhoto(2400, 1200)).toEqual({ width: 1200, height: 600 });
    expect(fitPhoto(1200, 2400)).toEqual({ width: 600, height: 1200 });
    expect(fitPhoto(800, 800)).toEqual({ width: 800, height: 800 });
    expect(fitPhoto(1600, 900)).toEqual({ width: 1200, height: 675 });
    expect(fitPhoto(3000, 2000)).toEqual({ width: 1200, height: 800 });
  });

  test('never upscales a small photo', () => {
    expect(fitPhoto(300, 200)).toEqual({ width: 300, height: 200 });
    expect(fitPhoto(1, 1)).toEqual({ width: 1, height: 1 });
  });

  test('honours a custom edge and rounds to whole pixels', () => {
    expect(fitPhoto(1000, 500, 100)).toEqual({ width: 100, height: 50 });
    expect(fitPhoto(333, 111, 100)).toEqual({ width: 100, height: 33 });
  });

  test('rejects invalid dimensions and edge values', () => {
    expect(fitPhoto(0, 100)).toEqual({ width: 0, height: 0 });
    expect(fitPhoto(100, -1)).toEqual({ width: 0, height: 0 });
    expect(fitPhoto(Number.NaN, 100)).toEqual({ width: 0, height: 0 });
    expect(fitPhoto(Number.POSITIVE_INFINITY, 100)).toEqual({ width: 0, height: 0 });
    expect(fitPhoto(1000, 500, 0)).toEqual({ width: 1000, height: 500 });
  });

  test('allows only JPEG, PNG and WebP images', () => {
    const file = (type: string, name = 'photo') => new File(['x'], name, { type });
    expect(isAllowedPhotoType(file('image/jpeg', 'photo.jpg'))).toBe(true);
    expect(isAllowedPhotoType(file('image/png', 'photo.png'))).toBe(true);
    expect(isAllowedPhotoType(file('image/webp', 'photo.webp'))).toBe(true);
    expect(isAllowedPhotoType(file('IMAGE/PNG', 'photo.png'))).toBe(true);
    expect(isAllowedPhotoType(file('image/svg+xml', 'photo.svg'))).toBe(false);
    expect(isAllowedPhotoType(file('text/plain', 'photo.txt'))).toBe(false);
    expect(isAllowedPhotoType(file('', 'photo'))).toBe(false);
  });

  test('accepts real local dates only', () => {
    expect(isPhotoDate('2026-12-13')).toBe(true);
    expect(isPhotoDate('2024-02-29')).toBe(true);
    expect(isPhotoDate('2026-02-29')).toBe(false);
    expect(isPhotoDate('2026-02-30')).toBe(false);
    expect(isPhotoDate('2026-13-01')).toBe(false);
    expect(isPhotoDate('2026-00-10')).toBe(false);
    expect(isPhotoDate('2026-1-10')).toBe(false);
    expect(isPhotoDate('')).toBe(false);
  });

  test('shows readable photo sizes in MB', () => {
    expect(photoSizeLabel(0)).toBe('0.0 MB');
    expect(photoSizeLabel(512)).toBe('<0.1 MB');
    expect(photoSizeLabel(100 * 1024)).toBe('0.1 MB');
    expect(photoSizeLabel(1024 * 1024 * 2.5)).toBe('2.5 MB');
  });

  test('sorts newest date first, then newest capture first', () => {
    const rows = [
      fakePhoto('old', '2026-11-01', 10),
      fakePhoto('same-day-new', '2026-12-01', 30),
      fakePhoto('new-day', '2026-12-02', 5),
      fakePhoto('same-day-old', '2026-12-01', 20),
    ];
    expect(sortProgressPhotos(rows).map((row) => row.id)).toEqual([
      'new-day',
      'same-day-new',
      'same-day-old',
      'old',
    ]);
    expect(rows.map((row) => row.id)).toEqual(['old', 'same-day-new', 'new-day', 'same-day-old']);
  });

  test('times out when the photo database open never settles', async () => {
    const previous = Object.getOwnPropertyDescriptor(globalThis, 'indexedDB');
    const request = {} as IDBOpenDBRequest;
    Object.defineProperty(globalThis, 'indexedDB', {
      configurable: true,
      writable: true,
      value: { open: () => request },
    });
    const realSetTimeout = globalThis.setTimeout;
    const realClearTimeout = globalThis.clearTimeout;
    jest.useFakeTimers();
    let guard: ReturnType<typeof setTimeout> | undefined;
    try {
      const pending = listProgressPhotos();
      const result = pending.then(
        () => 'resolved',
        (error: unknown) => (error instanceof Error ? error.message : String(error))
      );
      jest.advanceTimersByTime(PHOTO_DB_OPEN_TIMEOUT_MS);
      const settled = await Promise.race([
        result,
        new Promise<string>((resolve) => {
          guard = realSetTimeout(() => resolve('still pending'), 50);
        }),
      ]);
      expect(settled).toBe('Photos took too long to open. Try again.');

      let closed = false;
      Object.defineProperty(request, 'result', {
        configurable: true,
        value: { close: () => { closed = true; } },
      });
      request.onsuccess?.call(request, {} as Event);
      expect(closed).toBe(true);
    } finally {
      if (guard !== undefined) realClearTimeout(guard);
      jest.useRealTimers();
      if (previous) Object.defineProperty(globalThis, 'indexedDB', previous);
      else delete (globalThis as { indexedDB?: unknown }).indexedDB;
    }
  });
});
