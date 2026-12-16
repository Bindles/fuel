import { describe, expect, test } from 'bun:test';
import { existsSync, readFileSync } from 'node:fs';
import pkg from '../package.json';
import { APP_VERSION } from '../src/lib/version';

const root = new URL('../', import.meta.url);
const read = (path: string) => readFileSync(new URL(path, root), 'utf8');

describe('production shell and manifest', () => {
  test('has a stable, installable manifest with real icon files', () => {
    const manifest = JSON.parse(read('public/manifest.webmanifest')) as {
      id: string;
      name: string;
      short_name: string;
      start_url: string;
      scope: string;
      display: string;
      icons: { src: string; sizes: string; type: string; purpose?: string }[];
    };

    expect(manifest.id).toBe('/');
    expect(manifest.name).toContain('Fuel');
    expect(manifest.short_name).toBe('Fuel');
    expect(manifest.start_url).toBe('/');
    expect(manifest.scope).toBe('/');
    expect(manifest.display).toBe('standalone');
    expect(manifest.icons.some((icon) => icon.sizes === '192x192')).toBe(true);
    expect(manifest.icons.some((icon) => icon.sizes === '512x512')).toBe(true);
    expect(manifest.icons.some((icon) => icon.purpose === 'maskable')).toBe(true);
    for (const icon of manifest.icons) {
      expect(existsSync(new URL(`public${icon.src}`, root))).toBe(true);
      expect(icon.type).toBe('image/png');
    }
  });

  test('the shell loads its pre-paint theme script without inline code', () => {
    const html = read('index.html');
    expect(html).toContain('<script src="/theme-init.js"></script>');
    expect(html).toContain("script-src 'self'");
    expect(html).toContain('https://world.openfoodfacts.org');
    expect(html).not.toMatch(/<script(?![^>]*\bsrc=)[^>]*>/i);
  });

  test('the pre-paint and runtime theme readers use the same key and query', () => {
    for (const source of [read('public/theme-init.js'), read('src/lib/theme.ts')]) {
      expect(source).toContain('fuel.theme');
      expect(source).toContain('(prefers-color-scheme: light)');
    }
  });

  test('the release version has one source of truth', () => {
    expect(APP_VERSION).toBe(pkg.version);
    expect(pkg.engines.node).toBe('>=20.19');
  });

  test('the shell explains itself when JavaScript is unavailable', () => {
    const html = read('index.html');
    expect(html).toContain('<noscript>');
    expect(html).toContain('Fuel needs JavaScript');
  });
});
