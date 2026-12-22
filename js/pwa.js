// PWA controller: Service Worker registration, controlled cache updates,
// beforeinstallprompt install button flow, iOS Safari guidance, and offline state.

export function createPWAController(callbacks = {}) {
  const {
    onInstallChange = () => {},
    onUpdateReady = () => {},
    onOnlineChange = () => {},
    onCacheVersion = () => {},
  } = callbacks;

  let deferredPrompt = null;
  let swReg = null;
  let waitingWorker = null;
  let reloading = false;
  let isInstalled = false;
  let cacheVersion = '—';

  const detectStandalone = () =>
    Boolean(
      window.matchMedia?.('(display-mode: standalone)').matches ||
      window.matchMedia?.('(display-mode: minimal-ui)').matches ||
      window.navigator?.standalone === true
    );

  const detectIOS = () => {
    const ua = navigator.userAgent || '';
    return /iPad|iPhone|iPod/.test(ua) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  };

  const isIOS = detectIOS();
  isInstalled = detectStandalone();

  const emitInstall = () => {
    onInstallChange({
      isInstalled,
      isInstallable: Boolean(deferredPrompt),
      isIOS,
    });
  };

  const queryVersion = (worker) => {
    if (!worker) return;
    try {
      const ch = new MessageChannel();
      ch.port1.onmessage = (e) => {
        if (e.data?.version) {
          cacheVersion = e.data.version;
          onCacheVersion(cacheVersion);
        }
      };
      worker.postMessage({ type: 'GET_VERSION' }, [ch.port2]);
    } catch {
      // ignore messaging errors
    }
  };

  const registerServiceWorker = async () => {
    if (!('serviceWorker' in navigator)) return;
    try {
      const reg = await navigator.serviceWorker.register('./sw.js', { scope: './' });
      swReg = reg;

      if (reg.active) queryVersion(reg.active);

      if (reg.waiting && navigator.serviceWorker.controller) {
        waitingWorker = reg.waiting;
        onUpdateReady(true);
      }

      reg.addEventListener('updatefound', () => {
        const next = reg.installing;
        if (!next) return;
        next.addEventListener('statechange', () => {
          if (next.state === 'installed' && navigator.serviceWorker.controller) {
            waitingWorker = next;
            onUpdateReady(true);
          } else if (next.state === 'activated') {
            queryVersion(reg.active || next);
          }
        });
      });

      navigator.serviceWorker.addEventListener('controllerchange', () => {
        if (reloading) return;
        reloading = true;
        window.location.reload();
      });
    } catch {
      // SW registration may fail on restricted origins or non-HTTPS non-localhost hosts
    }
  };

  window.addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault();
    deferredPrompt = e;
    emitInstall();
  });

  window.addEventListener('appinstalled', () => {
    deferredPrompt = null;
    isInstalled = true;
    emitInstall();
  });

  window.addEventListener('online', () => onOnlineChange(true));
  window.addEventListener('offline', () => onOnlineChange(false));

  if (window.matchMedia) {
    const mq = window.matchMedia('(display-mode: standalone)');
    const onMq = (e) => {
      if (e.matches) {
        isInstalled = true;
        emitInstall();
      }
    };
    if (typeof mq.addEventListener === 'function') mq.addEventListener('change', onMq);
  }

  const promptInstall = async () => {
    if (deferredPrompt) {
      try {
        await deferredPrompt.prompt();
        const choice = await deferredPrompt.userChoice;
        deferredPrompt = null;
        if (choice?.outcome === 'accepted') isInstalled = true;
        emitInstall();
        return { outcome: choice?.outcome || 'dismissed' };
      } catch {
        return { outcome: 'error' };
      }
    }
    if (isIOS && !isInstalled) {
      return { outcome: 'ios-guide' };
    }
    return { outcome: 'unavailable' };
  };

  const checkForUpdates = async () => {
    if (!swReg) return false;
    try {
      await swReg.update();
      if (swReg.waiting) {
        waitingWorker = swReg.waiting;
        onUpdateReady(true);
        return true;
      }
      return Boolean(swReg.installing);
    } catch {
      return false;
    }
  };

  const applyUpdate = () => {
    if (waitingWorker) {
      waitingWorker.postMessage({ type: 'SKIP_WAITING' });
    } else if (swReg?.waiting) {
      swReg.waiting.postMessage({ type: 'SKIP_WAITING' });
    } else {
      window.location.reload();
    }
  };

  const clearCachesAndReload = async () => {
    try {
      if ('caches' in window) {
        const keys = await caches.keys();
        await Promise.all(keys.map((k) => caches.delete(k)));
      }
      if (swReg) {
        await swReg.unregister();
      }
    } catch {
      // continue reload even if cache clear partially fails
    }
    window.location.reload();
  };

  const init = () => {
    emitInstall();
    onOnlineChange(navigator.onLine);
    registerServiceWorker();
  };

  return {
    init,
    promptInstall,
    checkForUpdates,
    applyUpdate,
    clearCachesAndReload,
    getState: () => ({
      isInstalled,
      isInstallable: Boolean(deferredPrompt),
      isIOS,
      isOnline: navigator.onLine,
      cacheVersion,
    }),
  };
}
