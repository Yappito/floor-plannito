/**
 * PWA service worker registration.
 *
 * Design (D-024): feature-detected registration with update notification.
 * The SW itself handles versioned caching with activation cleanup; this
 * module only handles lifecycle registration and update forwarding.
 *
 * Returns an unsubscribe function for clean teardown.
 */

export type SwStatus =
  | { kind: 'unsupported' }
  | { kind: 'registering' }
  | { kind: 'active' }
  | { kind: 'update-available' }
  | { kind: 'error'; message: string };

export type SwUpdateCallback = (status: SwStatus) => void;

let currentSwReg: ServiceWorkerRegistration | null = null;

/** Register the service worker and notify `onUpdate` of status changes. */
export function registerSw(onUpdate: SwUpdateCallback): () => void {
  if (!('serviceWorker' in navigator)) {
    onUpdate({ kind: 'unsupported' });
    return () => {};
  }

  onUpdate({ kind: 'registering' });

  navigator.serviceWorker
    .register('/sw.js', { scope: '/' })
    .then((reg) => {
      currentSwReg = reg;

      // The SW is already controlling the page.
      if (reg.active) {
        onUpdate({ kind: 'active' });
      }

      // Listen for lifecycle changes.
      reg.addEventListener('updatefound', () => {
        const installing = reg.installing;
        if (!installing) return;

        installing.addEventListener('statechange', () => {
          switch (installing.state) {
            case 'installed':
              if (navigator.serviceWorker.controller) {
                // New version available (already have an active SW).
                onUpdate({ kind: 'update-available' });
              } else {
                // First install.
                onUpdate({ kind: 'active' });
              }
              break;
            case 'redundant':
              // The installing SW failed or was replaced.
              break;
          }
        });
      });
    })
    .catch((error: unknown) => {
      const message = error instanceof Error ? error.message : String(error);
      onUpdate({ kind: 'error', message });
    });

  return () => {};
}

/** Enable the new SW and reload the page to show the latest version. */
export function applyUpdate(): void {
  if (currentSwReg && currentSwReg.waiting) {
    currentSwReg.waiting.postMessage({ type: 'SKIP_WAITING' });
    // The SW will skipWaiting and then reload can happen.
    window.location.reload();
  }
}

/** Returns the current registration, if any. */
export function getRegistration(): ServiceWorkerRegistration | null {
  return currentSwReg;
}
