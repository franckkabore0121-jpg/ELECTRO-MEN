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
  if (import.meta.env.DEV) {
    // In Vite dev mode, never let an old SW cache Vite dep chunks with stale ?v= hashes
    navigator.serviceWorker
      .getRegistrations()
      .then((registrations) => {
        registrations.forEach((reg) => {
          reg.unregister().catch(() => {});
        });
      })
      .catch(() => {});
    if ('caches' in window) {
      caches
        .keys()
        .then((keys) => {
          keys
            .filter((key) => key.startsWith('electromen-pwa-'))
            .forEach((key) => {
              caches.delete(key).catch(() => {});
            });
        })
        .catch(() => {});
    }
  } else {
    const currentBuildId =
      typeof __APP_BUILD_ID__ === 'string' && __APP_BUILD_ID__.trim()
        ? __APP_BUILD_ID__.trim()
        : 'electromen-pwa-v11';
    const BUILD_ID_STORAGE_KEY = 'electromen_app_build_id';
    const BUILD_RELOAD_GUARD_KEY = 'electromen_build_reload_id';
    const OBSOLETE_STORAGE_PREFIXES = ['electromen_investor_contact_', 'electromen_investor_exit_', 'electromen_sw_'];

    try {
      const previousBuildId = window.localStorage.getItem(BUILD_ID_STORAGE_KEY);
      if (previousBuildId && previousBuildId !== currentBuildId) {
        const keysToRemove: string[] = [];
        for (let i = 0; i < window.localStorage.length; i += 1) {
          const key = window.localStorage.key(i);
          if (key && OBSOLETE_STORAGE_PREFIXES.some((prefix) => key.startsWith(prefix))) {
            keysToRemove.push(key);
          }
        }
        keysToRemove.forEach((key) => window.localStorage.removeItem(key));
        window.localStorage.setItem(BUILD_ID_STORAGE_KEY, currentBuildId);
        const alreadyReloadedFor = window.sessionStorage.getItem(BUILD_RELOAD_GUARD_KEY);
        if (alreadyReloadedFor !== currentBuildId) {
          window.sessionStorage.setItem(BUILD_RELOAD_GUARD_KEY, currentBuildId);
          const reloadPage = () => window.location.reload();
          if (typeof caches !== 'undefined') {
            caches
              .keys()
              .then((keys) => Promise.all(keys.filter((k) => k.startsWith('electromen-pwa-')).map((k) => caches.delete(k))))
              .finally(reloadPage);
          } else {
            reloadPage();
          }
        }
      } else if (!previousBuildId) {
        window.localStorage.setItem(BUILD_ID_STORAGE_KEY, currentBuildId);
      }
    } catch {
      // Ignore storage restrictions
    }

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
}
