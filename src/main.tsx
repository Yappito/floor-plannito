import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import App from './app/App';
import './styles.css';

const root = createRoot(document.getElementById('root')!);
if (import.meta.env.VITE_PERFORMANCE_HARNESS === '1') {
  void import('./performance/PerformanceHarness').then(({ PerformanceHarness }) => root.render(<PerformanceHarness />));
} else {
  root.render(<StrictMode><App /></StrictMode>);
}
