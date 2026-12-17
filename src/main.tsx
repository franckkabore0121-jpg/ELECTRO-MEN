import { createRoot } from 'react-dom/client';
import App from './App.tsx';
import { ErrorBoundary } from './components/ErrorBoundary.tsx';
import './index.css';
import { initPWAListeners } from './utils/pwa.ts';

initPWAListeners();

const rootElement = document.getElementById('root');
if (rootElement) {
  createRoot(rootElement).render(
    <ErrorBoundary scope="app">
      <App />
    </ErrorBoundary>
  );
}

if (typeof window !== 'undefined' && 'serviceWorker' in navigator) {
  let hasReloadedForSwUpdate = false;
  const hadActiveController = Boolean(navigator.serviceWorker.controller);

  navigator.serviceWorker.addEventListener('controllerchange', () => {
    if (!hadActiveController || hasReloadedForSwUpdate) return;
    hasReloadedForSwUpdate = true;
    try {
      const lastReload = Number(sessionStorage.getItem('electromen_sw_reload_ts') || '0');
      if (Date.now() - lastReload < 15000) return;
      sessionStorage.setItem('electromen_sw_reload_ts', String(Date.now()));
    } catch {
      // Ignore sessionStorage restrictions
    }
    window.location.reload();
  });

  const registerServiceWorker = () => {
    navigator.serviceWorker
      .register('/sw.js', { scope: '/', updateViaCache: 'none' })
      .then((registration) => {
        if (registration.waiting) {
          registration.waiting.postMessage({ type: 'SKIP_WAITING' });
        }
        registration.addEventListener('updatefound', () => {
          const installingWorker = registration.installing;
          if (!installingWorker) return;
          installingWorker.addEventListener('statechange', () => {
            if (installingWorker.state === 'installed' && navigator.serviceWorker.controller) {
              installingWorker.postMessage({ type: 'SKIP_WAITING' });
            }
          });
        });
        registration.update().catch(() => {});
      })
      .catch(() => {
        // Ignore service worker registration errors in unsupported environments
      });
  };

  if (document.readyState === 'complete') {
    registerServiceWorker();
  } else {
    window.addEventListener('load', registerServiceWorker, { once: true });
  }
}
