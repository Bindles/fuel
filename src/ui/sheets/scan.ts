import { normalizeBarcode } from '../../lib/barcode';
import type { ProductLookupResult } from '../../lib/product-lookup';
import { lookupBarcode } from '../../lib/store';
import { icon, must, openSheet, toast } from '../dom';

interface DetectedBarcodeLike {
  rawValue: string;
}

interface BarcodeDetectorLike {
  detect(source: CanvasImageSource): Promise<DetectedBarcodeLike[]>;
}

interface BarcodeDetectorConstructor {
  new (options?: { formats?: string[] }): BarcodeDetectorLike;
  getSupportedFormats?: () => Promise<string[]>;
}

interface FallbackResult {
  getText(): string;
}

interface FallbackControls {
  stop(): void;
}

interface FallbackReader {
  decodeFromVideoElement(
    source: HTMLVideoElement,
    callback: (result: FallbackResult | undefined) => void
  ): Promise<FallbackControls>;
}

/**
 * Prefer the native detector. On browsers without it (notably Safari), lazily
 * load a one-dimensional decoder; the chunk only arrives when a camera scan
 * actually needs it. An unknown code stops the camera and opens the custom
 * food form with the barcode attached; typing the number remains the final
 * fallback.
 */
export function openScanSheet(options: {
  onFood: (foodId: string, code: string) => void;
  /** Test seam; production uses Open Food Facts from the food form. */
  lookupProduct?: (code: string, signal?: AbortSignal) => Promise<ProductLookupResult | null>;
}): void {
  const Detector = (window as unknown as { BarcodeDetector?: BarcodeDetectorConstructor })
    .BarcodeDetector;
  const hasDetector = typeof Detector === 'function';
  const hasCamera = Boolean(navigator.mediaDevices?.getUserMedia);
  let closed = false;
  let stopped = true;
  let stream: MediaStream | null = null;
  let detector: BarcodeDetectorLike | null = null;
  let fallbackReader: Promise<FallbackReader | null> | null = null;
  let fallbackControls: FallbackControls | null = null;
  let timer = 0;
  let detecting = false;
  let lastInvalid = '';
  let torchOn = false;
  let cameraToken = 0;

  const { panel, close } = openSheet({
    label: 'Scan barcode',
    className: 'sheet--scan',
    onClose: () => {
      closed = true;
      stopCamera();
    },
  });

  panel.innerHTML = `
    <header class="sheet__head">
      <div class="sheet__headtext">
        <h2 class="sheet__title" id="sheet-title">Scan a barcode</h2>
        <p class="sheet__sub">Point at a packaged food</p>
      </div>
      <button class="iconbtn" type="button" data-close aria-label="Close">${icon('close')}</button>
    </header>
    <div class="sheet__body scan">
      <div id="scan-flow">
        <div class="scan-stage" id="scan-stage">
          <video id="scan-video" class="scan-video" playsinline muted autoplay></video>
          <div class="scan-placeholder" id="scan-placeholder" hidden>
            ${icon('camera', 28)}
            <p>Camera unavailable</p>
            <span>Enter the number below.</span>
          </div>
          <div class="scan-guide" aria-hidden="true">
            <i></i><i></i><i></i><i></i>
            <span class="scan-line"></span>
          </div>
          <p class="scan-status" id="scan-status" role="status" aria-live="polite">Starting camera…</p>
        </div>
        <div class="scan-tools">
          <button class="btn btn--ghost btn--sm" type="button" id="scan-torch" hidden>${icon('bolt', 15)} Flash</button>
          <button class="btn btn--ghost btn--sm" type="button" id="scan-photo">${icon('image', 15)} Use a photo</button>
          <input id="scan-photo-input" type="file" accept="image/*" hidden />
        </div>
        <form class="scan-manual" id="scan-manual" novalidate>
          <label class="field field--wide">
            <span class="field__label">Or enter the barcode number</span>
            <div class="scan-manual__row">
              <input class="field__input" id="scan-code" type="text" inputmode="numeric" autocomplete="off" spellcheck="false" maxlength="20" placeholder="0123456789012" aria-describedby="scan-error" />
              <button class="btn btn--primary" type="submit">Find</button>
            </div>
          </label>
          <p class="scan-error" id="scan-error" role="alert"></p>
        </form>
        <p class="fine fine--dim scan-privacy">${icon('info', 14)} Codes stay here. Online lookup is optional and sends only the barcode.</p>
      </div>
    </div>`;

  const stage = must<HTMLElement>(panel, '#scan-stage');
  const video = must<HTMLVideoElement>(panel, '#scan-video');
  const placeholder = must<HTMLElement>(panel, '#scan-placeholder');
  const status = must<HTMLElement>(panel, '#scan-status');
  const manual = must<HTMLFormElement>(panel, '#scan-manual');
  const codeInput = must<HTMLInputElement>(panel, '#scan-code');
  const error = must<HTMLElement>(panel, '#scan-error');
  const torch = must<HTMLButtonElement>(panel, '#scan-torch');
  const photo = must<HTMLButtonElement>(panel, '#scan-photo');
  const photoInput = must<HTMLInputElement>(panel, '#scan-photo-input');

  photo.hidden = !hasDetector;
  photoInput.hidden = true;

  function setStatus(message: string, warning = false): void {
    status.textContent = message;
    status.classList.toggle('is-warn', warning);
  }

  function cameraFallback(message: string): void {
    if (closed) return;
    video.hidden = true;
    placeholder.hidden = false;
    torch.hidden = true;
    stage.classList.add('is-off');
    setStatus(message, true);
    codeInput.focus();
  }

  function stopCamera(): void {
    stopped = true;
    cameraToken += 1;
    fallbackControls?.stop();
    fallbackControls = null;
    window.clearTimeout(timer);
    timer = 0;
    detecting = false;
    if (stream) {
      for (const track of stream.getTracks()) track.stop();
      stream = null;
    }
    if (video.srcObject) video.srcObject = null;
  }

  async function loadFallbackReader(): Promise<FallbackReader | null> {
    if (!fallbackReader) {
      fallbackReader = import('@zxing/browser')
        .then(
          ({ BrowserMultiFormatOneDReader }) =>
            new BrowserMultiFormatOneDReader(undefined, {
              delayBetweenScanAttempts: 180,
              delayBetweenScanSuccess: 500,
              tryPlayVideoTimeout: 3000,
            }) as unknown as FallbackReader
        )
        .catch(() => {
          fallbackReader = null;
          return null;
        });
    }
    return fallbackReader;
  }

  async function startFallback(token: number): Promise<boolean> {
    // The fallback decodes the live video only; the photo path is native-only.
    photo.hidden = true;
    setStatus('Preparing scanner…');
    const reader = await loadFallbackReader();
    if (!reader || closed || token !== cameraToken) return false;
    stopped = false;
    setStatus('Hold the barcode inside the frame');
    try {
      const controls = await reader.decodeFromVideoElement(video, (result) => {
        if (!result || stopped || closed) return;
        const text = result.getText();
        if (text) handleDetected(text);
      });
      if (closed || stopped || token !== cameraToken) {
        controls.stop();
        return false;
      }
      fallbackControls = controls;
      return true;
    } catch {
      return false;
    }
  }

  async function makeDetector(): Promise<BarcodeDetectorLike | null> {
    if (!Detector) return null;
    try {
      const supported = (await Detector.getSupportedFormats?.()) ?? [];
      const wanted = ['ean_13', 'ean_8', 'upc_a', 'upc_e'];
      const formats = supported.length ? wanted.filter((item) => supported.includes(item)) : wanted;
      return new Detector(formats.length ? { formats } : undefined);
    } catch {
      try {
        return new Detector();
      } catch {
        return null;
      }
    }
  }

  function setupTorch(track: MediaStreamTrack): void {
    const capabilities = track.getCapabilities?.() as
      | (MediaTrackCapabilities & { torch?: boolean })
      | undefined;
    if (!capabilities?.torch) {
      torch.hidden = true;
      return;
    }
    torch.hidden = false;
    torch.setAttribute('aria-pressed', 'false');
    torch.onclick = async () => {
      try {
        torchOn = !torchOn;
        await track.applyConstraints({
          advanced: [{ torch: torchOn }],
        } as unknown as MediaTrackConstraints);
        torch.classList.toggle('is-on', torchOn);
        torch.setAttribute('aria-pressed', String(torchOn));
      } catch {
        torch.hidden = true;
      }
    };
  }

  async function scanFrame(): Promise<void> {
    if (stopped || closed || !detector) return;
    if (!detecting && video.readyState >= 2) {
      detecting = true;
      try {
        const found = await detector.detect(video);
        detecting = false;
        if (stopped || closed) return;
        if (found.length) {
          handleDetected(found[0].rawValue);
          return;
        }
      } catch {
        detecting = false;
      }
    }
    timer = window.setTimeout(() => void scanFrame(), 180);
  }

  async function startCamera(): Promise<void> {
    if (closed) return;
    if (!hasCamera) {
      cameraFallback('No camera access in this browser.');
      return;
    }

    const token = ++cameraToken;
    video.hidden = false;
    placeholder.hidden = true;
    setStatus('Starting camera…');
    try {
      const next = await navigator.mediaDevices.getUserMedia({
        audio: false,
        video: {
          facingMode: { ideal: 'environment' },
          width: { ideal: 1280 },
          height: { ideal: 720 },
        },
      });
      if (closed || token !== cameraToken) {
        for (const track of next.getTracks()) track.stop();
        return;
      }
      stream = next;
      video.srcObject = next;
      await video.play().catch(() => undefined);
      if (closed || token !== cameraToken) {
        stopCamera();
        return;
      }

      if (hasDetector) {
        detector = await makeDetector();
        if (closed || token !== cameraToken) {
          stopCamera();
          return;
        }
      }

      const track = next.getVideoTracks()[0];
      if (track) setupTorch(track);

      if (detector) {
        stopped = false;
        setStatus('Hold the barcode inside the frame');
        void scanFrame();
        return;
      }

      const fallbackStarted = await startFallback(token);
      if (closed || token !== cameraToken) return;
      if (!fallbackStarted) {
        stopCamera();
        cameraFallback('Barcode scanner could not load. Enter the number below.');
      }
    } catch (reason) {
      if (closed) return;
      // A failure after getUserMedia succeeded must not leave a live camera.
      stopCamera();
      const denied = reason instanceof DOMException && reason.name === 'NotAllowedError';
      const missing = reason instanceof DOMException && reason.name === 'NotFoundError';
      cameraFallback(
        denied
          ? 'Camera permission was declined.'
          : missing
            ? 'No camera is available.'
            : 'The camera could not start.'
      );
    }
  }

  function handleDetected(raw: string): void {
    if (closed) return;
    const code = normalizeBarcode(raw);
    if (!code) {
      if (raw !== lastInvalid) {
        lastInvalid = raw;
        setStatus('That code is not a valid GTIN. Try the number below.', true);
      }
      return;
    }
    navigator.vibrate?.(20);
    stopCamera();
    resolveCode(code);
  }

  function resolveCode(code: string): void {
    const food = lookupBarcode(code);
    if (food) {
      close();
      toast(`Matched ${food.name}`);
      options.onFood(food.id, code);
      return;
    }
    openLabelForm(code);
  }

  function openLabelForm(code: string): void {
    close();
    void import('./foods')
      .then(({ openFoodsSheet }) => {
        openFoodsSheet({
          barcode: code,
          lookupProduct: options.lookupProduct,
          onComplete: (food) => options.onFood(food.id, code),
        });
      })
      .catch(() => toast('The food form could not open'));
  }

  manual.addEventListener('submit', (event) => {
    event.preventDefault();
    const code = normalizeBarcode(codeInput.value);
    if (!code) {
      error.textContent = 'Check the digits. Use the 8–14 digit number under the barcode.';
      codeInput.focus();
      codeInput.select();
      return;
    }
    error.textContent = '';
    stopCamera();
    resolveCode(code);
  });

  photo.addEventListener('click', () => photoInput.click());

  photoInput.addEventListener('change', () => {
    const file = photoInput.files?.[0];
    photoInput.value = '';
    if (!file) return;
    setStatus('Reading photo…');
    void (async () => {
      try {
        const bitmap = await createImageBitmap(file);
        if (closed) {
          bitmap.close();
          return;
        }
        const reader = detector ?? (await makeDetector());
        const found = await reader?.detect(bitmap);
        bitmap.close();
        if (closed) return;
        if (found?.length) {
          navigator.vibrate?.(20);
          handleDetected(found[0].rawValue);
        } else {
          setStatus('No barcode found in that photo. Try again.', true);
        }
      } catch {
        if (!closed) setStatus('That photo could not be read. Try again.', true);
      }
    })();
  });

  codeInput.addEventListener('input', () => {
    error.textContent = '';
  });

  if (hasCamera) {
    void startCamera();
  } else {
    cameraFallback('No camera access in this browser.');
  }
}
