import { describe, expect, test } from 'bun:test';
import { existsSync, readFileSync, readdirSync } from 'node:fs';

const dist = new URL('../dist/', import.meta.url);
const built = existsSync(new URL('sw.js', dist));

describe.skipIf(!built)('production build parity', () => {
  const read = (path: string) => readFileSync(new URL(path, dist), 'utf8');
  const manifest = JSON.parse(read('asset-manifest.json')) as Record<
    string,
    { file?: string; css?: string[]; isEntry?: boolean; isDynamicEntry?: boolean }
  >;

  test('the service worker is stamped and the shell references the built entry', () => {
    const worker = read('sw.js');
    expect(worker).not.toContain('__BUILD__');
    expect(worker).toMatch(/const VERSION = 'fuel-[a-f0-9]{10}';/);

    const entry = manifest['index.html'];
    expect(entry?.isEntry).toBe(true);
    expect(entry?.file).toMatch(/^assets\/index-.*\.js$/);
    expect(entry?.css?.[0]).toMatch(/^assets\/index-.*\.css$/);
    const html = read('index.html');
    expect(html).toContain(entry!.file!);
    expect(html).toContain(entry!.css![0]);
    expect(html).not.toMatch(/<script(?![^>]*\bsrc=)[^>]*>/i);
  });

  test('every lazy route and the optional scanner are in the manifest', () => {
    const files = Object.values(manifest).map((entry) => entry.file).filter(Boolean) as string[];
    for (const route of ['src/views/plan.ts', 'src/views/train.ts', 'src/views/progress.ts', 'src/views/settings.ts']) {
      expect(manifest[route]?.isDynamicEntry).toBe(true);
      expect(files).toContain(manifest[route]!.file!);
    }
    expect(files.some((file) => file.includes('barcode-scanner'))).toBe(true);
    expect(existsSync(new URL('icons/icon-192.png', dist))).toBe(true);
    expect(existsSync(new URL('icons/icon-512.png', dist))).toBe(true);
  });

  test('the installed core stays under one megabyte and the optional scanner under 500 KB', () => {
    let core = 0;
    let scanner = 0;
    const walk = (url: URL): void => {
      for (const entry of readdirSync(url, { withFileTypes: true })) {
        const child = new URL(entry.name, url);
        if (entry.isDirectory()) {
          walk(new URL(`${entry.name}/`, url));
          continue;
        }
        const bytes = readFileSync(child).byteLength;
        if (child.pathname.includes('barcode-scanner')) scanner += bytes;
        else core += bytes;
      }
    };
    walk(dist);
    // The barcode decoder is optional and lazy, so it has its own ceiling
    // instead of consuming the installed core's budget.
    expect(core).toBeGreaterThan(0);
    expect(core).toBeLessThan(1_000_000);
    expect(scanner).toBeGreaterThan(0);
    expect(scanner).toBeLessThan(500_000);
  });
});
