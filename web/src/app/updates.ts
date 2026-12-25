/** The slice of the browser that keeping up to date needs; the real one is [browserEnvironment]. */
export interface UpdateEnvironment {
  /** Calls [listener] each time the app comes back (on screen, into focus, out of the page cache, or online), with how long it was off screen. */
  onReturn(listener: (awayMs: number) => void): void;
  /** True while a reload would interrupt something: a workout under way or an open window. */
  busy(): boolean;
  /** True while a service worker controls the page: false on the very first visit. */
  readonly controlled: boolean;
  /** Calls [listener] each time another service worker takes control of the page. */
  onControllerChange(listener: () => void): void;
  /** Calls [listener] every [ms] milliseconds. */
  every(ms: number, listener: () => void): void;
  reload(): void;
}

const HOUR_MS = 60 * 60 * 1000;
/** Longer than picking a photo or copying text from another app takes, so a form is not lost to an update. */
const LONG_AWAY_MS = 5 * 60 * 1000;

/**
 * Keeps an open app current. A new version is looked for as the app starts, whenever it comes
 * back (installed apps are often resumed, not started, and stay open for days) and every hour.
 * A version found waits, so it never interrupts: [takeOver] lets it in as the app starts, or when
 * the app comes back after a while and is not busy. The page then reloads once to run it. Workbox's
 * own reload covers this too, but it only fires for workers this page saw being installed:
 * reloading when control changes, as long as the page already had a worker (a first visit has
 * nothing to replace), does not depend on that.
 */
export const keepUpToDate = (check: () => void, takeOver: () => void, env: UpdateEnvironment): void => {
  check();
  env.onReturn((awayMs) => {
    if (awayMs >= LONG_AWAY_MS && !env.busy()) takeOver();
    check();
  });
  env.every(HOUR_MS, check);
  if (!env.controlled) return;
  let reloading = false;
  env.onControllerChange(() => {
    if (reloading) return;
    reloading = true;
    env.reload();
  });
  takeOver();
};

export const browserEnvironment = (): UpdateEnvironment => ({
  onReturn: (listener) => {
    let hiddenAt: number | null = null;
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState !== 'visible') {
        hiddenAt = Date.now();
        return;
      }
      const awayMs = hiddenAt === null ? 0 : Date.now() - hiddenAt;
      hiddenAt = null;
      listener(awayMs);
    });
    for (const event of ['focus', 'pageshow', 'online'] as const) window.addEventListener(event, () => listener(0));
  },
  busy: () => document.querySelector('[role="dialog"], .stopwatch.running, .rest-timer') !== null,
  controlled: navigator.serviceWorker?.controller != null,
  onControllerChange: (listener) => navigator.serviceWorker?.addEventListener('controllerchange', listener),
  every: (ms, listener) => void setInterval(listener, ms),
  reload: () => window.location.reload(),
});
