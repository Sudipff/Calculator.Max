'use client';

import React, { useCallback, useEffect, useRef, useState } from 'react';
import { WifiOff } from 'lucide-react';
import { createClient } from '@/utils/supabase/client';
import {
  isOfflineSyncNotificationSuppressed,
  showNotification,
} from '@/lib/notifications';
import {
  flushOfflineSyncQueue,
  getLocalNotes,
  getLocalTasks,
} from '@/lib/notesTasksStorage';
import {
  flushOfflineCalculationsQueue,
} from '@/lib/historyStorage';
import {
  checkAndFireDueReminders,
  subscribeToWebPushIfConfigured,
  syncRemindersToDeviceStore,
} from '@/lib/reminderService';
import {
  clearAllBrowserCachesAndDevWorkers,
  isDevOrPreviewHost,
} from '@/lib/chunkRecovery';
import {
  preloadResourcesInBackground,
  refreshCachesAsync,
  scheduleIdleTask,
  triggerSingleFlightUpdateReload,
} from '@/lib/updateLifecycle';
import { getViewportSnapshot } from '@/lib/useViewport';

export function useOnlineStatus(): boolean {
  const [isOnline, setIsOnline] = useState<boolean>(true);

  useEffect(() => {
    setIsOnline(typeof navigator !== 'undefined' ? navigator.onLine : true);

    const handleOnline = () => setIsOnline(true);
    const handleOffline = () => setIsOnline(false);

    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);

    return () => {
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
    };
  }, []);

  return isOnline;
}

export function OfflineWifiIndicator() {
  const isOnline = useOnlineStatus();

  if (isOnline) return null;

  return (
    <span
      role="status"
      aria-live="polite"
      aria-label="Offline — no internet connection"
      title="Offline — Saved locally"
      data-testid="offline-wifi-indicator"
      className="w-8 h-8 rounded-full bg-rose-50 border border-rose-200/90 text-red-500 flex items-center justify-center shadow-2xs shrink-0"
    >
      <WifiOff className="w-4 h-4 stroke-[2.25]" />
    </span>
  );
}

function readCachedUserId(): string | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = localStorage.getItem('retail_calc_auth_user');
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    return parsed?.id || null;
  } catch {
    return null;
  }
}

export default function PwaRuntime() {
  const [activeUserId, setActiveUserId] = useState<string | null>(null);
  const swRegistrationRef = useRef<ServiceWorkerRegistration | null>(null);
  const hasReloadedForSwRef = useRef<boolean>(false);
  const lastSwUpdateCheckAtRef = useRef<number>(0);

  const runCloudSync = useCallback(async (uid: string | null) => {
    if (!uid || (typeof navigator !== 'undefined' && !navigator.onLine)) {
      return;
    }
    try {
      const [notesTasksRes, calcRes] = await Promise.allSettled([
        flushOfflineSyncQueue(uid),
        flushOfflineCalculationsQueue(uid),
      ]);
      const notesSynced = notesTasksRes.status === 'fulfilled' ? notesTasksRes.value.syncedCount : 0;
      const calcSynced = calcRes.status === 'fulfilled' ? calcRes.value.syncedCount : 0;

      const totalSynced = notesSynced + calcSynced;

      if (totalSynced > 0 && !isOfflineSyncNotificationSuppressed()) {
        showNotification({
          id: 'cloud-sync',
          message: `Synced ${totalSynced} offline item${totalSynced === 1 ? '' : 's'}`,
          type: 'success',
          duration: 3000,
        });
      }
    } catch {
      // Background sync will retry automatically on next trigger
    }
  }, []);

  const checkServiceWorkerUpdates = useCallback(() => {
    if (typeof window === 'undefined') return;
    if (isDevOrPreviewHost()) {
      void clearAllBrowserCachesAndDevWorkers(true);
      return;
    }
    if (!('serviceWorker' in navigator)) return;
    if (typeof navigator !== 'undefined' && !navigator.onLine) return;

    // Throttle automatic update checks to at most once every 4 minutes to avoid cold-start & tab-switch overhead
    const now = Date.now();
    if (now - lastSwUpdateCheckAtRef.current < 4 * 60 * 1000) {
      return;
    }
    lastSwUpdateCheckAtRef.current = now;

    const reg = swRegistrationRef.current;
    if (reg) {
      if (reg.waiting) {
        void Promise.allSettled([
          preloadResourcesInBackground({ immediate: true }),
          refreshCachesAsync(undefined, { immediate: true }),
        ]).finally(() => {
          reg.waiting?.postMessage({ type: 'SKIP_WAITING' });
        });
      }
      reg.update().catch(() => {});
    }
    navigator.serviceWorker.controller?.postMessage({ type: 'CHECK_FOR_UPDATES' });
  }, []);

  // Resolve user session lazily from local session store (no blocking network getUser() call on cold start)
  useEffect(() => {
    if (typeof window === 'undefined') return;
    let mounted = true;
    const cachedId = readCachedUserId();
    if (cachedId) {
      setActiveUserId(cachedId);
    }

    const supabase = createClient();

    scheduleIdleTask(() => {
      if (!mounted) return;
      supabase.auth
        .getSession()
        .then(({ data }) => {
          if (!mounted) return;
          const resolved = data?.session?.user?.id || readCachedUserId();
          setActiveUserId(resolved);
          void syncRemindersToDeviceStore(getLocalNotes(resolved), getLocalTasks(resolved));
        })
        .catch(() => {
          if (!mounted) return;
          const fallback = readCachedUserId();
          setActiveUserId(fallback);
          void syncRemindersToDeviceStore(getLocalNotes(fallback), getLocalTasks(fallback));
        });
    }, 900);

    let lastKnownUid: string | null = cachedId;

    const { data: authSub } = supabase.auth.onAuthStateChange((event, session) => {
      if (!mounted) return;
      const uid = session?.user?.id || readCachedUserId();
      if (event === 'SIGNED_OUT' || (lastKnownUid && lastKnownUid !== uid)) {
        try {
          if ('serviceWorker' in navigator) {
            navigator.serviceWorker.controller?.postMessage({ type: 'CLEAR_API_CACHE' });
          }
        } catch {
          // Ignore SW postMessage failure
        }
      }
      lastKnownUid = uid;
      setActiveUserId(uid);
      scheduleIdleTask(() => {
        if (!mounted) return;
        void syncRemindersToDeviceStore(getLocalNotes(uid), getLocalTasks(uid));
        if (uid && navigator.onLine) {
          void runCloudSync(uid);
        }
      }, 600);
    });

    return () => {
      mounted = false;
      authSub?.subscription?.unsubscribe();
    };
  }, [runCloudSync]);

  // Silently refresh Web Push subscription in idle time only if user has already granted notification permission
  useEffect(() => {
    if (typeof window === 'undefined' || !('Notification' in window)) return;
    if (Notification.permission === 'granted') {
      scheduleIdleTask(() => {
        void subscribeToWebPushIfConfigured(activeUserId);
      }, 2000);
    }
  }, [activeUserId]);

  // Register Service Worker on production hosts; unregister & clear stale caches on dev/preview hosts
  useEffect(() => {
    if (typeof window === 'undefined' || !('serviceWorker' in navigator)) {
      return;
    }

    if (isDevOrPreviewHost()) {
      void clearAllBrowserCachesAndDevWorkers(true);
      return;
    }

    let isMounted = true;
    const hadControllerInitially = Boolean(navigator.serviceWorker.controller);

    const promptWaitingWorker = (worker: ServiceWorker | null) => {
      if (!worker) return;
      // Preload critical shell & bundles in background before activating waiting worker
      void Promise.allSettled([
        preloadResourcesInBackground({ immediate: true }),
        refreshCachesAsync(undefined, { immediate: true }),
      ]).finally(() => {
        worker.postMessage({ type: 'SKIP_WAITING' });
      });
    };

    const registerSW = () => {
      if (!isMounted) return;
      navigator.serviceWorker
        .register('/sw.js', { scope: '/', updateViaCache: 'none' })
        .then((reg) => {
          if (!isMounted) return;
          swRegistrationRef.current = reg;

          if (reg.waiting) {
            promptWaitingWorker(reg.waiting);
          }

          reg.addEventListener('updatefound', () => {
            const installingWorker = reg.installing;
            if (!installingWorker) return;
            // Start background resource preloading as soon as a new worker begins installing
            void preloadResourcesInBackground();
            installingWorker.addEventListener('statechange', () => {
              if (
                installingWorker.state === 'installed' &&
                navigator.serviceWorker.controller
              ) {
                promptWaitingWorker(reg.waiting || installingWorker);
              }
            });
          });

          reg.update().catch(() => {});
          reg.active?.postMessage({ type: 'CHECK_FOR_UPDATES' });

          // Attempt periodic reminder & update check registration (Chromium PWAs)
          const periodic = (reg as unknown as {
            periodicSync?: { register: (tag: string, opts: { minInterval: number }) => Promise<void> };
          }).periodicSync;
          if (periodic && typeof periodic.register === 'function') {
            periodic.register('calcmax-reminder-periodic', { minInterval: 15 * 60 * 1000 }).catch(() => {});
          }
          // Refresh Web Push subscription silently if permission already granted
          void subscribeToWebPushIfConfigured(activeUserId);
        })
        .catch(() => {
          // Graceful no-op if SW registration is blocked by preview restrictions
        });
    };

    // Defer SW registration until page load + idle so it never competes with cold-start JS/CSS loading
    const scheduleRegisterSW = () => {
      scheduleIdleTask(() => {
        registerSW();
      }, 1500);
    };

    if (document.readyState === 'complete') {
      scheduleRegisterSW();
    } else {
      window.addEventListener('load', scheduleRegisterSW, { once: true });
    }

    const isManualUpdateActive = () => {
      try {
        return Boolean(
          (window as unknown as Record<string, unknown>).__calcmaxManualUpdateInProgress
        );
      } catch {
        return false;
      }
    };

    const handleControllerChange = () => {
      if (!hadControllerInitially || hasReloadedForSwRef.current || isManualUpdateActive()) {
        return;
      }
      hasReloadedForSwRef.current = true;
      triggerSingleFlightUpdateReload();
    };

    const handleSwMessage = (event: MessageEvent) => {
      const msgType = event.data?.type;
      if (msgType === 'CALCMAX_TRIGGER_OFFLINE_SYNC') {
        void runCloudSync(activeUserId || readCachedUserId());
      } else if (msgType === 'CALCMAX_API_REVALIDATED') {
        try {
          window.dispatchEvent(
            new CustomEvent('calcmax:sw-api-revalidated', {
              detail: {
                pathname: typeof event.data?.pathname === 'string' ? event.data.pathname : '',
                search: typeof event.data?.search === 'string' ? event.data.search : '',
                changed: Boolean(event.data?.changed),
              },
            })
          );
        } catch {
          // Ignore event dispatch failure
        }
      } else if (
        msgType === 'CALCMAX_SW_UPDATED' ||
        msgType === 'CALCMAX_SW_ACTIVATED' ||
        msgType === 'CALCMAX_SW_CHECK_COMPLETE'
      ) {
        const incomingVersion =
          typeof event.data?.version === 'string' ? event.data.version : null;
        if (!incomingVersion) return;
        try {
          const prevVersion = localStorage.getItem('calcmax_sw_deployment_version');
          localStorage.setItem('calcmax_sw_deployment_version', incomingVersion);
          if (
            (msgType === 'CALCMAX_SW_UPDATED' ||
              (msgType === 'CALCMAX_SW_CHECK_COMPLETE' && Boolean(event.data?.updated))) &&
            prevVersion &&
            prevVersion !== incomingVersion &&
            !hasReloadedForSwRef.current &&
            !isManualUpdateActive()
          ) {
            hasReloadedForSwRef.current = true;
            void Promise.allSettled([
              preloadResourcesInBackground({ immediate: true }),
              refreshCachesAsync(incomingVersion, { immediate: true }),
            ]).finally(() => {
              triggerSingleFlightUpdateReload(incomingVersion);
            });
          }
        } catch {
          // Ignore storage restrictions
        }
      }
    };

    navigator.serviceWorker.addEventListener('controllerchange', handleControllerChange);
    navigator.serviceWorker.addEventListener('message', handleSwMessage);

    // Periodically check for newly deployed service worker / cache version every 5 minutes while app is open
    const updateCheckInterval = setInterval(() => {
      checkServiceWorkerUpdates();
    }, 5 * 60 * 1000);

    return () => {
      isMounted = false;
      clearInterval(updateCheckInterval);
      window.removeEventListener('load', scheduleRegisterSW);
      navigator.serviceWorker.removeEventListener('controllerchange', handleControllerChange);
      navigator.serviceWorker.removeEventListener('message', handleSwMessage);
    };
  }, [activeUserId, checkServiceWorkerUpdates, runCloudSync]);

  // Automatic Offline-to-Cloud Sync & SW Update Check on reconnect, focus, and visibility restore
  useEffect(() => {
    if (typeof window === 'undefined') return;
    let cancelled = false;
    const uid = activeUserId || readCachedUserId();

    if (navigator.onLine && uid) {
      scheduleIdleTask(() => {
        if (!cancelled) {
          void runCloudSync(uid);
        }
      }, 1600);
    }

    const handleOnline = () => {
      checkServiceWorkerUpdates();
      const targetUid = activeUserId || readCachedUserId();
      if (targetUid) {
        void runCloudSync(targetUid);
      }
    };

    const handleVisibilityOrFocus = () => {
      if (document.visibilityState === 'visible') {
        checkServiceWorkerUpdates();
        const targetUid = activeUserId || readCachedUserId();
        void syncRemindersToDeviceStore(getLocalNotes(targetUid), getLocalTasks(targetUid));
        void checkAndFireDueReminders();
        if (navigator.onLine && targetUid) {
          void runCloudSync(targetUid);
        }
      }
    };

    window.addEventListener('online', handleOnline);
    window.addEventListener('focus', handleVisibilityOrFocus);
    document.addEventListener('visibilitychange', handleVisibilityOrFocus);

    return () => {
      cancelled = true;
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('focus', handleVisibilityOrFocus);
      window.removeEventListener('visibilitychange', handleVisibilityOrFocus);
    };
  }, [activeUserId, checkServiceWorkerUpdates, runCloudSync]);

  // Global cross-tab scheduled reminder monitor & offline catch-up checker
  useEffect(() => {
    if (typeof window === 'undefined') return;
    let cancelled = false;
    const uid = activeUserId || readCachedUserId();
    scheduleIdleTask(() => {
      if (cancelled) return;
      void syncRemindersToDeviceStore(getLocalNotes(uid), getLocalTasks(uid)).then(() => {
        if (!cancelled) {
          void checkAndFireDueReminders();
        }
      });
    }, 1800);

    const interval = setInterval(() => {
      void checkAndFireDueReminders();
    }, 30000);

    return () => {
      cancelled = true;
      clearInterval(interval);
    };
  }, [activeUserId]);

  // Strictly block pinch-to-zoom, trackpad zoom, and browser scaling gestures while keeping single-finger taps instant
  useEffect(() => {
    if (typeof window === 'undefined') return;

    const preventGesture = (event: Event) => {
      event.preventDefault();
    };

    const preventMultiTouchZoom = (event: TouchEvent) => {
      if (event.touches.length > 1) {
        event.preventDefault();
      }
    };

    const preventCtrlWheelZoom = (event: WheelEvent) => {
      if (event.ctrlKey || event.metaKey) {
        event.preventDefault();
      }
    };

    const preventZoomShortcuts = (event: KeyboardEvent) => {
      if ((event.ctrlKey || event.metaKey) && ['+', '-', '=', '_', '0'].includes(event.key)) {
        event.preventDefault();
      }
    };

    document.addEventListener('gesturestart', preventGesture, { passive: false });
    document.addEventListener('gesturechange', preventGesture, { passive: false });
    document.addEventListener('gestureend', preventGesture, { passive: false });
    document.addEventListener('touchstart', preventMultiTouchZoom, { passive: false });
    document.addEventListener('touchmove', preventMultiTouchZoom, { passive: false });
    window.addEventListener('wheel', preventCtrlWheelZoom, { passive: false });
    window.addEventListener('keydown', preventZoomShortcuts);

    return () => {
      document.removeEventListener('gesturestart', preventGesture);
      document.removeEventListener('gesturechange', preventGesture);
      document.removeEventListener('gestureend', preventGesture);
      document.removeEventListener('touchstart', preventMultiTouchZoom);
      document.removeEventListener('touchmove', preventMultiTouchZoom);
      window.removeEventListener('wheel', preventCtrlWheelZoom);
      window.removeEventListener('keydown', preventZoomShortcuts);
    };
  }, []);

  // Enforce Edge-to-Edge ShortEdges display cutout mode across mobile browsers, PWAs, and Android WebView hosts
  useEffect(() => {
    if (typeof window === 'undefined' || typeof document === 'undefined') return;
    document.documentElement.dataset.edgeToEdge = 'true';
    document.documentElement.dataset.displayCutoutMode = 'ShortEdges';

    const viewportMeta = document.querySelector('meta[name="viewport"]');
    if (viewportMeta) {
      const content = viewportMeta.getAttribute('content') || '';
      const directives = content
        .split(',')
        .map((part) => part.trim())
        .filter(Boolean)
        .filter((part) => !part.toLowerCase().startsWith('interactive-widget='));

      const ensureDirective = (key: string, value: string) => {
        if (!directives.some((d) => d.toLowerCase().startsWith(`${key}=`))) {
          directives.push(`${key}=${value}`);
        }
      };

      ensureDirective('width', 'device-width');
      ensureDirective('initial-scale', '1');
      ensureDirective('minimum-scale', '1');
      ensureDirective('maximum-scale', '1');
      ensureDirective('user-scalable', 'no');
      ensureDirective('viewport-fit', 'cover');
      directives.push('interactive-widget=overlays-content');

      viewportMeta.setAttribute('content', directives.join(', '));
    }

    // Signal native Android WebView / Capacitor / TWA bridges if present
    try {
      const host = window as unknown as {
        Android?: {
          setDisplayCutoutMode?: (mode: string) => void;
          enableEdgeToEdge?: (enabled: boolean) => void;
        };
        webkit?: {
          messageHandlers?: {
            edgeToEdge?: { postMessage?: (payload: Record<string, unknown>) => void };
          };
        };
      };
      host.Android?.setDisplayCutoutMode?.('ShortEdges');
      host.Android?.enableEdgeToEdge?.(true);
      host.webkit?.messageHandlers?.edgeToEdge?.postMessage?.({
        enabled: true,
        windowLayoutInDisplayCutoutMode: 'ShortEdges',
      });
    } catch {
      // Ignore when running in standard web browser context
    }
    // Keep document root data-viewport aligned with real CSS breakpoints & visual viewport
    const syncRootViewportAttr = () => {
      const snap = getViewportSnapshot();
      document.documentElement.dataset.viewport = snap.breakpoint;
      document.documentElement.dataset.mobileViewport = snap.isMobile ? 'true' : 'false';
    };
    syncRootViewportAttr();

    const mqMobile = window.matchMedia('(max-width: 767.98px)');
    const mqDesktop = window.matchMedia('(min-width: 1024px)');
    mqMobile.addEventListener?.('change', syncRootViewportAttr);
    mqDesktop.addEventListener?.('change', syncRootViewportAttr);
    window.addEventListener('resize', syncRootViewportAttr, { passive: true });
    window.addEventListener('orientationchange', syncRootViewportAttr, { passive: true });
    window.visualViewport?.addEventListener('resize', syncRootViewportAttr);

    return () => {
      mqMobile.removeEventListener?.('change', syncRootViewportAttr);
      mqDesktop.removeEventListener?.('change', syncRootViewportAttr);
      window.removeEventListener('resize', syncRootViewportAttr);
      window.removeEventListener('orientationchange', syncRootViewportAttr);
      window.visualViewport?.removeEventListener('resize', syncRootViewportAttr);
    };
  }, []);

  return null;
}
