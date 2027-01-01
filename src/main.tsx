import { createRoot } from 'react-dom/client';
import App from './App.tsx';
import { ErrorBoundary } from './components/ErrorBoundary.tsx';
import './index.css';
import { installAntiZoomProtection } from './utils/antiZoom.ts';
import { initPWAListeners } from './utils/pwa.ts';

installAntiZoomProtection();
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
        : 'electromen-pwa-v12';
    const BUILD_ID_STORAGE_KEY = 'electromen_app_build_id';
    const SW_RELOAD_GUARD_KEY = 'electromen_sw_reload_ts';
    const SW_RELOAD_BUILD_KEY = 'electromen_sw_reload_build';
    const OBSOLETE_STORAGE_PREFIXES = ['electromen_investor_contact_', 'electromen_investor_exit_', 'electromen_sw_'];

    let hasReloadedForSwUpdate = false;
    const hadActiveController = Boolean(navigator.serviceWorker.controller);
    const initialControllerScript = navigator.serviceWorker.controller?.scriptURL || '';

    const canTriggerOneTimeReload = (): boolean => {
      if (hasReloadedForSwUpdate) return false;
      try {
        const alreadyReloadedBuild = window.sessionStorage.getItem(SW_RELOAD_BUILD_KEY);
        if (alreadyReloadedBuild === currentBuildId) return false;
        const lastReload = Number(window.sessionStorage.getItem(SW_RELOAD_GUARD_KEY) || '0');
        if (Date.now() - lastReload < 30_000) return false;
        window.sessionStorage.setItem(SW_RELOAD_BUILD_KEY, currentBuildId);
        window.sessionStorage.setItem(SW_RELOAD_GUARD_KEY, String(Date.now()));
        hasReloadedForSwUpdate = true;
        return true;
      } catch {
        // If sessionStorage is blocked/unavailable, never reload automatically to avoid loops
        return false;
      }
    };

    // Never reload automatically on initial mount when there was no previous controller
    navigator.serviceWorker.addEventListener('controllerchange', () => {
      if (!hadActiveController) return;
      const nextControllerScript = navigator.serviceWorker.controller?.scriptURL || '';
      if (initialControllerScript && nextControllerScript && initialControllerScript === nextControllerScript) {
        return;
      }
      if (!canTriggerOneTimeReload()) return;
      window.location.reload();
    });

    const cleanupObsoleteCachesInBackground = () => {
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
          if (typeof caches !== 'undefined') {
            caches
              .keys()
              .then((keys) =>
                Promise.all(
                  keys
                    .filter((k) => k.startsWith('electromen-pwa-') && !k.startsWith(currentBuildId))
                    .map((k) => caches.delete(k))
                )
              )
              .catch(() => {});
          }
        } else if (!previousBuildId) {
          window.localStorage.setItem(BUILD_ID_STORAGE_KEY, currentBuildId);
        }
      } catch {
        // Ignore storage restrictions
      }
    };

    const registerServiceWorker = () => {
      // Run cache/storage maintenance asynchronously without blocking first paint
      window.setTimeout(cleanupObsoleteCachesInBackground, 0);

      navigator.serviceWorker
        .register('/sw.js', { scope: '/', updateViaCache: 'none' })
        .then((registration) => {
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
