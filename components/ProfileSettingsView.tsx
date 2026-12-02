'use client';

import React, { useEffect, useRef, useState } from 'react';
import { createPortal, flushSync } from 'react-dom';
import Image from 'next/image';
import {
  ArrowLeft,
  User,
  ShieldCheck,
  Crown,
  ChevronRight,
  ChevronDown,
  Sun,
  Moon,
  Coins,
  Ruler,
  Sparkles,
  Bell,
  Cloud,
  RefreshCw,
  LogIn,
  Check,
  Instagram,
  Facebook,
  KeyRound,
  ExternalLink,
  Lock,
  X,
  Mail,
} from 'lucide-react';
import { motion, AnimatePresence } from 'motion/react';
import { createClient } from '@/utils/supabase/client';
import GlassmorphismLabSection from './GlassmorphismLabSection';
import type { HistoryItem } from '../lib/historyStorage';
import {
  playReminderChime,
  requestNotificationPermission,
  sendServiceWorkerPushNotification,
} from '../lib/reminderService';
import { flushOfflineSyncQueue, getPendingSyncCount } from '../lib/notesTasksStorage';
import {
  TEN_MB_LIMIT_BYTES,
  formatStorageLimitLabel,
  getCachedStorageSnapshot,
  getPlanDisplayName,
  getPlanLimitBytes,
  getSavedPlanId,
} from '../lib/subscriptionPlans';
import { fetchAndCacheStorageSnapshot } from '../lib/storageSyncClient';
import { OfflineWifiIndicator } from './PwaRuntime';
import SubscriptionView, { type SubscriptionPlanId } from './SubscriptionView';
import AnimatedLogoutButton from './AnimatedLogoutButton';
import CurrencySelectionModal from './CurrencySelectionModal';
import { showNotification } from '@/lib/notifications';
import { getAuthProviderInfo } from '@/lib/authProvider';
import {
  WORLD_CURRENCIES,
  findCurrencyOption,
  type CurrencyOption,
} from '@/lib/worldCurrencies';
import {
  BACKDROP_TRANSITION,
  EASE_120HZ,
  GPU_STYLE,
  SCREEN_ENTER_TRANSITION,
  SCREEN_EXIT_TRANSITION,
  SPRING_MODAL,
  SPRING_SCREEN,
  SPRING_SNAPPY,
} from '../lib/motion';

export type { CurrencyOption };

export interface BackupPayload {
  calculations?: HistoryItem[];
  notes?: any[];
  tasks?: any[];
}

interface ProfileSettingsViewProps {
  currentUser: any;
  currency: string;
  selectedCountryCode?: string | null;
  currencies: CurrencyOption[];
  onCurrencyChange: (symbol: string) => void;
  onCurrencySelect?: (option: CurrencyOption) => void;
  unitSystem?: 'metric' | 'imperial';
  onUnitSystemChange?: (sys: 'metric' | 'imperial') => void;
  onOpenAuthModal: (mode?: 'signin' | 'update_password') => void;
  onSignOut: () => Promise<void> | void;
  onSyncHistory: () => Promise<void> | void;
  onExportCalculations?: () => void;
  onBuildLocalBackup?: () => BackupPayload;
  onRestoreBackup?: (payload: BackupPayload) => number;
  onUserUpdated?: (user: any) => void;
  calculationsCount?: number;
  onSubOverlayChange?: (hasOverlay: boolean) => void;
  closeSubViewSignal?: number;
  refreshSignal?: number;
  onBack?: () => void;
  isSignOutConfirmOpen?: boolean;
}

type ExpandedAccountPanel = 'profile_info' | 'security' | 'subscriptions' | null;

export default function ProfileSettingsView({
  currentUser,
  currency,
  selectedCountryCode,
  currencies,
  onCurrencyChange,
  onCurrencySelect,
  unitSystem: controlledUnitSystem,
  onUnitSystemChange,
  onOpenAuthModal,
  onSignOut,
  onSyncHistory,
  onUserUpdated,
  onSubOverlayChange,
  closeSubViewSignal = 0,
  refreshSignal = 0,
  onBack,
  isSignOutConfirmOpen = false,
}: ProfileSettingsViewProps) {
  const [expandedAccount, setExpandedAccount] = useState<ExpandedAccountPanel>(null);
  const [showSubscriptionView, setShowSubscriptionView] = useState(false);
  const [showBackupSettingsView, setShowBackupSettingsView] = useState(false);
  const [showCurrencyModal, setShowCurrencyModal] = useState(false);
  const [closeBackupSignal, setCloseBackupSignal] = useState(0);
  const [activePlanLabel, setActivePlanLabel] = useState<SubscriptionPlanId>('starter');
  const [activeLimitBytes, setActiveLimitBytes] = useState<number>(TEN_MB_LIMIT_BYTES);

  // User profile editing state
  const [editName, setEditName] = useState('');
  const [savingProfile, setSavingProfile] = useState(false);

  // Preferences persisted to localStorage
  const [themeMode, setThemeMode] = useState<'light' | 'dark'>('light');
  const [localUnitSystem, setLocalUnitSystem] = useState<'metric' | 'imperial'>('metric');
  const [notifyUpdates, setNotifyUpdates] = useState(true);
  const [notifyGoals, setNotifyGoals] = useState(true);
  const unitSystem = controlledUnitSystem ?? localUnitSystem;

  // Sync & backup status
  const [isSyncing, setIsSyncing] = useState(false);
  const [lastSyncedText, setLastSyncedText] = useState('Ready to sync');
  const [pendingSyncCount, setPendingSyncCount] = useState(0);
  const [isUpdatingApp, setIsUpdatingApp] = useState(false);
  const [isInstallingUpdate, setIsInstallingUpdate] = useState(false);
  const [showUpdateLoadingScreen, setShowUpdateLoadingScreen] = useState(false);
  const [updatingReleaseVersion, setUpdatingReleaseVersion] = useState('');
  const [appUpdateStatusText, setAppUpdateStatusText] = useState('');
  const [pendingUpdateModal, setPendingUpdateModal] = useState<{
    version: string;
    currentVersion: string;
    releaseVersion: string;
    title: string;
    notes: string[];
  } | null>(null);
  const swRegistrationForUpdateRef = useRef<ServiceWorkerRegistration | null>(null);
  const [notificationPermission, setNotificationPermission] = useState<NotificationPermission | 'unsupported'>('default');
  const [skipBlockedPushPopup, setSkipBlockedPushPopup] = useState(true);
  const prevCloseSignalRef = useRef<number>(closeSubViewSignal);
  const authProvider = getAuthProviderInfo(currentUser);

  const hasSubOverlay = Boolean(
    showSubscriptionView ||
      expandedAccount !== null ||
      pendingUpdateModal !== null ||
      showCurrencyModal
  );

  useEffect(() => {
    onSubOverlayChange?.(hasSubOverlay);
    return () => {
      onSubOverlayChange?.(false);
    };
  }, [hasSubOverlay, onSubOverlayChange]);

  useEffect(() => {
    if (closeSubViewSignal === prevCloseSignalRef.current) return;
    prevCloseSignalRef.current = closeSubViewSignal;

    if (showCurrencyModal) {
      setShowCurrencyModal(false);
      return;
    }
    if (pendingUpdateModal !== null) {
      if (!isInstallingUpdate) {
        setPendingUpdateModal(null);
      }
      return;
    }
    if (showSubscriptionView && showBackupSettingsView) {
      setCloseBackupSignal((n) => n + 1);
      return;
    }
    if (showSubscriptionView) {
      setShowSubscriptionView(false);
      return;
    }
    if (expandedAccount !== null) {
      setExpandedAccount(null);
    }
  }, [
    closeSubViewSignal,
    expandedAccount,
    isInstallingUpdate,
    pendingUpdateModal,
    showBackupSettingsView,
    showCurrencyModal,
    showSubscriptionView,
  ]);

  useEffect(() => {
    const initialName =
      currentUser?.user_metadata?.full_name ||
      currentUser?.user_metadata?.name ||
      currentUser?.email?.split('@')[0] ||
      '';
    setEditName(initialName);
    const pending = getPendingSyncCount(currentUser?.id);
    setPendingSyncCount(pending);
    setLastSyncedText(
      currentUser
        ? pending > 0
          ? `${pending} pending offline`
          : 'Synced just now'
        : 'Local device only'
    );

    const syncLocalPlanState = () => {
      const snap = getCachedStorageSnapshot(currentUser?.id);
      const nextPlan = snap?.planId || getSavedPlanId(currentUser?.id) || 'starter';
      const nextLimit = snap?.limitBytes || getPlanLimitBytes(nextPlan);
      setActivePlanLabel(nextPlan);
      setActiveLimitBytes(nextLimit);
    };

    syncLocalPlanState();

    const handleStorageUpdated = () => {
      syncLocalPlanState();
    };
    window.addEventListener('calcmax:storage-updated', handleStorageUpdated);
    return () => {
      window.removeEventListener('calcmax:storage-updated', handleStorageUpdated);
    };
  }, [currentUser]);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const userSet = localStorage.getItem('calculator-max-user-theme-set') === 'true';
    const savedTheme = localStorage.getItem('calculator-max-theme');
    const resolvedTheme: 'light' | 'dark' =
      userSet && (savedTheme === 'dark' || savedTheme === 'light') ? savedTheme : 'light';
    setThemeMode(resolvedTheme);
    document.documentElement.dataset.theme = resolvedTheme;
    document.documentElement.classList.toggle('dark', resolvedTheme === 'dark');

    const handleThemeChanged = (e: Event) => {
      const next = (e as CustomEvent)?.detail?.theme;
      if (next === 'dark' || next === 'light') {
        setThemeMode(next);
      }
    };
    window.addEventListener('calcmax:theme-changed', handleThemeChanged);
    const savedUnits = localStorage.getItem('calculator-max-unit-system');
    if (savedUnits === 'metric' || savedUnits === 'imperial') {
      setLocalUnitSystem(savedUnits);
    }
    const savedAppUpdates = localStorage.getItem('calculator-max-notify-updates');
    if (savedAppUpdates !== null) {
      setNotifyUpdates(savedAppUpdates === 'true');
    }
    const savedGoalAlerts = localStorage.getItem('calculator-max-notify-goals');
    if (savedGoalAlerts !== null) {
      setNotifyGoals(savedGoalAlerts === 'true');
    }
    if ('Notification' in window) {
      setNotificationPermission(Notification.permission);
    } else {
      setNotificationPermission('unsupported');
    }

    const checkPerm = () => {
      if ('Notification' in window) {
        setNotificationPermission(Notification.permission);
      }
    };
    window.addEventListener('focus', checkPerm);
    document.addEventListener('visibilitychange', checkPerm);

    let permStatus: PermissionStatus | null = null;
    if ('permissions' in navigator && typeof navigator.permissions?.query === 'function') {
      navigator.permissions
        .query({ name: 'notifications' as PermissionName })
        .then((status) => {
          permStatus = status;
          status.onchange = () => {
            checkPerm();
          };
        })
        .catch(() => {});
    }

    const permInterval = window.setInterval(checkPerm, 1500);

    const handleSyncUpdated = () => {
      const pending = getPendingSyncCount(currentUser?.id);
      setPendingSyncCount(pending);
      if (currentUser && pending === 0) {
        setLastSyncedText(
          `Synced: ${new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}`
        );
      } else if (currentUser && pending > 0) {
        setLastSyncedText(`${pending} pending offline`);
      }
    };
    window.addEventListener('calcmax:sync-updated', handleSyncUpdated);
    return () => {
      window.removeEventListener('calcmax:sync-updated', handleSyncUpdated);
      window.removeEventListener('calcmax:theme-changed', handleThemeChanged);
      window.removeEventListener('focus', checkPerm);
      document.removeEventListener('visibilitychange', checkPerm);
      window.clearInterval(permInterval);
      if (permStatus) {
        permStatus.onchange = null;
      }
    };
  }, [currentUser]);

  const toggleTheme = () => {
    const next = themeMode === 'light' ? 'dark' : 'light';
    setThemeMode(next);
    if (typeof window !== 'undefined') {
      localStorage.setItem('calculator-max-theme', next);
      document.documentElement.dataset.theme = next;
      window.dispatchEvent(new CustomEvent('calcmax:theme-changed', { detail: { theme: next } }));
    }
    showNotification({
      id: 'pref-theme',
      message: `${next === 'dark' ? 'Dark' : 'Light'} theme enabled`,
      type: 'info',
      duration: 1800,
    });
  };

  const toggleUnitSystem = () => {
    const next = unitSystem === 'metric' ? 'imperial' : 'metric';
    setLocalUnitSystem(next);
    if (typeof window !== 'undefined') {
      localStorage.setItem('calculator-max-unit-system', next);
    }
    onUnitSystemChange?.(next);
    showNotification({
      id: 'pref-unit',
      message: `Unit system: ${next === 'metric' ? 'Metric' : 'Imperial'}`,
      type: 'info',
      duration: 1800,
    });
  };

  const toggleNotifyUpdates = () => {
    const next = !notifyUpdates;
    setNotifyUpdates(next);
    if (typeof window !== 'undefined') {
      localStorage.setItem('calculator-max-notify-updates', String(next));
    }
  };

  const toggleNotifyGoals = async () => {
    const next = !notifyGoals;
    setNotifyGoals(next);
    if (typeof window !== 'undefined') {
      localStorage.setItem('calculator-max-notify-goals', String(next));
      if (next && 'Notification' in window) {
        const perm = await requestNotificationPermission(currentUser?.id);
        setNotificationPermission(perm);
      }
    }
  };

  const handleEnablePushNotifications = async () => {
    if (typeof window === 'undefined' || !('Notification' in window)) {
      showNotification({
        id: 'push-feedback',
        message: 'Browser does not support push notifications',
        type: 'warning',
        duration: 3200,
      });
      return;
    }
    const perm = await requestNotificationPermission(currentUser?.id);
    setNotificationPermission(perm);
    if (perm === 'granted') {
      setSkipBlockedPushPopup(false);
      playReminderChime(false);
      await sendServiceWorkerPushNotification('Calculator Max Push Active', {
        body: 'Scheduled Note & Task reminders will alert you even when offline.',
      });
      showNotification({
        id: 'push-feedback',
        message: 'Push notifications enabled',
        type: 'success',
        duration: 3000,
      });
    } else if (perm === 'denied') {
      setSkipBlockedPushPopup(false);
      showNotification({
        id: 'push-feedback',
        message: 'Notifications blocked in browser settings',
        type: 'warning',
        duration: 3500,
      });
    }
  };

  const handleSendTestPush = async () => {
    if (notificationPermission !== 'granted') {
      await handleEnablePushNotifications();
      return;
    }
    playReminderChime(false);
    const sent = await sendServiceWorkerPushNotification('Test Push Reminder', {
      body: 'Offline-capable Service Worker push alert is working cleanly.',
    });
    showNotification({
      id: 'push-feedback',
      message: sent ? 'Test notification dispatched' : 'Enable site notifications first',
      type: sent ? 'success' : 'warning',
      duration: 2800,
    });
  };

  const handleSaveProfileInfo = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = editName.trim().slice(0, 80);
    if (!cleaned) {
      showNotification({
        id: 'profile-save',
        message: 'Display name cannot be empty',
        type: 'error',
        duration: 2800,
      });
      return;
    }
    setSavingProfile(true);

    try {
      const supabase = createClient();
      if (currentUser) {
        await supabase.auth.updateUser({ data: { full_name: cleaned } }).catch(() => {});
      }

      if (typeof window !== 'undefined' && currentUser) {
        const updatedUser = {
          ...currentUser,
          user_metadata: {
            ...(currentUser.user_metadata || {}),
            full_name: cleaned,
          },
        };
        const stored = localStorage.getItem('retail_calc_auth_user');
        if (stored) {
          localStorage.setItem('retail_calc_auth_user', JSON.stringify(updatedUser));
        }
        onUserUpdated?.(updatedUser);
      }

      setExpandedAccount(null);
      showNotification({
        id: 'profile-save',
        message: 'Profile updated',
        type: 'success',
        duration: 2200,
      });
    } catch {
      setExpandedAccount(null);
      showNotification({
        id: 'profile-save',
        message: 'Saved locally',
        type: 'info',
        duration: 2200,
      });
    } finally {
      setSavingProfile(false);
    }
  };

  const handleManualCloudSync = async () => {
    if (!currentUser) {
      onOpenAuthModal('signin');
      return;
    }
    setIsSyncing(true);
    try {
      const queueRes = await flushOfflineSyncQueue(currentUser.id);
      await onSyncHistory();
      const snap = await fetchAndCacheStorageSnapshot(currentUser.id);
      setActivePlanLabel(snap.planId);
      setActiveLimitBytes(snap.limitBytes);
      setPendingSyncCount(queueRes.pendingCount);
      setLastSyncedText(
        queueRes.pendingCount > 0
          ? `${queueRes.pendingCount} still queued`
          : `Last synced: ${new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}`
      );
      showNotification({
        id: 'cloud-sync',
        message:
          queueRes.pendingCount > 0
            ? `${queueRes.pendingCount} item${queueRes.pendingCount === 1 ? '' : 's'} still queued`
            : 'Cloud sync complete',
        type: queueRes.pendingCount > 0 ? 'warning' : 'success',
        duration: 2400,
      });
    } catch {
      showNotification({
        id: 'cloud-sync',
        message: 'Cloud sync failed — saved locally',
        type: 'error',
        duration: 3000,
      });
    } finally {
      setIsSyncing(false);
    }
  };

  // Automatically detect available updates in the background when Profile Settings opens or refreshes
  useEffect(() => {
    if (typeof window === 'undefined' || !navigator.onLine) return;
    let cancelled = false;

    const silentProbeUpdate = async () => {
      try {
        const res = await fetch(`/api/sw-version?t=${Date.now()}`, {
          method: 'GET',
          cache: 'no-store',
          headers: { Accept: 'application/json' },
        });
        if (!res.ok || cancelled) return;
        const data = await res.json();
        if (cancelled) return;
        const serverVersion =
          typeof data?.version === 'string' && data.version.trim()
            ? data.version.trim()
            : 'v12';
        const releaseVersion =
          typeof data?.releaseVersion === 'string' && data.releaseVersion.trim()
            ? data.releaseVersion.trim()
            : 'v2.5.0';
        const confirmedKey = `${releaseVersion}:${serverVersion}`;
        const previouslyConfirmed = localStorage.getItem('calcmax_confirmed_app_version');
        if (previouslyConfirmed !== confirmedKey) {
          setAppUpdateStatusText(`Update available (${releaseVersion})`);
        }
      } catch {
        // Ignore silent probe network error
      }
    };

    void silentProbeUpdate();
    return () => {
      cancelled = true;
    };
  }, [refreshSignal]);

  const handleManualAppUpdate = async () => {
    if (isUpdatingApp || isInstallingUpdate) return;

    if (typeof navigator !== 'undefined' && !navigator.onLine) {
      showNotification({
        id: 'sw-manual-update',
        message: 'Offline — connect to the internet to check for app updates',
        type: 'warning',
        duration: 2800,
      });
      return;
    }

    setIsUpdatingApp(true);
    setAppUpdateStatusText('Checking...');

    const defaultReleaseNotes = [
      'Enhanced frosted liquid-glass bottom navigation capsule with locked 5-column stability.',
      'Streamlined logout flow that returns smoothly to Profile Settings after the falling animation.',
      'Accelerated parallel update detection and instant cache refresh on app update.',
      'Three-dot selection menu integration for Select All, Share, and Delete across History, Notes, and Tasks.',
    ];

    try {
      let registration: ServiceWorkerRegistration | undefined;
      let hasWaitingOrInstallingWorker = false;

      const swCheckPromise = (async () => {
        if (typeof window === 'undefined' || !('serviceWorker' in navigator)) return;
        const host = window.location.hostname.toLowerCase();
        const isDevPreview =
          host === 'localhost' ||
          host === '127.0.0.1' ||
          host === '::1' ||
          host === '0.0.0.0' ||
          host.startsWith('ais-dev-') ||
          host.startsWith('ais-pre-') ||
          host.endsWith('.local');

        if (isDevPreview) {
          const regs = await navigator.serviceWorker.getRegistrations().catch(() => []);
          await Promise.all(regs.map((r) => r.unregister().catch(() => false)));
          if ('caches' in window) {
            const keys = await window.caches.keys().catch(() => []);
            await Promise.all(keys.map((k) => window.caches.delete(k).catch(() => false)));
          }
          return;
        }

        registration =
          (await navigator.serviceWorker.getRegistration('/')) ||
          (await navigator.serviceWorker.getRegistration());
        if (!registration) {
          registration = await navigator.serviceWorker.register('/sw.js', {
            scope: '/',
            updateViaCache: 'none',
          });
        }
        if (registration) {
          swRegistrationForUpdateRef.current = registration;
          await Promise.race([
            registration.update(),
            new Promise((resolve) => setTimeout(resolve, 1200)),
          ]).catch(() => {});
          if (registration.waiting || registration.installing) {
            hasWaitingOrInstallingWorker = true;
          }
        }
      })();

      let serverVersion = 'v12';
      let apiCurrentVersion = '';
      let releaseVersion = 'v2.5.0';
      let releaseTitle = 'Calculator Max';
      let releaseNotes = defaultReleaseNotes;

      const versionFetchPromise = (async () => {
        const controller = new AbortController();
        const timeoutId = setTimeout(() => controller.abort(), 2500);
        try {
          const res = await fetch(`/api/sw-version?t=${Date.now()}`, {
            method: 'GET',
            cache: 'no-store',
            headers: {
              Accept: 'application/json',
              'Cache-Control': 'no-cache, no-store, must-revalidate',
            },
            signal: controller.signal,
          });
          if (res.ok) {
            const data = await res.json();
            if (typeof data?.version === 'string' && data.version.trim()) {
              serverVersion = data.version.trim();
            }
            if (typeof data?.currentVersion === 'string' && data.currentVersion.trim()) {
              apiCurrentVersion = data.currentVersion.trim();
            }
            if (typeof data?.releaseVersion === 'string' && data.releaseVersion.trim()) {
              releaseVersion = data.releaseVersion.trim();
            }
            if (typeof data?.releaseTitle === 'string' && data.releaseTitle.trim()) {
              releaseTitle = data.releaseTitle.trim();
            }
            if (Array.isArray(data?.releaseNotes) && data.releaseNotes.length > 0) {
              releaseNotes = data.releaseNotes.filter(
                (n: unknown): n is string => typeof n === 'string'
              );
            }
          }
        } finally {
          clearTimeout(timeoutId);
        }
      })();

      // Run Service Worker update check and version API query concurrently for maximum speed
      await Promise.allSettled([swCheckPromise, versionFetchPromise]);

      // Dynamically resolve current installed version vs new available release version
      const storedInstalledRelease =
        typeof window !== 'undefined'
          ? localStorage.getItem('calcmax_installed_release_version')
          : null;

      const derivePriorVersion = (targetVer: string): string => {
        const match = targetVer.match(/^v?(\d+)\.(\d+)\.(\d+)$/i);
        if (!match) return 'v2.4.0';
        const major = Number(match[1]);
        const minor = Number(match[2]);
        const patch = Number(match[3]);
        if (patch > 0) return `v${major}.${minor}.${patch - 1}`;
        if (minor > 0) return `v${major}.${minor - 1}.0`;
        return `v${Math.max(1, major - 1)}.0.0`;
      };

      const resolvedCurrentVersion =
        storedInstalledRelease && storedInstalledRelease !== releaseVersion
          ? storedInstalledRelease
          : apiCurrentVersion && apiCurrentVersion !== releaseVersion
          ? apiCurrentVersion
          : derivePriorVersion(releaseVersion);

      const confirmedKey = `${releaseVersion}:${serverVersion}`;
      const previouslyConfirmed =
        typeof window !== 'undefined'
          ? localStorage.getItem('calcmax_confirmed_app_version')
          : null;

      const isNewVersionAvailable =
        hasWaitingOrInstallingWorker || previouslyConfirmed !== confirmedKey;

      if (isNewVersionAvailable) {
        setAppUpdateStatusText(`Update available (${releaseVersion})`);
        setPendingUpdateModal({
          version: confirmedKey,
          currentVersion: resolvedCurrentVersion,
          releaseVersion,
          title: releaseTitle,
          notes: releaseNotes,
        });
      } else {
        const checkedAt = new Date().toLocaleTimeString([], {
          hour: '2-digit',
          minute: '2-digit',
        });
        setAppUpdateStatusText(`Up to date • ${checkedAt}`);
        showNotification({
          id: 'sw-manual-update',
          message: `Calculator Max is up to date (${releaseVersion})`,
          type: 'success',
          duration: 2400,
        });
      }
    } catch {
      setAppUpdateStatusText('Update check failed');
      showNotification({
        id: 'sw-manual-update',
        message: 'Could not check for updates right now',
        type: 'error',
        duration: 2600,
      });
    } finally {
      setIsUpdatingApp(false);
    }
  };

  const handleConfirmAppUpdate = async () => {
    if (!pendingUpdateModal || isInstallingUpdate) return;

    const targetVersionKey = pendingUpdateModal.version;
    const installedVer = pendingUpdateModal.releaseVersion;
    const serverDeploymentVer = targetVersionKey.includes(':')
      ? targetVersionKey.split(':').slice(1).join(':')
      : targetVersionKey;

    // Synchronously flush the full-screen loading screen in the exact click frame for zero-delay transition
    flushSync(() => {
      setUpdatingReleaseVersion(installedVer);
      setShowUpdateLoadingScreen(true);
      setIsInstallingUpdate(true);
      setPendingUpdateModal(null);
      setAppUpdateStatusText('Applying update...');
    });

    try {
      // Yield two animation frames so the browser paints the loading screen entrance and locks
      // the GPU orbital spinner at 60/120fps before any storage, cache, or Service Worker work runs
      if (typeof window !== 'undefined' && typeof window.requestAnimationFrame === 'function') {
        await new Promise<void>((resolve) => {
          window.requestAnimationFrame(() => {
            window.requestAnimationFrame(() => resolve());
          });
        });
      }

      if (typeof window !== 'undefined') {
        localStorage.setItem('calcmax_confirmed_app_version', targetVersionKey);
        localStorage.setItem('calcmax_installed_release_version', installedVer);
        if (serverDeploymentVer) {
          localStorage.setItem('calcmax_sw_deployment_version', serverDeploymentVer);
        }
        try {
          sessionStorage.setItem('calcmax_app_update_applied', installedVer);
        } catch {
          // Ignore sessionStorage restrictions
        }
      }

      const swSyncPromise = new Promise<void>((resolve) => {
        if (typeof window === 'undefined' || !('serviceWorker' in navigator)) {
          resolve();
          return;
        }

        let settled = false;
        const finish = () => {
          if (settled) return;
          settled = true;
          navigator.serviceWorker.removeEventListener('message', onSwMsg);
          navigator.serviceWorker.removeEventListener('controllerchange', finish);
          resolve();
        };

        const onSwMsg = (e: MessageEvent) => {
          const t = e.data?.type;
          if (
            t === 'CALCMAX_SW_CHECK_COMPLETE' ||
            t === 'CALCMAX_SW_UPDATED' ||
            t === 'CALCMAX_SW_ACTIVATED'
          ) {
            finish();
          }
        };

        navigator.serviceWorker.addEventListener('message', onSwMsg);
        navigator.serviceWorker.addEventListener('controllerchange', finish);
        setTimeout(finish, 320);

        void (async () => {
          const registration =
            swRegistrationForUpdateRef.current ||
            (await navigator.serviceWorker.getRegistration('/')) ||
            (await navigator.serviceWorker.getRegistration());

          if (registration) {
            if (registration.waiting) {
              registration.waiting.postMessage({ type: 'SKIP_WAITING' });
            } else if (registration.installing) {
              const installing = registration.installing;
              installing.addEventListener('statechange', () => {
                if (installing.state === 'installed') {
                  (registration.waiting || installing).postMessage({ type: 'SKIP_WAITING' });
                }
              });
            }
            registration.active?.postMessage({
              type: 'CHECK_FOR_UPDATES',
              forceRefresh: true,
            });
            await registration.update().catch(() => {});
          } else {
            navigator.serviceWorker.controller?.postMessage({
              type: 'CHECK_FOR_UPDATES',
              forceRefresh: true,
            });
          }
        })();
      });

      const cachePurgePromise = (async () => {
        if (typeof window === 'undefined' || !('caches' in window)) return;
        try {
          const keys = await window.caches.keys();
          await Promise.allSettled(
            keys.map((key) => {
              if (
                !key.startsWith('calculator-max-pwa-v12') ||
                (serverDeploymentVer && !key.endsWith(serverDeploymentVer))
              ) {
                return window.caches.delete(key);
              }
              return Promise.resolve(false);
            })
          );
        } catch {
          // Ignore cache deletion error
        }
      })();

      const minSmoothDisplayPromise = new Promise<void>((resolve) => {
        setTimeout(resolve, 420);
      });

      await Promise.allSettled([swSyncPromise, cachePurgePromise, minSmoothDisplayPromise]);

      if (typeof window !== 'undefined') {
        window.location.reload();
      }
    } catch {
      setShowUpdateLoadingScreen(false);
      setIsInstallingUpdate(false);
      showNotification({
        id: 'sw-manual-update',
        message: 'Failed to complete update installation',
        type: 'error',
        duration: 2600,
      });
    }
  };

  const displayName =
    currentUser?.user_metadata?.full_name ||
    currentUser?.user_metadata?.name ||
    currentUser?.email?.split('@')[0] ||
    'Guest User';

  const displayEmail = currentUser?.email || 'Not signed in · Local Workspace';
  const avatarUrl = currentUser?.user_metadata?.avatar_url;
  const createdYear = currentUser?.created_at
    ? new Date(currentUser.created_at).getFullYear()
    : 2026;
  const planDisplayName = getPlanDisplayName(activePlanLabel);
  const memberStatusLabel = currentUser
    ? `${planDisplayName} Member · Since ${isNaN(createdYear) ? 2026 : createdYear}`
    : `${planDisplayName} · Free Plan`;

  const activeCurrencyList = currencies.length > 0 ? currencies : WORLD_CURRENCIES;
  const activeCurrencyObj = findCurrencyOption(
    currency,
    selectedCountryCode,
    activeCurrencyList
  );

  return (
    <div className="relative w-full">
      <AnimatePresence
        mode="wait"
        initial={false}
        onExitComplete={() => {
          if (typeof window !== 'undefined' && window.scrollY > 0) {
            window.scrollTo({ top: 0, behavior: 'auto' });
          }
        }}
      >
        {showSubscriptionView ? (
          <motion.div
            key="profile-subscription-subview"
            initial={{ opacity: 0, x: 18 }}
            animate={{ opacity: 1, x: 0, transition: SCREEN_ENTER_TRANSITION }}
            exit={{ opacity: 0, x: 14, transition: SCREEN_EXIT_TRANSITION }}
            className="w-full overflow-visible"
          >
            <SubscriptionView
              currentUser={currentUser}
              currency={currency}
              currencies={activeCurrencyList}
              onCurrencyChange={onCurrencyChange}
              onClose={() => {
                setShowBackupSettingsView(false);
                setShowSubscriptionView(false);
              }}
              onOpenAuthModal={onOpenAuthModal}
              onStorageSynced={(_used, limit, planId) => {
                setActivePlanLabel(planId);
                setActiveLimitBytes(limit);
              }}
              onBackupViewChange={(isOpen) => setShowBackupSettingsView(isOpen)}
              closeBackupSignal={closeBackupSignal}
              refreshSignal={refreshSignal}
            />
          </motion.div>
        ) : (
          <motion.div
            key="profile-main-settings"
            initial={{ opacity: 0, x: -16 }}
            animate={{ opacity: 1, x: 0, transition: SCREEN_ENTER_TRANSITION }}
            exit={{ opacity: 0, x: -12, transition: SCREEN_EXIT_TRANSITION }}
            className="w-full pb-8 space-y-5"
          >
      {/* Top Profile Title & Quick Session Control — Sticky flush header prevents status bar overlap */}
      <div
        data-sticky-secondary-header="profile"
        className="sticky top-0 z-40 w-full pt-2 pb-3 bg-transparent transition-colors"
      >
        <div className="w-full max-w-none px-2.5 sm:px-4 flex items-center justify-between gap-2">
        <div className="flex items-center gap-2.5 min-w-0">
          {onBack && (
            <button
              type="button"
              data-glass="back-btn"
              onClick={onBack}
              aria-label="Back"
              title="Back"
              className="min-w-[42px] min-h-[42px] rounded-2xl text-slate-800 flex items-center justify-center transition-colors cursor-pointer shrink-0 active:scale-95"
            >
              <ArrowLeft className="w-5 h-5" />
            </button>
          )}
          <span className="text-xs font-extrabold uppercase tracking-[0.14em] text-slate-700 truncate">
            Profile Settings
          </span>
        </div>
        <div className="flex items-center gap-2 shrink-0">
          <OfflineWifiIndicator />
          {currentUser ? (
            <AnimatedLogoutButton
              onClick={onSignOut}
              size="sm"
              variant="trigger"
              isConfirmOpen={isSignOutConfirmOpen}
            />
          ) : (
            <button
              type="button"
              data-glass="signin-btn"
              onClick={() => onOpenAuthModal('signin')}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 min-h-[40px] rounded-2xl text-xs font-extrabold transition-all cursor-pointer active:scale-95"
            >
              <LogIn className="w-3.5 h-3.5" />
              <span>Sign In</span>
            </button>
          )}
        </div>
        </div>
      </div>

      <div className="w-full max-w-none px-2.5 sm:px-4 space-y-5 overflow-visible">
      {/* User Identity Card: Avatar, Name, Email, Member Status */}
      <section
        aria-label="User Identity"
        className="flex flex-col items-center text-center pt-1 pb-2 space-y-2.5"
      >
        <div className="relative">
          {avatarUrl ? (
            <div
              data-glass="profile-icon"
              className="w-[84px] h-[84px] rounded-full p-1 flex items-center justify-center"
            >
              <img
                src={avatarUrl}
                alt={displayName}
                className="w-full h-full rounded-full object-cover"
                referrerPolicy="no-referrer"
              />
            </div>
          ) : (
            <div
              data-glass="profile-icon"
              className="w-[84px] h-[84px] rounded-full flex items-center justify-center text-2xl font-black"
            >
              {(displayName[0] || 'U').toUpperCase()}
            </div>
          )}
          <span
            className={`absolute -bottom-0.5 -right-0.5 w-6 h-6 rounded-full ring-2 ring-white flex items-center justify-center shadow-xs ${
              currentUser ? 'bg-emerald-500 text-white' : 'bg-slate-400 text-white'
            }`}
            title={currentUser ? 'Verified Cloud Account' : 'Guest Session'}
          >
            {currentUser ? <Check className="w-3.5 h-3.5" /> : <User className="w-3.5 h-3.5" />}
          </span>
        </div>

        <div className="space-y-0.5 min-w-0 max-w-full px-2">
          <h3 className="text-xl font-extrabold text-slate-900 tracking-tight truncate">
            {displayName}
          </h3>
          <p className="text-xs font-medium text-slate-500 truncate">{displayEmail}</p>
          <div className="pt-1 flex items-center justify-center gap-2">
            <span
              className={`inline-flex items-center gap-1.5 text-[11px] font-bold px-2.5 py-0.5 rounded-full border ${
                currentUser
                  ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                  : 'bg-slate-100 text-slate-600 border-slate-200'
              }`}
            >
              <Crown className="w-3 h-3" />
              <span>{memberStatusLabel}</span>
            </span>
          </div>
        </div>
      </section>

      {/* GROUP 1: ACCOUNT DETAILS */}
      <section aria-labelledby="profile-account-details" className="space-y-2">
        <h4
          id="profile-account-details"
          className="px-1 text-[11px] font-extrabold uppercase tracking-wider text-slate-700"
        >
          Account Details
        </h4>
        <div data-glass="surface" className="bg-white/60 rounded-2xl border border-white/80 shadow-[0_2px_12px_rgba(15,23,42,0.03)] divide-y divide-slate-200/50 overflow-hidden">
          {/* Profile Info */}
          <div>
            <button
              type="button"
              onClick={() => {
                setExpandedAccount((prev) => (prev === 'profile_info' ? null : 'profile_info'));
              }}
              className="w-full px-4 py-3.5 flex items-center justify-between gap-3 hover:bg-slate-50/80 transition-colors cursor-pointer text-left"
            >
              <div className="flex items-center gap-3 min-w-0">
                <span className="w-8 h-8 rounded-xl bg-gradient-to-br from-sky-500 to-blue-600 text-white shadow-xs shadow-sky-500/25 flex items-center justify-center shrink-0">
                  <User className="w-4 h-4" />
                </span>
                <span className="text-sm font-semibold text-slate-800 truncate">
                  Profile Info
                </span>
              </div>
              <div className="flex items-center gap-1.5 text-xs font-medium text-slate-500 shrink-0">
                <span>{currentUser ? 'Edit' : 'Guest'}</span>
                <motion.span
                  animate={{ rotate: expandedAccount === 'profile_info' ? 90 : 0 }}
                  transition={SPRING_SNAPPY}
                  className="inline-flex items-center justify-center"
                >
                  <ChevronRight className="w-4 h-4 text-slate-400" />
                </motion.span>
              </div>
            </button>

            <AnimatePresence initial={false}>
              {expandedAccount === 'profile_info' && (
                <motion.div
                  key="accordion-profile-info"
                  initial={{ opacity: 0, height: 0 }}
                  animate={{ opacity: 1, height: 'auto' }}
                  exit={{ opacity: 0, height: 0 }}
                  transition={{ duration: 0.2, ease: EASE_120HZ }}
                  className="overflow-hidden"
                >
                  <div className="px-4 pb-4 pt-1 bg-slate-50/60 border-t border-slate-100 space-y-3">
                    {currentUser ? (
                      <form onSubmit={handleSaveProfileInfo} className="space-y-2.5">
                        <div>
                          <label className="block text-[11px] font-bold text-slate-600 mb-1">
                            Display Name
                          </label>
                          <input
                            type="text"
                            value={editName}
                            onChange={(e) => setEditName(e.target.value)}
                            maxLength={80}
                            className="w-full bg-white border border-slate-200 rounded-xl px-3 py-2 text-xs font-semibold text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-100 focus:border-blue-400"
                            placeholder="Your display name"
                          />
                        </div>
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-[11px] text-slate-500 truncate">
                            Email: {displayEmail}
                          </span>
                          <button
                            type="submit"
                            disabled={savingProfile}
                            className="px-3.5 py-1.5 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold transition-colors cursor-pointer disabled:opacity-50 shrink-0"
                          >
                            {savingProfile ? 'Saving...' : 'Save'}
                          </button>
                        </div>
                      </form>
                    ) : (
                      <div className="flex items-center justify-between gap-3 py-1">
                        <p className="text-xs text-slate-600">
                          Sign in to personalize your profile and sync calculations across devices.
                        </p>
                        <button
                          type="button"
                          data-glass="signin-btn"
                          onClick={() => onOpenAuthModal('signin')}
                          className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-extrabold shrink-0 cursor-pointer transition-all active:scale-95"
                        >
                          <LogIn className="w-3.5 h-3.5" />
                          <span>Sign In</span>
                        </button>
                      </div>
                    )}
                  </div>
                </motion.div>
              )}
            </AnimatePresence>
          </div>

          {/* Security & Password */}
          <div>
            <button
              type="button"
              onClick={() =>
                setExpandedAccount((prev) => (prev === 'security' ? null : 'security'))
              }
              className="w-full px-4 py-3.5 flex items-center justify-between gap-3 hover:bg-slate-50/80 transition-colors cursor-pointer text-left"
            >
              <div className="flex items-center gap-3 min-w-0">
                <span className="w-8 h-8 rounded-xl bg-gradient-to-br from-emerald-500 to-teal-600 text-white shadow-xs shadow-emerald-500/25 flex items-center justify-center shrink-0">
                  <ShieldCheck className="w-4 h-4" />
                </span>
                <span className="text-sm font-semibold text-slate-800 truncate">
                  Security &amp; Password
                </span>
              </div>
              <div className="flex items-center gap-1.5 text-xs font-semibold text-emerald-700 shrink-0">
                <span className="hidden sm:inline">Encrypted</span>
                <motion.span
                  animate={{ rotate: expandedAccount === 'security' ? 90 : 0 }}
                  transition={SPRING_SNAPPY}
                  className="inline-flex items-center justify-center"
                >
                  <ChevronRight className="w-4 h-4 text-slate-400" />
                </motion.span>
              </div>
            </button>

            <AnimatePresence initial={false}>
              {expandedAccount === 'security' && (
                <motion.div
                  key="accordion-security"
                  initial={{ opacity: 0, height: 0 }}
                  animate={{ opacity: 1, height: 'auto' }}
                  exit={{ opacity: 0, height: 0 }}
                  transition={{ duration: 0.2, ease: EASE_120HZ }}
                  className="overflow-hidden"
                >
                  <div className="px-4 pb-4 pt-2 bg-slate-50/60 border-t border-slate-100 space-y-2.5">
                    {currentUser ? (
                      authProvider.isEmailPassword ? (
                        <button
                          type="button"
                          onClick={() => onOpenAuthModal('update_password')}
                          className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-white hover:bg-slate-100 border border-slate-200 text-xs font-bold text-slate-800 transition-colors cursor-pointer"
                        >
                          <KeyRound className="w-3.5 h-3.5 text-indigo-600" />
                          <span>Change Account Password</span>
                        </button>
                      ) : (
                        <p className="text-[11px] font-medium text-slate-500">
                          {authProvider.isGoogle
                            ? 'Signed in with Google · Password management is handled by your Google Account.'
                            : 'Demo session · Sign in with email and password to manage an account password.'}
                        </p>
                      )
                    ) : (
                      <button
                        type="button"
                        data-glass="signin-btn"
                        onClick={() => onOpenAuthModal('signin')}
                        className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-extrabold transition-all cursor-pointer active:scale-95"
                      >
                        <LogIn className="w-3.5 h-3.5" />
                        <span>Sign In to Manage Password</span>
                      </button>
                    )}
                  </div>
                </motion.div>
              )}
            </AnimatePresence>
          </div>

          {/* Subscriptions (Opens dedicated Subscription & 10MB Storage Status View) */}
          <div>
            <button
              type="button"
              onClick={() => setShowSubscriptionView(true)}
              className="w-full px-4 py-3.5 flex items-center justify-between gap-3 hover:bg-slate-50/80 transition-colors cursor-pointer text-left"
            >
              <div className="flex items-center gap-3 min-w-0">
                <span className="w-8 h-8 rounded-xl bg-gradient-to-br from-amber-500 to-orange-500 text-white shadow-xs shadow-amber-500/25 flex items-center justify-center shrink-0">
                  <Crown className="w-4 h-4" />
                </span>
                <div className="min-w-0">
                  <span className="block text-sm font-semibold text-slate-800 truncate">
                    Subscriptions
                  </span>
                  <span className="block text-[11px] text-slate-500 truncate">
                    {formatStorageLimitLabel(activeLimitBytes)} Cloud Storage Limit · Plans &amp; Usage
                  </span>
                </div>
              </div>
              <div className="flex items-center gap-1.5 text-xs font-semibold shrink-0">
                <span className={activePlanLabel === 'starter' ? 'text-slate-600 uppercase' : 'text-emerald-600 uppercase'}>
                  {activePlanLabel === 'starter'
                    ? 'Starter · Free'
                    : `${planDisplayName} · Active`}
                </span>
                <ChevronRight className="w-4 h-4 text-slate-400" />
              </div>
            </button>
          </div>
        </div>
      </section>

      {/* TEMPORARY MODULAR GLASSMORPHISM LAB (Safe to remove this single line when tuning is complete) */}
      <GlassmorphismLabSection />

      {/* GROUP 2: PREFERENCES & NOTIFICATIONS */}
      <section aria-labelledby="profile-preferences" className="space-y-2">
        <h4
          id="profile-preferences"
          className="px-1 text-[11px] font-extrabold uppercase tracking-wider text-slate-700"
        >
          Preferences &amp; Notifications
        </h4>
        <div data-glass="surface" className="bg-white/60 rounded-2xl border border-white/80 shadow-[0_2px_12px_rgba(15,23,42,0.03)] divide-y divide-slate-200/50 overflow-hidden">
          {/* Theme Toggle */}
          <div className="px-4 py-3.5 flex items-center justify-between gap-3">
            <div className="flex items-center gap-3 min-w-0">
              <span className="w-8 h-8 rounded-xl bg-gradient-to-br from-blue-500 to-indigo-600 text-white shadow-xs shadow-blue-500/25 flex items-center justify-center shrink-0">
                {themeMode === 'dark' ? (
                  <Moon className="w-4 h-4" />
                ) : (
                  <Sun className="w-4 h-4" />
                )}
              </span>
              <span className="text-sm font-semibold text-slate-800 truncate">Theme</span>
            </div>
            <div className="flex items-center gap-2.5 shrink-0">
              <span className="text-xs font-medium text-slate-500">
                {themeMode === 'dark' ? 'Dark' : 'Light'}
              </span>
              <button
                type="button"
                data-motion-control="true"
                role="switch"
                aria-checked={themeMode === 'dark'}
                aria-label="Toggle Light or Dark theme"
                onClick={toggleTheme}
                className={`relative w-11 h-6 rounded-full transition-colors cursor-pointer ${
                  themeMode === 'dark' ? 'bg-slate-900' : 'bg-slate-300'
                }`}
              >
                <motion.span
                  animate={{ x: themeMode === 'dark' ? 20 : 0 }}
                  transition={SPRING_SNAPPY}
                  style={GPU_STYLE}
                  className="absolute top-0.5 left-0.5 w-5 h-5 rounded-full bg-white shadow-xs"
                />
              </button>
            </div>
          </div>



          {/* Currency Selection (Opens searchable 196-country popup modal) */}
          <button
            type="button"
            onClick={() => setShowCurrencyModal(true)}
            aria-label="Open Currency Selection"
            className="w-full px-4 py-3.5 min-h-[54px] flex items-center justify-between gap-3 hover:bg-slate-50/80 active:bg-slate-100/70 transition-colors cursor-pointer text-left"
          >
            <div className="flex items-center gap-3 min-w-0">
              <span className="w-8 h-8 rounded-xl bg-gradient-to-br from-amber-500 to-orange-500 text-white shadow-xs shadow-amber-500/25 flex items-center justify-center shrink-0">
                <Coins className="w-4 h-4" />
              </span>
              <div className="min-w-0">
                <span className="block text-sm font-semibold text-slate-800 truncate">
                  Currency Selection
                </span>
                <span className="block text-[11px] font-medium text-slate-500 truncate">
                  {activeCurrencyObj.country} · {activeCurrencyObj.name}
                </span>
              </div>
            </div>

            <div data-glass="control" className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl bg-white/60 text-slate-800 shrink-0">
              <span className="text-sm leading-none" aria-hidden="true">
                {activeCurrencyObj.flag}
              </span>
              <span className="font-mono tabular-nums text-xs font-bold">
                {activeCurrencyObj.symbol} {activeCurrencyObj.code}
              </span>
              <ChevronRight className="w-3.5 h-3.5 text-slate-400" />
            </div>
          </button>

          {/* Unit System */}
          <div className="px-4 py-3.5 flex items-center justify-between gap-3">
            <div className="flex items-center gap-3 min-w-0">
              <span className="w-8 h-8 rounded-xl bg-gradient-to-br from-emerald-500 to-green-600 text-white shadow-xs shadow-emerald-500/25 flex items-center justify-center shrink-0">
                <Ruler className="w-4 h-4" />
              </span>
              <span className="text-sm font-semibold text-slate-800 truncate">Unit System</span>
            </div>
            <button
              type="button"
              data-glass="control"
              onClick={toggleUnitSystem}
              className="px-3 py-1.5 rounded-xl bg-white/60 text-xs font-bold text-slate-700 transition-colors cursor-pointer shrink-0"
            >
              {unitSystem === 'metric' ? 'Metric (kg / m)' : 'Imperial (lb / ft)'}
            </button>
          </div>

          {/* Notification Settings Sub-header */}
          <div className="px-4 py-2.5 bg-slate-50/70">
            <span className="text-[11px] font-bold text-slate-500 uppercase tracking-wider">
              Notification Settings
            </span>
          </div>

          {/* App Updates Toggle */}
          <div className="px-4 py-3.5 flex items-center justify-between gap-3">
            <div className="flex items-center gap-3 min-w-0">
              <span className="w-8 h-8 rounded-xl bg-gradient-to-br from-sky-500 to-cyan-600 text-white shadow-xs shadow-sky-500/25 flex items-center justify-center shrink-0">
                <Sparkles className="w-4 h-4" />
              </span>
              <span className="text-sm font-semibold text-slate-800 truncate">App Updates</span>
            </div>
            <button
              type="button"
              data-motion-control="true"
              role="switch"
              aria-checked={notifyUpdates}
              aria-label="Toggle App Updates notifications"
              onClick={toggleNotifyUpdates}
              className={`relative w-11 h-6 rounded-full transition-colors cursor-pointer shrink-0 ${
                notifyUpdates ? 'bg-emerald-500' : 'bg-slate-300'
              }`}
            >
              <motion.span
                animate={{ x: notifyUpdates ? 20 : 0 }}
                transition={SPRING_SNAPPY}
                style={GPU_STYLE}
                className="absolute top-0.5 left-0.5 w-5 h-5 rounded-full bg-white shadow-xs"
              />
            </button>
          </div>

          {/* Goal Alerts Toggle */}
          <div className="px-4 py-3.5 flex items-center justify-between gap-3">
            <div className="flex items-center gap-3 min-w-0">
              <span className="w-8 h-8 rounded-xl bg-gradient-to-br from-rose-500 to-pink-600 text-white shadow-xs shadow-rose-500/25 flex items-center justify-center shrink-0">
                <Bell className="w-4 h-4" />
              </span>
              <span className="text-sm font-semibold text-slate-800 truncate">Goal Alerts</span>
            </div>
            <button
              type="button"
              data-motion-control="true"
              role="switch"
              aria-checked={notifyGoals}
              aria-label="Toggle Goal Alerts notifications"
              onClick={toggleNotifyGoals}
              className={`relative w-11 h-6 rounded-full transition-colors cursor-pointer shrink-0 ${
                notifyGoals ? 'bg-emerald-500' : 'bg-slate-300'
              }`}
            >
              <motion.span
                animate={{ x: notifyGoals ? 20 : 0 }}
                transition={SPRING_SNAPPY}
                style={GPU_STYLE}
                className="absolute top-0.5 left-0.5 w-5 h-5 rounded-full bg-white shadow-xs"
              />
            </button>
          </div>

          {/* Push Notifications Permission & Offline Reminder Delivery */}
          <div className="px-4 py-3.5 space-y-2">
            <div className="flex items-center justify-between gap-3">
              <div className="flex items-center gap-3 min-w-0">
                <span
                  className={`w-8 h-8 rounded-xl flex items-center justify-center shrink-0 text-white shadow-xs ${
                    notificationPermission === 'granted'
                      ? 'bg-gradient-to-br from-emerald-500 to-teal-600 shadow-emerald-500/25'
                      : notificationPermission === 'denied'
                      ? 'bg-gradient-to-br from-amber-500 to-orange-600 shadow-amber-500/25'
                      : 'bg-gradient-to-br from-indigo-500 to-violet-600 shadow-indigo-500/25'
                  }`}
                >
                  <Bell className="w-4 h-4" />
                </span>
                <div className="min-w-0">
                  <span className="block text-sm font-semibold text-slate-800 truncate">
                    Offline Push Reminders
                  </span>
                  <span className="block text-[11px] text-slate-500 truncate">
                    {notificationPermission === 'granted'
                      ? 'Enabled — delivers alerts offline'
                      : notificationPermission === 'denied'
                      ? 'Blocked in browser site settings'
                      : notificationPermission === 'unsupported'
                      ? 'Not supported on this browser'
                      : 'Permission needed for scheduled alerts'}
                  </span>
                </div>
              </div>

              <div className="flex items-center gap-1.5 shrink-0">
                {notificationPermission === 'granted' ? (
                  <button
                    type="button"
                    onClick={handleSendTestPush}
                    className="px-3 py-1.5 rounded-xl bg-emerald-50 hover:bg-emerald-100 text-emerald-700 border border-emerald-200 text-xs font-bold transition-colors cursor-pointer"
                  >
                    Test Alert
                  </button>
                ) : notificationPermission === 'denied' ? (
                  <button
                    type="button"
                    onClick={() => setSkipBlockedPushPopup(false)}
                    className="px-3 py-1.5 rounded-xl bg-amber-100 hover:bg-amber-200/80 text-amber-800 border border-amber-200 text-xs font-extrabold transition-colors cursor-pointer"
                  >
                    Unblock Guide
                  </button>
                ) : notificationPermission !== 'unsupported' ? (
                  <button
                    type="button"
                    onClick={handleEnablePushNotifications}
                    className="px-3 py-1.5 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-xs font-bold transition-colors cursor-pointer"
                  >
                    Allow Push
                  </button>
                ) : null}
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* GROUP 3: DATA & BACKUP */}
      <section aria-labelledby="profile-data-backup" className="space-y-2">
        <h4
          id="profile-data-backup"
          className="px-1 text-[11px] font-extrabold uppercase tracking-wider text-slate-700"
        >
          Data &amp; Backup
        </h4>
        <div data-glass="surface" className="bg-white/60 rounded-2xl border border-white/80 shadow-[0_2px_12px_rgba(15,23,42,0.03)] divide-y divide-slate-200/50 overflow-hidden">
          {/* Sync with Cloud */}
          <button
            type="button"
            onClick={handleManualCloudSync}
            disabled={isSyncing}
            className="w-full px-4 py-3.5 flex items-center justify-between gap-3 hover:bg-slate-50/80 transition-colors cursor-pointer text-left disabled:opacity-60"
          >
            <div className="flex items-center gap-3 min-w-0">
              <span className="w-8 h-8 rounded-xl bg-gradient-to-br from-blue-500 to-indigo-600 text-white shadow-xs shadow-blue-500/25 flex items-center justify-center shrink-0">
                {isSyncing ? (
                  <RefreshCw className="w-4 h-4 animate-spin" />
                ) : (
                  <Cloud className="w-4 h-4" />
                )}
              </span>
              <div className="min-w-0">
                <span className="block text-sm font-semibold text-slate-800 truncate">
                  Sync with Cloud
                </span>
                <span className="block text-[11px] text-slate-500 truncate">
                  {pendingSyncCount > 0
                    ? `${pendingSyncCount} offline change${pendingSyncCount === 1 ? '' : 's'} waiting to sync`
                    : 'PostgreSQL & Supabase Cloud'}
                </span>
              </div>
            </div>
            <span className="text-[11px] font-medium text-slate-500 text-right shrink-0">
              {isSyncing ? 'Syncing...' : lastSyncedText}
            </span>
          </button>

          {/* Update App (No subtitle text; checks for new version and opens Release Notes popup) */}
          <button
            type="button"
            onClick={handleManualAppUpdate}
            disabled={isUpdatingApp || isInstallingUpdate}
            aria-busy={isUpdatingApp || isInstallingUpdate}
            className="w-full px-4 py-3.5 flex items-center justify-between gap-3 hover:bg-slate-50/80 transition-colors cursor-pointer text-left disabled:opacity-60"
          >
            <div className="flex items-center gap-3 min-w-0">
              <span className="w-8 h-8 rounded-xl bg-gradient-to-br from-indigo-500 to-violet-600 text-white shadow-xs shadow-indigo-500/25 flex items-center justify-center shrink-0">
                <RefreshCw className={`w-4 h-4 ${isUpdatingApp || isInstallingUpdate ? 'animate-spin' : ''}`} />
              </span>
              <span className="text-sm font-semibold text-slate-800 truncate">
                Update App
              </span>
            </div>
            <span className="text-[11px] font-medium text-slate-500 text-right shrink-0">
              {isUpdatingApp
                ? 'Checking...'
                : isInstallingUpdate
                ? 'Installing...'
                : appUpdateStatusText}
            </span>
          </button>
        </div>
      </section>

      {/* GROUP 4: ABOUT / DEVELOPER BIO & SOCIAL LINKS */}
      <section aria-labelledby="profile-about-section" className="space-y-2">
        <h4
          id="profile-about-section"
          className="px-1 text-[11px] font-extrabold uppercase tracking-wider text-slate-700"
        >
          About
        </h4>
        <div data-glass="surface" className="bg-white/60 rounded-2xl border border-white/80 shadow-[0_2px_12px_rgba(15,23,42,0.03)] p-5 space-y-4">
          <div className="text-center space-y-2.5">
            <span className="block text-[11px] font-extrabold uppercase tracking-[0.12em] text-slate-800">
              About the Developer
            </span>
            <div className="w-16 h-16 rounded-full mx-auto bg-gradient-to-br from-sky-500 via-blue-600 to-indigo-700 text-white ring-4 ring-slate-100 shadow-sm flex items-center justify-center text-lg font-black">
              SD
            </div>
            <p className="text-xs sm:text-[13px] text-slate-600 leading-relaxed max-w-md mx-auto">
              Crafted with passion by <strong className="text-slate-800">Sudip Debnath</strong>,
              a software developer dedicated to making powerful everyday calculation tools simple
              and fast. <strong className="text-slate-800">Calculator Max</strong> brings scientific
              math, financial planners, notes, and tasks into one unified hub.
            </p>
          </div>

          <div className="pt-2 border-t border-slate-100 space-y-2.5">
            <a
              href="https://www.instagram.com/sudipdebnath416?rpxt=MWUzbTA1ZW43a2w4Ng=="
              target="_blank"
              rel="noopener noreferrer"
              className="relative z-10 flex items-center justify-between gap-3 px-3.5 py-2.5 min-h-[44px] rounded-xl bg-slate-50/90 hover:bg-pink-50/70 border border-slate-200/70 hover:border-pink-200 transition-colors cursor-pointer group"
            >
              <span className="flex items-center gap-3 min-w-0">
                <span className="w-8 h-8 rounded-lg bg-gradient-to-tr from-amber-500 via-pink-500 to-purple-600 text-white flex items-center justify-center shrink-0">
                  <Instagram className="w-4 h-4" />
                </span>
                <span className="text-xs sm:text-sm font-semibold text-blue-600 group-hover:text-pink-700 underline decoration-blue-300 underline-offset-2 truncate">
                  Follow @sudipdebnath416 on Instagram
                </span>
              </span>
              <ExternalLink className="w-3.5 h-3.5 text-slate-400 shrink-0" />
            </a>

            <a
              href="https://www.facebook.com/share/1CSqc7Rdfu/"
              target="_blank"
              rel="noopener noreferrer"
              className="relative z-10 flex items-center justify-between gap-3 px-3.5 py-2.5 min-h-[44px] rounded-xl bg-slate-50/90 hover:bg-blue-50/80 border border-slate-200/70 hover:border-blue-200 transition-colors cursor-pointer group"
            >
              <span className="flex items-center gap-3 min-w-0">
                <span className="w-8 h-8 rounded-lg bg-[#1877F2] text-white flex items-center justify-center shrink-0">
                  <Facebook className="w-4 h-4" />
                </span>
                <span className="text-xs sm:text-sm font-semibold text-blue-600 group-hover:text-blue-700 underline decoration-blue-300 underline-offset-2 truncate">
                  Connect on Facebook
                </span>
              </span>
              <ExternalLink className="w-3.5 h-3.5 text-slate-400 shrink-0" />
            </a>

            <a
              href="mailto:sudipdebnathgff1@gmail.com?subject=Calculator%20Max%20Feedback"
              aria-label="Send Feedback to sudipdebnathgff1@gmail.com"
              className="relative z-10 flex items-center justify-between gap-3 px-3.5 py-2.5 min-h-[44px] rounded-xl bg-slate-50/90 hover:bg-indigo-50/80 border border-slate-200/70 hover:border-indigo-200 transition-colors cursor-pointer group"
            >
              <span className="flex items-center gap-3 min-w-0">
                <span className="w-8 h-8 rounded-lg bg-gradient-to-br from-indigo-600 to-blue-600 text-white flex items-center justify-center shrink-0">
                  <Mail className="w-4 h-4" />
                </span>
                <span className="flex flex-col min-w-0">
                  <span className="text-xs sm:text-sm font-semibold text-slate-900 group-hover:text-indigo-700 truncate">
                    Feedback
                  </span>
                  <span className="text-[11px] text-slate-500 truncate">
                    sudipdebnathgff1@gmail.com
                  </span>
                </span>
              </span>
              <ChevronRight className="w-4 h-4 text-slate-400 group-hover:text-indigo-500 shrink-0" />
            </a>
          </div>
        </div>
      </section>
      </div>

      {/* Popup Modal for Blocked Offline Push Reminders with Cross (X) Button to Skip */}
      {typeof document !== 'undefined' &&
        createPortal(
          <AnimatePresence>
            {notificationPermission === 'denied' && !skipBlockedPushPopup && (
              <motion.div
                key="blocked-push-backdrop"
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                exit={{ opacity: 0 }}
                transition={BACKDROP_TRANSITION}
                role="dialog"
                aria-modal="true"
                aria-labelledby="blocked-push-popup-title"
                data-glass="backdrop"
                onClick={() => setSkipBlockedPushPopup(true)}
                className="fixed inset-0 z-[99999] flex items-center justify-center p-4 bg-slate-950/45 backdrop-blur-xl"
              >
                <motion.div
                  data-glass="modal"
                  initial={{ opacity: 0, scale: 0.95, y: 12 }}
                  animate={{ opacity: 1, scale: 1, y: 0 }}
                  exit={{ opacity: 0, scale: 0.96, y: 8 }}
                  transition={SPRING_MODAL}
                  style={GPU_STYLE}
                  onClick={(e) => e.stopPropagation()}
                  className="w-full max-w-md bg-white/75 rounded-3xl border border-white/85 shadow-2xl p-6 space-y-4 relative overflow-hidden"
                >
                  {/* Top Header with Cross (X) Button for Skip */}
                  <div className="flex items-start justify-between gap-3">
                    <div className="flex items-start gap-3 min-w-0">
                      <span className="w-11 h-11 rounded-2xl bg-amber-100 text-amber-700 flex items-center justify-center shrink-0 border border-amber-200">
                        <Lock className="w-5 h-5" />
                      </span>
                      <div className="min-w-0">
                        <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-amber-100 text-amber-800 text-[10px] font-extrabold uppercase tracking-wider mb-1">
                          Permission Blocked
                        </span>
                        <h3
                          id="blocked-push-popup-title"
                          className="text-base sm:text-lg font-extrabold text-slate-900 leading-snug"
                        >
                          Enable Browser Push Reminders
                        </h3>
                      </div>
                    </div>

                    <button
                      type="button"
                      onClick={() => setSkipBlockedPushPopup(true)}
                      aria-label="Skip and close popup"
                      title="Skip for now"
                      className="w-9 h-9 rounded-full bg-slate-100 hover:bg-slate-200 text-slate-500 hover:text-slate-800 flex items-center justify-center transition-colors cursor-pointer shrink-0"
                    >
                      <X className="w-4.5 h-4.5" />
                    </button>
                  </div>

                  <p className="text-xs text-slate-600 leading-relaxed">
                    Offline Push Reminders are currently blocked in your browser settings. Follow these quick steps to allow notifications, or use the close button to skip for now:
                  </p>

                  <div className="bg-slate-50 rounded-2xl p-4 border border-slate-200/80 space-y-2.5 text-xs text-slate-700 font-medium">
                    <div className="flex items-start gap-2.5">
                      <span className="w-5 h-5 rounded-full bg-amber-100 text-amber-800 border border-amber-200 flex items-center justify-center font-extrabold text-[11px] shrink-0 mt-0.5">
                        1
                      </span>
                      <p>
                        Click the <strong className="text-slate-900">Lock / Site Settings icon</strong> on the left side of your browser&apos;s address bar.
                      </p>
                    </div>
                    <div className="flex items-start gap-2.5">
                      <span className="w-5 h-5 rounded-full bg-amber-100 text-amber-800 border border-amber-200 flex items-center justify-center font-extrabold text-[11px] shrink-0 mt-0.5">
                        2
                      </span>
                      <p>
                        Find <strong className="text-slate-900">Notifications</strong> in the permissions menu.
                      </p>
                    </div>
                    <div className="flex items-start gap-2.5">
                      <span className="w-5 h-5 rounded-full bg-amber-100 text-amber-800 border border-amber-200 flex items-center justify-center font-extrabold text-[11px] shrink-0 mt-0.5">
                        3
                      </span>
                      <p>
                        Change the setting from{' '}
                        <span className="px-1.5 py-0.5 rounded bg-rose-100 text-rose-700 font-bold">
                          Block
                        </span>{' '}
                        to{' '}
                        <span className="px-1.5 py-0.5 rounded bg-emerald-100 text-emerald-700 font-bold">
                          Allow
                        </span>
                        .
                      </p>
                    </div>
                    <div className="flex items-start gap-2.5">
                      <span className="w-5 h-5 rounded-full bg-amber-100 text-amber-800 border border-amber-200 flex items-center justify-center font-extrabold text-[11px] shrink-0 mt-0.5">
                        4
                      </span>
                      <p>
                        Once switched to <strong className="text-slate-900">Allow</strong>, this popup automatically closes.
                      </p>
                    </div>
                  </div>

                  <div className="flex items-center justify-between gap-2.5 pt-1">
                    <button
                      type="button"
                      onClick={() => setSkipBlockedPushPopup(true)}
                      className="px-4 py-2.5 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-bold transition-colors cursor-pointer"
                    >
                      Skip for Now
                    </button>
                    <button
                      type="button"
                      onClick={handleEnablePushNotifications}
                      className="px-4 py-2.5 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-extrabold shadow-md transition-all cursor-pointer shrink-0"
                    >
                      Verify Permission Now
                    </button>
                  </div>
                </motion.div>
              </motion.div>
            )}
          </AnimatePresence>,
          document.body
        )}

      {/* Popup Modal for Available App Update with Release Notes & Confirm Update Button */}
      {typeof document !== 'undefined' &&
        createPortal(
          <AnimatePresence>
            {pendingUpdateModal && (
              <motion.div
                key="app-update-backdrop"
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                exit={{ opacity: 0 }}
                transition={
                  showUpdateLoadingScreen || isInstallingUpdate
                    ? { duration: 0.04, ease: 'linear' }
                    : BACKDROP_TRANSITION
                }
                role="dialog"
                aria-modal="true"
                aria-labelledby="app-update-release-notes-title"
                onClick={() => {
                  if (!isInstallingUpdate) {
                    setPendingUpdateModal(null);
                  }
                }}
                data-glass={showUpdateLoadingScreen || isInstallingUpdate ? undefined : 'backdrop'}
                className={`fixed inset-0 z-[99999] flex items-center justify-center p-4 bg-slate-950/45 ${
                  showUpdateLoadingScreen || isInstallingUpdate ? '' : 'backdrop-blur-xl'
                }`}
              >
                <motion.div
                  data-glass="modal"
                  initial={{ opacity: 0, scale: 0.95, y: 12 }}
                  animate={{ opacity: 1, scale: 1, y: 0 }}
                  exit={{ opacity: 0, scale: 0.96, y: 8 }}
                  transition={
                    showUpdateLoadingScreen || isInstallingUpdate
                      ? { duration: 0.04, ease: 'linear' }
                      : SPRING_MODAL
                  }
                  style={GPU_STYLE}
                  onClick={(e) => e.stopPropagation()}
                  className="w-full max-w-md bg-white/75 rounded-3xl border border-white/85 shadow-2xl p-6 space-y-4 relative overflow-hidden"
                >
                  {/* Top Header */}
                  <div className="flex items-start justify-between gap-3">
                    <div className="flex items-center gap-3 min-w-0">
                      <span className="w-11 h-11 rounded-2xl bg-indigo-100 text-indigo-600 flex items-center justify-center shrink-0 border border-indigo-200/80">
                        <RefreshCw className={`w-5 h-5 ${isInstallingUpdate ? 'animate-spin' : ''}`} />
                      </span>
                      <div className="min-w-0">
                        <div className="flex items-baseline gap-2 flex-wrap">
                          <h3
                            id="app-update-release-notes-title"
                            className="text-base sm:text-lg font-extrabold text-slate-900 leading-tight"
                          >
                            Calculator Max
                          </h3>
                          <span className="text-xs font-bold text-slate-500 tabular-nums">
                            {pendingUpdateModal.currentVersion}
                          </span>
                        </div>
                        <p className="mt-0.5 text-xs font-extrabold text-indigo-600 tracking-tight tabular-nums">
                          New Version Available {pendingUpdateModal.releaseVersion}
                        </p>
                      </div>
                    </div>

                    <button
                      type="button"
                      disabled={isInstallingUpdate}
                      onClick={() => setPendingUpdateModal(null)}
                      aria-label="Close update dialog"
                      className="w-9 h-9 rounded-full bg-slate-100 hover:bg-slate-200 text-slate-500 hover:text-slate-800 flex items-center justify-center transition-colors cursor-pointer shrink-0 disabled:opacity-50"
                    >
                      <X className="w-4.5 h-4.5" />
                    </button>
                  </div>

                  <p className="text-xs text-slate-600 leading-relaxed">
                    A new version of Calculator Max is ready to install. Review what&apos;s new below and tap <strong className="text-slate-900">Confirm Update</strong> to apply the update:
                  </p>

                  {/* Release Notes List */}
                  <div className="bg-slate-50 rounded-2xl p-4 border border-slate-200/80 space-y-2.5 max-h-56 overflow-y-auto">
                    <p className="text-[11px] font-extrabold uppercase tracking-wider text-slate-500">
                      What&apos;s New
                    </p>
                    <ul className="space-y-2 text-xs text-slate-700 font-medium">
                      {pendingUpdateModal.notes.map((note, idx) => (
                        <li key={idx} className="flex items-start gap-2.5">
                          <span className="w-4 h-4 rounded-full bg-emerald-100 text-emerald-700 flex items-center justify-center shrink-0 mt-0.5">
                            <Check className="w-2.5 h-2.5 stroke-[3]" />
                          </span>
                          <span className="leading-relaxed">{note}</span>
                        </li>
                      ))}
                    </ul>
                  </div>

                  {/* Action Buttons */}
                  <div className="flex items-center justify-end gap-2.5 pt-1">
                    <button
                      type="button"
                      disabled={isInstallingUpdate}
                      onClick={() => setPendingUpdateModal(null)}
                      className="px-4 py-2.5 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-bold transition-colors cursor-pointer disabled:opacity-50"
                    >
                      Later
                    </button>
                    <button
                      type="button"
                      disabled={isInstallingUpdate}
                      onClick={handleConfirmAppUpdate}
                      className="inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-extrabold shadow-md transition-all cursor-pointer shrink-0 disabled:opacity-60"
                    >
                      {isInstallingUpdate ? (
                        <>
                          <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                          <span>Installing...</span>
                        </>
                      ) : (
                        <span>Confirm Update</span>
                      )}
                    </button>
                  </div>
                </motion.div>
              </motion.div>
            )}
          </AnimatePresence>,
          document.body
        )}
          </motion.div>
        )}
      </AnimatePresence>

      {/* Smooth GPU-Composited Full-Screen Update Loading Screen (Synchronously mounted via flushSync on Confirm Update) */}
      {showUpdateLoadingScreen &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            role="status"
            aria-live="polite"
            aria-label="Calculator Max updating loading screen"
            className={`calcmax-loading-overlay fixed inset-0 z-[100010] flex flex-col items-center justify-between px-6 py-10 select-none overflow-hidden ${
              themeMode === 'dark' ? 'bg-[#0b1120] text-white' : 'bg-[#f5f7fa] text-slate-900'
            }`}
          >
            {/* Subtle static radial ambient glow (zero runtime blur compositing cost) */}
            <div
              aria-hidden="true"
              className="pointer-events-none absolute inset-0"
              style={{
                background:
                  themeMode === 'dark'
                    ? 'radial-gradient(circle at 50% 46%, rgba(59, 130, 246, 0.16) 0%, rgba(79, 70, 229, 0.06) 28%, rgba(11, 17, 32, 0) 62%)'
                    : 'radial-gradient(circle at 50% 46%, rgba(37, 99, 235, 0.12) 0%, rgba(79, 70, 229, 0.04) 28%, rgba(245, 247, 250, 0) 62%)',
              }}
            />

            <div className="h-12 relative z-10" aria-hidden="true" />

            <div className="calcmax-loading-emblem relative z-10 flex flex-col items-center justify-center gap-6">
              <div className="relative w-[116px] h-[116px] flex items-center justify-center">
                {/* Static hairline circular track */}
                <span
                  aria-hidden="true"
                  className={`absolute inset-0 rounded-full border ${
                    themeMode === 'dark' ? 'border-blue-400/15' : 'border-blue-600/12'
                  }`}
                />
                {/* Pure GPU-composited tapered conic-gradient orbital spinner */}
                <span
                  aria-hidden="true"
                  className={`calcmax-spinner-ring ${
                    themeMode === 'dark'
                      ? 'calcmax-spinner-ring-dark'
                      : 'calcmax-spinner-ring-light'
                  }`}
                />
                {/* Centered Calculator Max App Icon Card */}
                <div
                  className={`relative z-10 w-[76px] h-[76px] rounded-[22px] border flex items-center justify-center p-2 ${
                    themeMode === 'dark'
                      ? 'bg-slate-900 border-slate-700/80 shadow-[0_14px_34px_rgba(37,99,235,0.22)]'
                      : 'bg-white border-slate-200/90 shadow-[0_14px_34px_rgba(37,99,235,0.16)]'
                  }`}
                >
                  <Image
                    src="/pwa-192x192.png"
                    alt="Calculator Max Logo"
                    width={60}
                    height={60}
                    priority
                    className="w-[60px] h-[60px] rounded-[16px] object-contain"
                    referrerPolicy="no-referrer"
                  />
                </div>
              </div>

              <p
                className={`text-sm font-bold tracking-tight tabular-nums ${
                  themeMode === 'dark' ? 'text-slate-300' : 'text-slate-600'
                }`}
              >
                {updatingReleaseVersion
                  ? `Updating to ${updatingReleaseVersion}...`
                  : 'Applying update...'}
              </p>
            </div>

            <div className="calcmax-loading-brand relative z-10 w-full flex flex-col items-center justify-end pb-4 sm:pb-6 text-center">
              <p
                className={`text-[11px] font-bold uppercase tracking-[0.2em] mb-1 ${
                  themeMode === 'dark' ? 'text-blue-400' : 'text-blue-600'
                }`}
              >
                Smart Retail &amp; Math Suite
              </p>
              <p
                className={`text-2xl sm:text-3xl font-extrabold tracking-tight leading-tight m-0 ${
                  themeMode === 'dark' ? 'text-white' : 'text-slate-900'
                }`}
              >
                Calculator Max
              </p>
            </div>
          </div>,
          document.body
        )}

      <CurrencySelectionModal
        isOpen={showCurrencyModal}
        onClose={() => setShowCurrencyModal(false)}
        currencies={activeCurrencyList}
        selectedOption={activeCurrencyObj}
        onSelect={(option) => {
          if (onCurrencySelect) {
            onCurrencySelect(option);
          } else {
            onCurrencyChange(option.symbol);
          }
          showNotification({
            id: 'pref-currency',
            message: `Currency set to ${option.flag} ${option.country} (${option.symbol} ${option.code})`,
            type: 'info',
            duration: 2000,
          });
        }}
      />
    </div>
  );
}
