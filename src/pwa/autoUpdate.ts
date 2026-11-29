const POLL_INTERVAL_MS = 5 * 60 * 1000;

export interface AutoUpdateController {
  onControllerChange: () => void;
  setReloadBlocked: (blocked: boolean) => void;
  flushPendingUpdate: () => boolean;
  isPending: () => boolean;
}

/**
 * Pure state machine for smart PWA auto-reloads:
 * reloads immediately when unblocked (Map, Zen, Wordle),
 * and defers until the next safe boundary when mid-Saga-level.
 */
export function createAutoUpdateController(
  reload: () => void,
  hadInitialController: boolean,
): AutoUpdateController {
  let hadController = hadInitialController;
  let reloadBlocked = false;
  let pendingReload = false;
  let reloading = false;

  const triggerReload = (): boolean => {
    if (reloading) return false;
    reloading = true;
    pendingReload = false;
    reload();
    return true;
  };

  return {
    onControllerChange: () => {
      if (!hadController) {
        hadController = true;
        return;
      }
      if (reloadBlocked) {
        pendingReload = true;
        return;
      }
      triggerReload();
    },
    setReloadBlocked: (blocked: boolean) => {
      reloadBlocked = blocked;
      if (!blocked && pendingReload) {
        triggerReload();
      }
    },
    flushPendingUpdate: () => {
      if (!pendingReload) return false;
      return triggerReload();
    },
    isPending: () => pendingReload,
  };
}

let singleton: AutoUpdateController | null = null;
let initialized = false;

export function initAutoUpdate(): void {
  if (initialized || typeof window === 'undefined' || !('serviceWorker' in navigator)) return;
  initialized = true;

  const base = import.meta.env.BASE_URL || '/';
  const swUrl = `${base}sw.js`;

  singleton = createAutoUpdateController(
    () => window.location.reload(),
    Boolean(navigator.serviceWorker.controller),
  );

  navigator.serviceWorker.addEventListener('controllerchange', () => {
    singleton?.onControllerChange();
  });

  const checkForUpdate = () => {
    navigator.serviceWorker
      .getRegistration(base)
      .then((reg) => reg?.update())
      .catch(() => undefined);
  };

  const register = () => {
    navigator.serviceWorker
      .register(swUrl, { scope: base, updateViaCache: 'none' })
      .then((reg) => reg.update().catch(() => undefined))
      .catch(() => undefined);
  };

  if (document.readyState === 'complete') register();
  else window.addEventListener('load', register, { once: true });

  window.addEventListener('pageshow', checkForUpdate);
  window.addEventListener('online', checkForUpdate);
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') checkForUpdate();
  });

  window.setInterval(() => {
    if (document.visibilityState === 'visible') checkForUpdate();
  }, POLL_INTERVAL_MS);
}

export function setAutoReloadBlocked(blocked: boolean): void {
  singleton?.setReloadBlocked(blocked);
}

export function flushPendingAppUpdate(): boolean {
  return singleton?.flushPendingUpdate() ?? false;
}
