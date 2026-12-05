'use client';

import React, { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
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
  Settings,
  Code2,
  Info,
  Trash2,
} from 'lucide-react';
import { motion, AnimatePresence } from 'motion/react';
import { createClient } from '@/utils/supabase/client';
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
import type { SubscriptionPlanId } from './SubscriptionView';
import { UI_INPUT_LIMITS, clampChars, handleClampedPaste } from '@/lib/inputLimits';
import AnimatedLogoutButton from './AnimatedLogoutButton';
import { useTheme } from './ThemeProvider';
import { useFeatureFlags } from './FeatureFlagsProvider';
import { showNotification } from '@/lib/notifications';
import { getAuthProviderInfo } from '@/lib/authProvider';
import {
  capturePreUpdateSnapshot,
  preloadResourcesInBackground,
  refreshCachesAsync,
  triggerSingleFlightUpdateReload,
} from '@/lib/updateLifecycle';
import {
  WORLD_CURRENCIES,
  findCurrencyOption,
  type CurrencyOption,
} from '@/lib/worldCurrencies';
import {
  getPosAdvanceInvoiceDeleteEnabled,
  setPosAdvanceInvoiceDeleteEnabled,
} from '@/lib/posPrefs';

import { scheduleBackgroundSync } from '@/lib/cacheFirst';
import {
  createPreloadedDynamic,
  isSectionChunkPreloaded,
  preloadSectionChunk,
  subscribeSectionChunkReady,
} from '@/lib/sectionPreloader';
import { preloadActiveDevicesCache } from '@/lib/activeDevicesCache';

function prefetchProfileSubView(name: 'subscription' | 'backup' | 'devices' | 'currency'): void {
  if (typeof window === 'undefined') return;
  switch (name) {
    case 'subscription':
      preloadSectionChunk('settings-subscription');
      break;
    case 'backup':
      preloadSectionChunk('settings-backup');
      break;
    case 'devices':
      preloadSectionChunk('settings-devices');
      break;
    case 'currency':
      preloadSectionChunk('settings-currency');
      break;
  }
}

const SettingsSubViewFallback = () => (
  <div className="w-full max-w-3xl mx-auto px-4 py-8 space-y-3 animate-pulse">
    <div className="h-24 rounded-3xl bg-slate-200/60 dark:bg-slate-800/60" />
    <div className="h-44 rounded-3xl bg-slate-200/50 dark:bg-slate-800/50" />
  </div>
);

const ActiveDevicesFallback = () => (
  <div className="h-24 rounded-2xl bg-slate-200/45 dark:bg-slate-800/45 animate-pulse" />
);

const SubscriptionView = createPreloadedDynamic(
  'settings-subscription',
  () => import('./SubscriptionView'),
  SettingsSubViewFallback
);

const BackupSettingsView = createPreloadedDynamic(
  'settings-backup',
  () => import('./BackupSettingsView'),
  SettingsSubViewFallback
);

const ActiveDevicesPanel = createPreloadedDynamic(
  'settings-devices',
  () => import('./ActiveDevicesPanel'),
  ActiveDevicesFallback
);

const CurrencySelectionModal = createPreloadedDynamic(
  'settings-currency',
  () => import('./CurrencySelectionModal')
);
import {
  BACKDROP_TRANSITION,
  EASE_120HZ,
  GPU_STYLE,
  SPRING_MODAL,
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
  isActive?: boolean;
}

type ExpandedAccountPanel = 'profile_info' | 'security' | 'subscriptions' | null;

function SubViewScrollManager({
  onMountEffect,
  isActive = true,
}: {
  onMountEffect: () => number | null;
  isActive?: boolean;
}) {
  useLayoutEffect(() => {
    if (typeof window === 'undefined' || !isActive) return;
    const targetY = onMountEffect();
    if (targetY === null) return;
    const clampedY = Math.max(0, targetY);
    window.scrollTo({ top: clampedY, behavior: 'auto' });
    const raf = window.requestAnimationFrame(() => {
      window.scrollTo({ top: clampedY, behavior: 'auto' });
      window.dispatchEvent(new Event('scroll'));
    });
    return () => window.cancelAnimationFrame(raf);
  }, [isActive, onMountEffect]);

  return null;
}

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
  isActive = true,
}: ProfileSettingsViewProps) {
  const [expandedAccount, setExpandedAccount] = useState<ExpandedAccountPanel>(null);
  const [showSubscriptionView, setShowSubscriptionView] = useState(false);
  const [showBackupSettingsView, setShowBackupSettingsView] = useState(false);
  const [showAdvancedOptionsView, setShowAdvancedOptionsView] = useState(false);
  const [warmSubViews, setWarmSubViews] = useState<{
    subscription: boolean;
    backup: boolean;
  }>(() => ({
    subscription: isSectionChunkPreloaded('settings-subscription'),
    backup: isSectionChunkPreloaded('settings-backup'),
  }));
  const hasVisitedSubViewRef = useRef(false);
  const [isDeveloperMode, setIsDeveloperMode] = useState(false);
  const [installedAppVersion, setInstalledAppVersion] = useState('v2.5.0');
  const [showCurrencyModal, setShowCurrencyModal] = useState(false);
  const [closeBackupSignal, setCloseBackupSignal] = useState(0);
  const [activePlanLabel, setActivePlanLabel] = useState<SubscriptionPlanId>('starter');
  const [activeLimitBytes, setActiveLimitBytes] = useState<number>(TEN_MB_LIMIT_BYTES);

  // User profile editing state
  const [editName, setEditName] = useState('');
  const [savingProfile, setSavingProfile] = useState(false);

  // Preferences persisted to localStorage (Theme synced directly with global ThemeProvider)
  const { theme: themeMode, setTheme: setGlobalTheme } = useTheme();
  const { emailLoginEnabled, setEmailLoginEnabled } = useFeatureFlags();
  const [localUnitSystem, setLocalUnitSystem] = useState<'metric' | 'imperial'>('metric');
  const [notifyUpdates, setNotifyUpdates] = useState(true);
  const [notifyGoals, setNotifyGoals] = useState(true);
  const [allowInvoiceDelete, setAllowInvoiceDelete] = useState<boolean>(() =>
    getPosAdvanceInvoiceDeleteEnabled(currentUser?.id)
  );
  const notifyUpdatesRef = useRef(notifyUpdates);
  notifyUpdatesRef.current = notifyUpdates;
  const notifyGoalsRef = useRef(notifyGoals);
  notifyGoalsRef.current = notifyGoals;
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
  const versionTapCountRef = useRef<number>(0);
  const versionTapResetTimerRef = useRef<number | null>(null);
  const mainScrollYRef = useRef<number>(0);
  const shouldRestoreMainScrollRef = useRef<boolean>(false);
  const authProvider = getAuthProviderInfo(currentUser);

  const captureScrollAndOpenSubMenu = useCallback((openFn: () => void) => {
    if (typeof window !== 'undefined') {
      mainScrollYRef.current = Math.max(
        0,
        window.scrollY || window.pageYOffset || document.documentElement.scrollTop || 0
      );
    }
    hasVisitedSubViewRef.current = true;
    shouldRestoreMainScrollRef.current = true;
    openFn();
  }, []);

  const handleMainSettingsMountScroll = useCallback((): number | null => {
    if (!shouldRestoreMainScrollRef.current) return null;
    shouldRestoreMainScrollRef.current = false;
    return mainScrollYRef.current;
  }, []);

  const handleSubMenuMountScroll = useCallback((): number | null => 0, []);

  // Warm-mount SubscriptionView & BackupSettingsView cleanly once their preloaded chunks are in memory
  useEffect(() => {
    if (showSubscriptionView) {
      setWarmSubViews((prev) => (prev.subscription ? prev : { ...prev, subscription: true }));
    }
    if (!showSubscriptionView && showBackupSettingsView) {
      setWarmSubViews((prev) => (prev.backup ? prev : { ...prev, backup: true }));
    }
  }, [showSubscriptionView, showBackupSettingsView]);

  useEffect(() => {
    const syncPreloadedSubViews = () => {
      const subReady = isSectionChunkPreloaded('settings-subscription');
      const backupReady = isSectionChunkPreloaded('settings-backup');
      if (subReady || backupReady) {
        setWarmSubViews((prev) => {
          const nextSub = prev.subscription || subReady;
          const nextBackup = prev.backup || backupReady;
          if (nextSub === prev.subscription && nextBackup === prev.backup) return prev;
          return { subscription: nextSub, backup: nextBackup };
        });
      }
    };

    const cancelIdleWarm = scheduleBackgroundSync(syncPreloadedSubViews, 220);
    const unsub = subscribeSectionChunkReady((key) => {
      if (key === 'settings-subscription' || key === 'settings-backup') {
        scheduleBackgroundSync(syncPreloadedSubViews, 160);
      }
    });

    return () => {
      cancelIdleWarm();
      unsub();
    };
  }, []);

  const hasSubOverlay = Boolean(
    showSubscriptionView ||
      showBackupSettingsView ||
      showAdvancedOptionsView ||
      expandedAccount !== null ||
      pendingUpdateModal !== null ||
      showCurrencyModal
  );

  useEffect(() => {
    onSubOverlayChange?.(isActive && hasSubOverlay);
    return () => {
      onSubOverlayChange?.(false);
    };
  }, [hasSubOverlay, isActive, onSubOverlayChange]);

  useEffect(() => {
    if (closeSubViewSignal === prevCloseSignalRef.current) return;
    prevCloseSignalRef.current = closeSubViewSignal;
    if (!isActive) return;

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
    if (showAdvancedOptionsView) {
      setShowAdvancedOptionsView(false);
      return;
    }
    if (showSubscriptionView && showBackupSettingsView) {
      setCloseBackupSignal((n) => n + 1);
      return;
    }
    if (showBackupSettingsView) {
      setShowBackupSettingsView(false);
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
    isActive,
    isInstallingUpdate,
    pendingUpdateModal,
    showAdvancedOptionsView,
    showBackupSettingsView,
    showCurrencyModal,
    showSubscriptionView,
  ]);

  // Allow Escape key to close active modals or developer sub-views cleanly on desktop
  useEffect(() => {
    if (typeof window === 'undefined' || !isActive) return;
    if (!showAdvancedOptionsView && !pendingUpdateModal && !(notificationPermission === 'denied' && !skipBlockedPushPopup)) {
      return;
    }
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      if (pendingUpdateModal && !isInstallingUpdate) {
        e.preventDefault();
        setPendingUpdateModal(null);
        return;
      }
      if (notificationPermission === 'denied' && !skipBlockedPushPopup) {
        e.preventDefault();
        setSkipBlockedPushPopup(true);
        return;
      }
      if (showAdvancedOptionsView) {
        e.preventDefault();
        setShowAdvancedOptionsView(false);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [
    isActive,
    isInstallingUpdate,
    notificationPermission,
    pendingUpdateModal,
    showAdvancedOptionsView,
    skipBlockedPushPopup,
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
    const handleAdvanceDeleteChanged = () => {
      setAllowInvoiceDelete(getPosAdvanceInvoiceDeleteEnabled(currentUser?.id));
    };
    setAllowInvoiceDelete(getPosAdvanceInvoiceDeleteEnabled(currentUser?.id));
    window.addEventListener('calcmax:storage-updated', handleStorageUpdated);
    window.addEventListener('calcmax:pos-advance-delete-changed', handleAdvanceDeleteChanged);
    return () => {
      window.removeEventListener('calcmax:storage-updated', handleStorageUpdated);
      window.removeEventListener('calcmax:pos-advance-delete-changed', handleAdvanceDeleteChanged);
    };
  }, [currentUser]);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const savedDevMode = localStorage.getItem('calcmax_developer_mode_enabled') === 'true';
    setIsDeveloperMode(savedDevMode);
    const savedInstalledVersion = localStorage.getItem('calcmax_installed_release_version');
    if (savedInstalledVersion && savedInstalledVersion.trim()) {
      setInstalledAppVersion(savedInstalledVersion.trim());
    }
    const savedUnits = localStorage.getItem('calculator-max-unit-system');
    if (savedUnits === 'metric' || savedUnits === 'imperial') {
      setLocalUnitSystem(savedUnits);
    }
    const savedAppUpdates = localStorage.getItem('calculator-max-notify-updates');
    if (savedAppUpdates !== null) {
      const enabled = savedAppUpdates === 'true';
      notifyUpdatesRef.current = enabled;
      setNotifyUpdates(enabled);
    }
    const savedGoalAlerts = localStorage.getItem('calculator-max-notify-goals');
    if (savedGoalAlerts !== null) {
      const enabled = savedGoalAlerts === 'true';
      notifyGoalsRef.current = enabled;
      setNotifyGoals(enabled);
    }
    return () => {
      if (versionTapResetTimerRef.current !== null) {
        window.clearTimeout(versionTapResetTimerRef.current);
      }
    };
  }, []);

  // Poll Notification.permission only while Settings view is visible & active
  useEffect(() => {
    if (typeof window === 'undefined' || !isActive) return;
    const checkPerm = () => {
      if ('Notification' in window) {
        setNotificationPermission(Notification.permission);
      } else {
        setNotificationPermission('unsupported');
      }
    };
    checkPerm();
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

    return () => {
      window.removeEventListener('focus', checkPerm);
      document.removeEventListener('visibilitychange', checkPerm);
      window.clearInterval(permInterval);
      if (permStatus) {
        permStatus.onchange = null;
      }
    };
  }, [isActive]);

  useEffect(() => {
    if (typeof window === 'undefined') return;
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
    };
  }, [currentUser]);

  const toggleAllowInvoiceDelete = () => {
    const next = !allowInvoiceDelete;
    setAllowInvoiceDelete(next);
    setPosAdvanceInvoiceDeleteEnabled(next, currentUser?.id);
    showNotification({
      id: 'pos-advance-delete-toggle',
      message: next
        ? 'Advance Invoice Deletion enabled'
        : 'Advance Invoice Deletion disabled',
      type: next ? 'info' : 'success',
      duration: 2200,
    });
  };

  const toggleTheme = () => {
    const next: 'light' | 'dark' = themeMode === 'dark' ? 'light' : 'dark';
    setGlobalTheme(next);
    showNotification({
      id: 'pref-theme',
      message: `${next === 'dark' ? 'Dark' : 'Light'} theme enabled`,
      type: 'info',
      duration: 1800,
    });
  };

  const DEV_MODE_TAPS_REQUIRED = 7;

  const handleAppVersionTap = () => {
    if (typeof window !== 'undefined' && versionTapResetTimerRef.current !== null) {
      window.clearTimeout(versionTapResetTimerRef.current);
    }

    if (isDeveloperMode) {
      showNotification({
        id: 'dev-mode-progress',
        message: 'Developer Mode is already active — open Advanced Options below.',
        type: 'info',
        duration: 2200,
      });
      return;
    }

    versionTapCountRef.current += 1;
    const remaining = DEV_MODE_TAPS_REQUIRED - versionTapCountRef.current;

    if (typeof window !== 'undefined') {
      versionTapResetTimerRef.current = window.setTimeout(() => {
        versionTapCountRef.current = 0;
        versionTapResetTimerRef.current = null;
      }, 2800);
    }

    if (remaining <= 0) {
      versionTapCountRef.current = 0;
      if (typeof window !== 'undefined' && versionTapResetTimerRef.current !== null) {
        window.clearTimeout(versionTapResetTimerRef.current);
        versionTapResetTimerRef.current = null;
      }
      setIsDeveloperMode(true);
      if (typeof window !== 'undefined') {
        try {
          localStorage.setItem('calcmax_developer_mode_enabled', 'true');
        } catch {
          // Ignore storage error
        }
      }
      showNotification({
        id: 'dev-mode-progress',
        message: 'Developer Mode unlocked! Advanced Options is now available.',
        type: 'success',
        duration: 3000,
      });
      return;
    }

    if (versionTapCountRef.current >= 3) {
      showNotification({
        id: 'dev-mode-progress',
        message: `You are ${remaining} step${remaining === 1 ? '' : 's'} away from enabling Developer Mode.`,
        type: 'info',
        duration: 1800,
      });
    }
  };

  const handleDisableDeveloperMode = () => {
    setIsDeveloperMode(false);
    setShowAdvancedOptionsView(false);
    versionTapCountRef.current = 0;
    if (typeof window !== 'undefined') {
      try {
        localStorage.removeItem('calcmax_developer_mode_enabled');
      } catch {
        // Ignore storage error
      }
    }
    showNotification({
      id: 'dev-mode-progress',
      message: 'Developer Mode disabled',
      type: 'info',
      duration: 2200,
    });
  };

  const handleToggleEmailLogin = () => {
    const next = !emailLoginEnabled;
    setEmailLoginEnabled(next);
    showNotification({
      id: 'adv-email-login-flag',
      message: next
        ? 'Email Login enabled'
        : 'Email Login disabled (TEMPORARY CLOSE)',
      type: next ? 'success' : 'info',
      duration: 2200,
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
    const next = !notifyUpdatesRef.current;
    notifyUpdatesRef.current = next;
    setNotifyUpdates(next);
    if (typeof window !== 'undefined') {
      try {
        localStorage.setItem('calculator-max-notify-updates', String(next));
      } catch {
        // Ignore storage restrictions
      }
    }
    showNotification({
      id: 'pref-notify-updates',
      message: `App Updates alerts ${next ? 'enabled' : 'disabled'}`,
      type: 'info',
      duration: 1800,
    });
  };

  const toggleNotifyGoals = () => {
    const next = !notifyGoalsRef.current;
    notifyGoalsRef.current = next;
    setNotifyGoals(next);
    if (typeof window !== 'undefined') {
      try {
        localStorage.setItem('calculator-max-notify-goals', String(next));
        window.dispatchEvent(
          new CustomEvent('calcmax:notify-goals-changed', { detail: { enabled: next } })
        );
      } catch {
        // Ignore storage restrictions
      }
      if (next && 'Notification' in window) {
        void requestNotificationPermission(currentUser?.id)
          .then((perm) => {
            setNotificationPermission(perm);
            showNotification({
              id: 'pref-notify-goals',
              message:
                perm === 'denied'
                  ? 'Goal Alerts enabled (browser push blocked in settings)'
                  : 'Goal Alerts enabled',
              type: perm === 'denied' ? 'warning' : 'info',
              duration: perm === 'denied' ? 2500 : 1800,
            });
          })
          .catch(() => {
            showNotification({
              id: 'pref-notify-goals',
              message: 'Goal Alerts enabled',
              type: 'info',
              duration: 1800,
            });
          });
        return;
      }
    }
    showNotification({
      id: 'pref-notify-goals',
      message: `Goal Alerts ${next ? 'enabled' : 'disabled'}`,
      type: 'info',
      duration: 1800,
    });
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
      const snap = await fetchAndCacheStorageSnapshot(currentUser.id, { force: true });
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

    const cancelProbe = scheduleBackgroundSync(() => {
      if (!cancelled) {
        void silentProbeUpdate();
      }
    }, 800);

    const cancelPrewarm = scheduleBackgroundSync(() => {
      if (cancelled) return;
      prefetchProfileSubView('devices');
      prefetchProfileSubView('subscription');
      prefetchProfileSubView('backup');
      prefetchProfileSubView('currency');
      void preloadActiveDevicesCache(currentUser?.id);
    }, 180);

    return () => {
      cancelled = true;
      cancelProbe();
      cancelPrewarm();
    };
  }, [refreshSignal, currentUser?.id]);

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

    // Mark manual update active before SW skipWaiting/update so PwaRuntime does not fire a competing reload
    if (typeof window !== 'undefined') {
      (window as unknown as Record<string, unknown>).__calcmaxManualUpdateInProgress = true;
    }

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
        capturePreUpdateSnapshot(installedVer, { activeTab: 'home', scrollY: 0 });
      }

      const swSyncPromise = new Promise<void>((resolve) => {
        if (typeof window === 'undefined' || !('serviceWorker' in navigator)) {
          resolve();
          return;
        }

        let settled = false;
        let trackedWorker: ServiceWorker | null = null;
        let onWorkerStateChange: (() => void) | null = null;
        let trackedReg: ServiceWorkerRegistration | null = null;
        let onUpdateFound: (() => void) | null = null;
        let sawPendingWorker = false;

        const finish = () => {
          if (settled) return;
          settled = true;
          window.clearTimeout(safetyTimer);
          navigator.serviceWorker.removeEventListener('message', onSwMsg);
          navigator.serviceWorker.removeEventListener('controllerchange', finish);
          if (trackedWorker && onWorkerStateChange) {
            trackedWorker.removeEventListener('statechange', onWorkerStateChange);
          }
          if (trackedReg && onUpdateFound) {
            trackedReg.removeEventListener('updatefound', onUpdateFound);
          }
          resolve();
        };

        const trackWorkerUntilActivated = (worker: ServiceWorker) => {
          sawPendingWorker = true;
          if (trackedWorker && onWorkerStateChange) {
            trackedWorker.removeEventListener('statechange', onWorkerStateChange);
          }
          trackedWorker = worker;
          onWorkerStateChange = () => {
            if (worker.state === 'installed') {
              try {
                worker.postMessage({ type: 'SKIP_WAITING' });
              } catch {
                // ignore
              }
            } else if (worker.state === 'activated' || worker.state === 'redundant') {
              finish();
            }
          };
          worker.addEventListener('statechange', onWorkerStateChange);
          if (worker.state === 'installed') {
            try {
              worker.postMessage({ type: 'SKIP_WAITING' });
            } catch {
              // ignore
            }
          } else if (worker.state === 'activated' || worker.state === 'redundant') {
            finish();
          }
        };

        const onSwMsg = (e: MessageEvent) => {
          const t = e.data?.type;
          if (t === 'CALCMAX_SW_ACTIVATED' || t === 'CALCMAX_SW_UPDATED') {
            finish();
          } else if (t === 'CALCMAX_SW_CHECK_COMPLETE' && !sawPendingWorker) {
            finish();
          }
        };

        navigator.serviceWorker.addEventListener('message', onSwMsg);
        navigator.serviceWorker.addEventListener('controllerchange', finish);
        const safetyTimer = window.setTimeout(finish, 4500);

        void (async () => {
          try {
            const registration =
              swRegistrationForUpdateRef.current ||
              (await navigator.serviceWorker.getRegistration('/')) ||
              (await navigator.serviceWorker.getRegistration());

            if (registration) {
              trackedReg = registration;
              onUpdateFound = () => {
                if (registration.installing) {
                  trackWorkerUntilActivated(registration.installing);
                }
              };
              registration.addEventListener('updatefound', onUpdateFound);

              if (registration.waiting) {
                trackWorkerUntilActivated(registration.waiting);
              } else if (registration.installing) {
                trackWorkerUntilActivated(registration.installing);
              }

              await registration.update().catch(() => {});

              if (!sawPendingWorker) {
                if (registration.waiting) {
                  trackWorkerUntilActivated(registration.waiting);
                } else if (registration.installing) {
                  trackWorkerUntilActivated(registration.installing);
                } else if (registration.active) {
                  registration.active.postMessage({
                    type: 'CHECK_FOR_UPDATES',
                    forceRefresh: true,
                  });
                } else {
                  finish();
                }
              }
            } else if (navigator.serviceWorker.controller) {
              navigator.serviceWorker.controller.postMessage({
                type: 'CHECK_FOR_UPDATES',
                forceRefresh: true,
              });
            } else {
              finish();
            }
          } catch {
            finish();
          }
        })();
      });

      const asyncCacheAndPreloadPromise = Promise.allSettled([
        refreshCachesAsync(serverDeploymentVer, { immediate: true }),
        preloadResourcesInBackground({ immediate: true }),
      ]);

      const minSmoothDisplayPromise = new Promise<void>((resolve) => {
        setTimeout(resolve, 380);
      });

      await Promise.allSettled([
        swSyncPromise,
        asyncCacheAndPreloadPromise,
        minSmoothDisplayPromise,
      ]);

      if (typeof window !== 'undefined') {
        triggerSingleFlightUpdateReload(installedVer);
      }
    } catch {
      if (typeof window !== 'undefined') {
        (window as unknown as Record<string, unknown>).__calcmaxManualUpdateInProgress = false;
      }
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
  const planDisplayName = getPlanDisplayName(activePlanLabel);

  const activeCurrencyList = currencies.length > 0 ? currencies : WORLD_CURRENCIES;
  const activeCurrencyObj = findCurrencyOption(
    currency,
    selectedCountryCode,
    activeCurrencyList
  );

  const isSubscriptionActive = isActive && showSubscriptionView;
  const isDirectBackupActive = isActive && !showSubscriptionView && showBackupSettingsView;
  const isAdvancedActive =
    isActive && !showSubscriptionView && !showBackupSettingsView && showAdvancedOptionsView;
  const isMainSettingsActive =
    isActive && !showSubscriptionView && !showBackupSettingsView && !showAdvancedOptionsView;
  const shouldRenderSubscription = warmSubViews.subscription || showSubscriptionView;
  const shouldRenderDirectBackup =
    warmSubViews.backup || (!showSubscriptionView && showBackupSettingsView);

  return (
    <div className="relative w-full">
      {/* Keep-alive warmed Subscription Sub-View (zero frame delay & no mode="wait" gap) */}
      {shouldRenderSubscription && (
        <div
          className={
            showSubscriptionView
              ? 'w-full overflow-visible calcmax-view-enter-slide-next'
              : 'hidden'
          }
          aria-hidden={!showSubscriptionView}
        >
          <SubViewScrollManager
            onMountEffect={handleSubMenuMountScroll}
            isActive={isSubscriptionActive}
          />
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
            isActive={isSubscriptionActive}
          />
        </div>
      )}

      {/* Keep-alive warmed Backup Settings Sub-View */}
      {shouldRenderDirectBackup && (
        <div
          className={
            !showSubscriptionView && showBackupSettingsView
              ? 'w-full overflow-visible calcmax-view-enter-slide-next'
              : 'hidden'
          }
          aria-hidden={showSubscriptionView || !showBackupSettingsView}
        >
          <SubViewScrollManager
            onMountEffect={handleSubMenuMountScroll}
            isActive={isDirectBackupActive}
          />
          <BackupSettingsView
            currentUser={currentUser}
            backLabel="Back to Settings"
            onBack={() => setShowBackupSettingsView(false)}
            isActive={isDirectBackupActive}
          />
        </div>
      )}

      {/* Developer Advanced Options Sub-View */}
      {!showSubscriptionView && !showBackupSettingsView && showAdvancedOptionsView && (
        <div className="w-full pb-10 space-y-5 overflow-visible calcmax-view-enter-slide-next">
          <SubViewScrollManager
            onMountEffect={handleSubMenuMountScroll}
            isActive={isAdvancedActive}
          />
            {/* Top Sticky Header for Advanced Options */}
            <div
              data-sticky-secondary-header="advanced-options"
              data-glass="header"
              className="sticky top-0 z-40 w-full pt-2 pb-3 bg-transparent transition-colors"
            >
              <div className="w-full max-w-3xl lg:max-w-5xl mx-auto px-3 sm:px-5 lg:px-8 flex items-center justify-between gap-3">
                <div className="flex items-center gap-2.5 min-w-0">
                  <button
                    type="button"
                    data-glass="back-btn"
                    onClick={() => setShowAdvancedOptionsView(false)}
                    aria-label="Back to Settings"
                    title="Back to Settings"
                    className="min-w-[44px] min-h-[44px] rounded-2xl text-slate-800 dark:text-slate-100 flex items-center justify-center transition-colors cursor-pointer shrink-0 active:scale-95"
                  >
                    <ArrowLeft className="w-5 h-5" />
                  </button>
                  <h2 className="text-[22px] sm:text-2xl font-black text-slate-900 dark:text-slate-100 tracking-tight truncate">
                    Advanced Options
                  </h2>
                </div>

                <span className="px-3 py-1 rounded-full text-xs sm:text-[13px] font-extrabold uppercase tracking-wide bg-indigo-50/90 dark:bg-indigo-950/70 text-indigo-700 dark:text-indigo-300 border border-indigo-200 dark:border-indigo-500/40 whitespace-nowrap shrink-0">
                  Developer
                </span>
              </div>
            </div>

            <div className="w-full max-w-3xl lg:max-w-5xl mx-auto px-3 sm:px-5 lg:px-8 space-y-5 overflow-visible">
              <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 items-stretch">
              {/* Developer Mode Banner */}
              <div
                data-glass="surface"
                className="bg-white/60 dark:bg-slate-900/75 rounded-2xl border border-white/80 dark:border-slate-700/70 shadow-[0_2px_12px_rgba(15,23,42,0.03)] px-4 py-3.5 sm:px-5 sm:py-4 flex flex-wrap items-center justify-between gap-3"
              >
                <div className="flex items-center gap-3 min-w-0 flex-1">
                  <span className="w-9 h-9 rounded-xl bg-gradient-to-br from-violet-500 to-indigo-600 text-white shadow-sm shadow-violet-500/25 flex items-center justify-center shrink-0">
                    <Code2 className="w-5 h-5" />
                  </span>
                  <div className="min-w-0">
                    <span className="block text-base sm:text-[17px] font-bold text-slate-900 dark:text-slate-100 truncate">
                      Developer Mode Active
                    </span>
                    <span className="block text-[13px] sm:text-sm text-slate-500 dark:text-slate-400">
                      Unlocked advanced authentication &amp; system controls
                    </span>
                  </div>
                </div>

                <button
                  type="button"
                  data-glass="control"
                  onClick={handleDisableDeveloperMode}
                  className="min-h-[42px] px-4 py-2 rounded-xl bg-white/75 dark:bg-slate-800/85 hover:bg-rose-50 dark:hover:bg-rose-950/60 border border-slate-200 dark:border-slate-700 text-rose-600 dark:text-rose-400 text-[13.5px] sm:text-sm font-bold transition-colors cursor-pointer shrink-0"
                >
                  Turn Off Developer Mode
                </button>
              </div>

              {/* Advance Section: Email Login Global Feature Flag */}
              <div
                data-glass="surface"
                className="bg-white/60 dark:bg-slate-900/75 rounded-2xl border border-white/80 dark:border-slate-700/70 shadow-[0_2px_12px_rgba(15,23,42,0.03)] px-4 py-4 sm:px-5 sm:py-4 flex items-center justify-between gap-3"
              >
                <div className="flex items-center gap-3 min-w-0 flex-1">
                  <span
                    className={`w-9 h-9 rounded-xl flex items-center justify-center shrink-0 text-white shadow-sm ${
                      emailLoginEnabled
                        ? 'bg-gradient-to-br from-blue-500 to-indigo-600 shadow-blue-500/25'
                        : 'bg-gradient-to-br from-slate-500 to-slate-700 shadow-slate-500/25'
                    }`}
                  >
                    <Mail className="w-[18px] h-[18px]" />
                  </span>
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="text-base sm:text-[17px] font-bold text-slate-900 dark:text-slate-100 truncate">
                        Enable Email Login
                      </span>
                      <span
                        className={`px-2 py-0.5 rounded-md text-[10.5px] font-extrabold uppercase tracking-wider ${
                          emailLoginEnabled
                            ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border border-emerald-500/25'
                            : 'bg-amber-500/15 text-amber-800 dark:text-amber-300 border border-amber-500/25'
                        }`}
                      >
                        {emailLoginEnabled ? 'Active' : 'Temporary Close'}
                      </span>
                    </div>
                    <span className="block text-[13px] sm:text-sm text-slate-500 dark:text-slate-400">
                      Disabled by default. Toggle on to enable Email sign-in &amp; registration.
                    </span>
                  </div>
                </div>
                <button
                  type="button"
                  role="switch"
                  aria-checked={emailLoginEnabled}
                  aria-label="Enable Email Login"
                  onClick={handleToggleEmailLogin}
                  className={`relative w-12 h-7 rounded-full transition-colors cursor-pointer shrink-0 ${
                    emailLoginEnabled ? 'bg-blue-600' : 'bg-slate-300 dark:bg-slate-700'
                  }`}
                >
                  <motion.span
                    data-switch-thumb="true"
                    initial={false}
                    animate={{ x: emailLoginEnabled ? 20 : 0 }}
                    transition={SPRING_SNAPPY}
                    style={GPU_STYLE}
                    className="block absolute top-0.5 left-0.5 w-6 h-6 rounded-full bg-white shadow-sm pointer-events-none"
                  />
                </button>
              </div>

              {/* Advance Section: Invoice Deletion Control */}
              <div
                data-glass="surface"
                className="bg-white/60 dark:bg-slate-900/75 rounded-2xl border border-white/80 dark:border-slate-700/70 shadow-[0_2px_12px_rgba(15,23,42,0.03)] px-4 py-4 sm:px-5 sm:py-4 flex items-center justify-between gap-3"
              >
                <div className="flex items-center gap-3 min-w-0 flex-1">
                  <span
                    className={`w-9 h-9 rounded-xl flex items-center justify-center shrink-0 text-white shadow-sm ${
                      allowInvoiceDelete
                        ? 'bg-gradient-to-br from-rose-500 to-red-600 shadow-rose-500/25'
                        : 'bg-gradient-to-br from-slate-500 to-slate-700 shadow-slate-500/25'
                    }`}
                  >
                    <Trash2 className="w-[18px] h-[18px]" />
                  </span>
                  <div className="min-w-0 flex-1">
                    <span className="block text-base sm:text-[17px] font-bold text-slate-900 dark:text-slate-100 truncate">
                      Allow Invoice Deletion
                    </span>
                    <span className="block text-[13px] sm:text-sm text-slate-500 dark:text-slate-400">
                      Invoices can only be deleted when this Advance Section option is enabled
                    </span>
                  </div>
                </div>
                <button
                  type="button"
                  role="switch"
                  aria-checked={allowInvoiceDelete}
                  aria-label="Allow Invoice Deletion"
                  onClick={toggleAllowInvoiceDelete}
                  className={`relative w-12 h-7 rounded-full transition-colors cursor-pointer shrink-0 ${
                    allowInvoiceDelete ? 'bg-rose-600' : 'bg-slate-300 dark:bg-slate-700'
                  }`}
                >
                  <motion.span
                    data-switch-thumb="true"
                    initial={false}
                    animate={{ x: allowInvoiceDelete ? 20 : 0 }}
                    transition={SPRING_SNAPPY}
                    style={GPU_STYLE}
                    className="block absolute top-0.5 left-0.5 w-6 h-6 rounded-full bg-white shadow-sm pointer-events-none"
                  />
                </button>
              </div>
              </div>
            </div>
          </div>
      )}

      {/* Main Profile Settings Surface (kept warm in memory for instant back navigation) */}
      <div
        className={
          showSubscriptionView || showBackupSettingsView || showAdvancedOptionsView
            ? 'hidden'
            : `w-full pb-8 space-y-5 ${
                hasVisitedSubViewRef.current ? 'calcmax-view-enter-slide-prev' : ''
              }`
        }
        aria-hidden={showSubscriptionView || showBackupSettingsView || showAdvancedOptionsView}
      >
        <SubViewScrollManager
          onMountEffect={handleMainSettingsMountScroll}
          isActive={isMainSettingsActive}
        />
      {/* Top Settings Title & Quick Session Control — Sticky flush header prevents status bar overlap */}
      <div
        data-sticky-secondary-header="profile"
        data-glass="header"
        className="sticky top-0 z-40 w-full pt-2 pb-3 bg-transparent transition-colors calcmax-header-enter-fade"
      >
        <div className="w-full max-w-3xl lg:max-w-5xl mx-auto px-3 sm:px-5 lg:px-8 flex items-center justify-between gap-2">
        <div className="flex items-center gap-2.5 min-w-0 flex-1">
          {onBack && (
            <button
              type="button"
              data-glass="back-btn"
              onClick={onBack}
              aria-label="Back"
              title="Back"
              className="min-w-[44px] min-h-[44px] rounded-2xl text-slate-800 dark:text-slate-100 flex items-center justify-center transition-colors cursor-pointer shrink-0 active:scale-95"
            >
              <ArrowLeft className="w-5 h-5" />
            </button>
          )}
          <h2 className="text-[22px] sm:text-2xl font-black text-slate-900 dark:text-slate-50 tracking-tight truncate">
            Settings
          </h2>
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
              className="inline-flex items-center gap-1.5 px-3.5 py-2 min-h-[40px] rounded-2xl text-xs font-extrabold transition-all cursor-pointer active:scale-95 whitespace-nowrap"
            >
              <LogIn className="w-3.5 h-3.5" />
              <span>Sign In</span>
            </button>
          )}
        </div>
        </div>
      </div>

      <div className="w-full max-w-3xl lg:max-w-5xl mx-auto px-3 sm:px-5 lg:px-8 space-y-5 overflow-visible">
      {/* User Identity Card: Avatar & Name */}
      <section
        aria-label="User Identity"
        className="flex flex-col items-center text-center pt-1 pb-2 space-y-2.5 calcmax-settings-hero-enter"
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
            className={`absolute -bottom-0.5 -right-0.5 w-6 h-6 rounded-full ring-2 ring-white dark:ring-slate-900 flex items-center justify-center shadow-sm ${
              currentUser ? 'bg-emerald-500 text-white' : 'bg-slate-400 text-white'
            }`}
            title={currentUser ? 'Verified Cloud Account' : 'Guest Session'}
          >
            {currentUser ? <Check className="w-3.5 h-3.5" /> : <User className="w-3.5 h-3.5" />}
          </span>
        </div>

        <div className="min-w-0 w-full max-w-md mx-auto px-2">
          <h3 className="text-2xl sm:text-[26px] font-extrabold text-slate-900 dark:text-slate-50 tracking-tight truncate">
            {displayName}
          </h3>
        </div>
      </section>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5 lg:gap-6 items-start">
      {/* GROUP 1: ACCOUNT DETAILS */}
      <section aria-labelledby="profile-account-details" className="space-y-2.5 min-w-0 calcmax-settings-section-enter calcmax-settings-stagger-1">
        <h4
          id="profile-account-details"
          className="px-1 text-[13px] sm:text-sm font-extrabold uppercase tracking-wider text-slate-700 dark:text-slate-300"
        >
          Account Details
        </h4>
        <div data-glass="surface" className="bg-white/60 dark:bg-slate-900/70 rounded-2xl border border-white/80 dark:border-slate-700/70 shadow-[0_2px_12px_rgba(15,23,42,0.03)] divide-y divide-slate-200/70 dark:divide-slate-700/60 overflow-hidden">
          {/* Profile Info */}
          <div>
            <button
              type="button"
              onClick={() => {
                setExpandedAccount((prev) => (prev === 'profile_info' ? null : 'profile_info'));
              }}
              className="w-full px-4 py-4 flex items-center justify-between gap-3 hover:bg-slate-50/80 dark:hover:bg-slate-800/50 transition-colors cursor-pointer text-left"
            >
              <div className="flex items-center gap-3 min-w-0 flex-1">
                <span className="w-9 h-9 rounded-xl bg-gradient-to-br from-sky-500 to-blue-600 text-white shadow-sm shadow-sky-500/25 flex items-center justify-center shrink-0">
                  <User className="w-[18px] h-[18px]" />
                </span>
                <span className="text-base sm:text-[17px] font-semibold text-slate-800 dark:text-slate-100 truncate">
                  Profile Info
                </span>
              </div>
              <div className="flex items-center gap-1.5 text-[13.5px] sm:text-sm font-medium text-slate-500 dark:text-slate-400 shrink-0">
                <span>{currentUser ? 'Edit' : 'Guest'}</span>
                <motion.span
                  animate={{ rotate: expandedAccount === 'profile_info' ? 90 : 0 }}
                  transition={SPRING_SNAPPY}
                  className="inline-flex items-center justify-center"
                >
                  <ChevronRight className="w-[18px] h-[18px] text-slate-400" />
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
                  <div className="px-4 pb-4 pt-2 bg-slate-50/60 dark:bg-slate-900/50 border-t border-slate-100 dark:border-slate-800 space-y-3">
                    {currentUser ? (
                      <form onSubmit={handleSaveProfileInfo} className="space-y-2.5">
                        <div>
                          <label
                            htmlFor="profile-display-name-input"
                            className="block text-[13px] sm:text-sm font-bold text-slate-600 dark:text-slate-300 mb-1.5"
                          >
                            Display Name
                          </label>
                          <div className="flex items-center gap-2">
                            <input
                              id="profile-display-name-input"
                              type="text"
                              value={editName}
                              onChange={(e) =>
                                setEditName(clampChars(e.target.value, UI_INPUT_LIMITS.displayNameChars))
                              }
                              onPaste={(e) =>
                                handleClampedPaste(
                                  e,
                                  editName,
                                  (raw) => clampChars(raw, UI_INPUT_LIMITS.displayNameChars),
                                  setEditName
                                )
                              }
                              maxLength={UI_INPUT_LIMITS.displayNameChars}
                              className="flex-1 min-w-0 min-h-[44px] bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl px-3.5 py-2.5 text-sm sm:text-[15px] font-semibold text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-100 focus:border-blue-400"
                              placeholder="Your display name"
                            />
                            <button
                              type="submit"
                              disabled={savingProfile}
                              className="min-h-[44px] px-4 py-2.5 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-sm font-bold transition-colors cursor-pointer disabled:opacity-50 shrink-0 whitespace-nowrap"
                            >
                              {savingProfile ? 'Saving...' : 'Save'}
                            </button>
                          </div>
                        </div>
                        <span className="block text-[13px] sm:text-sm text-slate-500 dark:text-slate-400 truncate">
                          Email: {displayEmail}
                        </span>
                      </form>
                    ) : (
                      <div className="flex items-center justify-between gap-3 py-1">
                        <p className="text-[13.5px] sm:text-sm text-slate-600 dark:text-slate-300 min-w-0 flex-1">
                          Sign in to personalize your profile and sync calculations across devices.
                        </p>
                        <button
                          type="button"
                          data-glass="signin-btn"
                          onClick={() => onOpenAuthModal('signin')}
                          className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-extrabold shrink-0 cursor-pointer transition-all active:scale-95 whitespace-nowrap"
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
              onPointerEnter={() => {
                prefetchProfileSubView('devices');
                void preloadActiveDevicesCache(currentUser?.id);
              }}
              onPointerDown={() => {
                prefetchProfileSubView('devices');
                void preloadActiveDevicesCache(currentUser?.id);
              }}
              onClick={() =>
                setExpandedAccount((prev) => (prev === 'security' ? null : 'security'))
              }
              className="w-full px-4 py-4 flex items-center justify-between gap-3 hover:bg-slate-50/80 dark:hover:bg-slate-800/50 transition-colors cursor-pointer text-left"
            >
              <div className="flex items-center gap-3 min-w-0 flex-1">
                <span className="w-10 h-10 rounded-xl bg-gradient-to-br from-emerald-500 to-teal-600 text-white shadow-sm shadow-emerald-500/25 flex items-center justify-center shrink-0">
                  <ShieldCheck className="w-5 h-5" />
                </span>
                <div className="min-w-0 flex-1">
                  <span className="block text-[17px] sm:text-lg font-bold text-slate-800 dark:text-slate-100 truncate">
                    Security &amp; Password
                  </span>
                  <span className="block text-sm sm:text-[15px] text-slate-500 dark:text-slate-400 truncate">
                    Password &amp; active devices
                  </span>
                </div>
              </div>
              <div className="flex items-center gap-1.5 text-sm sm:text-[15px] font-semibold text-emerald-700 dark:text-emerald-400 shrink-0">
                <span className="hidden sm:inline">Encrypted</span>
                <motion.span
                  animate={{ rotate: expandedAccount === 'security' ? 90 : 0 }}
                  transition={SPRING_SNAPPY}
                  className="inline-flex items-center justify-center"
                >
                  <ChevronRight className="w-5 h-5 text-slate-400" />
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
                  <div className="px-4 pb-5 pt-3.5 bg-slate-50/60 dark:bg-slate-900/50 border-t border-slate-100 dark:border-slate-800 space-y-4">
                    {currentUser ? (
                      authProvider.isEmailPassword ? (
                        <button
                          type="button"
                          onClick={() => onOpenAuthModal('update_password')}
                          className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-white dark:bg-slate-800 hover:bg-slate-100 dark:hover:bg-slate-700 border border-slate-200 dark:border-slate-700 text-[15px] sm:text-base font-bold text-slate-800 dark:text-slate-100 transition-colors cursor-pointer"
                        >
                          <KeyRound className="w-[18px] h-[18px] text-indigo-600 dark:text-indigo-400" />
                          <span>Change Account Password</span>
                        </button>
                      ) : (
                        <p className="text-[15px] sm:text-base font-medium text-slate-600 dark:text-slate-300 leading-relaxed">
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
                        className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl text-sm sm:text-[15px] font-extrabold transition-all cursor-pointer active:scale-95"
                      >
                        <LogIn className="w-4 h-4" />
                        <span>Sign In to Manage Password</span>
                      </button>
                    )}

                    <ActiveDevicesPanel
                      currentUser={currentUser}
                      onRemoteRevokedCurrent={onSignOut}
                    />
                  </div>
                </motion.div>
              )}
            </AnimatePresence>
          </div>

          {/* Subscriptions (Opens dedicated Subscription & Storage Status View) */}
          <div>
            <button
              type="button"
              onClick={() => captureScrollAndOpenSubMenu(() => setShowSubscriptionView(true))}
              onPointerEnter={() => prefetchProfileSubView('subscription')}
              onPointerDown={() => prefetchProfileSubView('subscription')}
              className="w-full px-4 py-4 flex items-center justify-between gap-3 hover:bg-slate-50/80 dark:hover:bg-slate-800/50 transition-colors cursor-pointer text-left"
            >
              <div className="flex items-center gap-3 min-w-0 flex-1">
                <span className="w-9 h-9 rounded-xl bg-gradient-to-br from-amber-500 to-orange-500 text-white shadow-sm shadow-amber-500/25 flex items-center justify-center shrink-0">
                  <Crown className="w-[18px] h-[18px]" />
                </span>
                <div className="min-w-0 flex-1">
                  <span className="block text-base sm:text-[17px] font-semibold text-slate-800 dark:text-slate-100 truncate">
                    Subscriptions
                  </span>
                  <span className="block text-[13px] sm:text-sm text-slate-500 dark:text-slate-400 truncate">
                    {formatStorageLimitLabel(activeLimitBytes)} Cloud Storage · Plans &amp; Usage
                  </span>
                </div>
              </div>
              <div className="flex items-center gap-1.5 text-[12.5px] sm:text-sm font-semibold shrink-0 whitespace-nowrap">
                <span className={activePlanLabel === 'starter' ? 'text-slate-600 dark:text-slate-300 uppercase' : 'text-emerald-600 dark:text-emerald-400 uppercase'}>
                  {activePlanLabel === 'starter'
                    ? 'Starter · Free'
                    : `${planDisplayName} · Active`}
                </span>
                <ChevronRight className="w-[18px] h-[18px] text-slate-400 shrink-0" />
              </div>
            </button>
          </div>
        </div>
      </section>

      {/* GROUP 2: PREFERENCES & NOTIFICATIONS */}
      <section aria-labelledby="profile-preferences" className="space-y-2.5 calcmax-settings-section-enter calcmax-settings-stagger-2">
        <h4
          id="profile-preferences"
          className="px-1 text-[13px] sm:text-sm font-extrabold uppercase tracking-wider text-slate-700 dark:text-slate-300"
        >
          Preferences &amp; Notifications
        </h4>
        <div data-glass="surface" className="bg-white/60 dark:bg-slate-900/70 rounded-2xl border border-white/80 dark:border-slate-700/70 shadow-[0_2px_12px_rgba(15,23,42,0.03)] divide-y divide-slate-200/70 dark:divide-slate-700/60 overflow-hidden">
          {/* Theme Toggle */}
          <div
            onClick={(e) => {
              if ((e.target as HTMLElement).closest('button')) return;
              toggleTheme();
            }}
            className="px-4 py-4 flex items-center justify-between gap-3 cursor-pointer hover:bg-slate-50/70 dark:hover:bg-slate-800/40 transition-colors select-none"
          >
            <div className="flex items-center gap-3 min-w-0 flex-1">
              <span className="w-9 h-9 rounded-xl bg-gradient-to-br from-blue-500 to-indigo-600 text-white shadow-sm shadow-blue-500/25 flex items-center justify-center shrink-0">
                {themeMode === 'dark' ? (
                  <Moon className="w-[18px] h-[18px]" />
                ) : (
                  <Sun className="w-[18px] h-[18px]" />
                )}
              </span>
              <span className="text-base sm:text-[17px] font-semibold text-slate-800 dark:text-slate-100 truncate">
                Theme
              </span>
            </div>
            <div className="flex items-center gap-2.5 shrink-0">
              <span className="text-[13.5px] sm:text-sm font-semibold text-slate-500 dark:text-slate-300">
                {themeMode === 'dark' ? 'Dark' : 'Light'}
              </span>
              <button
                type="button"
                data-motion-control="true"
                role="switch"
                aria-checked={themeMode === 'dark'}
                aria-label="Toggle Light or Dark theme"
                onClick={toggleTheme}
                className={`relative w-12 h-7 rounded-full transition-colors cursor-pointer shrink-0 ${
                  themeMode === 'dark' ? 'bg-blue-600' : 'bg-slate-300 dark:bg-slate-700'
                }`}
              >
                <motion.span
                  data-switch-thumb="true"
                  initial={false}
                  animate={{ x: themeMode === 'dark' ? 20 : 0 }}
                  transition={SPRING_SNAPPY}
                  style={GPU_STYLE}
                  className="block absolute top-0.5 left-0.5 w-6 h-6 rounded-full bg-white shadow-sm pointer-events-none"
                />
              </button>
            </div>
          </div>

          {/* Currency Selection (Opens searchable 196-country popup modal) */}
          <button
            type="button"
            onClick={() => setShowCurrencyModal(true)}
            onPointerEnter={() => prefetchProfileSubView('currency')}
            onPointerDown={() => prefetchProfileSubView('currency')}
            onFocus={() => prefetchProfileSubView('currency')}
            aria-label="Open Currency Selection"
            className="w-full px-4 py-4 min-h-[56px] flex items-center justify-between gap-3 hover:bg-slate-50/80 dark:hover:bg-slate-800/50 active:bg-slate-100/70 transition-colors cursor-pointer text-left"
          >
            <div className="flex items-center gap-3 min-w-0 flex-1">
              <span className="w-9 h-9 rounded-xl bg-gradient-to-br from-amber-500 to-orange-500 text-white shadow-sm shadow-amber-500/25 flex items-center justify-center shrink-0">
                <Coins className="w-[18px] h-[18px]" />
              </span>
              <div className="min-w-0 flex-1">
                <span className="block text-base sm:text-[17px] font-semibold text-slate-800 dark:text-slate-100 truncate">
                  Currency Selection
                </span>
                <span className="block text-[13px] sm:text-sm font-medium text-slate-500 dark:text-slate-400 truncate">
                  {activeCurrencyObj.country} · {activeCurrencyObj.name}
                </span>
              </div>
            </div>

            <div data-glass="control" className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-white/60 dark:bg-slate-800/80 text-slate-800 dark:text-slate-100 shrink-0 whitespace-nowrap">
              <span className="text-base leading-none" aria-hidden="true">
                {activeCurrencyObj.flag}
              </span>
              <span className="font-mono tabular-nums text-[13.5px] sm:text-sm font-bold">
                {activeCurrencyObj.symbol} {activeCurrencyObj.code}
              </span>
              <ChevronRight className="w-4 h-4 text-slate-400 shrink-0" />
            </div>
          </button>

          {/* Unit System */}
          <div className="px-4 py-4 flex items-center justify-between gap-3">
            <div className="flex items-center gap-3 min-w-0 flex-1">
              <span className="w-9 h-9 rounded-xl bg-gradient-to-br from-emerald-500 to-green-600 text-white shadow-sm shadow-emerald-500/25 flex items-center justify-center shrink-0">
                <Ruler className="w-[18px] h-[18px]" />
              </span>
              <span className="text-base sm:text-[17px] font-semibold text-slate-800 dark:text-slate-100 truncate">
                Unit System
              </span>
            </div>
            <button
              type="button"
              data-glass="control"
              onClick={toggleUnitSystem}
              className="px-3.5 py-2 rounded-xl bg-white/60 dark:bg-slate-800/80 text-[13.5px] sm:text-sm font-bold text-slate-700 dark:text-slate-200 transition-colors cursor-pointer shrink-0 whitespace-nowrap"
            >
              {unitSystem === 'metric' ? 'Metric (kg / m)' : 'Imperial (lb / ft)'}
            </button>
          </div>

          {/* Notification Settings Sub-header */}
          <div className="px-4 py-2.5 bg-slate-50/70 dark:bg-slate-800/60">
            <span className="text-[13px] sm:text-sm font-bold text-slate-500 dark:text-slate-400 uppercase tracking-wider">
              Notification Settings
            </span>
          </div>

          {/* App Updates Toggle */}
          <div
            onClick={(e) => {
              if ((e.target as HTMLElement).closest('button')) return;
              toggleNotifyUpdates();
            }}
            className="px-4 py-4 flex items-center justify-between gap-3 cursor-pointer hover:bg-slate-50/70 dark:hover:bg-slate-800/40 transition-colors select-none"
          >
            <div className="flex items-center gap-3 min-w-0 flex-1">
              <span className="w-9 h-9 rounded-xl bg-gradient-to-br from-sky-500 to-cyan-600 text-white shadow-sm shadow-sky-500/25 flex items-center justify-center shrink-0">
                <Sparkles className="w-[18px] h-[18px]" />
              </span>
              <span className="text-base sm:text-[17px] font-semibold text-slate-800 dark:text-slate-100 truncate">
                App Updates
              </span>
            </div>
            <div className="flex items-center gap-2.5 shrink-0">
              <span
                className={`text-xs sm:text-[13px] font-extrabold uppercase tracking-wide ${
                  notifyUpdates ? 'text-emerald-600 dark:text-emerald-400' : 'text-slate-400 dark:text-slate-400'
                }`}
              >
                {notifyUpdates ? 'On' : 'Off'}
              </span>
              <button
                type="button"
                data-motion-control="true"
                role="switch"
                aria-checked={notifyUpdates}
                aria-label="Toggle App Updates notifications"
                onClick={toggleNotifyUpdates}
                className={`relative w-12 h-7 rounded-full transition-colors cursor-pointer shrink-0 ${
                  notifyUpdates ? 'bg-emerald-500' : 'bg-slate-300 dark:bg-slate-700'
                }`}
              >
                <motion.span
                  data-switch-thumb="true"
                  initial={false}
                  animate={{ x: notifyUpdates ? 20 : 0 }}
                  transition={SPRING_SNAPPY}
                  style={GPU_STYLE}
                  className="block absolute top-0.5 left-0.5 w-6 h-6 rounded-full bg-white shadow-sm pointer-events-none"
                />
              </button>
            </div>
          </div>

          {/* Goal Alerts Toggle */}
          <div
            onClick={(e) => {
              if ((e.target as HTMLElement).closest('button')) return;
              toggleNotifyGoals();
            }}
            className="px-4 py-4 flex items-center justify-between gap-3 cursor-pointer hover:bg-slate-50/70 dark:hover:bg-slate-800/40 transition-colors select-none"
          >
            <div className="flex items-center gap-3 min-w-0 flex-1">
              <span className="w-9 h-9 rounded-xl bg-gradient-to-br from-rose-500 to-pink-600 text-white shadow-sm shadow-rose-500/25 flex items-center justify-center shrink-0">
                <Bell className="w-[18px] h-[18px]" />
              </span>
              <span className="text-base sm:text-[17px] font-semibold text-slate-800 dark:text-slate-100 truncate">
                Goal Alerts
              </span>
            </div>
            <div className="flex items-center gap-2.5 shrink-0">
              <span
                className={`text-xs sm:text-[13px] font-extrabold uppercase tracking-wide ${
                  notifyGoals ? 'text-emerald-600 dark:text-emerald-400' : 'text-slate-400 dark:text-slate-400'
                }`}
              >
                {notifyGoals ? 'On' : 'Off'}
              </span>
              <button
                type="button"
                data-motion-control="true"
                role="switch"
                aria-checked={notifyGoals}
                aria-label="Toggle Goal Alerts notifications"
                onClick={toggleNotifyGoals}
                className={`relative w-12 h-7 rounded-full transition-colors cursor-pointer shrink-0 ${
                  notifyGoals ? 'bg-emerald-500' : 'bg-slate-300 dark:bg-slate-700'
                }`}
              >
                <motion.span
                  data-switch-thumb="true"
                  initial={false}
                  animate={{ x: notifyGoals ? 20 : 0 }}
                  transition={SPRING_SNAPPY}
                  style={GPU_STYLE}
                  className="block absolute top-0.5 left-0.5 w-6 h-6 rounded-full bg-white shadow-sm pointer-events-none"
                />
              </button>
            </div>
          </div>

          {/* Push Notifications Permission & Offline Reminder Delivery */}
          <div className="px-4 py-4">
            <div className="flex items-center justify-between gap-3">
              <div className="flex items-center gap-3 min-w-0 flex-1">
                <span
                  className={`w-9 h-9 rounded-xl flex items-center justify-center shrink-0 text-white shadow-sm ${
                    notificationPermission === 'granted'
                      ? 'bg-gradient-to-br from-emerald-500 to-teal-600 shadow-emerald-500/25'
                      : notificationPermission === 'denied'
                      ? 'bg-gradient-to-br from-amber-500 to-orange-600 shadow-amber-500/25'
                      : 'bg-gradient-to-br from-indigo-500 to-violet-600 shadow-indigo-500/25'
                  }`}
                >
                  <Bell className="w-[18px] h-[18px]" />
                </span>
                <div className="min-w-0 flex-1">
                  <span className="block text-base sm:text-[17px] font-semibold text-slate-800 dark:text-slate-100 truncate">
                    Offline Push Reminders
                  </span>
                  <span className="block text-[13px] sm:text-sm text-slate-500 dark:text-slate-400 truncate">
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
                    className="px-3.5 py-2 rounded-xl bg-emerald-50 dark:bg-emerald-950/60 hover:bg-emerald-100 dark:hover:bg-emerald-900/70 text-emerald-700 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-500/35 text-[13.5px] sm:text-sm font-bold transition-colors cursor-pointer whitespace-nowrap"
                  >
                    Test Alert
                  </button>
                ) : notificationPermission === 'denied' ? (
                  <button
                    type="button"
                    onClick={() => setSkipBlockedPushPopup(false)}
                    className="px-3.5 py-2 rounded-xl bg-amber-100 dark:bg-amber-950/60 hover:bg-amber-200/80 text-amber-800 dark:text-amber-300 border border-amber-200 dark:border-amber-500/35 text-[13.5px] sm:text-sm font-extrabold transition-colors cursor-pointer whitespace-nowrap"
                  >
                    Unblock Guide
                  </button>
                ) : notificationPermission !== 'unsupported' ? (
                  <button
                    type="button"
                    onClick={handleEnablePushNotifications}
                    className="px-3.5 py-2 rounded-xl bg-slate-900 dark:bg-blue-600 hover:bg-slate-800 dark:hover:bg-blue-500 text-white text-[13.5px] sm:text-sm font-bold transition-colors cursor-pointer whitespace-nowrap"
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
      <section aria-labelledby="profile-data-backup" className="space-y-2.5 calcmax-settings-section-enter calcmax-settings-stagger-3">
        <h4
          id="profile-data-backup"
          className="px-1 text-[13px] sm:text-sm font-extrabold uppercase tracking-wider text-slate-700 dark:text-slate-300"
        >
          Data &amp; Backup
        </h4>
        <div data-glass="surface" className="bg-white/60 dark:bg-slate-900/70 rounded-2xl border border-white/80 dark:border-slate-700/70 shadow-[0_2px_12px_rgba(15,23,42,0.03)] divide-y divide-slate-200/70 dark:divide-slate-700/60 overflow-hidden">
          {/* Backup Settings (Relocated directly above Sync with Cloud) */}
          <button
            type="button"
            onClick={() =>
              captureScrollAndOpenSubMenu(() => setShowBackupSettingsView(true))
            }
            onPointerEnter={() => prefetchProfileSubView('backup')}
            onPointerDown={() => prefetchProfileSubView('backup')}
            aria-label="Open Backup Settings"
            className="w-full px-4 py-4 flex items-center justify-between gap-3 hover:bg-slate-50/80 dark:hover:bg-slate-800/50 transition-colors cursor-pointer text-left"
          >
            <div className="flex items-center gap-3 min-w-0 flex-1">
              <span className="w-9 h-9 rounded-xl bg-gradient-to-br from-teal-500 to-emerald-600 text-white shadow-sm shadow-teal-500/25 flex items-center justify-center shrink-0">
                <Settings className="w-[18px] h-[18px]" />
              </span>
              <div className="min-w-0 flex-1">
                <span className="block text-base sm:text-[17px] font-semibold text-slate-800 dark:text-slate-100 truncate">
                  Backup Settings
                </span>
                <span className="block text-[13px] sm:text-sm text-slate-500 dark:text-slate-400 truncate">
                  Manage auto backup permissions
                </span>
              </div>
            </div>
            <ChevronRight className="w-[18px] h-[18px] text-slate-400 shrink-0" />
          </button>

          {/* Sync with Cloud */}
          <button
            type="button"
            onClick={handleManualCloudSync}
            disabled={isSyncing}
            className="w-full px-4 py-4 flex items-center justify-between gap-3 hover:bg-slate-50/80 dark:hover:bg-slate-800/50 transition-colors cursor-pointer text-left disabled:opacity-60"
          >
            <div className="flex items-center gap-3 min-w-0 flex-1">
              <span className="w-9 h-9 rounded-xl bg-gradient-to-br from-blue-500 to-indigo-600 text-white shadow-sm shadow-blue-500/25 flex items-center justify-center shrink-0">
                {isSyncing ? (
                  <RefreshCw className="w-[18px] h-[18px] animate-spin" />
                ) : (
                  <Cloud className="w-[18px] h-[18px]" />
                )}
              </span>
              <div className="min-w-0 flex-1">
                <span className="block text-base sm:text-[17px] font-semibold text-slate-800 dark:text-slate-100 truncate">
                  Sync with Cloud
                </span>
                <span className="block text-[13px] sm:text-sm text-slate-500 dark:text-slate-400 truncate">
                  {pendingSyncCount > 0
                    ? `${pendingSyncCount} offline change${pendingSyncCount === 1 ? '' : 's'} waiting to sync`
                    : 'PostgreSQL & Supabase Cloud'}
                </span>
              </div>
            </div>
            <span className="text-[13px] sm:text-sm font-medium text-slate-500 dark:text-slate-400 text-right shrink-0 max-w-[44%] truncate">
              {isSyncing ? 'Syncing...' : lastSyncedText}
            </span>
          </button>

          {/* Update App (checks for new version and opens Release Notes popup) */}
          <button
            type="button"
            onClick={handleManualAppUpdate}
            disabled={isUpdatingApp || isInstallingUpdate}
            aria-busy={isUpdatingApp || isInstallingUpdate}
            className="w-full px-4 py-4 flex items-center justify-between gap-3 hover:bg-slate-50/80 dark:hover:bg-slate-800/50 transition-colors cursor-pointer text-left disabled:opacity-60"
          >
            <div className="flex items-center gap-3 min-w-0 flex-1">
              <span className="w-9 h-9 rounded-xl bg-gradient-to-br from-indigo-500 to-violet-600 text-white shadow-sm shadow-indigo-500/25 flex items-center justify-center shrink-0">
                <RefreshCw className={`w-[18px] h-[18px] ${isUpdatingApp || isInstallingUpdate ? 'animate-spin' : ''}`} />
              </span>
              <span className="text-base sm:text-[17px] font-semibold text-slate-800 dark:text-slate-100 truncate">
                Update App
              </span>
            </div>
            { (isUpdatingApp || isInstallingUpdate || appUpdateStatusText) && (
              <span className="text-[13px] sm:text-sm font-medium text-slate-500 dark:text-slate-400 text-right shrink-0 max-w-[48%] truncate">
                {isUpdatingApp
                  ? 'Checking...'
                  : isInstallingUpdate
                  ? 'Installing...'
                  : appUpdateStatusText}
              </span>
            )}
          </button>

          {/* App Version (Tap 7 times to unlock Developer Mode & Advanced Options) */}
          <button
            type="button"
            onClick={handleAppVersionTap}
            aria-label={`App Version ${installedAppVersion}. Tap 7 times to unlock Developer Mode`}
            className="w-full px-4 py-4 flex items-center justify-between gap-3 hover:bg-slate-50/80 dark:hover:bg-slate-800/50 transition-colors cursor-pointer text-left select-none active:bg-slate-100/70"
          >
            <div className="flex items-center gap-3 min-w-0 flex-1">
              <span className="w-9 h-9 rounded-xl bg-gradient-to-br from-slate-600 to-slate-800 text-white shadow-sm shadow-slate-500/25 flex items-center justify-center shrink-0">
                <Info className="w-[18px] h-[18px]" />
              </span>
              <div className="min-w-0 flex-1">
                <span className="block text-base sm:text-[17px] font-semibold text-slate-800 dark:text-slate-100 truncate">
                  App Version
                </span>
                <span className="block text-[13px] sm:text-sm text-slate-500 dark:text-slate-400 truncate">
                  {isDeveloperMode ? 'Developer Mode enabled' : 'Build & release information'}
                </span>
              </div>
            </div>
            <span className="font-mono tabular-nums text-[13.5px] sm:text-sm font-bold text-slate-600 dark:text-slate-300 shrink-0">
              {installedAppVersion}
            </span>
          </button>

          {/* Advanced Options Menu Entry (Unlocked when Developer Mode is active) */}
          <AnimatePresence initial={false}>
            {isDeveloperMode && (
              <motion.button
                key="advanced-options-entry"
                type="button"
                initial={{ opacity: 0, height: 0 }}
                animate={{ opacity: 1, height: 'auto' }}
                exit={{ opacity: 0, height: 0 }}
                transition={{ duration: 0.22, ease: EASE_120HZ }}
                onClick={() =>
                  captureScrollAndOpenSubMenu(() => setShowAdvancedOptionsView(true))
                }
                aria-label="Open Advanced Options developer menu"
                className="w-full px-4 py-4 flex items-center justify-between gap-3 hover:bg-slate-50/80 dark:hover:bg-slate-800/50 transition-colors cursor-pointer text-left overflow-hidden"
              >
                <div className="flex items-center gap-3 min-w-0 flex-1">
                  <span className="w-9 h-9 rounded-xl bg-gradient-to-br from-violet-500 to-indigo-600 text-white shadow-sm shadow-violet-500/25 flex items-center justify-center shrink-0">
                    <Code2 className="w-[18px] h-[18px]" />
                  </span>
                  <div className="min-w-0 flex-1">
                    <span className="block text-base sm:text-[17px] font-semibold text-slate-800 dark:text-slate-100 truncate">
                      Advanced Options
                    </span>
                    <span className="block text-[13px] sm:text-sm text-slate-500 dark:text-slate-400 truncate">
                      Email login, invoice &amp; developer controls
                    </span>
                  </div>
                </div>
                <ChevronRight className="w-[18px] h-[18px] text-slate-400 shrink-0" />
              </motion.button>
            )}
          </AnimatePresence>
        </div>
      </section>

      {/* GROUP 4: ABOUT / DEVELOPER BIO & SOCIAL LINKS */}
      <section aria-labelledby="profile-about-section" className="space-y-2.5 calcmax-settings-section-enter calcmax-settings-stagger-4">
        <h4
          id="profile-about-section"
          className="px-1 text-[13px] sm:text-sm font-extrabold uppercase tracking-wider text-slate-700 dark:text-slate-300"
        >
          About
        </h4>
        <div data-glass="surface" className="bg-white/60 dark:bg-slate-900/70 rounded-2xl border border-white/80 dark:border-slate-700/70 shadow-[0_2px_12px_rgba(15,23,42,0.03)] p-5 sm:p-6 space-y-4">
          <div className="text-center space-y-3">
            <span className="block text-[13px] sm:text-sm font-extrabold uppercase tracking-[0.12em] text-slate-800 dark:text-slate-100">
              About the Developer
            </span>
            <div className="w-16 h-16 rounded-full mx-auto bg-gradient-to-br from-sky-500 via-blue-600 to-indigo-700 text-white ring-4 ring-slate-100 dark:ring-slate-800 shadow-sm flex items-center justify-center text-lg font-black">
              SD
            </div>
            <p className="text-[14.5px] sm:text-[15.5px] text-slate-600 dark:text-slate-300 leading-relaxed max-w-md mx-auto">
              Crafted with passion by <strong className="text-slate-800 dark:text-white">Sudip Debnath</strong>,
              a software developer dedicated to making powerful everyday calculation tools simple
              and fast. <strong className="text-slate-800 dark:text-white">Calculator Max</strong> brings scientific
              math, financial planners, notes, and tasks into one unified hub.
            </p>
          </div>

          <div className="pt-3 border-t border-slate-100 dark:border-slate-800 space-y-2.5">
            <a
              href="https://www.instagram.com/sudipdebnath416?rpxt=MWUzbTA1ZW43a2w4Ng=="
              target="_blank"
              rel="noopener noreferrer"
              className="relative z-10 flex items-center justify-between gap-3 px-4 py-3 min-h-[48px] rounded-xl bg-slate-50/90 dark:bg-slate-800/75 hover:bg-pink-50/70 dark:hover:bg-pink-950/40 border border-slate-200/70 dark:border-slate-700/70 hover:border-pink-200 transition-colors cursor-pointer group"
            >
              <span className="flex items-center gap-3 min-w-0 flex-1">
                <span className="w-9 h-9 rounded-lg bg-gradient-to-tr from-amber-500 via-pink-500 to-purple-600 text-white flex items-center justify-center shrink-0">
                  <Instagram className="w-[18px] h-[18px]" />
                </span>
                <span className="text-[15px] sm:text-base font-semibold text-blue-600 dark:text-sky-400 group-hover:text-pink-700 dark:group-hover:text-pink-300 underline decoration-blue-300 underline-offset-2 truncate">
                  Follow @sudipdebnath416 on Instagram
                </span>
              </span>
              <ExternalLink className="w-4 h-4 text-slate-400 shrink-0" />
            </a>

            <a
              href="https://www.facebook.com/share/1CSqc7Rdfu/"
              target="_blank"
              rel="noopener noreferrer"
              className="relative z-10 flex items-center justify-between gap-3 px-4 py-3 min-h-[48px] rounded-xl bg-slate-50/90 dark:bg-slate-800/75 hover:bg-blue-50/80 dark:hover:bg-blue-950/40 border border-slate-200/70 dark:border-slate-700/70 hover:border-blue-200 transition-colors cursor-pointer group"
            >
              <span className="flex items-center gap-3 min-w-0 flex-1">
                <span className="w-9 h-9 rounded-lg bg-[#1877F2] text-white flex items-center justify-center shrink-0">
                  <Facebook className="w-[18px] h-[18px]" />
                </span>
                <span className="text-[15px] sm:text-base font-semibold text-blue-600 dark:text-sky-400 group-hover:text-blue-700 dark:group-hover:text-blue-300 underline decoration-blue-300 underline-offset-2 truncate">
                  Connect on Facebook
                </span>
              </span>
              <ExternalLink className="w-4 h-4 text-slate-400 shrink-0" />
            </a>

            <a
              href="mailto:sudipdebnathgff1@gmail.com?subject=Calculator%20Max%20Feedback"
              aria-label="Send Feedback to sudipdebnathgff1@gmail.com"
              className="relative z-10 flex items-center justify-between gap-3 px-4 py-3 min-h-[48px] rounded-xl bg-slate-50/90 dark:bg-slate-800/75 hover:bg-indigo-50/80 dark:hover:bg-indigo-950/40 border border-slate-200/70 dark:border-slate-700/70 hover:border-indigo-200 transition-colors cursor-pointer group"
            >
              <span className="flex items-center gap-3 min-w-0 flex-1">
                <span className="w-9 h-9 rounded-lg bg-gradient-to-br from-indigo-600 to-blue-600 text-white flex items-center justify-center shrink-0">
                  <Mail className="w-[18px] h-[18px]" />
                </span>
                <span className="flex flex-col min-w-0 flex-1">
                  <span className="text-[15px] sm:text-base font-semibold text-slate-900 dark:text-slate-100 group-hover:text-indigo-700 dark:group-hover:text-indigo-300 truncate">
                    Feedback
                  </span>
                  <span className="text-[13px] sm:text-sm text-slate-500 dark:text-slate-400 truncate">
                    sudipdebnathgff1@gmail.com
                  </span>
                </span>
              </span>
              <ChevronRight className="w-[18px] h-[18px] text-slate-400 group-hover:text-indigo-500 shrink-0" />
            </a>
          </div>
        </div>
      </section>
      </div>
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
                  className="w-full max-w-md bg-white/80 dark:bg-slate-900/90 rounded-3xl border border-white/85 dark:border-slate-700/80 shadow-2xl p-6 space-y-4 relative overflow-hidden"
                >
                  {/* Top Header with Cross (X) Button for Skip */}
                  <div className="flex items-start justify-between gap-3">
                    <div className="flex items-start gap-3 min-w-0">
                      <span className="w-11 h-11 rounded-2xl bg-amber-100 dark:bg-amber-950/70 text-amber-700 dark:text-amber-300 flex items-center justify-center shrink-0 border border-amber-200 dark:border-amber-500/35">
                        <Lock className="w-5 h-5" />
                      </span>
                      <div className="min-w-0">
                        <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-amber-100 dark:bg-amber-950/70 text-amber-800 dark:text-amber-300 text-[11px] font-extrabold uppercase tracking-wider mb-1">
                          Permission Blocked
                        </span>
                        <h3
                          id="blocked-push-popup-title"
                          className="text-lg sm:text-xl font-extrabold text-slate-900 dark:text-slate-100 leading-snug"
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
                      className="w-9 h-9 rounded-full bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-500 dark:text-slate-300 hover:text-slate-800 dark:hover:text-white flex items-center justify-center transition-colors cursor-pointer shrink-0"
                    >
                      <X className="w-[18px] h-[18px]" />
                    </button>
                  </div>

                  <p className="text-[13.5px] sm:text-sm text-slate-600 dark:text-slate-300 leading-relaxed">
                    Offline Push Reminders are currently blocked in your browser settings. Follow these quick steps to allow notifications, or use the close button to skip for now:
                  </p>

                  <div className="bg-slate-50 dark:bg-slate-800/75 rounded-2xl p-4 border border-slate-200/80 dark:border-slate-700/70 space-y-2.5 text-[13px] sm:text-[13.5px] text-slate-700 dark:text-slate-300 font-medium">
                    <div className="flex items-start gap-2.5">
                      <span className="w-5 h-5 rounded-full bg-amber-100 dark:bg-amber-950/80 text-amber-800 dark:text-amber-300 border border-amber-200 dark:border-amber-500/40 flex items-center justify-center font-extrabold text-[11px] shrink-0 mt-0.5">
                        1
                      </span>
                      <p>
                        Click the <strong className="text-slate-900 dark:text-white">Lock / Site Settings icon</strong> on the left side of your browser&apos;s address bar.
                      </p>
                    </div>
                    <div className="flex items-start gap-2.5">
                      <span className="w-5 h-5 rounded-full bg-amber-100 dark:bg-amber-950/80 text-amber-800 dark:text-amber-300 border border-amber-200 dark:border-amber-500/40 flex items-center justify-center font-extrabold text-[11px] shrink-0 mt-0.5">
                        2
                      </span>
                      <p>
                        Find <strong className="text-slate-900 dark:text-white">Notifications</strong> in the permissions menu.
                      </p>
                    </div>
                    <div className="flex items-start gap-2.5">
                      <span className="w-5 h-5 rounded-full bg-amber-100 dark:bg-amber-950/80 text-amber-800 dark:text-amber-300 border border-amber-200 dark:border-amber-500/40 flex items-center justify-center font-extrabold text-[11px] shrink-0 mt-0.5">
                        3
                      </span>
                      <p>
                        Change the setting from{' '}
                        <span className="px-1.5 py-0.5 rounded bg-rose-100 dark:bg-rose-950/70 text-rose-700 dark:text-rose-300 font-bold">
                          Block
                        </span>{' '}
                        to{' '}
                        <span className="px-1.5 py-0.5 rounded bg-emerald-100 dark:bg-emerald-950/70 text-emerald-700 dark:text-emerald-300 font-bold">
                          Allow
                        </span>
                        .
                      </p>
                    </div>
                    <div className="flex items-start gap-2.5">
                      <span className="w-5 h-5 rounded-full bg-amber-100 dark:bg-amber-950/80 text-amber-800 dark:text-amber-300 border border-amber-200 dark:border-amber-500/40 flex items-center justify-center font-extrabold text-[11px] shrink-0 mt-0.5">
                        4
                      </span>
                      <p>
                        Once switched to <strong className="text-slate-900 dark:text-white">Allow</strong>, this popup automatically closes.
                      </p>
                    </div>
                  </div>

                  <div className="flex items-center justify-between gap-2.5 pt-1">
                    <button
                      type="button"
                      onClick={() => setSkipBlockedPushPopup(true)}
                      className="px-4 py-2.5 rounded-xl bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 text-[13px] sm:text-sm font-bold transition-colors cursor-pointer"
                    >
                      Skip for Now
                    </button>
                    <button
                      type="button"
                      onClick={handleEnablePushNotifications}
                      className="px-4 py-2.5 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-[13px] sm:text-sm font-extrabold shadow-md transition-all cursor-pointer shrink-0"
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
                  className="w-full max-w-md bg-white/80 dark:bg-slate-900/90 rounded-3xl border border-white/85 dark:border-slate-700/80 shadow-2xl p-6 space-y-4 relative overflow-hidden"
                >
                  {/* Top Header */}
                  <div className="flex items-start justify-between gap-3">
                    <div className="flex items-center gap-3 min-w-0">
                      <span className="w-11 h-11 rounded-2xl bg-indigo-100 dark:bg-indigo-950/70 text-indigo-600 dark:text-indigo-300 flex items-center justify-center shrink-0 border border-indigo-200/80 dark:border-indigo-500/35">
                        <RefreshCw className={`w-5 h-5 ${isInstallingUpdate ? 'animate-spin' : ''}`} />
                      </span>
                      <div className="min-w-0">
                        <div className="flex items-baseline gap-2 flex-wrap">
                          <h3
                            id="app-update-release-notes-title"
                            className="text-base sm:text-lg font-extrabold text-slate-900 dark:text-white leading-tight"
                          >
                            Calculator Max
                          </h3>
                          <span className="text-[13px] sm:text-sm font-bold text-slate-500 dark:text-slate-400 tabular-nums">
                            {pendingUpdateModal.currentVersion}
                          </span>
                        </div>
                        <p className="mt-0.5 text-[13px] sm:text-sm font-extrabold text-indigo-600 dark:text-indigo-400 tracking-tight tabular-nums">
                          New Version Available {pendingUpdateModal.releaseVersion}
                        </p>
                      </div>
                    </div>

                    <button
                      type="button"
                      disabled={isInstallingUpdate}
                      onClick={() => setPendingUpdateModal(null)}
                      aria-label="Close update dialog"
                      className="w-9 h-9 rounded-full bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-500 dark:text-slate-300 hover:text-slate-800 dark:hover:text-white flex items-center justify-center transition-colors cursor-pointer shrink-0 disabled:opacity-50"
                    >
                      <X className="w-[18px] h-[18px]" />
                    </button>
                  </div>

                  <p className="text-[13.5px] sm:text-sm text-slate-600 dark:text-slate-300 leading-relaxed">
                    A new version of Calculator Max is ready to install. Review what&apos;s new below and tap <strong className="text-slate-900 dark:text-white">Confirm Update</strong> to apply the update:
                  </p>

                  {/* Release Notes List */}
                  <div className="bg-slate-50 dark:bg-slate-800/75 rounded-2xl p-4 border border-slate-200/80 dark:border-slate-700/70 space-y-2.5 max-h-56 overflow-y-auto">
                    <p className="text-xs font-extrabold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                      What&apos;s New
                    </p>
                    <ul className="space-y-2 text-[13px] sm:text-[13.5px] text-slate-700 dark:text-slate-200 font-medium">
                      {pendingUpdateModal.notes.map((note, idx) => (
                        <li key={idx} className="flex items-start gap-2.5">
                          <span className="w-4 h-4 rounded-full bg-emerald-100 dark:bg-emerald-950/75 text-emerald-700 dark:text-emerald-300 flex items-center justify-center shrink-0 mt-0.5">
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
                      className="px-4 py-2.5 rounded-xl bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 text-[13px] sm:text-sm font-bold transition-colors cursor-pointer disabled:opacity-50"
                    >
                      Later
                    </button>
                    <button
                      type="button"
                      disabled={isInstallingUpdate}
                      onClick={handleConfirmAppUpdate}
                      className="inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-[13px] sm:text-sm font-extrabold shadow-md transition-all cursor-pointer shrink-0 disabled:opacity-60"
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
      </div>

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

      {showCurrencyModal && (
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
      )}
    </div>
  );
}
