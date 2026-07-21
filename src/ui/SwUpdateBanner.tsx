import { useState, useEffect } from 'react';
import { applyUpdate } from '../pwa/registerSw';

/**
 * Banner shown when a new version of Floor Plannito is available.
 *
 * Relies on the `sw-update` custom event dispatched from main.tsx
 * when the service worker detects an update.
 */
export function SwUpdateBanner() {
  const [visible, setVisible] = useState(false);

  useEffect(() => {
    const handler = () => setVisible(true);
    window.addEventListener('sw-update', handler);
    return () => window.removeEventListener('sw-update', handler);
  }, []);

  if (!visible) return null;

  return (
    <aside className="sw-update-banner" role="status">
      <span>A new version of Floor Plannito is available.</span>
      <button
        className="button button--small"
        onClick={() => {
          applyUpdate();
        }}
      >
        Reload to update
      </button>
      <button
        className="button button--small button--ghost"
        onClick={() => setVisible(false)}
        aria-label="Dismiss"
      >
        Later
      </button>
    </aside>
  );
}
