import './styles.css';
// Capture the Android install prompt at boot; it can fire before Settings loads.
import './lib/install';
import { flush, load, readMirror, requestPersistence } from './lib/db';
import { todayKey } from './lib/date';
import { getState, hydrate, hydrateMirror, subscribe, type Meal } from './lib/store';
import { applyTheme } from './lib/theme';
import { autoBackupWarning, type BackupWarning } from './lib/backup-health';
import { releaseCharts } from './ui/charts';
import { openFoodSheet, openOnboarding } from './ui/actions';
import { icon, toast } from './ui/dom';
import { isTab, preloadRoute, type Tab } from './ui/routes';
import { renderToday } from './views/today';

const appRoot = document.getElementById('app');
if (!appRoot) throw new Error('App root missing');
const app: HTMLElement = appRoot;

let tab: Tab = 'today';
let viewDate = todayKey();
let planDate = todayKey();
let range: 7 | 30 = 7;
let autoBackupNotice: BackupWarning | null = null;
let autoBackupTimer = 0;

function readTab(): Tab {
  const raw = location.hash.replace(/^#\/?/, '');
  return isTab(raw) ? raw : 'today';
}

function mealForNow(): Meal {
  const hour = new Date().getHours();
  if (hour < 11) return 'breakfast';
  if (hour < 15) return 'lunch';
  if (hour < 21) return 'dinner';
  return 'snack';
}

function shellMarkup(): string {
  return `
    <button class="btn btn--primary skip-link" type="button" data-skip>Skip to content</button>
    <div class="shell">
      <aside class="rail" aria-label="Primary">
        <a class="rail__brand" href="#today">FUEL<span>.</span></a>
        <nav class="rail__nav">
          <a class="rail__link" href="#today" data-tab="today">${icon('chart', 18)} Today</a>
          <a class="rail__link" href="#plan" data-tab="plan">${icon('calendar', 18)} Plan</a>
          <a class="rail__link" href="#train" data-tab="train">${icon('dumbbell', 18)} Train</a>
          <a class="rail__link" href="#progress" data-tab="progress">${icon('activity', 18)} Progress</a>
          <a class="rail__link" href="#settings" data-tab="settings">${icon('sliders', 18)} Settings</a>
        </nav>
        <button class="btn btn--primary rail__cta" type="button" id="rail-log">${icon('plus', 18)} Log food</button>
        <p class="rail__foot"><i class="dot"></i> Offline · on device</p>
      </aside>

      <main class="content" id="main" tabindex="-1">
        <div class="topbar">
          <a class="topbar__brand" href="#today">FUEL<span>.</span></a>
          <span class="pill"><i class="dot"></i> on device</span>
        </div>
        <div id="view" class="view"></div>
      </main>

      <nav class="tabbar" aria-label="Primary">
        <a class="tabbar__btn" href="#today" data-tab="today">${icon('chart', 21)}<span>Today</span></a>
        <a class="tabbar__btn" href="#plan" data-tab="plan">${icon('calendar', 21)}<span>Plan</span></a>
        <a class="tabbar__btn" href="#train" data-tab="train">${icon('dumbbell', 21)}<span>Train</span></a>
        <a class="tabbar__btn" href="#progress" data-tab="progress">${icon('activity', 21)}<span>Progress</span></a>
        <a class="tabbar__btn" href="#settings" data-tab="settings">${icon('sliders', 21)}<span>Settings</span></a>
      </nav>
    </div>`;
}

function paintNav(): void {
  document.querySelectorAll<HTMLAnchorElement>('[data-tab]').forEach((link) => {
    const active = link.dataset.tab === tab;
    link.classList.toggle('is-on', active);
    if (active) link.setAttribute('aria-current', 'page');
    else link.removeAttribute('aria-current');
  });
}

let renderToken = 0;
let firstViewReady = false;

async function renderApp(): Promise<void> {
  const view = app.querySelector<HTMLElement>('#view');
  if (!view) return;
  const token = ++renderToken;
  view.setAttribute('aria-busy', 'true');
  releaseCharts();
  // Highlight the destination immediately; the view follows once its chunk is
  // available (already cached after the first visit).
  paintNav();
  try {
    if (tab === 'today') {
      renderToday(
        view,
        viewDate,
        (next) => {
          viewDate = next;
          void renderApp();
        },
        autoBackupNotice
      );
    } else if (tab === 'plan') {
      const { renderPlan } = await import('./views/plan');
      if (token !== renderToken) return;
      renderPlan(view, planDate, (next) => {
        planDate = next;
        void renderApp();
      });
    } else if (tab === 'train') {
      const { renderTrain } = await import('./views/train');
      if (token !== renderToken) return;
      renderTrain(view);
    } else if (tab === 'progress') {
      const { renderProgress } = await import('./views/progress');
      if (token !== renderToken) return;
      renderProgress(view, range, (next) => {
        range = next;
        void renderApp();
      });
    } else {
      const { renderSettings } = await import('./views/settings');
      if (token !== renderToken) return;
      renderSettings(view);
    }
  } catch (error) {
    if (token !== renderToken) return;
    console.error('Render failed', error);
    view.innerHTML = errorMarkup(
      'Something went wrong rendering this screen',
      'Fuel could not load this screen. Your data is safe on this device.',
      true
    );
    view.querySelector<HTMLButtonElement>('[data-retry]')?.addEventListener('click', () => {
      void renderApp();
    });
    view.querySelector<HTMLButtonElement>('[data-reload]')?.addEventListener('click', () => {
      location.reload();
    });
  }
  if (token !== renderToken) return;
  view.removeAttribute('aria-busy');
  paintNav();
  if (!firstViewReady) {
    firstViewReady = true;
    document.getElementById('boot')?.remove();
    markReady();
  }
}

function openLog(): void {
  if (document.querySelector('dialog[open]')) return;
  const date = tab === 'today' ? viewDate : todayKey();
  openFoodSheet({ date, meal: mealForNow() });
}

/** Record the moment the first screen exists. Shown in Settings → Engine. */
function markReady(): void {
  try {
    performance.mark('fuel-ready');
    performance.measure('fuel-ready', 'navigationStart', 'fuel-ready');
  } catch {
    /* no Performance API: the diagnostics row falls back to load timing */
  }
}

function startUi(): void {
  app.innerHTML = shellMarkup();
  document.documentElement.classList.remove('is-locked');
  void renderApp();

  document.getElementById('rail-log')?.addEventListener('click', openLog);

  document.querySelector('[data-skip]')?.addEventListener('click', () => {
    const main = document.getElementById('main');
    main?.focus({ preventScroll: true });
    main?.scrollIntoView({ block: 'start' });
  });

  for (const link of document.querySelectorAll<HTMLElement>('[data-tab]')) {
    const next = link.dataset.tab;
    if (!isTab(next)) continue;
    for (const event of ['pointerenter', 'pointerdown', 'focus'] as const) {
      link.addEventListener(event, () => preloadRoute(next), { once: true });
    }
  }

  subscribe(() => void renderApp());

  window.addEventListener('hashchange', () => {
    tab = readTab();
    normalizeHash();
    window.scrollTo(0, 0);
    void renderApp();
  });

  document.addEventListener('keydown', (event) => {
    if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'k') {
      event.preventDefault();
      openLog();
    }
  });

  window.addEventListener('pagehide', flush);
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') flush();
  });

  // Optional automatic folder backup. Load after the first screen so the
  // startup bundle stays small; the module restores a stored folder itself.
  window.setTimeout(() => {
    void import('./lib/auto-backup')
      .then(({ initAutoBackup, subscribeAutoBackup, autoBackupStatus }) => {
        // A successful background write is silent so it does not rebuild the
        // current screen. The visible exceptions are Today's backup nudge and
        // a failed, paused or stale automatic backup, which must not stay
        // hidden in Settings.
        const refresh = (): void => {
          const next = autoBackupWarning(autoBackupStatus());
          const changed = JSON.stringify(next) !== JSON.stringify(autoBackupNotice);
          autoBackupNotice = next;
          if (tab === 'today' && changed) {
            void renderApp();
          } else if (document.querySelector('[data-nudge]')) {
            void renderApp();
          }
        };
        subscribeAutoBackup(refresh);
        // A stale backup ages while the tab stays open. One timer, not one per
        // status change.
        if (!autoBackupTimer) {
          autoBackupTimer = window.setInterval(() => {
            const next = autoBackupWarning(autoBackupStatus());
            if (JSON.stringify(next) === JSON.stringify(autoBackupNotice)) return;
            autoBackupNotice = next;
            if (tab === 'today') void renderApp();
          }, 3_600_000);
        }
        return initAutoBackup().then(refresh);
      })
      .catch(() => undefined);
  }, 500);

  if (!getState().onboarded) openOnboarding();

  // Best effort: ask the browser not to evict the diary under storage pressure.
  // Deferred, because requesting persistence at boot queues it ahead of the
  // service-worker install and can stall the offline precache for tens of
  // seconds. Settings also asks when it needs the answer.
  window.setTimeout(() => void requestPersistence(), 2_000);

  if (import.meta.env.PROD && 'serviceWorker' in navigator) {
    let reported = false;
    const register = () => {
      navigator.serviceWorker
        .register('/sw.js')
        .then((registration) => {
          let offered = false;
          let reloading = false;
          let updateTimer = 0;
          let updateWorker: ServiceWorker | null = null;
          const reloadNow = (): void => {
            if (!reloading) return;
            reloading = false;
            window.clearTimeout(updateTimer);
            location.reload();
          };
          navigator.serviceWorker.addEventListener('controllerchange', reloadNow);
          navigator.serviceWorker.addEventListener('message', (event) => {
            if (event.data?.type !== 'UPDATE_BLOCKED') return;
            // Another Fuel window is still on the old chunks. Keep the old
            // worker serving both tabs instead of half-breaking the other one.
            reloading = false;
            window.clearTimeout(updateTimer);
            toast('Close other Fuel tabs, then retry.', {
              label: 'Retry',
              run: () => {
                if (updateWorker) startUpdate(updateWorker);
              },
            });
          });
          const startUpdate = (worker: ServiceWorker): void => {
            if (reloading) return;
            reloading = true;
            // Reload only after the new worker is actually active. Reloading
            // on a short timer can race activation and serve the old shell
            // once more, leaving the page one version behind.
            worker.addEventListener('statechange', () => {
              if (worker.state === 'activated') reloadNow();
            });
            worker.postMessage({ type: 'SKIP_WAITING' });
            updateTimer = window.setTimeout(() => {
              if (!reloading) return;
              if (worker.state === 'activated' || registration.active === worker) {
                reloadNow();
              } else {
                // Keep listening for the eventual activation; do not reload
                // into the old shell while the new worker is still installing.
                toast('The update is still installing.', {
                  label: 'Reload anyway',
                  run: () => {
                    if (!reloading) return;
                    reloading = false;
                    window.clearTimeout(updateTimer);
                    location.reload();
                  },
                });
              }
            }, 4_000);
          };
          const offer = (worker: ServiceWorker | null) => {
            // An update can wait forever in an installed app that is never
            // closed. Give the user a one-tap handoff instead.
            if (offered || !worker || !navigator.serviceWorker.controller) return;
            offered = true;
            updateWorker = worker;
            toast('A new version of Fuel is ready.', {
              label: 'Reload',
              run: () => startUpdate(worker),
            });
          };
          const watch = (worker: ServiceWorker | null) => {
            if (!worker) return;
            worker.addEventListener('statechange', () => {
              if (worker.state === 'installed') offer(worker);
            });
          };
          if (registration.waiting) offer(registration.waiting);
          if (registration.installing) watch(registration.installing);
          registration.addEventListener('updatefound', () => watch(registration.installing));
          const check = () => {
            if (document.visibilityState === 'visible') {
              void registration.update().catch(() => undefined);
            }
          };
          // Catch an update that was already being fetched when this page booted.
          void registration.update().catch(() => undefined);
          document.addEventListener('visibilitychange', check);
          window.addEventListener('online', check);
        })
        .catch((error: unknown) => {
          // Offline caching is a bonus; the app still works without it. But a
          // failed install that nobody could see is how an earlier release left
          // returning visitors on a dead build, so say it once, in the console.
          if (reported) return;
          reported = true;
          console.warn('Fuel could not install its offline cache', error);
        });
    };
    // Boot can finish after the load event; register immediately in that case.
    if (document.readyState === 'complete') register();
    else window.addEventListener('load', register, { once: true });
  }
}

function normalizeHash(): void {
  if (location.hash === `#${tab}`) return;
  try {
    history.replaceState(null, '', `#${tab}`);
  } catch {
    /* embedded or file:// contexts can refuse history updates */
  }
}

function errorMarkup(title: string, body: string, retry: boolean): string {
  return `<div class="empty" role="alert">
    <p class="empty__title">${title}</p>
    <p class="empty__body">${body}</p>
    ${retry ? '<button class="btn" type="button" data-retry>Try again</button>' : ''}
    <button class="btn btn--ghost" type="button" data-reload>Reload</button>
  </div>`;
}

function paintBootError(error: unknown): void {
  console.error('Fuel failed to start', error);
  document.getElementById('boot')?.remove();
  app.innerHTML = errorMarkup(
    'Fuel could not start',
    'Your data is still on this device. Reload to try again.',
    false
  );
  app.querySelector('[data-reload]')?.addEventListener('click', () => location.reload());
}

async function boot(): Promise<void> {
  try {
    await bootApp();
  } catch (error) {
    paintBootError(error);
  }
}

async function bootApp(): Promise<void> {
  applyTheme();
  const mirror = readMirror();
  if (mirror) {
    // Render from the synchronous mirror first; IndexedDB reconciles just after.
    hydrateMirror(mirror);
  } else {
    let loaded: unknown = null;
    try {
      loaded = await load();
    } catch (error) {
      console.error('Could not read saved data', error);
    }
    hydrate(loaded);
  }

  tab = readTab();
  normalizeHash();
  startUi();

  if (mirror) {
    try {
      const loaded = await load();
      // The mirror is written synchronously, so it is usually the freshest.
      // If a killed page left IndexedDB newer, replace the view once.
      if ((loaded?.savedAt ?? 0) > (getState().savedAt ?? 0)) hydrateMirror(loaded);
    } catch {
      /* the mirror is already on screen */
    }
  }
}

void boot();
