/** Small DOM helpers. No framework, no virtual DOM. */

const PATHS = {
  plus: '<path d="M12 5v14M5 12h14"/>',
  minus: '<path d="M5 12h14"/>',
  left: '<path d="M15 18l-6-6 6-6"/>',
  right: '<path d="M9 6l6 6-6 6"/>',
  up: '<path d="M12 19V5M5.5 11.5L12 5l6.5 6.5"/>',
  down: '<path d="M12 5v14M5.5 12.5L12 19l6.5-6.5"/>',
  close: '<path d="M6 6l12 12M18 6L6 18"/>',
  search: '<circle cx="11" cy="11" r="7"/><path d="M20 20l-4.2-4.2"/>',
  trash: '<path d="M4 7h16M9 7V4.5h6V7M6.5 7l1 12.5h9l1-12.5"/>',
  star: '<path d="M12 3.6l2.6 5.4 5.9.8-4.3 4.1 1.1 5.9-5.3-2.9-5.3 2.9 1.1-5.9L3.5 9.8l5.9-.8z"/>',
  flame: '<path d="M12 3c3.2 3.1 5 5.6 5 8.5A5 5 0 0 1 7 11.5c0-1.6.6-2.8 1.5-4"/><path d="M12 20a2.6 2.6 0 0 1-2.6-2.6c0-1.6 2.6-4 2.6-4s2.6 2.4 2.6 4A2.6 2.6 0 0 1 12 20z"/>',
  activity: '<path d="M3 12h4l2.5-7 4 14 2.5-7h5"/>',
  scale: '<rect x="3.5" y="4" width="17" height="16" rx="3"/><path d="M8.5 10a4.5 4.5 0 0 1 7 0"/><path d="M12 10l1.8-2"/>',
  check: '<path d="M20 6L9 17l-5-5"/>',
  download: '<path d="M12 3v12M7.5 10.5L12 15l4.5-4.5M4 20.5h16"/>',
  upload: '<path d="M12 16V4M7.5 8.5L12 4l4.5 4.5M4 20.5h16"/>',
  chart: '<path d="M4 20V11M10 20V4M16 20v-6M22 20H2"/>',
  sliders: '<path d="M4 7h9M17 7h3M4 17h3M11 17h9"/><circle cx="15" cy="7" r="2"/><circle cx="9" cy="17" r="2"/>',
  info: '<circle cx="12" cy="12" r="8.5"/><path d="M12 11v5M12 8h.01"/>',
  undo: '<path d="M4 9h10a5 5 0 0 1 0 10H8"/><path d="M8 5L4 9l4 4"/>',
  arrow: '<path d="M5 12h14M13 6l6 6-6 6"/>',
  edit: '<path d="M4 20h4L19 9l-4-4L4 16v4z"/><path d="M13.5 6.5l4 4"/>',
  bolt: '<path d="M13 2.5L4.5 13.5H11l-1 8 8.5-11H12z"/>',
  calendar: '<rect x="3.5" y="5" width="17" height="16" rx="3"/><path d="M8 3v4M16 3v4M3.5 10h17"/>',
  dumbbell: '<path d="M6.5 8v8M17.5 8v8M3.5 10v4M20.5 10v4M6.5 12h11"/>',
  drop: '<path d="M12 3.5c3.4 3.7 5.5 6.4 5.5 9.2A5.5 5.5 0 0 1 6.5 12.7c0-2.8 2.1-5.5 5.5-9.2z"/>',
  timer: '<circle cx="12" cy="13" r="7.5"/><path d="M12 9v4l2.5 2M9 2.5h6"/>',
  ruler: '<rect x="2.5" y="8" width="19" height="8" rx="2"/><path d="M7 8v3M11 8v4M15 8v3M19 8v4"/>',
  list: '<path d="M9 6h11M9 12h11M9 18h11"/><path d="M4 6h.01M4 12h.01M4 18h.01"/>',
  copy: '<rect x="8" y="8" width="12" height="12" rx="2"/><path d="M16 8V5a1 1 0 0 0-1-1H5a1 1 0 0 0-1 1v10a1 1 0 0 0 1 1h3"/>',
  more: '<circle cx="5" cy="12" r="1"/><circle cx="12" cy="12" r="1"/><circle cx="19" cy="12" r="1"/>',
  barcode: '<path d="M3 6v12M6 6v12M10 6v9M13 6v12M17 6v9M20 6v12"/>',
  camera: '<path d="M4 8.5h3l1.5-2h7l1.5 2h3v10H4z"/><circle cx="12" cy="13" r="3"/>',
  image: '<rect x="3.5" y="4.5" width="17" height="15" rx="2"/><circle cx="9" cy="10" r="1.5"/><path d="M5 17l4.5-4 3 2.5 2.5-2 4 3.5"/>',
  note: '<path d="M5 4h14v16H5z"/><path d="M8.5 9h7M8.5 13h7M8.5 17h4"/>',
} as const;

export type IconName = keyof typeof PATHS;

/** Query that throws instead of returning null: for markup we just created. */
export function must<T extends Element>(root: ParentNode, selector: string): T {
  const element = root.querySelector<T>(selector);
  if (!element) throw new Error(`Missing element: ${selector}`);
  return element;
}

export function icon(name: IconName, size = 20): string {
  return `<svg class="icon" width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${PATHS[name]}</svg>`;
}

/* ----------------------------------------------------------------- toast -- */

let toastElement: HTMLDivElement | null = null;
let toastTimer = 0;

export interface ToastAction {
  label: string;
  run: () => void;
}

export function toast(message: string, action?: ToastAction): void {
  if (!toastElement || toastElement.ownerDocument !== document || !toastElement.isConnected) {
    clearTimeout(toastTimer);
    toastElement = document.createElement('div');
    toastElement.className = 'toast';
    toastElement.setAttribute('role', 'status');
    toastElement.setAttribute('aria-live', 'polite');
    document.body.append(toastElement);
  }
  const element = toastElement;
  element.replaceChildren();

  const text = document.createElement('span');
  text.className = 'toast__msg';
  text.textContent = message;
  element.append(text);

  if (action) {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'toast__action';
    button.textContent = action.label;
    button.addEventListener('click', () => {
      action.run();
      element.classList.remove('is-on');
      clearTimeout(toastTimer);
    });
    element.append(button);
  }

  element.classList.add('is-on');
  clearTimeout(toastTimer);
  toastTimer = window.setTimeout(
    () => element.classList.remove('is-on'),
    action ? 5200 : 2600
  );
}

/* ----------------------------------------------------------------- sheet -- */

export interface Sheet {
  dialog: HTMLDialogElement;
  panel: HTMLElement;
  close: () => void;
}

/**
 * Modal sheet built on <dialog>: native focus trapping, Escape handling and
 * backdrop semantics, styled as a bottom sheet on phones and a panel on desktop.
 */
let openSheets = 0;

export function openSheet(options: {
  label: string;
  className?: string;
  onClose?: () => void;
  /** Return false to keep the sheet open (for unsaved drafts). */
  beforeClose?: () => boolean | Promise<boolean>;
}): Sheet {
  // Self-heal: some embedded Chromium builds never dispatch the dialog `close`
  // event, so closed sheets must not be allowed to accumulate or leave the
  // document scroll-locked.
  document.querySelectorAll('dialog.sheet:not([open])').forEach((stale) => stale.remove());

  const previouslyFocused = document.activeElement as HTMLElement | null;
  const dialog = document.createElement('dialog');
  dialog.className = `sheet ${options.className ?? ''}`.trim();
  dialog.setAttribute('aria-label', options.label);

  const panel = document.createElement('div');
  panel.className = 'sheet__panel';
  dialog.append(panel);
  document.body.append(dialog);

  let cleaned = false;
  const cleanup = () => {
    if (cleaned) return;
    cleaned = true;
    openSheets = Math.max(0, openSheets - 1);
    if (openSheets === 0) document.documentElement.classList.remove('is-locked');
    if (dialog.parentNode) dialog.remove();
    options.onClose?.();
    previouslyFocused?.focus?.();
  };

  const close = () => {
    if (dialog.open) {
      try {
        dialog.close();
      } catch {
        /* already closed */
      }
    }
    cleanup();
  };

  // User-initiated closes can be vetoed (for example by an unsaved recipe).
  // Programmatic close() stays synchronous and always closes.
  let closePending = false;
  const requestClose = async (): Promise<void> => {
    if (closePending) return;
    closePending = true;
    try {
      if (options.beforeClose && !(await options.beforeClose())) {
        closePending = false;
        return;
      }
    } catch {
      closePending = false;
      return;
    }
    close();
  };

  dialog.addEventListener('click', (event) => {
    const target = event.target as HTMLElement;
    if (target === dialog || target.closest('[data-close]')) void requestClose();
  });
  // Escape must work even where the native `cancel`/`close` events do not fire.
  dialog.addEventListener('keydown', (event) => {
    if (event.key !== 'Escape') return;
    event.preventDefault();
    event.stopPropagation();
    void requestClose();
  });
  dialog.addEventListener('cancel', (event) => {
    event.preventDefault();
    void requestClose();
  });
  dialog.addEventListener('close', cleanup);

  openSheets = document.querySelectorAll('dialog[open]').length + 1;
  document.documentElement.classList.add('is-locked');
  dialog.showModal();
  return { dialog, panel, close };
}

/* --------------------------------------------------------------- confirm -- */

/** Replace window.confirm with something that matches the app. */
export function confirmSheet(options: {
  title: string;
  body: string;
  confirm: string;
  danger?: boolean;
}): Promise<boolean> {
  return new Promise((resolve) => {
    let settled = false;
    const { panel, close } = openSheet({
      label: options.title,
      className: 'sheet--confirm',
      onClose: () => {
        if (!settled) resolve(false);
      },
    });
    panel.innerHTML = `
      <header class="sheet__head">
        <h2 class="sheet__title">${options.title}</h2>
        <button class="iconbtn" type="button" data-close aria-label="Close">${icon('close')}</button>
      </header>
      <div class="sheet__body">
        <p class="sheet__copy">${options.body}</p>
        <div class="row row--end">
          <button class="btn btn--ghost" type="button" data-cancel>Cancel</button>
          <button class="btn ${options.danger ? 'btn--danger' : 'btn--primary'}" type="button" data-ok>${options.confirm}</button>
        </div>
      </div>`;
    panel.querySelector('[data-cancel]')?.addEventListener('click', close);
    panel.querySelector('[data-ok]')?.addEventListener('click', () => {
      settled = true;
      close();
      resolve(true);
    });
  });
}
