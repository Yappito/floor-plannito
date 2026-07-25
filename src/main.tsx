import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import App from './app/App';
import { registerSw } from './pwa/registerSw';
import './styles.css';

const root = createRoot(document.getElementById('root')!);
if (import.meta.env.VITE_PERFORMANCE_HARNESS === '1') {
  void import('./performance/PerformanceHarness').then(({ PerformanceHarness }) => root.render(<PerformanceHarness />));
} else {
  root.render(<StrictMode><App /></StrictMode>);
}

// Register the PWA service worker after the app is mounted.
// This is feature-detected and does nothing in environments without SW support.
// The SW uses a versioned same-origin cache; no project data passes through it.
// See src/pwa/registerSw.ts and public/sw.js for design rationale (D-024).
if (import.meta.env.VITE_PERFORMANCE_HARNESS !== '1') {
  registerSw((status) => {
    if (status.kind === 'update-available') {
      // Dispatch a custom event so React components can react.
      window.dispatchEvent(new CustomEvent('sw-update'));
    }
  });
}
