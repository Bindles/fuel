import { afterEach, beforeEach, describe, expect, test } from 'bun:test';
import { Window } from 'happy-dom';
import { hydrate, microTargets, setMicroTargets } from '../src/lib/store';
import { openMicroTargetSheet } from '../src/ui/sheets/micro-targets';
import { renderSettings } from '../src/views/settings';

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

function field(id: string): HTMLInputElement {
  const input = document.querySelector<HTMLInputElement>(`#${id}`);
  if (!input) throw new Error(`Missing field ${id}`);
  return input;
}

beforeEach(() => {
  installDom();
  hydrate({});
});

afterEach(() => {
  document.querySelectorAll('dialog').forEach((dialog) => dialog.remove());
  window.close();
});

describe('micronutrient target sheet', () => {
  test('the Settings card summarises custom targets and opens the editor', () => {
    setMicroTargets({ calcium: 1_200 });
    const host = document.createElement('div');
    document.body.append(host);
    renderSettings(host);

    const card = host.querySelector('[aria-label="Micronutrient targets"]');
    expect(card?.textContent).toContain('1 of 10 custom');
    const button = host.querySelector<HTMLButtonElement>('#micro-targets');
    expect(button?.textContent).toContain('Edit micronutrient targets');

    button?.click();
    expect(document.querySelector('#micro-calcium')).not.toBeNull();
  });

  test('shows references as placeholders and saves only the fields with values', () => {
    openMicroTargetSheet();
    expect(field('micro-calcium').value).toBe('');
    expect(field('micro-calcium').placeholder).toBe('1000');
    expect(field('micro-iron').placeholder).toBe('8');
    expect(document.body.textContent).toContain('Reference 1,000 mg');

    field('micro-calcium').value = '1200';
    field('micro-vitaminD').value = '25';
    document.querySelector<HTMLButtonElement>('#save-micro-targets')?.click();

    expect(microTargets()).toEqual({ calcium: 1_200, vitaminD: 25 });
    expect(document.querySelector('dialog[open]')).toBeNull();
  });

  test('blank fields save as reference targets', () => {
    setMicroTargets({ calcium: 1_200 });
    openMicroTargetSheet();
    expect(field('micro-calcium').value).toBe('1200');

    field('micro-calcium').value = '';
    document.querySelector<HTMLButtonElement>('#save-micro-targets')?.click();

    expect(microTargets()).toEqual({});
    expect(document.querySelector('dialog[open]')).toBeNull();
  });

  test('rejects zero or an oversized target without closing', () => {
    openMicroTargetSheet();

    field('micro-iron').value = '0';
    document.querySelector<HTMLButtonElement>('#save-micro-targets')?.click();
    expect(microTargets()).toEqual({});
    expect(document.querySelector('dialog[open]')).not.toBeNull();
    expect(field('micro-iron').getAttribute('aria-invalid')).toBe('true');

    field('micro-iron').value = '101';
    document.querySelector<HTMLButtonElement>('#save-micro-targets')?.click();
    expect(microTargets()).toEqual({});
    expect(document.querySelector('dialog[open]')).not.toBeNull();

    field('micro-iron').value = '18';
    field('micro-iron').dispatchEvent(new window.Event('input'));
    expect(field('micro-iron').getAttribute('aria-invalid')).toBeNull();
    document.querySelector<HTMLButtonElement>('#save-micro-targets')?.click();
    expect(microTargets()).toEqual({ iron: 18 });
  });

  test('a target that would round to zero is rejected without a saved claim', () => {
    openMicroTargetSheet();

    field('micro-calcium').value = '0.001';
    document.querySelector<HTMLButtonElement>('#save-micro-targets')?.click();

    expect(microTargets()).toEqual({});
    expect(document.querySelector('dialog[open]')).not.toBeNull();
    expect(field('micro-calcium').getAttribute('aria-invalid')).toBe('true');
  });

  test('use all reference values clears every target and closes', () => {
    setMicroTargets({ calcium: 1_200, iron: 20 });
    openMicroTargetSheet();

    document.querySelector<HTMLButtonElement>('#use-reference-targets')?.click();

    expect(microTargets()).toEqual({});
    expect(document.querySelector('dialog[open]')).toBeNull();
  });
});
