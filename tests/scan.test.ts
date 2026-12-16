import { afterEach, beforeEach, describe, expect, mock, test } from 'bun:test';
import { Window } from 'happy-dom';
import { getState, hydrate, linkBarcode, lookupBarcode } from '../src/lib/store';
import { openScanSheet } from '../src/ui/sheets/scan';
import { ProductLookupError, type ProductLookupResult } from '../src/lib/product-lookup';

const KNOWN_CODE = '4006381333931';
const UNKNOWN_CODE = '96385074';
const PRODUCT: ProductLookupResult = {
  code: UNKNOWN_CODE,
  name: 'Test protein bar',
  servingLabel: '1 bar (60 g)',
  servingGrams: 60,
  per100g: { kcal: 350, p: 20, c: 40, f: 10, fiber: 4, sugar: 12.5, satFat: 3.5, sodium: 250 },
  hasNutrition: true,
  sourceUrl: 'https://world.openfoodfacts.org/product/96385074',
};

interface MockTrack {
  stop: ReturnType<typeof mock>;
  getCapabilities: () => Record<string, unknown>;
  applyConstraints: () => Promise<void>;
}

interface MockStream {
  track: MockTrack;
  getTracks: () => MockTrack[];
  getVideoTracks: () => MockTrack[];
}

function fakeStream(): MockStream {
  const track: MockTrack = {
    stop: mock(() => undefined),
    getCapabilities: () => ({}),
    applyConstraints: async () => undefined,
  };
  return {
    track,
    getTracks: () => [track],
    getVideoTracks: () => [track],
  };
}

function installDom(): Window {
  const window = new Window({ url: 'http://localhost/' });
  Object.defineProperty(window.HTMLVideoElement.prototype, 'readyState', {
    configurable: true,
    get: () => 2,
  });
  Object.defineProperty(window.HTMLVideoElement.prototype, 'srcObject', {
    configurable: true,
    get(this: HTMLVideoElement & { __stream?: unknown }) {
      return this.__stream ?? null;
    },
    set(this: HTMLVideoElement & { __stream?: unknown }, value: unknown) {
      this.__stream = value;
    },
  });
  window.HTMLVideoElement.prototype.play = async () => undefined;

  const runtime = globalThis as unknown as {
    window: Window;
    document: Document;
    navigator: Navigator;
    FormData: typeof FormData;
  };
  runtime.window = window;
  runtime.document = window.document as unknown as Document;
  runtime.FormData = window.FormData as unknown as typeof FormData;
  Object.defineProperty(globalThis, 'navigator', {
    configurable: true,
    writable: true,
    value: window.navigator,
  });
  Object.defineProperty(window.navigator, 'onLine', {
    configurable: true,
    value: true,
  });
  return window;
}

function installBarcodeDetector(
  window: Window,
  detect: () => Promise<Array<{ rawValue: string }>>
): { detect: ReturnType<typeof mock>; formats: ReturnType<typeof mock> } {
  const detectMock = mock(detect);
  const formats = mock(async () => ['ean_13', 'ean_8', 'upc_a', 'upc_e']);
  class MockBarcodeDetector {
    static getSupportedFormats = formats;

    detect = detectMock;
  }
  Object.defineProperty(window, 'BarcodeDetector', {
    configurable: true,
    value: MockBarcodeDetector,
  });
  return { detect: detectMock, formats };
}

function installCamera(
  window: Window,
  implementation: () => Promise<MockStream>
): ReturnType<typeof mock> {
  const getUserMedia = mock(implementation);
  Object.defineProperty(window.navigator, 'mediaDevices', {
    configurable: true,
    value: { getUserMedia },
  });
  return getUserMedia;
}

async function settle(ms = 10): Promise<void> {
  await new Promise((resolve) => setTimeout(resolve, ms));
}

function scanDialog(): HTMLDialogElement | null {
  return document.querySelector<HTMLDialogElement>('dialog[aria-label="Scan barcode"]');
}

async function waitFor<T extends Element>(selector: string): Promise<T> {
  for (let attempt = 0; attempt < 80; attempt += 1) {
    const element = document.querySelector<T>(selector);
    if (element) return element;
    await settle(10);
  }
  throw new Error(`Missing element: ${selector}`);
}

function field(form: HTMLFormElement, name: string): HTMLInputElement {
  const input = form.querySelector<HTMLInputElement>(`[name="${name}"]`);
  if (!input) throw new Error(`Missing field: ${name}`);
  return input;
}

function setField(form: HTMLFormElement, name: string, value: string): void {
  field(form, name).value = value;
}

function submitForm(form: HTMLFormElement, window: Window): void {
  form.dispatchEvent(new window.Event('submit', { bubbles: true, cancelable: true }));
}

beforeEach(() => {
  installDom();
});

afterEach(async () => {
  // Force-close without triggering discard prompts, then clear any leftover sheet.
  document.querySelectorAll('dialog').forEach((dialog) => {
    const element = dialog as HTMLDialogElement;
    try {
      if (element.open) element.close();
    } catch {
      // The dialog may already have closed itself.
    }
    dialog.remove();
  });
  await new Promise((resolve) => setTimeout(resolve, 0));
  document.body.innerHTML = '';
});

describe('barcode scanner lifecycle', () => {
  test('permission denial falls back to manual entry without starting a stream', async () => {
    const window = (globalThis as unknown as { window: Window }).window;
    const getUserMedia = installCamera(window, async () => {
      throw new DOMException('denied', 'NotAllowedError');
    });
    installBarcodeDetector(window, async () => []);
    hydrate({ entries: [] });

    openScanSheet({ onFood: () => undefined });
    await settle();

    expect(getUserMedia).toHaveBeenCalledTimes(1);
    expect(document.querySelector('#scan-status')?.textContent).toBe(
      'Camera permission was declined.'
    );
    expect(document.querySelector('#scan-placeholder')?.hasAttribute('hidden')).toBe(false);
    expect(document.querySelector<HTMLVideoElement>('#scan-video')?.hidden).toBe(true);
    expect(document.querySelector('#scan-stage')?.classList.contains('is-off')).toBe(true);
  });

  test('a detected known code opens the food callback and stops the camera', async () => {
    const window = (globalThis as unknown as { window: Window }).window;
    const stream = fakeStream();
    installCamera(window, async () => stream);
    const { detect } = installBarcodeDetector(window, async () => [{ rawValue: KNOWN_CODE }]);
    hydrate({ entries: [] });
    linkBarcode(KNOWN_CODE, 'oats-dry');
    const onFood = mock(() => undefined);

    openScanSheet({ onFood });
    await settle(30);

    expect(detect).toHaveBeenCalled();
    expect(onFood).toHaveBeenCalledWith('oats-dry', KNOWN_CODE);
    expect(stream.track.stop).toHaveBeenCalled();
    expect(scanDialog()).toBeNull();
  });

  test('an unknown scan stops the camera and opens the label form with the barcode attached', async () => {
    const window = (globalThis as unknown as { window: Window }).window;
    const stream = fakeStream();
    installCamera(window, async () => stream);
    installBarcodeDetector(window, async () => [{ rawValue: UNKNOWN_CODE }]);
    hydrate({ entries: [] });
    const onFood = mock(() => undefined);

    openScanSheet({ onFood });
    const form = await waitFor<HTMLFormElement>('#food-form');

    expect(onFood).not.toHaveBeenCalled();
    expect(stream.track.stop).toHaveBeenCalled();
    expect(scanDialog()).toBeNull();
    expect(field(form, 'name').value).toBe('');
    expect(document.querySelector('.barcode-form')?.textContent).toContain('96385074');
    expect(document.querySelector('.barcode-form')?.textContent).toContain('Linked on save');
    expect(document.querySelector('#food-find-online')).not.toBeNull();
    expect(document.querySelector('#food-link-existing')).not.toBeNull();
  });

  test('an online match fills the label form and saves only on submit', async () => {
    const window = (globalThis as unknown as { window: Window }).window;
    const stream = fakeStream();
    installCamera(window, async () => stream);
    installBarcodeDetector(window, async () => [{ rawValue: UNKNOWN_CODE }]);
    hydrate({ entries: [] });
    const lookupProduct = mock(async () => PRODUCT);
    const onFood = mock(() => undefined);

    openScanSheet({ onFood, lookupProduct });
    const form = await waitFor<HTMLFormElement>('#food-form');
    expect(lookupProduct).not.toHaveBeenCalled();

    document.querySelector<HTMLButtonElement>('#food-find-online')?.click();
    await settle(20);

    expect(lookupProduct).toHaveBeenCalledWith(UNKNOWN_CODE, expect.any(AbortSignal));
    const status = document.querySelector<HTMLElement>('#food-online-status');
    expect(status?.hidden).toBe(false);
    expect(status?.textContent).toContain('Filled from Open Food Facts');
    expect(field(form, 'name').value).toBe('Test protein bar');
    expect(field(form, 'sl').value).toBe('1 bar (60 g)');
    expect(field(form, 'sg').value).toBe('60');
    expect(field(form, 'kcal').value).toBe('210');
    expect(field(form, 'p').value).toBe('12');
    expect(field(form, 'c').value).toBe('24');
    expect(field(form, 'f').value).toBe('6');
    expect(field(form, 'fiber').value).toBe('2.4');
    expect(field(form, 'sugar').value).toBe('7.5');
    expect(field(form, 'satFat').value).toBe('2.1');
    expect(field(form, 'sodium').value).toBe('150');
    expect(getState().customFoods.length).toBe(0);
    expect(lookupBarcode(UNKNOWN_CODE)).toBeUndefined();

    submitForm(form, window);
    await settle(30);

    expect(document.querySelector('#food-form')).toBeNull();
    expect(scanDialog()).toBeNull();
    expect(onFood).toHaveBeenCalledTimes(1);
    const saved = getState().customFoods.find((food) => food.name === 'Test protein bar');
    expect(saved).toBeDefined();
    expect(lookupBarcode(UNKNOWN_CODE)?.id).toBe(saved?.id);
    expect(onFood).toHaveBeenCalledWith(saved?.id, UNKNOWN_CODE);
  });

  test('a missing online product leaves the label form open for manual entry', async () => {
    const window = (globalThis as unknown as { window: Window }).window;
    installCamera(window, async () => fakeStream());
    installBarcodeDetector(window, async () => [{ rawValue: UNKNOWN_CODE }]);
    hydrate({ entries: [] });
    const lookupProduct = mock(async () => null);

    openScanSheet({ onFood: () => undefined, lookupProduct });
    await waitFor<HTMLFormElement>('#food-form');
    document.querySelector<HTMLButtonElement>('#food-find-online')?.click();
    await settle(20);

    expect(document.querySelector('#food-online-status')?.textContent).toContain(
      'No match on Open Food Facts'
    );
    expect(document.querySelector('#food-form')).not.toBeNull();
    expect(document.querySelector<HTMLButtonElement>('#food-find-online')?.disabled).toBe(false);
    expect(getState().customFoods.length).toBe(0);
  });

  test('a network failure leaves the label form open with a clear message', async () => {
    const window = (globalThis as unknown as { window: Window }).window;
    installCamera(window, async () => fakeStream());
    installBarcodeDetector(window, async () => [{ rawValue: UNKNOWN_CODE }]);
    hydrate({ entries: [] });
    const lookupProduct = mock(async () => {
      throw new ProductLookupError('network');
    });

    openScanSheet({ onFood: () => undefined, lookupProduct });
    await waitFor<HTMLFormElement>('#food-form');
    document.querySelector<HTMLButtonElement>('#food-find-online')?.click();
    await settle(20);

    expect(document.querySelector('#food-online-status')?.textContent).toContain(
      'No connection to Open Food Facts'
    );
    expect(document.querySelector('#food-form')).not.toBeNull();
    expect(getState().customFoods.length).toBe(0);
  });

  test('a rate-limited online lookup leaves a clear message in the label form', async () => {
    const window = (globalThis as unknown as { window: Window }).window;
    installCamera(window, async () => fakeStream());
    installBarcodeDetector(window, async () => [{ rawValue: UNKNOWN_CODE }]);
    hydrate({ entries: [] });
    const lookupProduct = mock(async () => {
      throw new ProductLookupError('rate-limit');
    });

    openScanSheet({ onFood: () => undefined, lookupProduct });
    await waitFor<HTMLFormElement>('#food-form');
    document.querySelector<HTMLButtonElement>('#food-find-online')?.click();
    await settle(20);

    expect(document.querySelector('#food-online-status')?.textContent).toContain(
      'Open Food Facts is busy'
    );
    expect(document.querySelector('#food-form')).not.toBeNull();
    expect(getState().customFoods.length).toBe(0);
  });

  test('replacing a dirty form with an incomplete product clears old nutrition', async () => {
    const window = (globalThis as unknown as { window: Window }).window;
    installCamera(window, async () => fakeStream());
    installBarcodeDetector(window, async () => [{ rawValue: UNKNOWN_CODE }]);
    hydrate({ entries: [] });
    const partial: ProductLookupResult = {
      ...PRODUCT,
      name: 'Partial bar',
      servingLabel: '1 bar',
      servingGrams: 40,
      per100g: { kcal: 400, p: 0, c: 0, f: 0, fiber: 0 },
      hasNutrition: false,
    };
    const lookupProduct = mock(async () => partial);

    openScanSheet({ onFood: () => undefined, lookupProduct });
    const form = await waitFor<HTMLFormElement>('#food-form');
    setField(form, 'name', 'Old food');
    setField(form, 'sl', 'old serving');
    setField(form, 'sg', '50');
    setField(form, 'kcal', '100');
    setField(form, 'p', '1');
    setField(form, 'c', '2');
    setField(form, 'f', '3');
    setField(form, 'fiber', '4');
    setField(form, 'sugar', '5');
    setField(form, 'satFat', '6');
    setField(form, 'sodium', '7');
    form.dispatchEvent(new window.Event('input', { bubbles: true }));

    document.querySelector<HTMLButtonElement>('#food-find-online')?.click();
    await settle(10);
    const confirm = document.querySelector<HTMLDialogElement>(
      'dialog[aria-label="Replace label values?"]'
    );
    expect(confirm).not.toBeNull();
    confirm?.querySelector<HTMLButtonElement>('[data-ok]')?.click();
    await settle(20);

    expect(field(form, 'name').value).toBe('Partial bar');
    expect(field(form, 'sl').value).toBe('1 serving');
    expect(field(form, 'sg').value).toBe('100');
    expect(field(form, 'kcal').value).toBe('0');
    expect(field(form, 'p').value).toBe('0');
    expect(field(form, 'c').value).toBe('0');
    expect(field(form, 'f').value).toBe('0');
    expect(field(form, 'fiber').value).toBe('0');
    expect(field(form, 'sugar').value).toBe('');
    expect(field(form, 'satFat').value).toBe('');
    expect(field(form, 'sodium').value).toBe('');
    expect(document.querySelector('#food-online-status')?.textContent).toContain('incomplete');
    expect(document.querySelector('#food-online-status a')?.getAttribute('href')).toBe(
      partial.sourceUrl
    );
  });

  test('an incomplete online product fills only the name and is not saved automatically', async () => {
    const window = (globalThis as unknown as { window: Window }).window;
    installCamera(window, async () => fakeStream());
    installBarcodeDetector(window, async () => [{ rawValue: UNKNOWN_CODE }]);
    hydrate({ entries: [] });
    const partial: ProductLookupResult = {
      ...PRODUCT,
      name: 'Partial bar',
      servingLabel: '1 bar',
      servingGrams: 40,
      per100g: { kcal: 400, p: 0, c: 0, f: 0, fiber: 0 },
      hasNutrition: false,
    };
    const lookupProduct = mock(async () => partial);

    openScanSheet({ onFood: () => undefined, lookupProduct });
    const form = await waitFor<HTMLFormElement>('#food-form');
    document.querySelector<HTMLButtonElement>('#food-find-online')?.click();
    await settle(20);

    expect(document.querySelector('#food-online-status')?.textContent).toContain('incomplete');
    expect(field(form, 'name').value).toBe('Partial bar');
    expect(field(form, 'kcal').value).toBe('0');
    expect(getState().customFoods.length).toBe(0);
    expect(lookupBarcode(UNKNOWN_CODE)).toBeUndefined();
  });

  test('an unknown scan can be labelled by hand and links the barcode on save', async () => {
    const window = (globalThis as unknown as { window: Window }).window;
    installCamera(window, async () => fakeStream());
    installBarcodeDetector(window, async () => [{ rawValue: UNKNOWN_CODE }]);
    hydrate({ entries: [] });
    const onFood = mock(() => undefined);

    openScanSheet({ onFood });
    const form = await waitFor<HTMLFormElement>('#food-form');
    expect(document.querySelector('.barcode-form')?.textContent).toContain('96385074');
    setField(form, 'name', 'Hand-added bar');
    setField(form, 'kcal', '200');
    setField(form, 'p', '10');
    setField(form, 'c', '20');
    setField(form, 'f', '5');
    setField(form, 'fiber', '2');
    submitForm(form, window);
    await settle(30);

    expect(document.querySelector('#food-form')).toBeNull();
    const saved = getState().customFoods.find((food) => food.name === 'Hand-added bar');
    expect(saved).toBeDefined();
    expect(lookupBarcode(UNKNOWN_CODE)?.id).toBe(saved?.id);
    expect(onFood).toHaveBeenCalledWith(saved?.id, UNKNOWN_CODE);
  });

  test('a typed unknown code opens the same barcode label form', async () => {
    const window = (globalThis as unknown as { window: Window }).window;
    hydrate({ entries: [] });
    const onFood = mock(() => undefined);

    openScanSheet({ onFood });
    await settle(10);
    const input = document.querySelector<HTMLInputElement>('#scan-code');
    const manual = document.querySelector<HTMLFormElement>('#scan-manual');
    expect(input).not.toBeNull();
    if (input) input.value = UNKNOWN_CODE;
    manual?.dispatchEvent(new window.Event('submit', { bubbles: true, cancelable: true }));
    const form = await waitFor<HTMLFormElement>('#food-form');

    expect(scanDialog()).toBeNull();
    expect(onFood).not.toHaveBeenCalled();
    expect(form.querySelector('.barcode-form')?.textContent).toContain('96385074');
  });

  test('an offline unknown scan still opens label capture and links on save', async () => {
    const window = (globalThis as unknown as { window: Window }).window;
    installCamera(window, async () => fakeStream());
    installBarcodeDetector(window, async () => [{ rawValue: UNKNOWN_CODE }]);
    hydrate({ entries: [] });
    Object.defineProperty(window.navigator, 'onLine', { configurable: true, value: false });
    const onFood = mock(() => undefined);

    openScanSheet({ onFood });
    const form = await waitFor<HTMLFormElement>('#food-form');
    expect(document.querySelector('#food-find-online')).toBeNull();
    expect(document.querySelector('.barcode-form')?.textContent).toContain('You are offline');
    setField(form, 'name', 'Offline bar');
    setField(form, 'kcal', '180');
    setField(form, 'p', '8');
    setField(form, 'c', '20');
    setField(form, 'f', '6');
    setField(form, 'fiber', '3');
    submitForm(form, window);
    await settle(30);

    const saved = getState().customFoods.find((food) => food.name === 'Offline bar');
    expect(saved).toBeDefined();
    expect(lookupBarcode(UNKNOWN_CODE)?.id).toBe(saved?.id);
    expect(onFood).toHaveBeenCalledWith(saved?.id, UNKNOWN_CODE);
  });

  test('edits made while an online lookup is pending are not overwritten', async () => {
    const window = (globalThis as unknown as { window: Window }).window;
    installCamera(window, async () => fakeStream());
    installBarcodeDetector(window, async () => [{ rawValue: UNKNOWN_CODE }]);
    hydrate({ entries: [] });
    let resolveLookup: ((product: ProductLookupResult | null) => void) | undefined;
    const lookupProduct = mock(
      () =>
        new Promise<ProductLookupResult | null>((resolve) => {
          resolveLookup = resolve;
        })
    );

    openScanSheet({ onFood: () => undefined, lookupProduct });
    const form = await waitFor<HTMLFormElement>('#food-form');
    document.querySelector<HTMLButtonElement>('#food-find-online')?.click();
    await settle(10);
    const name = field(form, 'name');
    name.value = 'My own name';
    name.dispatchEvent(new window.Event('input', { bubbles: true }));
    resolveLookup?.(PRODUCT);
    await settle(20);

    expect(field(form, 'name').value).toBe('My own name');
    expect(field(form, 'kcal').value).toBe('0');
    expect(document.querySelector('#food-online-status')?.textContent).toContain('form changed');
  });

  test('closing the label form aborts a pending online lookup', async () => {
    const window = (globalThis as unknown as { window: Window }).window;
    installCamera(window, async () => fakeStream());
    installBarcodeDetector(window, async () => [{ rawValue: UNKNOWN_CODE }]);
    hydrate({ entries: [] });
    let signal: AbortSignal | undefined;
    const lookupProduct = mock((_code: string, nextSignal?: AbortSignal) => {
      signal = nextSignal;
      return new Promise<ProductLookupResult | null>(() => undefined);
    });

    openScanSheet({ onFood: () => undefined, lookupProduct });
    await waitFor<HTMLFormElement>('#food-form');
    document.querySelector<HTMLButtonElement>('#food-find-online')?.click();
    await settle(10);
    expect(signal?.aborted).toBe(false);
    document.querySelector<HTMLButtonElement>('.sheet--foods [data-close]')?.click();
    await settle(20);

    expect(signal?.aborted).toBe(true);
    expect(document.querySelector('#food-form')).toBeNull();
  });

  test('the label form can still link the barcode to an existing food', async () => {
    const window = (globalThis as unknown as { window: Window }).window;
    installCamera(window, async () => fakeStream());
    installBarcodeDetector(window, async () => [{ rawValue: UNKNOWN_CODE }]);
    hydrate({ entries: [] });
    const onFood = mock(() => undefined);

    openScanSheet({ onFood });
    await waitFor<HTMLFormElement>('#food-form');
    document.querySelector<HTMLButtonElement>('#food-link-existing')?.click();
    await settle(20);
    const linkDialog = document.querySelector<HTMLDialogElement>(
      'dialog[aria-label="Link barcode"]'
    );
    expect(linkDialog).not.toBeNull();
    const query = linkDialog?.querySelector<HTMLInputElement>('#barcode-food-query');
    if (!linkDialog || !query) throw new Error('Link sheet did not open');
    query.value = 'oats';
    query.dispatchEvent(new window.Event('input', { bubbles: true }));
    await settle(10);
    const pick = linkDialog.querySelector<HTMLButtonElement>('[data-link-pick]');
    expect(pick).not.toBeNull();
    const foodId = pick?.dataset.linkPick;
    pick?.click();
    await settle(10);
    linkDialog.querySelector<HTMLButtonElement>('#barcode-link-confirm')?.click();
    await settle(30);

    expect(foodId).toBeDefined();
    expect(document.querySelector('#food-form')).toBeNull();
    expect(lookupBarcode(UNKNOWN_CODE)?.id).toBe(foodId);
    expect(onFood).toHaveBeenCalledWith(foodId, UNKNOWN_CODE);
  });

  test('closing the sheet stops the camera track and clears the video source', async () => {
    const window = (globalThis as unknown as { window: Window }).window;
    const stream = fakeStream();
    installCamera(window, async () => stream);
    installBarcodeDetector(window, async () => []);
    hydrate({ entries: [] });

    openScanSheet({ onFood: () => undefined });
    await settle();

    const video = document.querySelector<HTMLVideoElement>('#scan-video');
    expect(video?.srcObject).toBe(stream);
    scanDialog()?.querySelector<HTMLElement>('[data-close]')?.click();

    expect(stream.track.stop).toHaveBeenCalled();
    expect(video?.srcObject).toBeNull();
    expect(scanDialog()).toBeNull();
  });

  test('a setup failure after the stream starts still stops the camera', async () => {
    const window = (globalThis as unknown as { window: Window }).window;
    const stream = fakeStream();
    stream.track.getCapabilities = () => {
      throw new Error('capabilities unavailable');
    };
    installCamera(window, async () => stream);
    const { detect } = installBarcodeDetector(window, async () => [{ rawValue: KNOWN_CODE }]);
    hydrate({ entries: [] });

    openScanSheet({ onFood: () => undefined });
    await settle(30);

    expect(stream.track.stop).toHaveBeenCalled();
    expect(document.querySelector('#scan-status')?.textContent).toBe(
      'The camera could not start.'
    );
    expect(detect).not.toHaveBeenCalled();
  });

  test('closing while video starts does not build a detector or restart scanning', async () => {
    const window = (globalThis as unknown as { window: Window }).window;
    const stream = fakeStream();
    let resolvePlay: (() => void) | undefined;
    window.HTMLVideoElement.prototype.play = mock(
      () => new Promise<void>((resolve) => {
        resolvePlay = resolve;
      })
    );
    installCamera(window, async () => stream);
    const { formats, detect } = installBarcodeDetector(window, async () => [
      { rawValue: KNOWN_CODE },
    ]);
    hydrate({ entries: [] });

    openScanSheet({ onFood: () => undefined });
    await settle();
    expect(window.HTMLVideoElement.prototype.play).toHaveBeenCalled();

    scanDialog()?.querySelector<HTMLElement>('[data-close]')?.click();
    resolvePlay?.();
    await settle();

    expect(stream.track.stop).toHaveBeenCalled();
    expect(formats).not.toHaveBeenCalled();
    expect(detect).not.toHaveBeenCalled();
    expect(scanDialog()).toBeNull();
  });

  test('lazily loads the 1D decoder when BarcodeDetector is unavailable', async () => {
    const window = (globalThis as unknown as { window: Window }).window;
    const stream = fakeStream();
    installCamera(window, async () => stream);
    hydrate({ entries: [] });
    linkBarcode(KNOWN_CODE, 'oats-dry');
    const controls = { stop: mock(() => undefined) };
    const decode = mock(
      async (
        _video: HTMLVideoElement,
        callback: (result: { getText(): string } | undefined) => void
      ) => {
        callback({ getText: () => KNOWN_CODE });
        return controls;
      }
    );
    const { BrowserMultiFormatOneDReader } = await import('@zxing/browser');
    const prototype = BrowserMultiFormatOneDReader.prototype as unknown as {
      decodeFromVideoElement: typeof decode;
    };
    const original = prototype.decodeFromVideoElement;
    prototype.decodeFromVideoElement = decode;
    const onFood = mock(() => undefined);

    try {
      openScanSheet({ onFood });
      await settle(100);

      expect(decode).toHaveBeenCalled();
      expect(onFood).toHaveBeenCalledWith('oats-dry', KNOWN_CODE);
      expect(stream.track.stop).toHaveBeenCalled();
      expect(controls.stop).toHaveBeenCalled();
      expect(scanDialog()).toBeNull();
    } finally {
      prototype.decodeFromVideoElement = original;
    }
  });

  test('a failed lazy decoder leaves manual entry open and stops the camera', async () => {
    const window = (globalThis as unknown as { window: Window }).window;
    const stream = fakeStream();
    installCamera(window, async () => stream);
    hydrate({ entries: [] });
    const { BrowserMultiFormatOneDReader } = await import('@zxing/browser');
    const prototype = BrowserMultiFormatOneDReader.prototype as unknown as {
      decodeFromVideoElement: (video: HTMLVideoElement, callback: unknown) => Promise<unknown>;
    };
    const original = prototype.decodeFromVideoElement;
    prototype.decodeFromVideoElement = async () => {
      throw new Error('decoder unavailable');
    };
    const onFood = mock(() => undefined);

    try {
      openScanSheet({ onFood });
      await settle(100);

      expect(onFood).not.toHaveBeenCalled();
      expect(stream.track.stop).toHaveBeenCalled();
      expect(document.querySelector('#scan-status')?.textContent).toBe(
        'Barcode scanner could not load. Enter the number below.'
      );
      expect(document.querySelector('#scan-manual')).not.toBeNull();
      expect(scanDialog()).not.toBeNull();
    } finally {
      prototype.decodeFromVideoElement = original;
    }
  });

  test('closing before camera permission resolves stops the late stream', async () => {
    const window = (globalThis as unknown as { window: Window }).window;
    const stream = fakeStream();
    let resolveStream: ((value: MockStream) => void) | undefined;
    const pending = new Promise<MockStream>((resolve) => {
      resolveStream = resolve;
    });
    installCamera(window, () => pending);
    installBarcodeDetector(window, async () => []);
    hydrate({ entries: [] });

    openScanSheet({ onFood: () => undefined });
    scanDialog()?.querySelector<HTMLElement>('[data-close]')?.click();
    resolveStream?.(stream);
    await settle();

    expect(stream.track.stop).toHaveBeenCalled();
    expect(scanDialog()).toBeNull();
  });
});
