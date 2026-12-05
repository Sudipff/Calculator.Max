'use client';

import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  AlertCircle,
  ArrowLeft,
  ArrowRight,
  Building2,
  Check,
  CheckCircle2,
  Cloud,
  CreditCard,
  Crown,
  HardDrive,
  Lock,
  RefreshCw,
  ShieldCheck,
  Smartphone,
  Sparkles,
  User,
  X,
} from 'lucide-react';
import { motion, AnimatePresence } from 'motion/react';
import { createClient } from '@/utils/supabase/client';
import { useTheme } from '@/components/ThemeProvider';
import {
  SUBSCRIPTION_PLANS,
  SubscriptionPlanId,
  SubscriptionPlanSpec,
  TEN_MB_LIMIT_BYTES,
  formatStorageLimitLabel,
  formatUsedStorageShort,
  getPlanDisplayName,
  getPlanLimitBytes,
  saveCachedStorageSnapshot,
} from '@/lib/subscriptionPlans';
import {
  buildLocalStorageSnapshot,
  fetchAndCacheStorageSnapshot,
} from '@/lib/storageSyncClient';
import { scheduleBackgroundSync } from '@/lib/cacheFirst';
import type { CurrencyOption } from './ProfileSettingsView';
import BackupSettingsView from './BackupSettingsView';
import { showNotification } from '@/lib/notifications';
import {
  UI_INPUT_LIMITS,
  clampChars,
  clampDigits,
  handleClampedPaste,
} from '@/lib/inputLimits';
import {
  BACKDROP_TRANSITION,
  GPU_STYLE,
  SPRING_MODAL,
} from '@/lib/motion';

export type { SubscriptionPlanId };
export { SUBSCRIPTION_PLANS };

type GatewayMethod = 'card' | 'upi' | 'netbanking';

interface PaymentReceipt {
  transactionId: string;
  receiptNumber: string;
  planId: SubscriptionPlanId;
  planName: string;
  membershipStatus: string;
  limitBytes: number;
  limitLabel: string;
  amountCents: number;
  payerSummary: string;
}

interface SubscriptionViewProps {
  currentUser: any;
  currency: string;
  currencies: CurrencyOption[];
  onCurrencyChange: (symbol: string) => void;
  onClose: () => void;
  onOpenAuthModal: (mode?: 'signin' | 'update_password') => void;
  onStorageSynced?: (usedBytes: number, limitBytes: number, planId: SubscriptionPlanId) => void;
  onBackupViewChange?: (isOpen: boolean) => void;
  closeBackupSignal?: number;
  refreshSignal?: number;
  isActive?: boolean;
}

function formatCardNumberSpacing(raw: string): string {
  const digits = raw.replace(/\D/g, '').slice(0, 16);
  return digits.replace(/(\d{4})(?=\d)/g, '$1 ');
}

function formatExpiryInput(raw: string): string {
  const digits = raw.replace(/\D/g, '').slice(0, 4);
  if (digits.length <= 2) return digits;
  return `${digits.slice(0, 2)}/${digits.slice(2)}`;
}

function formatQuotaPercentLabel(percent: number, bytes: number): string {
  if (bytes <= 0 || percent <= 0) return '0%';
  if (percent >= 100) return '100%';
  if (percent > 99.9) return '99.9%';
  if (percent < 0.01) return '< 0.01%';
  if (percent < 0.1) return `${percent.toFixed(2)}%`;
  return `${percent.toFixed(1)}%`;
}

function SubscriptionScrollManager({
  onMountEffect,
  triggerKey,
  isActive = true,
}: {
  onMountEffect: () => number | null;
  triggerKey: string | number | boolean;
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
  }, [isActive, onMountEffect, triggerKey]);

  return null;
}

export default function SubscriptionView({
  currentUser,
  currency,
  currencies,
  onClose,
  onOpenAuthModal,
  onStorageSynced,
  onBackupViewChange,
  closeBackupSignal = 0,
  refreshSignal = 0,
  isActive = true,
}: SubscriptionViewProps) {
  const { isDark } = useTheme();
  const scrollContainerRef = useRef<HTMLDivElement | null>(null);
  const [isMounted, setIsMounted] = useState(false);

  const initialSnapshot = useMemo(
    () => buildLocalStorageSnapshot(currentUser?.id),
    [currentUser?.id]
  );

  const [showBackupSettings, setShowBackupSettings] = useState(false);
  const prevCloseBackupSignalRef = useRef(closeBackupSignal);
  const prevRefreshSignalRef = useRef(refreshSignal);
  const mainScrollYRef = useRef<number>(0);
  const shouldRestoreMainScrollRef = useRef<boolean>(false);
  const prevBackupOpenRef = useRef<boolean>(false);

  const handleMainMountScroll = useCallback((): number | null => {
    if (!shouldRestoreMainScrollRef.current) return null;
    shouldRestoreMainScrollRef.current = false;
    return mainScrollYRef.current;
  }, []);

  const handleSubMenuMountScroll = useCallback((): number | null => 0, []);

  useEffect(() => {
    if (!prevBackupOpenRef.current && showBackupSettings) {
      if (typeof window !== 'undefined') {
        mainScrollYRef.current = Math.max(
          0,
          window.scrollY || window.pageYOffset || document.documentElement.scrollTop || 0
        );
      }
      shouldRestoreMainScrollRef.current = true;
    }
    prevBackupOpenRef.current = showBackupSettings;
  }, [showBackupSettings]);

  const [activePlanId, setActivePlanId] = useState<SubscriptionPlanId>(
    initialSnapshot.planId || 'starter'
  );
  const [usedBytes, setUsedBytes] = useState<number>(initialSnapshot.usedBytes || 0);
  const [limitBytes, setLimitBytes] = useState<number>(
    initialSnapshot.limitBytes || TEN_MB_LIMIT_BYTES
  );
  const [breakdown, setBreakdown] = useState(initialSnapshot.breakdown);
  const [counts, setCounts] = useState(initialSnapshot.counts);
  const [isSyncingStorage, setIsSyncingStorage] = useState<boolean>(false);
  const [cloudSyncedAt, setCloudSyncedAt] = useState<string | null>(initialSnapshot.syncedAt);
  const [activeScrollIndex, setActiveScrollIndex] = useState<number>(0);

  // Payment Gateway Checkout State
  const [checkoutPlan, setCheckoutPlan] = useState<SubscriptionPlanSpec | null>(null);
  const [paymentMethod, setPaymentMethod] = useState<GatewayMethod>('card');
  const [cardholderName, setCardholderName] = useState('');
  const [cardNumber, setCardNumber] = useState('');
  const [cardExpiry, setCardExpiry] = useState('');
  const [cardCvc, setCardCvc] = useState('');
  const [upiId, setUpiId] = useState('');
  const [bankName, setBankName] = useState('HDFC Bank');
  const [paymentError, setPaymentError] = useState<string | null>(null);
  const [isProcessingPayment, setIsProcessingPayment] = useState(false);
  const [paymentReceipt, setPaymentReceipt] = useState<PaymentReceipt | null>(null);

  useEffect(() => {
    setIsMounted(true);
  }, []);

  useEffect(() => {
    onBackupViewChange?.(isActive && showBackupSettings);
    return () => {
      onBackupViewChange?.(false);
    };
  }, [isActive, onBackupViewChange, showBackupSettings]);

  useEffect(() => {
    if (closeBackupSignal === prevCloseBackupSignalRef.current) return;
    prevCloseBackupSignalRef.current = closeBackupSignal;
    if (!isActive) return;
    if (checkoutPlan) {
      if (!isProcessingPayment) {
        setCheckoutPlan(null);
        setPaymentReceipt(null);
        setPaymentError(null);
      }
      return;
    }
    if (showBackupSettings) {
      setShowBackupSettings(false);
    }
  }, [checkoutPlan, closeBackupSignal, isActive, isProcessingPayment, showBackupSettings]);

  useEffect(() => {
    if (!isActive) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (checkoutPlan && !isProcessingPayment) {
          setCheckoutPlan(null);
          setPaymentReceipt(null);
          setPaymentError(null);
        } else if (showBackupSettings) {
          setShowBackupSettings(false);
        } else {
          onClose();
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [checkoutPlan, isActive, isProcessingPayment, onClose, showBackupSettings]);

  const activeCurrencyObj = useMemo(
    () => currencies.find((c) => c.symbol === currency) || currencies[0],
    [currencies, currency]
  );

  const displayName = useMemo(() => {
    return (
      currentUser?.user_metadata?.full_name ||
      currentUser?.user_metadata?.name ||
      currentUser?.email?.split('@')[0] ||
      'Guest User'
    );
  }, [currentUser]);

  const primaryEmail = currentUser?.email || 'Not signed in · Local Workspace';

  const avatarUrl = currentUser?.user_metadata?.avatar_url;

  const applySnapshotToState = useCallback(
    (snap: ReturnType<typeof buildLocalStorageSnapshot>) => {
      setBreakdown(snap.breakdown);
      setCounts(snap.counts);
      setUsedBytes(snap.usedBytes);
      setLimitBytes(snap.limitBytes);
      setActivePlanId(snap.planId);
      if (snap.syncedAt) {
        setCloudSyncedAt(snap.syncedAt);
      }
      onStorageSynced?.(snap.usedBytes, snap.limitBytes, snap.planId);
    },
    [onStorageSynced]
  );

  // Cloud Sync animation ONLY runs when manually requested (showAnimation = true).
  // Navigating to Subscription loads the cached/silent snapshot without spinning animation.
  const syncStorageWithCloud = useCallback(
    async (showAnimation: boolean) => {
      if (showAnimation) {
        setIsSyncingStorage(true);
      }
      try {
        const snapshot = await fetchAndCacheStorageSnapshot(currentUser?.id, {
          force: showAnimation,
        });
        applySnapshotToState(snapshot);
      } finally {
        if (showAnimation) {
          setIsSyncingStorage(false);
        }
      }
    },
    [applySnapshotToState, currentUser?.id]
  );

  // On mount / navigation to Subscription screen: hydrate from cache immediately and
  // schedule silent background revalidation after paint without activating Cloud Sync animation.
  useEffect(() => {
    const snap = buildLocalStorageSnapshot(currentUser?.id);
    applySnapshotToState(snap);
    const cancelBgSync = scheduleBackgroundSync(() => {
      void syncStorageWithCloud(false);
    }, 250);

    const targetScopeUid = currentUser?.id || 'guest';
    const handleStorageUpdated = (e: Event) => {
      const detail = (e as CustomEvent)?.detail;
      if (!detail?.snapshot) return;
      if (!detail.uid || detail.uid === targetScopeUid) {
        applySnapshotToState(detail.snapshot);
      }
    };
    window.addEventListener('calcmax:storage-updated', handleStorageUpdated);
    return () => {
      cancelBgSync();
      window.removeEventListener('calcmax:storage-updated', handleStorageUpdated);
    };
  }, [applySnapshotToState, currentUser?.id, syncStorageWithCloud]);

  // Manual pull-to-refresh signal from parent triggers Cloud Sync animation explicitly
  useEffect(() => {
    if (refreshSignal === prevRefreshSignalRef.current) return;
    prevRefreshSignalRef.current = refreshSignal;
    if (!isActive) return;
    void syncStorageWithCloud(true);
  }, [isActive, refreshSignal, syncStorageWithCloud]);

  const openPaymentGateway = (plan: SubscriptionPlanSpec) => {
    if (!currentUser) {
      onOpenAuthModal('signin');
      return;
    }
    setCheckoutPlan(plan);
    setPaymentReceipt(null);
    setPaymentError(null);
    setPaymentMethod('card');
    setCardholderName(
      currentUser?.user_metadata?.full_name ||
        currentUser?.user_metadata?.name ||
        ''
    );
    setCardNumber('');
    setCardExpiry('');
    setCardCvc('');
    setUpiId('');
  };

  const handleSelectPlan = async (plan: SubscriptionPlanSpec) => {
    if (plan.id === activePlanId) return;

    const currentRank =
      SUBSCRIPTION_PLANS.find((p) => p.id === activePlanId)?.rank ?? 0;

    // Require payment gateway checkout whenever upgrading to a paid tier
    if (plan.rank > currentRank && plan.id !== 'starter') {
      openPaymentGateway(plan);
      return;
    }

    // Switching back to free Starter tier
    if (!currentUser && plan.id !== 'starter') {
      onOpenAuthModal('signin');
      return;
    }

    const uid = currentUser?.id || 'guest';
    const nextLimit = getPlanLimitBytes(plan.id);
    setActivePlanId(plan.id);
    setLimitBytes(nextLimit);

    if (currentUser?.id) {
      try {
        const supabase = createClient();
        const {
          data: { session },
        } = await supabase.auth.getSession();
        await fetch('/api/storage', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            ...(session?.access_token
              ? { Authorization: `Bearer ${session.access_token}` }
              : {}),
          },
          body: JSON.stringify({
            planId: plan.id,
            countryRegion: activeCurrencyObj?.country,
          }),
        });
      } catch {
        // Saved locally if offline
      }
    }

    saveCachedStorageSnapshot(uid, {
      planId: plan.id,
      usedBytes,
      limitBytes: nextLimit,
      breakdown,
      counts,
      syncedAt:
        cloudSyncedAt ||
        new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
    });
    onStorageSynced?.(usedBytes, nextLimit, plan.id);
    showNotification({
      id: 'subscription-plan',
      message: `Switched to ${plan.title} (${formatStorageLimitLabel(nextLimit)})`,
      type: 'success',
      duration: 3200,
    });
  };

  const handleSubmitPaymentCheckout = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!checkoutPlan || isProcessingPayment) return;

    setPaymentError(null);
    setIsProcessingPayment(true);

    try {
      const supabase = createClient();
      const {
        data: { session },
      } = await supabase.auth.getSession();

      if (!session?.access_token && !currentUser) {
        setPaymentError('Please sign in to complete your upgrade.');
        setIsProcessingPayment(false);
        return;
      }

      // Smooth gateway authorization feedback
      await new Promise((resolve) => setTimeout(resolve, 650));

      const res = await fetch('/api/payments/checkout', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(session?.access_token
            ? { Authorization: `Bearer ${session.access_token}` }
            : {}),
        },
        body: JSON.stringify({
          planId: checkoutPlan.id,
          paymentMethod,
          cardholderName,
          cardNumber,
          expiry: cardExpiry,
          cvc: cardCvc,
          upiId,
          bankName,
          countryRegion: activeCurrencyObj?.country,
        }),
      });

      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.ok) {
        setPaymentError(
          data.error || 'Payment declined by gateway. Please verify your details and try again.'
        );
        setIsProcessingPayment(false);
        return;
      }

      const upgradedPlan = (data.planId as SubscriptionPlanId) || checkoutPlan.id;
      const upgradedLimit =
        Number(data.limitBytes) || getPlanLimitBytes(upgradedPlan);
      const syncedNow = new Date().toLocaleTimeString([], {
        hour: '2-digit',
        minute: '2-digit',
      });

      setActivePlanId(upgradedPlan);
      setLimitBytes(upgradedLimit);
      setCloudSyncedAt(syncedNow);

      saveCachedStorageSnapshot(currentUser?.id, {
        planId: upgradedPlan,
        usedBytes,
        limitBytes: upgradedLimit,
        breakdown,
        counts,
        syncedAt: syncedNow,
      });

      onStorageSynced?.(usedBytes, upgradedLimit, upgradedPlan);

      setPaymentReceipt({
        transactionId: data.transactionId,
        receiptNumber: data.receiptNumber,
        planId: upgradedPlan,
        planName: data.planName || getPlanDisplayName(upgradedPlan),
        membershipStatus:
          data.membershipStatus || `${getPlanDisplayName(upgradedPlan)} Member`,
        limitBytes: upgradedLimit,
        limitLabel: data.limitLabel || formatStorageLimitLabel(upgradedLimit),
        amountCents: Number(data.amountCents) || checkoutPlan.priceCents,
        payerSummary: data.payerSummary || paymentMethod.toUpperCase(),
      });

      showNotification({
        id: 'subscription-plan',
        message: `Upgraded to ${getPlanDisplayName(
          upgradedPlan
        )} (${formatStorageLimitLabel(upgradedLimit)} Storage)`,
        type: 'success',
        duration: 4200,
      });
    } catch {
      setPaymentError('Network error while contacting the payment gateway. Please retry.');
    } finally {
      setIsProcessingPayment(false);
    }
  };

  const handleScrollPlans = (dir: 'left' | 'right') => {
    const el = scrollContainerRef.current;
    if (!el) return;
    const firstCard = el.firstElementChild as HTMLElement | null;
    const step = firstCard ? firstCard.getBoundingClientRect().width + 12 : 260;
    el.scrollBy({
      left: dir === 'right' ? step : -step,
      behavior: 'smooth',
    });
  };

  const handleScrollUpdate = () => {
    const el = scrollContainerRef.current;
    if (!el) return;
    const maxScroll = el.scrollWidth - el.clientWidth;
    if (maxScroll <= 0) {
      setActiveScrollIndex(0);
      return;
    }
    const ratio = el.scrollLeft / maxScroll;
    const idx = Math.min(
      SUBSCRIPTION_PLANS.length - 1,
      Math.max(0, Math.round(ratio * (SUBSCRIPTION_PLANS.length - 1)))
    );
    setActiveScrollIndex(idx);
  };

  const activeQuotaBytes = Math.max(1, limitBytes);
  const rawPercent = Math.min(100, Math.max(0, (usedBytes / activeQuotaBytes) * 100));
  const progressBarPercent = usedBytes > 0 ? rawPercent : 0;
  const totalPercentLabel = formatQuotaPercentLabel(rawPercent, usedBytes);
  const usedShortLabel = formatUsedStorageShort(usedBytes);
  const limitShortLabel = formatStorageLimitLabel(limitBytes);
  const usedKbNumber =
    usedBytes === 0
      ? '0.0'
      : usedBytes < 1024
      ? (usedBytes / 1024).toFixed(2)
      : (usedBytes / 1024).toFixed(1);

  const activePlanSpec =
    SUBSCRIPTION_PLANS.find((p) => p.id === activePlanId) || SUBSCRIPTION_PLANS[0];

  const breakdownSections = [
    {
      id: 'calculations',
      label: 'Calculations',
      count: counts.calculations,
      bytes: breakdown.calculationsBytes,
    },
    {
      id: 'notes',
      label: 'Notes',
      count: counts.notes,
      bytes: breakdown.notesBytes,
    },
    {
      id: 'tasks',
      label: 'Tasks',
      count: counts.tasks,
      bytes: breakdown.tasksBytes,
    },
  ].map((item) => {
    const shareRaw =
      item.bytes > 0
        ? Math.min(100, Math.max(0, (item.bytes / activeQuotaBytes) * 100))
        : 0;
    const barPercent = item.bytes > 0 ? shareRaw : 0;
    const shareLabel = formatQuotaPercentLabel(shareRaw, item.bytes);
    const byteSizeLabel =
      item.bytes <= 0
        ? '0 KB'
        : item.bytes < 1024
        ? `${item.bytes} B`
        : item.bytes < 1024 * 1024
        ? `${(item.bytes / 1024).toFixed(1)} KB`
        : formatUsedStorageShort(item.bytes);
    return {
      ...item,
      shareRaw,
      barPercent,
      shareLabel,
      byteSizeLabel,
    };
  });

  return (
    <div className="relative w-full">
      {showBackupSettings && (
        <div className="w-full overflow-visible calcmax-view-enter-slide-next">
          <SubscriptionScrollManager
            onMountEffect={handleSubMenuMountScroll}
            triggerKey={`sub-backup-${isActive}`}
            isActive={isActive && showBackupSettings}
          />
          <BackupSettingsView
            currentUser={currentUser}
            isActive={isActive && showBackupSettings}
            onBack={() => {
              setShowBackupSettings(false);
            }}
          />
        </div>
      )}

      <div
        className={`w-full min-w-0 pb-8 space-y-4 sm:space-y-5 overflow-x-clip overflow-y-visible ${
          showBackupSettings ? 'hidden' : 'calcmax-view-enter-slide-prev'
        }`}
        aria-hidden={showBackupSettings}
      >
        <SubscriptionScrollManager
          onMountEffect={handleMainMountScroll}
          triggerKey={`sub-main-${isActive}-${showBackupSettings}`}
          isActive={isActive && !showBackupSettings}
        />
      {/* Top Header Bar: Back Button + "Subscription" Title */}
      <div
        data-sticky-secondary-header="subscription"
        data-glass="header"
        className="sticky top-0 z-40 w-full pt-2 pb-3 bg-transparent transition-colors"
      >
        <div className="w-full max-w-5xl mx-auto px-3 sm:px-5 lg:px-8 flex items-center justify-between gap-3">
        <div className="flex items-center gap-2.5 min-w-0">
          <button
            type="button"
            data-glass="back-btn"
            onClick={onClose}
            aria-label="Back to Settings"
            title="Back to Settings"
            className="min-w-[44px] min-h-[44px] rounded-2xl text-slate-800 dark:text-slate-100 flex items-center justify-center transition-colors cursor-pointer shrink-0 active:scale-95"
          >
            <ArrowLeft className="w-5 h-5" />
          </button>
          <h2 className="text-[22px] sm:text-[26px] font-black text-slate-900 dark:text-slate-50 tracking-tight truncate">
            Subscription
          </h2>
        </div>
        </div>
      </div>

      <div className="w-full max-w-5xl mx-auto px-3 sm:px-5 lg:px-8 space-y-5 overflow-visible">
      {/* Subscriber Header Card: Prominent Email + Dynamic Plan & Storage Usage Indicators */}
      <section
        aria-label="Subscriber Profile"
        data-glass="surface"
        className="w-full bg-white/65 dark:bg-slate-900/75 rounded-2xl sm:rounded-3xl border border-white/80 dark:border-slate-700/70 shadow-[0_4px_20px_rgba(15,23,42,0.05)] p-4 sm:p-5 space-y-4"
      >
        <div className="flex items-center gap-3.5 sm:gap-4 min-w-0">
          <div className="relative shrink-0">
            {avatarUrl ? (
              <div
                data-glass="profile-icon"
                className="w-14 h-14 sm:w-16 sm:h-16 rounded-full p-1 flex items-center justify-center"
              >
                <img
                  src={avatarUrl}
                  alt={primaryEmail}
                  referrerPolicy="no-referrer"
                  className="w-full h-full rounded-full object-cover"
                />
              </div>
            ) : (
              <div
                data-glass="profile-icon"
                className="w-14 h-14 sm:w-16 sm:h-16 rounded-full flex items-center justify-center text-lg sm:text-xl font-black"
              >
                {(currentUser?.email?.[0] || displayName[0] || 'U').toUpperCase()}
              </div>
            )}
            <span
              className={`absolute -bottom-0.5 -right-0.5 w-5 h-5 rounded-full ring-2 ring-white dark:ring-slate-900 flex items-center justify-center shadow-sm ${
                currentUser ? 'bg-emerald-500 text-white' : 'bg-slate-400 text-white'
              }`}
              title={currentUser ? 'Cloud Account Connected' : 'Local Guest Mode'}
            >
              {currentUser ? <Check className="w-3 h-3" /> : <User className="w-3 h-3" />}
            </span>
          </div>

          <div className="min-w-0 flex-1">
            <span className="block text-[11px] sm:text-xs font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
              Account Email
            </span>
            <h3
              title={primaryEmail}
              className="text-base sm:text-[21px] font-extrabold text-slate-900 dark:text-slate-50 tracking-tight truncate mt-0.5"
            >
              {primaryEmail}
            </h3>
          </div>
        </div>

        {/* Dynamic Active Plan Indicator */}
        <div>
          <div
            data-glass="panel"
            className={`rounded-xl border px-3.5 py-2.5 flex items-center justify-between gap-3 min-w-0 ${
              activePlanId === 'enterprise'
                ? 'bg-amber-50/75 dark:bg-amber-950/50 border-amber-200 dark:border-amber-500/40'
                : activePlanId === 'team'
                ? 'bg-violet-50/75 dark:bg-violet-950/50 border-violet-200 dark:border-violet-500/40'
                : activePlanId === 'pro'
                ? 'bg-blue-50/75 dark:bg-blue-950/50 border-blue-200 dark:border-blue-500/40'
                : 'bg-emerald-50/75 dark:bg-emerald-950/50 border-emerald-200 dark:border-emerald-500/40'
            }`}
          >
            <div className="flex items-center gap-2.5 min-w-0">
              <span
                className={`w-8 h-8 rounded-lg flex items-center justify-center shrink-0 text-white shadow-xs ${
                  activePlanId === 'enterprise'
                    ? 'bg-amber-600'
                    : activePlanId === 'team'
                    ? 'bg-violet-600'
                    : activePlanId === 'pro'
                    ? 'bg-blue-600'
                    : 'bg-emerald-600'
                }`}
              >
                <Crown className="w-4 h-4" />
              </span>
              <div className="min-w-0">
                <span className="block text-[11px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-300">
                  Active Plan
                </span>
                <span className="block text-sm sm:text-[15px] font-extrabold text-slate-900 dark:text-white truncate">
                  {getPlanDisplayName(activePlanId)} Plan
                </span>
              </div>
            </div>
            <span className="text-xs sm:text-[13px] font-extrabold text-slate-700 dark:text-slate-200 tabular-nums shrink-0 whitespace-nowrap">
              {limitShortLabel}
            </span>
          </div>
        </div>
      </section>

      {/* STORAGE STATUS Section (Dynamic Plan Cloud Storage Quota) */}
      <section aria-labelledby="subscription-storage-heading" className="w-full space-y-2.5">
        <div className="flex items-center justify-between gap-2 px-0.5">
          <h4
            id="subscription-storage-heading"
            className="text-sm sm:text-[15px] font-black uppercase tracking-wider text-slate-900 dark:text-slate-100"
          >
            Storage Status
          </h4>

          <button
            type="button"
            onClick={() => void syncStorageWithCloud(true)}
            disabled={isSyncingStorage}
            className="inline-flex items-center gap-1.5 text-[13.5px] sm:text-sm font-bold text-blue-600 dark:text-sky-400 hover:text-blue-700 cursor-pointer disabled:opacity-60 whitespace-nowrap shrink-0"
            title="Manually sync storage usage with Cloud"
          >
            <RefreshCw className={`w-4 h-4 ${isSyncingStorage ? 'animate-spin' : ''}`} />
            <span>
              {isSyncingStorage
                ? 'Syncing Cloud...'
                : cloudSyncedAt
                ? `Cloud Synced · ${cloudSyncedAt}`
                : 'Sync Cloud'}
            </span>
          </button>
        </div>

        <div
          data-glass="surface"
          className="w-full bg-white/65 dark:bg-slate-900/75 rounded-2xl sm:rounded-3xl border border-white/80 dark:border-slate-700/70 shadow-[0_4px_20px_rgba(15,23,42,0.05)] p-4 sm:p-5 space-y-4"
        >
          {/* Storage Usage Readout Row */}
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2.5 min-w-0">
              <HardDrive className="w-5 h-5 text-blue-600 dark:text-sky-400 shrink-0" />
              <div className="text-base sm:text-lg font-extrabold text-slate-900 dark:text-slate-100 tabular-nums leading-snug">
                <span className="text-blue-600 dark:text-sky-400">{usedShortLabel}</span>
                <span className="text-slate-600 dark:text-slate-300 font-bold"> / {limitShortLabel}</span>
                <span className="ml-1.5 text-[13.5px] sm:text-sm font-medium text-slate-500 dark:text-slate-400 whitespace-nowrap">
                  ({usedKbNumber} KB used)
                </span>
              </div>
            </div>

            <span className="inline-flex items-center gap-1.5 text-[13.5px] sm:text-sm font-bold text-slate-600 dark:text-slate-300 tabular-nums shrink-0">
              <Cloud className="w-4 h-4 text-blue-500 dark:text-sky-400" />
              <span>{totalPercentLabel}</span>
            </span>
          </div>

          {/* Full-Width Per-User Cloud Storage Progress Bar + Limit Caption */}
          <div className="space-y-1.5">
            <div
              role="progressbar"
              aria-label={`Cloud storage usage out of ${limitShortLabel} limit`}
              aria-valuemin={0}
              aria-valuemax={Math.round(limitBytes / (1024 * 1024))}
              aria-valuenow={Number((usedBytes / (1024 * 1024)).toFixed(2))}
              className="w-full h-3.5 rounded-full bg-slate-200/90 dark:bg-slate-800 overflow-hidden p-0.5 shadow-inner"
            >
              <motion.div
                initial={false}
                animate={{ width: `${progressBarPercent}%` }}
                transition={{ duration: 0.35, ease: [0.22, 1, 0.36, 1] }}
                style={{ minWidth: usedBytes > 0 ? '4px' : '0px' }}
                className={`h-full rounded-full ${
                  rawPercent >= 90
                    ? 'bg-gradient-to-r from-rose-600 to-amber-500'
                    : 'bg-gradient-to-r from-blue-600 via-blue-500 to-sky-400'
                }`}
              />
            </div>

            <div className="flex items-center justify-between gap-2 text-[13px] sm:text-sm font-semibold text-slate-500 dark:text-slate-400">
              <span className="truncate">Active Plan Quota</span>
              <span className="text-slate-600 dark:text-slate-300 text-right whitespace-nowrap shrink-0">
                {limitShortLabel} Per-User Cloud Limit
              </span>
            </div>
          </div>

          {/* Cloud Item & Byte Breakdown */}
          <div className="pt-3 border-t border-slate-100 dark:border-slate-800">
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 sm:gap-3 w-full min-w-0 tabular-nums">
              {breakdownSections.map((section) => (
                <div
                  key={section.id}
                  data-glass="panel"
                  data-component-panel="active"
                  className="rounded-xl bg-slate-50/60 dark:bg-slate-800/75 border border-white/80 dark:border-slate-700/70 px-3.5 py-3 min-w-0 flex flex-col justify-between gap-2.5"
                >
                  <div className="min-w-0">
                    <div className="flex items-center justify-between gap-2 min-w-0">
                      <span className="block text-xs sm:text-[13px] font-bold uppercase tracking-wide text-slate-500 dark:text-slate-400 truncate">
                        {section.label}
                      </span>
                      <span className="text-xs sm:text-[13px] font-bold text-slate-600 dark:text-slate-300 tabular-nums shrink-0">
                        {section.shareLabel}
                      </span>
                    </div>
                    <span className="block text-[15px] sm:text-base font-extrabold text-slate-900 dark:text-slate-100 truncate mt-0.5">
                      {section.count}{' '}
                      <span className="text-xs sm:text-[13px] font-medium text-slate-500 dark:text-slate-400">
                        ({section.byteSizeLabel})
                      </span>
                    </span>
                  </div>

                  <div
                    role="progressbar"
                    aria-label={`${section.label} storage usage out of ${limitShortLabel} plan capacity`}
                    aria-valuemin={0}
                    aria-valuemax={100}
                    aria-valuenow={Number(section.shareRaw.toFixed(2))}
                    className="w-full h-2.5 rounded-full bg-slate-200/90 dark:bg-slate-900/90 overflow-hidden p-0.5 shadow-inner"
                  >
                    <motion.div
                      initial={false}
                      animate={{ width: `${section.barPercent}%` }}
                      transition={{ duration: 0.35, ease: [0.22, 1, 0.36, 1] }}
                      style={{ minWidth: section.bytes > 0 ? '4px' : '0px' }}
                      className={`h-full rounded-full ${
                        rawPercent >= 90
                          ? 'bg-gradient-to-r from-rose-600 to-amber-500'
                          : 'bg-gradient-to-r from-blue-600 via-blue-500 to-sky-400'
                      }`}
                    />
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      </section>

      {/* SUBSCRIPTION PLANS Section */}
      <section aria-labelledby="subscription-plans-heading" className="w-full space-y-3 relative">
        <div className="flex items-center justify-between gap-2 px-0.5">
          <h4
            id="subscription-plans-heading"
            className="text-sm sm:text-[15px] font-black uppercase tracking-wider text-slate-900 dark:text-slate-100"
          >
            Subscription Plans
          </h4>
          <span className="text-[13px] font-medium text-slate-500 dark:text-slate-400 sm:hidden">
            Swipe or tap arrow to compare
          </span>
        </div>

        <div className="relative group min-w-0 max-w-full">
          {/* Responsive Full-Width Plan Cards (Wide Carousel on Mobile, 2-Col Tablet, 4-Col Desktop) */}
          <div
            ref={scrollContainerRef}
            onScroll={handleScrollUpdate}
            className="flex items-stretch gap-3 overflow-x-auto snap-x snap-mandatory pb-2.5 pt-1 no-scrollbar scroll-smooth sm:grid sm:grid-cols-2 lg:grid-cols-4 sm:gap-3.5 sm:overflow-visible sm:pb-0"
          >
            {SUBSCRIPTION_PLANS.map((plan) => {
              const isCurrentPlan = activePlanId === plan.id;
              const isStarter = plan.id === 'starter';
              const isEnterprise = plan.id === 'enterprise';
              const isLowerRank = plan.rank < activePlanSpec.rank;

              return (
                <article
                  key={plan.id}
                  data-subscription-card={plan.id}
                  style={{
                    backgroundColor: isDark ? plan.bodyBgDark : plan.bodyBgLight,
                    borderColor: isDark ? plan.borderDark : plan.borderLight,
                  }}
                  className={`snap-start shrink-0 w-[82%] min-w-[244px] max-w-[308px] sm:w-auto sm:min-w-0 sm:max-w-none rounded-2xl border overflow-hidden flex flex-col justify-between shadow-md transition-transform duration-150 hover:-translate-y-0.5 ${
                    isCurrentPlan ? 'ring-2 ring-blue-500 shadow-lg' : ''
                  }`}
                >
                  {/* Colored Plan Header Band */}
                  <div>
                    <div
                      style={{
                        backgroundColor: isDark ? plan.headerBgDark : plan.headerBgLight,
                      }}
                      className={`px-4 py-3.5 ${plan.headerTextClass}`}
                    >
                      <div className="text-sm sm:text-[15px] font-black uppercase tracking-wide">
                        {plan.title}
                      </div>
                      <div className="text-[13px] font-semibold opacity-90 min-h-[18px]">
                        {plan.subtitle || '\u00A0'}
                      </div>
                      <div className="mt-1 flex items-baseline gap-0.5 tabular-nums">
                        <span className="text-2xl sm:text-[26px] font-black tracking-tight">
                          {plan.price}
                        </span>
                        <span className="text-sm font-bold opacity-90">{plan.period}</span>
                      </div>
                    </div>

                    {/* Plan Features List */}
                    <ul className="px-4 py-3.5 space-y-2 text-[13.5px] sm:text-sm font-semibold text-slate-800 dark:text-slate-100">
                      {plan.features.map((feat) => (
                        <li key={feat} className="leading-snug">
                          {feat}
                        </li>
                      ))}
                    </ul>
                  </div>

                  {/* Plan Bottom Action / Status Control */}
                  <div className="px-4 pb-4 pt-2 mt-auto">
                    {isCurrentPlan ? (
                      <div className="min-h-[42px] flex items-center text-[13.5px] sm:text-sm font-extrabold text-slate-800 dark:text-slate-100">
                        {isStarter ? '[Current]' : '[Active]'}
                      </div>
                    ) : isStarter ? (
                      <button
                        type="button"
                        onClick={() => void handleSelectPlan(plan)}
                        className="w-full min-h-[42px] px-3.5 py-2 rounded-full bg-white/85 dark:bg-slate-900/80 hover:bg-white dark:hover:bg-slate-900 border border-emerald-400/70 text-emerald-900 dark:text-emerald-300 text-[13.5px] sm:text-sm font-bold shadow-sm transition-colors cursor-pointer whitespace-nowrap"
                      >
                        Switch to Free
                      </button>
                    ) : isEnterprise ? (
                      <button
                        type="button"
                        onClick={() => void handleSelectPlan(plan)}
                        style={{
                          backgroundColor: isDark ? '#d97706' : '#b45309',
                          color: '#ffffff',
                        }}
                        className="w-full min-h-[42px] px-3.5 py-2 rounded-lg text-[13.5px] sm:text-sm font-bold shadow-sm hover:opacity-95 transition-opacity cursor-pointer whitespace-nowrap"
                      >
                        Upgrade ($49.99)
                      </button>
                    ) : isLowerRank ? (
                      <button
                        type="button"
                        onClick={() => openPaymentGateway(plan)}
                        className="w-full min-h-[42px] px-3.5 py-2 rounded-full bg-white/85 dark:bg-slate-900/80 hover:bg-white dark:hover:bg-slate-900 border border-slate-300 dark:border-slate-600 text-slate-800 dark:text-slate-100 text-[13.5px] sm:text-sm font-bold shadow-sm transition-colors cursor-pointer whitespace-nowrap"
                      >
                        Switch Plan
                      </button>
                    ) : (
                      <button
                        type="button"
                        onClick={() => void handleSelectPlan(plan)}
                        className="w-full min-h-[42px] px-3.5 py-2 rounded-full bg-white/90 dark:bg-slate-900/85 hover:bg-white dark:hover:bg-slate-900 border border-purple-400/70 text-slate-900 dark:text-slate-100 text-[13.5px] sm:text-sm font-bold shadow-sm transition-colors cursor-pointer whitespace-nowrap"
                      >
                        Upgrade
                      </button>
                    )}
                  </div>
                </article>
              );
            })}
          </div>

          {/* Floating Horizontal Scroll Arrow Button (Mobile Carousel Only) */}
          <div className="sm:hidden absolute right-1 top-1/2 -translate-y-1/2 z-10">
            <button
              type="button"
              data-glass="control"
              onClick={() =>
                handleScrollPlans(
                  activeScrollIndex >= SUBSCRIPTION_PLANS.length - 1 ? 'left' : 'right'
                )
              }
              aria-label="Scroll subscription plans horizontally"
              title="Next plans"
              className="w-10 h-10 rounded-full bg-white/75 dark:bg-slate-800/85 hover:bg-white dark:hover:bg-slate-800 text-slate-700 dark:text-slate-100 border border-white/80 dark:border-slate-700 shadow-lg flex items-center justify-center transition-colors cursor-pointer"
            >
              <ArrowRight className="w-[18px] h-[18px]" />
            </button>
          </div>
        </div>

        {/* Bottom Carousel Pagination Dots (Mobile Carousel Only) */}
        <div className="flex sm:hidden items-center justify-center gap-1.5 pt-1" aria-hidden="true">
          {SUBSCRIPTION_PLANS.map((plan, idx) => (
            <button
              key={plan.id}
              type="button"
              onClick={() => {
                const el = scrollContainerRef.current;
                if (!el) return;
                const firstCard = el.firstElementChild as HTMLElement | null;
                const step = firstCard ? firstCard.getBoundingClientRect().width + 12 : 260;
                el.scrollTo({ left: idx * step, behavior: 'smooth' });
                setActiveScrollIndex(idx);
              }}
              className={`h-2 rounded-full transition-all cursor-pointer ${
                activeScrollIndex === idx
                  ? 'w-4 bg-blue-600 dark:bg-blue-500'
                  : 'w-2 bg-slate-300 dark:bg-slate-700 hover:bg-slate-400 dark:hover:bg-slate-600'
              }`}
            />
          ))}
        </div>
      </section>
      </div>

      {/* SECURE PAYMENT GATEWAY MODAL FOR SUBSCRIPTION UPGRADES */}
      {isMounted &&
        typeof document !== 'undefined' &&
        createPortal(
          <AnimatePresence>
            {checkoutPlan && (
              <motion.div
                key="payment-gateway-backdrop"
                data-glass="backdrop"
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                exit={{ opacity: 0 }}
                transition={BACKDROP_TRANSITION}
                className="fixed inset-0 z-[99995] flex items-end sm:items-center justify-center p-0 sm:p-4 bg-slate-950/45 backdrop-blur-xl"
                onClick={() => {
                  if (!isProcessingPayment) {
                    setCheckoutPlan(null);
                    setPaymentReceipt(null);
                    setPaymentError(null);
                  }
                }}
              >
                <motion.div
                  data-glass="modal"
                  initial={{ opacity: 0, y: 24, scale: 0.97 }}
                  animate={{ opacity: 1, y: 0, scale: 1 }}
                  exit={{ opacity: 0, y: 18, scale: 0.98 }}
                  transition={SPRING_MODAL}
                  style={GPU_STYLE}
                  role="dialog"
                  aria-modal="true"
                  aria-labelledby="payment-gateway-title"
                  onClick={(e) => e.stopPropagation()}
                  className="w-full max-w-lg bg-white/80 dark:bg-slate-900/90 rounded-t-3xl sm:rounded-3xl shadow-2xl border border-white/80 dark:border-slate-700/80 p-5 sm:p-6 space-y-4 max-h-[90dvh] overflow-y-auto overscroll-contain pb-6"
                >
                  {/* Modal Header */}
                  <div className="flex items-start justify-between gap-3">
                    <div className="flex items-center gap-2.5">
                      <span className="w-10 h-10 rounded-2xl bg-gradient-to-br from-blue-500 to-indigo-600 text-white shadow-sm shadow-blue-500/25 flex items-center justify-center shrink-0">
                        <ShieldCheck className="w-5 h-5" />
                      </span>
                      <div>
                        <h3
                          id="payment-gateway-title"
                          className="text-lg sm:text-xl font-black text-slate-900 dark:text-white tracking-tight"
                        >
                          {paymentReceipt ? 'Payment Confirmed' : 'Secure Payment Gateway'}
                        </h3>
                        <p className="text-[12.5px] sm:text-[13px] font-medium text-slate-500 dark:text-slate-400 flex items-center gap-1">
                          <Lock className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
                          <span>256-bit TLS Encrypted Checkout</span>
                        </p>
                      </div>
                    </div>

                    {!isProcessingPayment && (
                      <button
                        type="button"
                        onClick={() => {
                          setCheckoutPlan(null);
                          setPaymentReceipt(null);
                          setPaymentError(null);
                        }}
                        aria-label="Close payment gateway"
                        className="p-2 rounded-xl text-slate-400 hover:text-slate-700 dark:hover:text-slate-100 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                      >
                        <X className="w-[18px] h-[18px]" />
                      </button>
                    )}
                  </div>

                  {paymentReceipt ? (
                    /* PAYMENT RECEIPT CONFIRMATION VIEW */
                    <div className="space-y-4">
                      <div className="p-4 rounded-2xl bg-emerald-50 dark:bg-emerald-950/60 border border-emerald-200 dark:border-emerald-500/40 flex items-start gap-3">
                        <CheckCircle2 className="w-6 h-6 text-emerald-600 dark:text-emerald-400 shrink-0 mt-0.5" />
                        <div className="space-y-1">
                          <div className="text-[15px] sm:text-base font-extrabold text-emerald-950 dark:text-emerald-100">
                            {paymentReceipt.planName} Plan Activated!
                          </div>
                          <p className="text-[13.5px] sm:text-sm text-emerald-800 dark:text-emerald-200 leading-relaxed">
                            Your membership status has been updated to{' '}
                            <strong>{paymentReceipt.membershipStatus}</strong> and your cloud
                            storage quota is now{' '}
                            <strong>{paymentReceipt.limitLabel}</strong>.
                          </p>
                        </div>
                      </div>

                      <div className="bg-slate-50 dark:bg-slate-800/75 rounded-2xl border border-slate-200/80 dark:border-slate-700/70 divide-y divide-slate-200/70 dark:divide-slate-700/70 text-[13.5px] sm:text-sm">
                        <div className="px-4 py-2.5 flex items-center justify-between">
                          <span className="text-slate-500 dark:text-slate-400 font-medium">Receipt Number</span>
                          <span className="font-bold text-slate-900 dark:text-white tabular-nums">
                            {paymentReceipt.receiptNumber}
                          </span>
                        </div>
                        <div className="px-4 py-2.5 flex items-center justify-between">
                          <span className="text-slate-500 dark:text-slate-400 font-medium">Transaction ID</span>
                          <span className="font-mono text-[12.5px] sm:text-[13px] font-bold text-slate-800 dark:text-slate-200">
                            {paymentReceipt.transactionId}
                          </span>
                        </div>
                        <div className="px-4 py-2.5 flex items-center justify-between">
                          <span className="text-slate-500 dark:text-slate-400 font-medium">Membership Status</span>
                          <span className="font-bold text-blue-700 dark:text-sky-400">
                            {paymentReceipt.membershipStatus}
                          </span>
                        </div>
                        <div className="px-4 py-2.5 flex items-center justify-between">
                          <span className="text-slate-500 dark:text-slate-400 font-medium">Cloud Storage Limit</span>
                          <span className="font-extrabold text-emerald-700 dark:text-emerald-400">
                            {paymentReceipt.limitLabel}
                          </span>
                        </div>
                        <div className="px-4 py-2.5 flex items-center justify-between">
                          <span className="text-slate-500 dark:text-slate-400 font-medium">Amount Charged</span>
                          <span className="font-black text-slate-900 dark:text-white tabular-nums">
                            ${(paymentReceipt.amountCents / 100).toFixed(2)} USD
                          </span>
                        </div>
                      </div>

                      <button
                        type="button"
                        onClick={() => {
                          setCheckoutPlan(null);
                          setPaymentReceipt(null);
                        }}
                        className="w-full py-3 bg-slate-900 dark:bg-blue-600 hover:bg-slate-800 dark:hover:bg-blue-500 text-white font-extrabold text-[13.5px] sm:text-sm rounded-xl shadow-sm cursor-pointer transition-colors"
                      >
                        Done
                      </button>
                    </div>
                  ) : (
                    /* PAYMENT CHECKOUT FORM */
                    <form onSubmit={handleSubmitPaymentCheckout} className="space-y-4">
                      {/* Upgrade Summary Card */}
                      <div className="p-3.5 rounded-2xl bg-slate-50 dark:bg-slate-800/75 border border-slate-200/80 dark:border-slate-700/70 space-y-2">
                        <div className="flex items-center justify-between gap-2">
                          <div>
                            <span className="text-[11px] font-extrabold uppercase tracking-wider text-blue-700 dark:text-sky-400">
                              Upgrading To
                            </span>
                            <div className="text-[15px] sm:text-base font-black text-slate-900 dark:text-white">
                              {checkoutPlan.title} Membership
                            </div>
                          </div>
                          <div className="text-right tabular-nums">
                            <div className="text-lg sm:text-xl font-black text-slate-900 dark:text-white">
                              {checkoutPlan.price}
                              <span className="text-[13px] font-semibold text-slate-500 dark:text-slate-400">
                                {checkoutPlan.period}
                              </span>
                            </div>
                          </div>
                        </div>

                        <div className="flex flex-wrap items-center gap-2 pt-1.5 border-t border-slate-200/70 dark:border-slate-700/70 text-[12px] sm:text-[12.5px] font-semibold text-slate-700 dark:text-slate-200">
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-lg bg-blue-50 dark:bg-blue-950/70 text-blue-700 dark:text-sky-300 border border-blue-200 dark:border-blue-500/40">
                            <Cloud className="w-3.5 h-3.5" />
                            <span>
                              Storage: {formatStorageLimitLabel(limitBytes)} →{' '}
                              {formatStorageLimitLabel(checkoutPlan.storageLimitBytes)}
                            </span>
                          </span>
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-lg bg-emerald-50 dark:bg-emerald-950/70 text-emerald-700 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-500/40">
                            <Sparkles className="w-3.5 h-3.5" />
                            <span>{getPlanDisplayName(checkoutPlan.id)} Status</span>
                          </span>
                        </div>
                      </div>

                      {/* Payment Method Tabs */}
                      <div className="grid grid-cols-3 gap-2">
                        <button
                          type="button"
                          onClick={() => {
                            setPaymentMethod('card');
                            setPaymentError(null);
                          }}
                          className={`py-2.5 px-2.5 rounded-xl border text-[13px] sm:text-sm font-bold flex items-center justify-center gap-1.5 cursor-pointer transition-colors ${
                            paymentMethod === 'card'
                              ? 'bg-slate-900 dark:bg-blue-600 text-white border-slate-900 dark:border-blue-600'
                              : 'bg-slate-50 dark:bg-slate-800/75 text-slate-700 dark:text-slate-200 border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800'
                          }`}
                        >
                          <CreditCard className="w-4 h-4" />
                          <span>Card</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setPaymentMethod('upi');
                            setPaymentError(null);
                          }}
                          className={`py-2.5 px-2.5 rounded-xl border text-[13px] sm:text-sm font-bold flex items-center justify-center gap-1.5 cursor-pointer transition-colors ${
                            paymentMethod === 'upi'
                              ? 'bg-slate-900 dark:bg-blue-600 text-white border-slate-900 dark:border-blue-600'
                              : 'bg-slate-50 dark:bg-slate-800/75 text-slate-700 dark:text-slate-200 border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800'
                          }`}
                        >
                          <Smartphone className="w-4 h-4" />
                          <span>UPI</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setPaymentMethod('netbanking');
                            setPaymentError(null);
                          }}
                          className={`py-2.5 px-2.5 rounded-xl border text-[13px] sm:text-sm font-bold flex items-center justify-center gap-1.5 cursor-pointer transition-colors ${
                            paymentMethod === 'netbanking'
                              ? 'bg-slate-900 dark:bg-blue-600 text-white border-slate-900 dark:border-blue-600'
                              : 'bg-slate-50 dark:bg-slate-800/75 text-slate-700 dark:text-slate-200 border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800'
                          }`}
                        >
                          <Building2 className="w-4 h-4" />
                          <span>Bank</span>
                        </button>
                      </div>

                      {/* Method Fields */}
                      {paymentMethod === 'card' && (
                        <div className="space-y-3">
                          <div className="flex items-center justify-between">
                            <span className="text-xs font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                              Card Details
                            </span>
                            <button
                              type="button"
                              onClick={() => {
                                if (!cardholderName.trim()) {
                                  setCardholderName(displayName);
                                }
                                setCardNumber('4242 4242 4242 4242');
                                setCardExpiry('12/28');
                                setCardCvc('424');
                                setPaymentError(null);
                              }}
                              className="text-xs font-bold text-blue-600 dark:text-sky-400 hover:text-blue-700 dark:hover:text-sky-300 hover:underline cursor-pointer"
                            >
                              Fill Test Visa (4242)
                            </button>
                          </div>

                          <input
                            type="text"
                            maxLength={UI_INPUT_LIMITS.cardholderNameChars}
                            value={cardholderName}
                            onChange={(e) =>
                              setCardholderName(
                                clampChars(e.target.value, UI_INPUT_LIMITS.cardholderNameChars)
                              )
                            }
                            onPaste={(e) =>
                              handleClampedPaste(
                                e,
                                cardholderName,
                                (raw) => clampChars(raw, UI_INPUT_LIMITS.cardholderNameChars),
                                setCardholderName
                              )
                            }
                            placeholder="Cardholder Name"
                            aria-label="Cardholder Name"
                            className="w-full bg-slate-50 dark:bg-slate-800/80 border border-slate-200 dark:border-slate-700 rounded-xl px-3.5 py-2.5 text-sm sm:text-[15px] font-semibold text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:outline-none focus:ring-2 focus:ring-blue-100 dark:focus:ring-blue-900/50 focus:border-blue-400"
                          />

                          <input
                            type="text"
                            inputMode="numeric"
                            maxLength={UI_INPUT_LIMITS.cardNumberChars}
                            value={cardNumber}
                            onChange={(e) => setCardNumber(formatCardNumberSpacing(e.target.value))}
                            onPaste={(e) =>
                              handleClampedPaste(
                                e,
                                cardNumber,
                                (raw) => formatCardNumberSpacing(raw),
                                setCardNumber
                              )
                            }
                            placeholder="Card Number (e.g. 4242 4242 4242 4242)"
                            aria-label="Card Number"
                            className="w-full bg-slate-50 dark:bg-slate-800/80 border border-slate-200 dark:border-slate-700 rounded-xl px-3.5 py-2.5 text-sm sm:text-[15px] font-mono font-semibold text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:outline-none focus:ring-2 focus:ring-blue-100 dark:focus:ring-blue-900/50 focus:border-blue-400"
                          />

                          <div className="grid grid-cols-2 gap-2.5">
                            <input
                              type="text"
                              inputMode="numeric"
                              maxLength={UI_INPUT_LIMITS.cardExpiryChars}
                              value={cardExpiry}
                              onChange={(e) => setCardExpiry(formatExpiryInput(e.target.value))}
                              onPaste={(e) =>
                                handleClampedPaste(
                                  e,
                                  cardExpiry,
                                  (raw) => formatExpiryInput(raw),
                                  setCardExpiry
                                )
                              }
                              placeholder="MM/YY"
                              aria-label="Card Expiry"
                              className="w-full bg-slate-50 dark:bg-slate-800/80 border border-slate-200 dark:border-slate-700 rounded-xl px-3.5 py-2.5 text-sm sm:text-[15px] font-mono font-semibold text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:outline-none focus:ring-2 focus:ring-blue-100 dark:focus:ring-blue-900/50 focus:border-blue-400"
                            />
                            <input
                              type="password"
                              inputMode="numeric"
                              maxLength={UI_INPUT_LIMITS.cardCvcDigits}
                              value={cardCvc}
                              onChange={(e) =>
                                setCardCvc(
                                  clampDigits(e.target.value, UI_INPUT_LIMITS.cardCvcDigits)
                                )
                              }
                              onPaste={(e) =>
                                handleClampedPaste(
                                  e,
                                  cardCvc,
                                  (raw) => clampDigits(raw, UI_INPUT_LIMITS.cardCvcDigits),
                                  setCardCvc
                                )
                              }
                              placeholder="CVC"
                              aria-label="Card CVC"
                              className="w-full bg-slate-50 dark:bg-slate-800/80 border border-slate-200 dark:border-slate-700 rounded-xl px-3.5 py-2.5 text-sm sm:text-[15px] font-mono font-semibold text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:outline-none focus:ring-2 focus:ring-blue-100 dark:focus:ring-blue-900/50 focus:border-blue-400"
                            />
                          </div>
                        </div>
                      )}

                      {paymentMethod === 'upi' && (
                        <div className="space-y-2">
                          <label className="block text-xs font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                            UPI ID / VPA
                          </label>
                          <input
                            type="text"
                            maxLength={UI_INPUT_LIMITS.subscriptionUpiIdChars}
                            value={upiId}
                            onChange={(e) =>
                              setUpiId(
                                clampChars(e.target.value.trim(), UI_INPUT_LIMITS.subscriptionUpiIdChars)
                              )
                            }
                            onPaste={(e) =>
                              handleClampedPaste(
                                e,
                                upiId,
                                (raw) =>
                                  clampChars(raw.trim(), UI_INPUT_LIMITS.subscriptionUpiIdChars),
                                setUpiId
                              )
                            }
                            placeholder="yourname@okaxis"
                            aria-label="UPI ID"
                            className="w-full bg-slate-50 dark:bg-slate-800/80 border border-slate-200 dark:border-slate-700 rounded-xl px-3.5 py-2.5 text-sm sm:text-[15px] font-semibold text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:outline-none focus:ring-2 focus:ring-blue-100 dark:focus:ring-blue-900/50 focus:border-blue-400"
                          />
                        </div>
                      )}

                      {paymentMethod === 'netbanking' && (
                        <div className="space-y-2">
                          <label className="block text-xs font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                            Select Bank
                          </label>
                          <select
                            value={bankName}
                            onChange={(e) => setBankName(e.target.value)}
                            aria-label="Select Bank"
                            className="w-full bg-slate-50 dark:bg-slate-800/80 border border-slate-200 dark:border-slate-700 rounded-xl px-3.5 py-2.5 text-sm sm:text-[15px] font-semibold text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-100 dark:focus:ring-blue-900/50 focus:border-blue-400"
                          >
                            <option value="HDFC Bank">HDFC Bank</option>
                            <option value="ICICI Bank">ICICI Bank</option>
                            <option value="State Bank of India">State Bank of India</option>
                            <option value="Axis Bank">Axis Bank</option>
                            <option value="Kotak Mahindra Bank">Kotak Mahindra Bank</option>
                            <option value="Chase / Global Wire">Chase / Global Wire</option>
                          </select>
                        </div>
                      )}

                      {paymentError && (
                        <div
                          role="alert"
                          className="p-3 rounded-xl bg-rose-50 dark:bg-rose-950/60 border border-rose-200 dark:border-rose-500/40 text-[13px] sm:text-sm font-semibold text-rose-700 dark:text-rose-300 flex items-start gap-2"
                        >
                          <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                          <span>{paymentError}</span>
                        </div>
                      )}

                      <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-100 dark:border-slate-800">
                        <button
                          type="button"
                          disabled={isProcessingPayment}
                          onClick={() => {
                            setCheckoutPlan(null);
                            setPaymentError(null);
                          }}
                          className="px-4 py-2.5 text-[13px] sm:text-sm font-bold text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 rounded-xl cursor-pointer disabled:opacity-50"
                        >
                          Cancel
                        </button>
                        <button
                          type="submit"
                          disabled={isProcessingPayment}
                          className="px-5 py-2.5 bg-slate-900 dark:bg-blue-600 hover:bg-slate-800 dark:hover:bg-blue-500 disabled:opacity-60 text-white font-extrabold text-[13px] sm:text-sm rounded-xl shadow-sm cursor-pointer transition-all flex items-center gap-2"
                        >
                          {isProcessingPayment ? (
                            <>
                              <RefreshCw className="w-4 h-4 animate-spin" />
                              <span>Processing Payment...</span>
                            </>
                          ) : (
                            <>
                              <Lock className="w-4 h-4" />
                              <span>
                                Pay {checkoutPlan.price} &amp; Upgrade
                              </span>
                            </>
                          )}
                        </button>
                      </div>
                    </form>
                  )}
                </motion.div>
              </motion.div>
            )}
          </AnimatePresence>,
          document.body
        )}
      </div>
    </div>
  );
}
