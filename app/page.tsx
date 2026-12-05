'use client';

import React, { useState, useEffect, useLayoutEffect, useMemo, useCallback, useRef } from 'react';
import Image from 'next/image';
import dynamic from 'next/dynamic';
import {
  Calculator,
  Clock,
  Percent,
  Scale,
  RotateCcw,
  Trash2,
  ArrowRightLeft,
  Target,
  CreditCard,
  LayoutGrid,
  ChevronDown,
  Search,
  X,
  AlertCircle,
  Globe,
  Check,
  RefreshCw,
  Coins,
  CalendarDays,
  Cake,
  StickyNote,
  ListTodo,
  User,
  ArrowLeft,
  LogOut,
  ArrowDown,
  ReceiptText,
} from 'lucide-react';
import { motion, AnimatePresence } from 'motion/react';
import AuthHeader from '../components/AuthHeader';
import PWAInstallButton from '../components/PWAInstallButton';
import { OfflineWifiIndicator } from '../components/PwaRuntime';
import DashboardHome from '../components/DashboardHome';
import type { BackupPayload } from '../components/ProfileSettingsView';
import type { PosSubTab, PosReportRange } from '../components/PosBillingView';
import { useTheme } from '../components/ThemeProvider';
import FloatingBottomNav, { type BottomNavKey } from '../components/FloatingBottomNav';
import {
  dismissNotification,
  setBottomNavVisible,
  showNotification,
  suppressOfflineSyncNotifications,
} from '../lib/notifications';
import { createClient } from '@/utils/supabase/client';
import {
  UI_INPUT_LIMITS,
  clampChars,
  clampDecimal,
  handleClampedPaste,
} from '@/lib/inputLimits';
import {
  evaluateBasicArithmetic,
  computeDiscount,
  computeWeightQuantity,
  computeWeightPrice,
  convertRetailUnit,
  type RetailUnitConversionType,
  type WeightTargetUnit,
} from '../lib/basicCalculators';
import {
  getCalculationHistory,
  saveCalculationHistory,
  deleteCalculationHistoryItem,
  clearCalculationHistory,
  setCalculationHistory,
  toggleCalculationHistoryFavorite,
  parseSavedAmountFromText,
  enqueueCalculationOfflineSync,
  clearCalculationOfflineOp,
  syncSingleCalculationToCloud,
  HistoryItem,
} from '../lib/historyStorage';
import {
  getLocalNotes,
  getLocalTasks,
  saveLocalNotes,
  saveLocalTasks,
} from '../lib/notesTasksStorage';
import { hasCompletedInitialCloudSync, type StorageSnapshot } from '../lib/subscriptionPlans';
import {
  buildLocalStorageSnapshot,
  checkStorageQuotaBeforeAdd,
  fetchAndCacheStorageSnapshot,
  refreshLocalStorageSnapshot,
  triggerStorageFullPopup,
} from '../lib/storageSyncClient';
import { getBackupPermissions } from '../lib/backupPermissions';
import {
  runDedupedSync,
  scheduleBackgroundSync,
} from '../lib/cacheFirst';
import {
  createPreloadedDynamic,
  preloadSectionChunk,
  startDeferredSecondaryPreload,
  waitForHomeInteractive,
} from '../lib/sectionPreloader';
import type { NoteItem, SourceHistoryMeta } from '../lib/types/notes-tasks';
import { sanitizeCsvCell } from '../lib/validation';
import {
  getHapticEnabled,
  setHapticEnabled,
  triggerHaptic,
  HAPTIC_CHANGED_EVENT,
  type VibrationType,
} from '../lib/haptics';
import {
  BACKDROP_TRANSITION,
  DELETE_BACKDROP_TRANSITION,
  DELETE_MODAL_TRANSITION,
  GPU_STYLE,
  SPRING_MODAL,
} from '../lib/motion';
import { WORLD_CURRENCIES, type CurrencyOption } from '../lib/worldCurrencies';
import { useViewportBreakpoint } from '../lib/useViewport';
import {
  consumePostUpdateSnapshot,
  preloadResourcesInBackground,
  refreshCachesAsync,
  scheduleIdleTask,
  waitForActiveUpdateInstallation,
  waitForLayoutAndFontsStability,
  type PostUpdateStateSnapshot,
} from '../lib/updateLifecycle';

const TabChunkFallback = () => (
  <div className="w-full max-w-5xl mx-auto px-3 sm:px-5 lg:px-8 pt-4 pb-8 space-y-4 animate-pulse">
    <div className="h-14 rounded-2xl bg-slate-200/60 dark:bg-slate-800/60" />
    <div className="h-44 rounded-3xl bg-slate-200/50 dark:bg-slate-800/50" />
    <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
      <div className="h-28 rounded-2xl bg-slate-200/45 dark:bg-slate-800/45" />
      <div className="h-28 rounded-2xl bg-slate-200/45 dark:bg-slate-800/45" />
    </div>
  </div>
);

const EmiCalculator = createPreloadedDynamic(
  'emi',
  () => import('../components/EmiCalculator'),
  TabChunkFallback
);
const WishlistPlanner = createPreloadedDynamic(
  'wishlist',
  () => import('../components/WishlistPlanner'),
  TabChunkFallback
);
const AgeCalculator = createPreloadedDynamic(
  'age',
  () => import('../components/AgeCalculator'),
  TabChunkFallback
);
const ScientificCalculator = createPreloadedDynamic(
  'calculator',
  () => import('../components/ScientificCalculator'),
  TabChunkFallback
);
const CalculatorErrorBoundary = createPreloadedDynamic(
  'calculator-boundary',
  () => import('../components/CalculatorErrorBoundary')
);
const CurrencyExchange = createPreloadedDynamic(
  'currency',
  () => import('../components/CurrencyExchange'),
  TabChunkFallback
);
const NotesView = createPreloadedDynamic(
  'notes',
  () => import('../components/NotesManager/NotesView'),
  TabChunkFallback
);
const TasksView = createPreloadedDynamic(
  'tasks',
  () => import('../components/NotesManager/TasksView'),
  TabChunkFallback
);
const HistoryView = createPreloadedDynamic(
  'history',
  () => import('../components/HistoryView'),
  TabChunkFallback
);
const ProfileSettingsView = createPreloadedDynamic(
  'profile',
  () => import('../components/ProfileSettingsView'),
  TabChunkFallback
);
const PosBillingView = createPreloadedDynamic(
  'bill',
  () => import('../components/PosBillingView'),
  TabChunkFallback
);
const HistoryPreviewModal = createPreloadedDynamic(
  'history-preview',
  () => import('../components/HistoryPreviewModal')
);
const StorageFullModal = createPreloadedDynamic(
  'storage-modal',
  () => import('../components/StorageFullModal')
);
const AnimatedLogoutButton = dynamic(() => import('../components/AnimatedLogoutButton'), {
  ssr: false,
});
const AnimatedDeleteButton = dynamic(() => import('../components/AnimatedDeleteButton'), {
  ssr: false,
});

function prefetchTabChunk(tab: string): void {
  if (typeof window === 'undefined') return;
  preloadSectionChunk(tab);
}

type ActiveTab = 'home' | 'age' | 'calculator' | 'emi' | 'wishlist' | 'discount' | 'weight' | 'unit' | 'currency' | 'quick' | 'bill' | 'notes' | 'tasks' | 'history' | 'profile';
type KeepAliveTab = 'history' | 'bill' | 'notes' | 'tasks' | 'profile';
const KEEP_ALIVE_TAB_SET = new Set<ActiveTab>(['history', 'bill', 'notes', 'tasks', 'profile']);
type TabTransitionMode = 'slide' | 'zoom' | 'zoom-out' | 'settings' | 'settings-exit';
export type { VibrationType };

const TAB_ORDER: Record<ActiveTab, number> = {
  home: 0,
  history: 1,
  bill: 2,
  notes: 3,
  tasks: 4,
  calculator: 5,
  age: 6,
  emi: 7,
  wishlist: 8,
  discount: 9,
  weight: 10,
  unit: 11,
  currency: 12,
  quick: 13,
  profile: 14,
};

const BOTTOM_NAV_TABS = new Set<ActiveTab>(['home', 'history', 'bill', 'notes', 'tasks']);

const RIGHT_SWIPE_HOME_TABS = new Set<ActiveTab>([
  'age',
  'calculator',
  'emi',
  'discount',
  'wishlist',
  'weight',
  'unit',
  'currency',
]);

const CURRENCIES: CurrencyOption[] = WORLD_CURRENCIES;

const safeEvaluate = evaluateBasicArithmetic;

interface ToolInfoItem {
  id: ActiveTab;
  title: string;
  subtitle: string;
  icon: any;
  colorBg: string;
  colorText: string;
  colorActiveBg: string;
  colorActiveText: string;
  colorActiveDot: string;
  summary: string;
  features: string[];
  example: string;
}

const CALCULATOR_TOOLS_INFO: ToolInfoItem[] = [
  {
    id: 'bill',
    title: 'POS Billing & Inventory',
    subtitle: 'SKUs, thermal receipts & reports',
    icon: ReceiptText,
    colorBg: 'bg-blue-600',
    colorText: 'text-blue-600',
    colorActiveBg: 'bg-blue-50 border-blue-200/80',
    colorActiveText: 'text-blue-700',
    colorActiveDot: 'bg-blue-600',
    summary: 'Cloud-first Point of Sale (POS) and SKU inventory management system with automatic tax and discount calculation, multi-mode payments, thermal printer (58mm/80mm) receipts, and daily sales reports.',
    features: ['Product catalog with SKU tracking & low-stock alerts', 'Dynamic billing with GST/tax, discounts & 5 payment modes', '58mm & 80mm thermal printer receipts + A4 PDF invoices', 'Real-time cloud sync & daily sales/inventory reports'],
    example: 'e.g. Scan SKU-1001 -> Auto Tax & Stock Deduction -> Print 80mm Receipt',
  },
  {
    id: 'age',
    title: 'Age Calculator',
    subtitle: 'Exact age & next birthday',
    icon: CalendarDays,
    colorBg: 'bg-rose-600',
    colorText: 'text-rose-600',
    colorActiveBg: 'bg-rose-50 border-rose-200/80',
    colorActiveText: 'text-rose-700',
    colorActiveDot: 'bg-rose-600',
    summary: 'Calculates your exact age in years, months, and days with strict date validation preventing future or invalid dates, plus a next birthday countdown.',
    features: ['Accurate years, months & days calculation', 'Next birthday countdown & weekday', 'Strict validation preventing invalid or future dates', 'Total days, weeks, hours lived statistics'],
    example: 'e.g. Born 12 Aug 1998 -> 28 Years, 1 Month, 3 Days',
  },
  {
    id: 'calculator',
    title: 'Scientific Calculator',
    subtitle: 'Advanced math & functions',
    icon: Calculator,
    colorBg: 'bg-violet-600',
    colorText: 'text-violet-600',
    colorActiveBg: 'bg-violet-50 border-violet-200/80',
    colorActiveText: 'text-violet-700',
    colorActiveDot: 'bg-violet-600',
    summary: 'Comprehensive scientific and standard calculator with trigonometry, logarithmic functions, square root, powers, parentheses, and strict validation.',
    features: ['Basic math (+, −, ×, ÷, %)', 'Trigonometry (sin, cos, tan, inverse) with DEG/RAD', 'Logarithms (log, ln) & exponents (xʸ, √x, x²)', 'Strict error handling & live preview'],
    example: 'e.g. sin(30°) = 0.5 or √(144) + 5² = 37',
  },
  {
    id: 'emi',
    title: 'EMI Calculator',
    subtitle: 'Loan & installment planner',
    icon: CreditCard,
    colorBg: 'bg-blue-600',
    colorText: 'text-blue-600',
    colorActiveBg: 'bg-blue-50 border-blue-200/80',
    colorActiveText: 'text-blue-700',
    colorActiveDot: 'bg-blue-600',
    summary: 'Calculates monthly installments (EMI), total interest payable, and repayment schedules with Reducing Balance and Flat Rate calculation methods.',
    features: ['Reducing Balance & Flat Rate options', 'Monthly EMI & interest schedule', 'Interactive loan tenure & rate presets'],
    example: 'e.g. ₹50,000 loan at 10.5% for 12 months',
  },
  {
    id: 'wishlist',
    title: 'Wishlist Planner',
    subtitle: 'Savings & target goals',
    icon: Target,
    colorBg: 'bg-emerald-600',
    colorText: 'text-emerald-600',
    colorActiveBg: 'bg-emerald-50 border-emerald-200/80',
    colorActiveText: 'text-emerald-700',
    colorActiveDot: 'bg-emerald-600',
    summary: 'Set target purchase goals, track saved funds, and plan exact daily or monthly contributions to reach your dream items.',
    features: ['Visual savings progress tracker', 'Target date countdowns', 'Item priority organization'],
    example: 'e.g. Save ₹25,000 for a phone in 6 months',
  },
  {
    id: 'discount',
    title: 'Discount Calculator',
    subtitle: 'Discounts & net savings',
    icon: Percent,
    colorBg: 'bg-sky-600',
    colorText: 'text-sky-600',
    colorActiveBg: 'bg-sky-50 border-sky-200/80',
    colorActiveText: 'text-sky-700',
    colorActiveDot: 'bg-sky-600',
    summary: 'Instant markdown calculator to calculate the net checkout price after store discounts and see exact amounts saved.',
    features: ['Instant final price & savings', '5% to 50% quick-tap discount presets', 'One-click save to calculation history'],
    example: 'e.g. 20% off on a ₹1,499 retail jacket',
  },
  {
    id: 'weight',
    title: 'Price by Weight',
    subtitle: 'Budget & weight per kg',
    icon: Scale,
    colorBg: 'bg-orange-600',
    colorText: 'text-orange-600',
    colorActiveBg: 'bg-orange-50 border-orange-200/80',
    colorActiveText: 'text-orange-700',
    colorActiveDot: 'bg-orange-600',
    summary: 'Calculates the exact quantity in grams or kilograms you get for any spending budget based on grocery rate per kg.',
    features: ['Fixed-budget grocery shopping helper', 'Instant grams & kg output', 'Convenient budget presets'],
    example: 'e.g. ₹80 budget when 1 kg of apples is ₹220',
  },
  {
    id: 'unit',
    title: 'Unit Converter',
    subtitle: 'Grams, kg, liters & mL',
    icon: ArrowRightLeft,
    colorBg: 'bg-purple-600',
    colorText: 'text-purple-600',
    colorActiveBg: 'bg-purple-50 border-purple-200/80',
    colorActiveText: 'text-purple-700',
    colorActiveDot: 'bg-purple-600',
    summary: 'Convert between everyday retail units including grams (g), kilograms (kg), milliliters (mL), and liters (L).',
    features: ['Weight & liquid volume conversions', 'Instant bi-directional results', 'Standard retail packaging units'],
    example: 'e.g. 1.25 kg = 1,250 grams',
  },
  {
    id: 'currency',
    title: 'Currency Exchange',
    subtitle: 'Live FX rates & conversion',
    icon: Coins,
    colorBg: 'bg-teal-600',
    colorText: 'text-teal-600',
    colorActiveBg: 'bg-teal-50 border-teal-200/80',
    colorActiveText: 'text-teal-700',
    colorActiveDot: 'bg-teal-600',
    summary: 'Real-time foreign exchange converter supporting 16+ global currencies with live market rates and reverse conversion.',
    features: ['16+ world currencies', 'Live FX market conversion', 'One-tap reverse currency swap'],
    example: 'e.g. $50 USD to INR (₹) or EUR (€)',
  },
  {
    id: 'quick',
    title: 'All Quick Tools',
    subtitle: 'Combined 4-in-1 overview',
    icon: LayoutGrid,
    colorBg: 'bg-slate-700',
    colorText: 'text-slate-700',
    colorActiveBg: 'bg-slate-100 border-slate-300',
    colorActiveText: 'text-slate-800',
    colorActiveDot: 'bg-slate-800',
    summary: 'Displays Discount, Weight, Unit, and Currency tools all together on one screen for fast side-by-side retail calculations.',
    features: ['4 tools in 1 dashboard', 'Side-by-side multitasking', 'Unified quick calculations'],
    example: 'e.g. Compare discounts & convert units simultaneously',
  },
  {
    id: 'notes',
    title: 'Notes',
    subtitle: 'Google Keep-style color notes',
    icon: StickyNote,
    colorBg: 'bg-amber-600',
    colorText: 'text-amber-600',
    colorActiveBg: 'bg-amber-50 border-amber-200/80',
    colorActiveText: 'text-amber-700',
    colorActiveDot: 'bg-amber-600',
    summary: 'Google Keep-style color coded notes with interactive checklists, tags/labels, pinning, and emergency reminders.',
    features: ['Color coding (12 palettes)', 'Interactive checkable checklists', 'Custom tags & labels filtering', 'Pin important notes to top', 'Emergency & time-based reminders'],
    example: 'e.g. Color coded store checklist & emergency supplier notes',
  },
  {
    id: 'tasks',
    title: 'Tasks',
    subtitle: 'Google Tasks-style organizer',
    icon: ListTodo,
    colorBg: 'bg-blue-600',
    colorText: 'text-blue-600',
    colorActiveBg: 'bg-blue-50 border-blue-200/80',
    colorActiveText: 'text-blue-700',
    colorActiveDot: 'bg-blue-600',
    summary: 'Google Tasks-style organizer supporting nested sub-tasks, priority star marking, custom lists/categories, and device push alerts.',
    features: ['Nested sub-tasks under main tasks', 'Priority star marking', 'Custom categories/lists', 'Push notifications & audio chime', 'Real-time Supabase synchronization'],
    example: 'e.g. Retail orders with nested sub-tasks and audio reminder',
  },
  {
    id: 'history',
    title: 'Calculation History',
    subtitle: 'Saved records & reports',
    icon: Clock,
    colorBg: 'bg-indigo-600',
    colorText: 'text-indigo-600',
    colorActiveBg: 'bg-indigo-50 border-indigo-200/80',
    colorActiveText: 'text-indigo-700',
    colorActiveDot: 'bg-indigo-600',
    summary: 'Chronological log of all your retail calculations with cloud synchronization, PDF/CSV export, and gamified Total Saved summary.',
    features: ['PDF report & CSV spreadsheet export', 'Cloud database synchronization', 'Total Saved gamification tracker'],
    example: 'e.g. Export your monthly shopping savings to PDF',
  },
  {
    id: 'profile',
    title: 'Settings',
    subtitle: 'Profile, account, preferences & backup',
    icon: User,
    colorBg: 'bg-slate-800',
    colorText: 'text-slate-800',
    colorActiveBg: 'bg-slate-100 border-slate-300',
    colorActiveText: 'text-slate-900',
    colorActiveDot: 'bg-slate-900',
    summary: 'Manage your Calculator Max account profile, security, preferences, cloud backup, and developer info.',
    features: ['Account & security controls', 'Theme, currency & unit preferences', 'Cloud sync & privacy export'],
    example: 'e.g. Switch currency, sync cloud history, or export backup',
  },
];

function TabScrollRestore({
  activeTab,
  onMountApply,
}: {
  activeTab: ActiveTab;
  onMountApply: () => number | null;
}) {
  useLayoutEffect(() => {
    if (typeof window === 'undefined') return;
    const targetY = onMountApply();
    if (targetY === null) return;
    const clampedY = Math.max(0, targetY);
    window.scrollTo({ top: clampedY, behavior: 'auto' });
  }, [activeTab, onMountApply]);

  return null;
}

export default function RetailCalc() {
  const viewportBreakpoint = useViewportBreakpoint();
  const { isDark } = useTheme();
  const [currency, setCurrency] = useState('₹');
  const [currencyCountryCode, setCurrencyCountryCode] = useState<string>('IN');
  const [unitSystem, setUnitSystem] = useState<'metric' | 'imperial'>('metric');
  const [isClient, setIsClient] = useState(false);
  const [isHomeInteractive, setIsHomeInteractive] = useState(false);
  const [showStartupSplash, setShowStartupSplash] = useState(false);
  const [activeTab, setActiveTab] = useState<ActiveTab>('home');
  const [warmTabs, setWarmTabs] = useState<KeepAliveTab[]>([]);
  const [direction, setDirection] = useState<number>(1);
  const [tabTransitionMode, setTabTransitionMode] = useState<TabTransitionMode>('slide');
  const [hasNavigated, setHasNavigated] = useState(false);
  const [isAuthModalOpen, setIsAuthModalOpen] = useState(false);
  const [profileCloseSignal, setProfileCloseSignal] = useState(0);
  const [noteEditorCloseSignal, setNoteEditorCloseSignal] = useState(0);
  const [isNoteFullScreen, setIsNoteFullScreen] = useState(false);
  const [isManagerSubOverlayOpen, setIsManagerSubOverlayOpen] = useState(false);
  const [isBottomSearchSelected, setIsBottomSearchSelected] = useState(false);
  const [dashboardSearch, setDashboardSearch] = useState('');
  const [profileOpenSignal, setProfileOpenSignal] = useState(0);
  const [requestedAuthTab, setRequestedAuthTab] = useState<'signin' | 'update_password'>('signin');
  const [signOutSignal, setSignOutSignal] = useState(0);
  const [showSignOutConfirm, setShowSignOutConfirm] = useState(false);
  const [isConfirmingSignOut, setIsConfirmingSignOut] = useState(false);
  const [notesRefreshSignal, setNotesRefreshSignal] = useState(0);
  const [tasksRefreshSignal, setTasksRefreshSignal] = useState(0);
  const [billRefreshSignal, setBillRefreshSignal] = useState(0);
  const [billSubTab, setBillSubTab] = useState<PosSubTab>('pos');
  const [billReportRange, setBillReportRange] = useState<PosReportRange>('today');
  const [profileRefreshSignal, setProfileRefreshSignal] = useState(0);
  const [pullDistance, setPullDistance] = useState(0);
  const [isPullRefreshing, setIsPullRefreshing] = useState(false);
  const [dashboardNotes, setDashboardNotes] = useState<NoteItem[]>([]);
  const [dashboardTasksCount, setDashboardTasksCount] = useState(0);
  const searchInputRef = useRef<HTMLInputElement | null>(null);
  const navStackRef = useRef<ActiveTab[]>(['home']);
  const lastBackPressAtRef = useRef<number>(0);
  const tabScrollPositionsRef = useRef<Partial<Record<ActiveTab, number>>>({});
  const pendingTabScrollTargetRef = useRef<number | null>(null);
  const postUpdateSnapshotRef = useRef<PostUpdateStateSnapshot | null>(null);
  const startupSyncedUserIdRef = useRef<string | null>(null);

  const [history, setHistory] = useState<HistoryItem[]>([]);
  const [deleteConfirmTarget, setDeleteConfirmTarget] = useState<
    { type: 'single'; item: HistoryItem } | { type: 'batch'; items: HistoryItem[] } | { type: 'all' } | null
  >(null);
  const [previewHistoryItem, setPreviewHistoryItem] = useState<HistoryItem | null>(null);
  const [storageFullSnapshot, setStorageFullSnapshot] = useState<StorageSnapshot | null>(null);

  // Quick Tools States
  const [originalPrice, setOriginalPrice] = useState('');
  const [discount, setDiscount] = useState('');
  const [finalPrice, setFinalPrice] = useState<number | null>(null);
  const [discountSaved, setDiscountSaved] = useState<number | null>(null);

  const [pricePerKg, setPricePerKg] = useState('');
  const [budget, setBudget] = useState('');
  const [weightMode, setWeightMode] = useState<'quantity' | 'price'>('quantity');
  const [targetWeight, setTargetWeight] = useState('');
  const [targetWeightUnit, setTargetWeightUnit] = useState<WeightTargetUnit>('kg');
  const [quantityGrams, setQuantityGrams] = useState<number | null>(null);
  const [calculatedWeightPrice, setCalculatedWeightPrice] = useState<number | null>(null);

  const [unitInput, setUnitInput] = useState('');
  const [unitType, setUnitType] = useState('g_to_kg');
  const [unitResult, setUnitResult] = useState<string | null>(null);

  const [currentUser, setCurrentUser] = useState<any>(null);

  const loadUserHistory = useCallback(async (user: any, options?: { force?: boolean }) => {
    if (!user?.id) return;

    // 1. Instantly read user-scoped L1/L2 local storage for immediate responsiveness
    const localItems = getCalculationHistory(user.id);
    if (localItems.length > 0) {
      setHistory(localItems);
    }

    // 2. Deduplicated stale-while-revalidate cloud fetch (bypassed when force: true)
    const syncedItems = await runDedupedSync<HistoryItem[] | null>(
      `history:${user.id}`,
      async () => {
        let isCloudSuccess = false;
        let cloudItems: HistoryItem[] = [];

        try {
          const supabase = createClient();
          const { data, error } = await supabase
            .from('calculations')
            .select('*')
            .eq('user_id', user.id)
            .order('created_at', { ascending: false });

          if (!error && Array.isArray(data)) {
            isCloudSuccess = true;
            cloudItems = data.map((c: any) => ({
              id: c.id ? c.id.toString() : 'cloud-' + Math.random().toString(36).substring(2, 8),
              dbId: c.id ? c.id.toString() : null,
              syncStatus: 'synced' as const,
              type: c.type,
              details: c.details,
              result: c.result,
              createdAt: c.created_at || undefined,
              timestamp: c.created_at
                ? new Date(c.created_at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
                : new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
            }));
          }
        } catch (err) {
          console.warn('Note on direct Supabase calculations fetch:', err);
        }

        // If direct Supabase query was not completed, fallback to server API route
        if (!isCloudSuccess) {
          try {
            const supabase = createClient();
            const { data: { session } } = await supabase.auth.getSession();
            const headers: Record<string, string> = {
              'x-user-id': user.id,
            };
            if (session?.access_token) {
              headers['Authorization'] = `Bearer ${session.access_token}`;
            }

            const res = await fetch('/api/calculations', {
              headers,
            });
            if (res.ok) {
              const data = await res.json();
              if (data.calculations && Array.isArray(data.calculations)) {
                isCloudSuccess = true;
                cloudItems = data.calculations.map((c: any) => ({
                  id: c.id ? c.id.toString() : 'cloud-' + Math.random().toString(36).substring(2, 8),
                  dbId: c.id ? c.id.toString() : null,
                  syncStatus: 'synced' as const,
                  type: c.type,
                  details: c.details,
                  result: c.result,
                  createdAt: c.createdAt || undefined,
                  timestamp: c.createdAt
                    ? new Date(c.createdAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
                    : new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
                }));
              }
            }
          } catch (err) {
            console.warn('Note on API calculations fetch:', err);
          }
        }

        if (!isCloudSuccess) return null;

        // Preserve local favorite status across cloud refreshes
        const latestLocal = getCalculationHistory(user.id);
        const mergedCloudItems = cloudItems.map((cloudItem) => {
          const matchedLocal = latestLocal.find(
            (localItem) =>
              (cloudItem.dbId && localItem.dbId?.toString() === cloudItem.dbId.toString()) ||
              localItem.id === cloudItem.id ||
              (localItem.type === cloudItem.type &&
                localItem.details === cloudItem.details &&
                localItem.result === cloudItem.result)
          );
          return matchedLocal?.isFavorite ? { ...cloudItem, isFavorite: true } : cloudItem;
        });

        setCalculationHistory(mergedCloudItems, user.id);
        refreshLocalStorageSnapshot(user.id);

        // Clean up legacy calculation_history from user_metadata only if legacy entries still exist
        if (
          Array.isArray(user?.user_metadata?.calculation_history) &&
          user.user_metadata.calculation_history.length > 0
        ) {
          try {
            const supabase = createClient();
            await supabase.auth.updateUser({
              data: {
                calculation_history: [],
              },
            });
          } catch {}
        }

        return mergedCloudItems;
      },
      {
        force: options?.force === true,
        staleMs: 25_000,
        fallback: () => getCalculationHistory(user.id),
      }
    );

    if (Array.isArray(syncedItems)) {
      setHistory(syncedItems);
    }
  }, []);

  const handleUserChanged = useCallback((user: any) => {
    setCurrentUser((prev: any) => (prev?.id === user?.id ? prev : user));
    if (user) {
      setHistory((prev) => (prev.length > 0 ? prev : getCalculationHistory(user.id)));
      setDashboardNotes(getLocalNotes(user.id));
      setDashboardTasksCount(getLocalTasks(user.id).length);
      if (startupSyncedUserIdRef.current !== user.id) {
        startupSyncedUserIdRef.current = user.id;
        scheduleIdleTask(() => {
          void loadUserHistory(user);
        }, 700);
      }
    } else {
      startupSyncedUserIdRef.current = null;
      setHistory(getCalculationHistory());
      setDashboardNotes(getLocalNotes());
      setDashboardTasksCount(getLocalTasks().length);
    }
  }, [loadUserHistory]);

  const handleSyncFromCloudSql = useCallback(async () => {
    if (currentUser) {
      await loadUserHistory(currentUser, { force: true });
    }
  }, [currentUser, loadUserHistory]);

  // Real-Time Data Refresh for Calculation History (invoked by Pull-to-Refresh or History menu)
  const handleManualRefreshHistory = useCallback(async () => {
    try {
      if (currentUser?.id) {
        await loadUserHistory(currentUser, { force: true });
      } else {
        const local = getCalculationHistory();
        setHistory(local);
      }
      showNotification({
        id: 'history-sync',
        message: 'History updated',
        type: 'success',
        duration: 2200,
      });
    } catch (err) {
      console.warn('Calculation history refresh notice:', err);
      showNotification({
        id: 'history-sync',
        message: 'Could not refresh history',
        type: 'error',
        duration: 2600,
      });
    }
  }, [currentUser, loadUserHistory]);

  // Intercept Supabase password recovery & email verification links landing on root Site URL
  useEffect(() => {
    if (typeof window === 'undefined') return;

    const hash = window.location.hash || '';
    const search = window.location.search || '';
    const searchParams = new URLSearchParams(search);
    const hashParams = new URLSearchParams(hash.replace(/^#/, ''));

    const searchType = (searchParams.get('type') || '').toLowerCase();
    const hashType = (hashParams.get('type') || '').toLowerCase();
    const tokenHash = searchParams.get('token_hash');
    const urlError = searchParams.get('error') || hashParams.get('error') || searchParams.get('error_code') || hashParams.get('error_code');

    if (hashType === 'recovery' || searchType === 'recovery') {
      window.location.replace('/reset-password' + search + hash);
      return;
    }

    if (tokenHash && (searchType === 'signup' || searchType === 'email' || searchType === 'magiclink')) {
      window.location.replace('/auth/callback' + search);
      return;
    }

    if (urlError && (urlError === 'otp_expired' || urlError === 'access_denied' || hash.includes('error_description='))) {
      window.location.replace('/reset-password' + search + hash);
      return;
    }

    // If opened as an OAuth popup or tab by an opener window, notify opener and close cleanly
    if (window.opener && window.opener !== window) {
      if (hash.includes('access_token=') || search.includes('code=')) {
        try {
          window.opener.postMessage({ type: 'SUPABASE_AUTH_SUCCESS' }, '*');
        } catch (e) {
          console.warn('Post message to opener error:', e);
        }
        const timer = setTimeout(() => {
          try {
            window.close();
          } catch {}
        }, 500);
        return () => clearTimeout(timer);
      }
    }

    try {
      const supabase = createClient();
      const {
        data: { subscription },
      } = supabase.auth.onAuthStateChange((event) => {
        if (event === 'PASSWORD_RECOVERY') {
          // Strip consumed ?code= or hash tokens so /reset-password uses the active recovery session cleanly
          window.location.replace('/reset-password?verified=1');
        }
      });
      return () => {
        subscription?.unsubscribe();
      };
    } catch (err) {
      console.warn('Supabase auth recovery listener notice:', err);
    }
  }, []);

  // Cloud Storage & Subscription Sync on subsequent user changes (initial launch is handled by deferred preloader)
  useEffect(() => {
    if (!isClient || !isHomeInteractive || showStartupSplash) return;
    if (hasCompletedInitialCloudSync() && (!currentUser?.id || startupSyncedUserIdRef.current === currentUser.id)) {
      return;
    }
    return scheduleBackgroundSync(() => {
      void fetchAndCacheStorageSnapshot(currentUser?.id);
    }, 600);
  }, [isClient, isHomeInteractive, currentUser?.id, showStartupSplash]);

  // Realtime subscription for calculation history changes across devices (deferred until Home is interactive)
  useEffect(() => {
    if (!isHomeInteractive || !currentUser?.id) return;
    const userId = currentUser.id;
    let channel: any = null;
    let cancelled = false;

    const cancelSchedule = scheduleBackgroundSync(() => {
      if (cancelled) return;
      try {
        const supabase = createClient();
        channel = supabase
          .channel(`realtime-calculations-${userId}`)
        .on(
          'postgres_changes',
          {
            event: '*',
            schema: 'public',
            table: 'calculations',
            filter: `user_id=eq.${userId}`,
          },
          (payload) => {
            if (payload.eventType === 'DELETE') {
              const oldRecord = payload.old;
              if (oldRecord) {
                setHistory((prev) => {
                  const filtered = prev.filter((item) => {
                    if (oldRecord.id && (item.dbId?.toString() === oldRecord.id?.toString() || item.id === oldRecord.id?.toString())) {
                      return false;
                    }
                    if (oldRecord.details && oldRecord.result && item.details === oldRecord.details && item.result === oldRecord.result) {
                      return false;
                    }
                    return true;
                  });
                  setCalculationHistory(filtered, userId);
                  queueMicrotask(() => refreshLocalStorageSnapshot(userId));
                  return filtered;
                });
              }
            } else if (payload.eventType === 'INSERT') {
              const newRecord = payload.new;
              if (newRecord && newRecord.details && newRecord.result) {
                const newItem: HistoryItem = {
                  id: newRecord.id ? newRecord.id.toString() : Date.now().toString(),
                  dbId: newRecord.id ? newRecord.id.toString() : null,
                  syncStatus: 'synced',
                  type: newRecord.type,
                  details: newRecord.details,
                  result: newRecord.result,
                  timestamp: newRecord.created_at
                    ? new Date(newRecord.created_at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
                    : new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
                };
                setHistory((prev) => {
                  const exists = prev.some(
                    (item) =>
                      item.dbId?.toString() === newItem.dbId?.toString() ||
                      (item.details === newItem.details && item.result === newItem.result)
                  );
                  if (exists) return prev;
                  const updated = [newItem, ...prev].slice(0, 50);
                  setCalculationHistory(updated, userId);
                  queueMicrotask(() => refreshLocalStorageSnapshot(userId));
                  return updated;
                });
              }
            }
          }
          )
          .subscribe();
      } catch (err) {
        console.warn('Realtime calculation channel subscription notice:', err);
      }
    }, 500);

    return () => {
      cancelled = true;
      cancelSchedule();
      if (channel) {
        try {
          const supabase = createClient();
          supabase.removeChannel(channel);
        } catch {}
      }
    };
  }, [isHomeInteractive, currentUser?.id]);

  // Reactive listener for background offline calculation sync completions + Storage Full & Notes/Tasks updates
  useEffect(() => {
    const handleHistorySyncUpdated = (e: Event) => {
      const detail = (e as CustomEvent)?.detail;
      const targetUid = currentUser?.id;
      if (!detail?.userId || detail.userId === targetUid) {
        const fresh = getCalculationHistory(targetUid);
        setHistory(fresh);
      }
    };
    const handleStorageFull = (e: Event) => {
      const detail = (e as CustomEvent)?.detail;
      const snap: StorageSnapshot =
        detail?.snapshot || buildLocalStorageSnapshot(currentUser?.id);
      setStorageFullSnapshot(snap);
      triggerVibration('error');
    };
    const handleNotesTasksUpdated = () => {
      const targetUid = currentUser?.id;
      setDashboardNotes(getLocalNotes(targetUid));
      setDashboardTasksCount(getLocalTasks(targetUid).length);
    };

    window.addEventListener('calcmax:history-sync-updated', handleHistorySyncUpdated);
    window.addEventListener('calcmax:storage-full', handleStorageFull);
    window.addEventListener('calcmax:notes-tasks-updated', handleNotesTasksUpdated);
    return () => {
      window.removeEventListener('calcmax:history-sync-updated', handleHistorySyncUpdated);
      window.removeEventListener('calcmax:storage-full', handleStorageFull);
      window.removeEventListener('calcmax:notes-tasks-updated', handleNotesTasksUpdated);
    };
  }, [currentUser?.id]);

  // Pre-paint synchronous state hydration: restores post-update snapshot & local workspace before Frame 0 paint
  // Keeps the loading screen visible until update installation, background data loading, and layout settle completely
  useLayoutEffect(() => {
    try {
      const restoredSnapshot = consumePostUpdateSnapshot();
      postUpdateSnapshotRef.current = restoredSnapshot;
      if (document.documentElement.dataset.skipStartupSplash) {
        delete document.documentElement.dataset.skipStartupSplash;
      }

      const savedCurrency =
        restoredSnapshot?.currency || localStorage.getItem('retail-calc-currency');
      if (savedCurrency) setCurrency(savedCurrency);

      const savedCountryCode =
        restoredSnapshot?.currencyCountryCode ||
        localStorage.getItem('retail-calc-currency-country');
      if (savedCountryCode) setCurrencyCountryCode(savedCountryCode);

      const savedUnitSys =
        restoredSnapshot?.unitSystem || localStorage.getItem('calculator-max-unit-system');
      if (savedUnitSys === 'metric' || savedUnitSys === 'imperial') {
        setUnitSystem(savedUnitSys);
        if (savedUnitSys === 'imperial') {
          setUnitType('lb_to_kg');
          setTargetWeightUnit('lb');
        }
      }

      if (restoredSnapshot) {
        setShowStartupSplash(true);
        if (restoredSnapshot.posSubTab) setBillSubTab(restoredSnapshot.posSubTab);
        if (restoredSnapshot.posReportRange) {
          setBillReportRange(restoredSnapshot.posReportRange);
        }
        setActiveTab('home');
      }

      let parsedUser: any = null;
      const localUserRaw = localStorage.getItem('retail_calc_auth_user');
      if (localUserRaw) {
        try {
          parsedUser = JSON.parse(localUserRaw);
        } catch {
          parsedUser = null;
        }
      }

      const targetUid = parsedUser?.id || restoredSnapshot?.cachedUserId || undefined;
      if (parsedUser) {
        setCurrentUser(parsedUser);
      }
      setDashboardNotes(getLocalNotes(targetUid));
      setDashboardTasksCount(getLocalTasks(targetUid).length);
      setHistory(getCalculationHistory(targetUid));
    } catch {
      // Ignore storage restrictions
    }
  }, []);

  useEffect(() => {
    setIsClient(true);
    let isCancelled = false;
    const restoredSnapshot = postUpdateSnapshotRef.current;
    const isPostUpdateReload = Boolean(restoredSnapshot);

    const userSetTheme = localStorage.getItem('calculator-max-user-theme-set') === 'true';
    const savedTheme = localStorage.getItem('calculator-max-theme');
    const resolvedTheme: 'light' | 'dark' =
      userSetTheme && (savedTheme === 'light' || savedTheme === 'dark') ? savedTheme : 'light';
    document.documentElement.dataset.theme = resolvedTheme;
    document.documentElement.classList.toggle('dark', resolvedTheme === 'dark');
    if (!userSetTheme) {
      localStorage.setItem('calculator-max-theme', 'light');
    }

    const handleThemeSync = (e: Event) => {
      const next = (e as CustomEvent)?.detail?.theme;
      if (next === 'light' || next === 'dark') {
        document.documentElement.dataset.theme = next;
        document.documentElement.classList.toggle('dark', next === 'dark');
      }
    };
    window.addEventListener('calcmax:theme-changed', handleThemeSync);

    const handleHapticSync = (e: Event) => {
      const next = (e as CustomEvent)?.detail?.enabled;
      if (typeof next === 'boolean') {
        setHapticEnabledState(next);
      } else {
        setHapticEnabledState(getHapticEnabled());
      }
    };
    setHapticEnabledState(getHapticEnabled());
    window.addEventListener(HAPTIC_CHANGED_EVENT, handleHapticSync);

    const idleCancelFns: Array<() => void> = [];

    const readCachedUser = (): any => {
      try {
        const localRaw = localStorage.getItem('retail_calc_auth_user');
        return localRaw ? JSON.parse(localRaw) : null;
      } catch {
        return null;
      }
    };

    const warmQueue: KeepAliveTab[] = [];
    let warmFlushScheduled = false;
    const enqueueWarmTab = (tabKey: KeepAliveTab) => {
      if (isCancelled) return;
      if (!warmQueue.includes(tabKey)) {
        warmQueue.push(tabKey);
      }
      if (warmFlushScheduled) return;
      warmFlushScheduled = true;
      const flushNextWarmTab = () => {
        warmFlushScheduled = false;
        if (isCancelled) return;
        const nextTab = warmQueue.shift();
        if (nextTab) {
          setWarmTabs((prev) => (prev.includes(nextTab) ? prev : [...prev, nextTab]));
        }
        if (warmQueue.length > 0 && !isCancelled) {
          warmFlushScheduled = true;
          idleCancelFns.push(scheduleBackgroundSync(flushNextWarmTab, 160));
        }
      };
      idleCancelFns.push(scheduleBackgroundSync(flushNextWarmTab, 140));
    };

    const launchDeferredPreloadForUser = (userObj: any) => {
      if (isCancelled) return;
      if (userObj?.id) {
        startupSyncedUserIdRef.current = userObj.id;
      }
      const cancelPreload = startDeferredSecondaryPreload({
        userId: userObj?.id ?? null,
        syncHistory: userObj?.id ? () => loadUserHistory(userObj) : undefined,
        onNotesLoaded: (freshNotes) => {
          if (!isCancelled) {
            setDashboardNotes(freshNotes as NoteItem[]);
          }
        },
        onTasksCountLoaded: (count) => {
          if (!isCancelled) {
            setDashboardTasksCount(count);
          }
        },
        onSectionReady: (sectionKey) => {
          if (
            !isCancelled &&
            (sectionKey === 'history' ||
              sectionKey === 'bill' ||
              sectionKey === 'notes' ||
              sectionKey === 'tasks' ||
              sectionKey === 'profile')
          ) {
            enqueueWarmTab(sectionKey);
          }
        },
        isCancelled: () => isCancelled,
      });
      idleCancelFns.push(cancelPreload);
    };

    const runStartupReadiness = async () => {
      const timeoutCap = (ms: number) =>
        new Promise<void>((resolve) => {
          window.setTimeout(resolve, ms);
        });

      if (isPostUpdateReload) {
        try {
          await waitForActiveUpdateInstallation(3500);
          if (isCancelled) return;
          await Promise.race([
            Promise.allSettled([
              refreshCachesAsync(undefined, { immediate: true }),
              preloadResourcesInBackground({ immediate: true }),
            ]),
            timeoutCap(2000),
          ]);
          if (isCancelled) return;
          await waitForLayoutAndFontsStability(500);
          if (isCancelled) return;
        } finally {
          if (!isCancelled) {
            setShowStartupSplash(false);
            if (restoredSnapshot?.version) {
              showNotification({
                id: 'sw-manual-update',
                message: `Update ${restoredSnapshot.version} applied`,
                type: 'success',
                duration: 2400,
              });
            }
          }
        }
      }

      // Immediately allow Home screen first paint & input readiness before starting secondary work
      await waitForHomeInteractive();
      if (isCancelled) return;
      setIsHomeInteractive(true);

      // Start deferred asynchronous preloading for History, Bill, Notes, Tasks, Settings & subviews
      const cachedUser = readCachedUser();
      launchDeferredPreloadForUser(cachedUser);

      // Verify Supabase auth session silently in idle time; if user changed, re-sync secondary data
      const isOnline = typeof navigator === 'undefined' ? true : navigator.onLine;
      if (isOnline) {
        idleCancelFns.push(
          scheduleBackgroundSync(async () => {
            if (isCancelled) return;
            try {
              const supabase = createClient();
              const sessionResult = await Promise.race([
                supabase.auth.getSession(),
                new Promise<null>((resolve) => window.setTimeout(() => resolve(null), 2200)),
              ]);
              const sessionUser = sessionResult?.data?.session?.user ?? null;
              if (!isCancelled && sessionUser && sessionUser.id !== cachedUser?.id) {
                setCurrentUser(sessionUser);
                setDashboardNotes(getLocalNotes(sessionUser.id));
                setDashboardTasksCount(getLocalTasks(sessionUser.id).length);
                setHistory(getCalculationHistory(sessionUser.id));
                launchDeferredPreloadForUser(sessionUser);
              }
            } catch {
              // Fall back cleanly to cached local user if session check fails
            }
          }, 350)
        );
      }

      if (!isPostUpdateReload) {
        scheduleIdleTask(() => {
          if (isCancelled) return;
          void refreshCachesAsync();
          void preloadResourcesInBackground();
        }, 2500);
      }
    };

    void runStartupReadiness();

    return () => {
      isCancelled = true;
      idleCancelFns.forEach((cancel) => cancel());
      window.removeEventListener('calcmax:theme-changed', handleThemeSync);
      window.removeEventListener(HAPTIC_CHANGED_EVENT, handleHapticSync);
    };
  }, [loadUserHistory]);

  const [hapticEnabled, setHapticEnabledState] = useState<boolean>(true);

  useEffect(() => {
    if (isClient) {
      localStorage.setItem('retail-calc-currency', currency);
      if (currencyCountryCode) {
        localStorage.setItem('retail-calc-currency-country', currencyCountryCode);
      }
    }
  }, [currency, currencyCountryCode, isClient]);

  useEffect(() => {
    if (!isClient || activeTab !== 'home') return;
    const notesList = getLocalNotes(currentUser?.id);
    const tasksList = getLocalTasks(currentUser?.id);
    setDashboardNotes((prev) =>
      prev.length === notesList.length && prev[0]?.id === notesList[0]?.id ? prev : notesList
    );
    setDashboardTasksCount((prev) => (prev === tasksList.length ? prev : tasksList.length));
  }, [isClient, activeTab, currentUser?.id]);

  useEffect(() => {
    if (typeof document === 'undefined') return;
    if (activeTab === 'home') {
      document.title = 'Calculator Max • All Calculators & Tools';
      return;
    }
    const activeTool = CALCULATOR_TOOLS_INFO.find((t) => t.id === activeTab);
    if (activeTool) {
      document.title = `${activeTool.title} • Calculator Max`;
    }
  }, [activeTab]);

  const pushHistoryGuard = useCallback((tag: string) => {
    if (typeof window === 'undefined') return;
    try {
      const currentState =
        typeof window.history.state === 'object' && window.history.state !== null
          ? window.history.state
          : {};
      if (currentState.__calcMaxGuard && currentState.__calcMaxTag === tag) return;
      window.history.pushState(
        { ...currentState, __calcMaxGuard: true, __calcMaxSentinel: false, __calcMaxTag: tag },
        '',
        window.location.href
      );
    } catch {
      // Ignore history API restrictions in embedded sandboxes
    }
  }, []);

  const triggerVibration = useCallback((_type: VibrationType = 'click') => {
    // Non-calculator buttons do not trigger haptic feedback
  }, []);

  const triggerCalcVibration = useCallback((type: VibrationType = 'click') => {
    triggerHaptic(type, { source: 'explicit' });
  }, []);

  const handleToggleHaptic = useCallback((nextEnabled: boolean) => {
    setHapticEnabledState(nextEnabled);
    setHapticEnabled(nextEnabled);
  }, []);

  const captureTabScroll = useCallback((tab: ActiveTab) => {
    if (typeof window === 'undefined') return;
    tabScrollPositionsRef.current[tab] = Math.max(
      0,
      window.scrollY || window.pageYOffset || document.documentElement.scrollTop || 0
    );
  }, []);

  const applyPendingTabScroll = useCallback((): number | null => {
    const target = pendingTabScrollTargetRef.current;
    pendingTabScrollTargetRef.current = null;
    return target;
  }, []);

  const handleTabChange = useCallback(
    (newTab: ActiveTab) => {
      setIsBottomSearchSelected(false);
      if (newTab === activeTab) {
        if (isNoteFullScreen || isManagerSubOverlayOpen) {
          setNoteEditorCloseSignal((n) => n + 1);
        }
        return;
      }
      captureTabScroll(activeTab);
      const nextScrollY = BOTTOM_NAV_TABS.has(newTab)
        ? tabScrollPositionsRef.current[newTab] ?? 0
        : 0;
      pendingTabScrollTargetRef.current = nextScrollY;

      if (typeof window !== 'undefined') {
        window.dispatchEvent(
          new CustomEvent('calcmax:navigation-start', {
            detail: { tab: newTab, scrollY: nextScrollY },
          })
        );
      }

      const currentIdx = TAB_ORDER[activeTab] ?? 0;
      const newIdx = TAB_ORDER[newTab] ?? 0;
      const isEnteringSettings = newTab === 'profile';
      const isLeavingSettings = activeTab === 'profile';
      const isEnteringToolFromHome =
        activeTab === 'home' && !BOTTOM_NAV_TABS.has(newTab) && newTab !== 'profile';
      const isReturningHomeFromTool =
        newTab === 'home' && !BOTTOM_NAV_TABS.has(activeTab) && activeTab !== 'profile';

      setDirection(isEnteringSettings ? 1 : isLeavingSettings ? -1 : newIdx > currentIdx ? 1 : -1);
      setTabTransitionMode(
        isEnteringSettings
          ? 'settings'
          : isLeavingSettings
          ? 'settings-exit'
          : isEnteringToolFromHome
          ? 'zoom'
          : isReturningHomeFromTool
          ? 'zoom-out'
          : 'slide'
      );
      triggerVibration('click');

      if (newTab !== 'notes' && newTab !== 'tasks' && newTab !== 'profile' && newTab !== 'bill') {
        setIsNoteFullScreen(false);
        setIsManagerSubOverlayOpen(false);
      }

      if (newTab === 'home') {
        navStackRef.current = ['home'];
      } else {
        const stack = navStackRef.current;
        if (stack[stack.length - 1] !== newTab) {
          navStackRef.current = [...stack, newTab];
        }
        pushHistoryGuard(`tab:${newTab}`);
      }

      if (KEEP_ALIVE_TAB_SET.has(newTab)) {
        const keepTab = newTab as KeepAliveTab;
        setWarmTabs((prev) => (prev.includes(keepTab) ? prev : [...prev, keepTab]));
      }
      setHasNavigated(true);
      setActiveTab(newTab);
    },
    [
      activeTab,
      captureTabScroll,
      isManagerSubOverlayOpen,
      isNoteFullScreen,
      pushHistoryGuard,
      triggerVibration,
    ]
  );

  const handleSelectHomeTab = useCallback(() => handleTabChange('home'), [handleTabChange]);
  const handleSelectHistoryTab = useCallback(() => handleTabChange('history'), [handleTabChange]);
  const handleSelectBillTab = useCallback(() => handleTabChange('bill'), [handleTabChange]);
  const handleSelectNotesTab = useCallback(() => handleTabChange('notes'), [handleTabChange]);
  const handleSelectTasksTab = useCallback(() => handleTabChange('tasks'), [handleTabChange]);
  const handleSelectDashboardTool = useCallback(
    (toolTab: ActiveTab) => handleTabChange(toolTab),
    [handleTabChange]
  );

  const handleStepBackHierarchy = useCallback((): boolean => {
    if (showSignOutConfirm) {
      if (!isConfirmingSignOut) setShowSignOutConfirm(false);
      return true;
    }
    if (deleteConfirmTarget) {
      setDeleteConfirmTarget(null);
      return true;
    }
    if (previewHistoryItem) {
      setPreviewHistoryItem(null);
      return true;
    }
    if (isAuthModalOpen) {
      setProfileCloseSignal((n) => n + 1);
      return true;
    }
    if (isNoteFullScreen || isManagerSubOverlayOpen) {
      setNoteEditorCloseSignal((n) => n + 1);
      return true;
    }
    if (activeTab === 'home' && dashboardSearch.trim() !== '') {
      setDashboardSearch('');
      return true;
    }
    if (activeTab !== 'home') {
      captureTabScroll(activeTab);
      const stack = navStackRef.current;
      let targetTab: ActiveTab = 'home';
      if (stack.length > 1) {
        stack.pop();
        targetTab = stack[stack.length - 1] || 'home';
      } else {
        navStackRef.current = ['home'];
      }
      const nextScrollY = tabScrollPositionsRef.current[targetTab] ?? 0;
      pendingTabScrollTargetRef.current = nextScrollY;
      if (typeof window !== 'undefined') {
        window.dispatchEvent(
          new CustomEvent('calcmax:navigation-start', {
            detail: { tab: targetTab, scrollY: nextScrollY },
          })
        );
      }
      const isLeavingSettings = activeTab === 'profile';
      const isPoppingToolToHome =
        targetTab === 'home' && !BOTTOM_NAV_TABS.has(activeTab) && activeTab !== 'profile';
      setDirection(-1);
      setTabTransitionMode(
        isLeavingSettings ? 'settings-exit' : isPoppingToolToHome ? 'zoom-out' : 'slide'
      );
      if (KEEP_ALIVE_TAB_SET.has(targetTab)) {
        const keepTab = targetTab as KeepAliveTab;
        setWarmTabs((prev) => (prev.includes(keepTab) ? prev : [...prev, keepTab]));
      }
      setHasNavigated(true);
      setActiveTab(targetTab);
      return true;
    }
    return false;
  }, [
    activeTab,
    captureTabScroll,
    dashboardSearch,
    deleteConfirmTarget,
    isAuthModalOpen,
    isConfirmingSignOut,
    isManagerSubOverlayOpen,
    isNoteFullScreen,
    previewHistoryItem,
    showSignOutConfirm,
  ]);

  const backHandlerRef = useRef(handleStepBackHierarchy);
  useEffect(() => {
    backHandlerRef.current = handleStepBackHierarchy;
  }, [handleStepBackHierarchy]);

  // Push distinct browser history entries when overlays/edit views open so hardware Back unwinds step-by-step
  useEffect(() => {
    if (showSignOutConfirm) {
      pushHistoryGuard('overlay:signout');
    } else if (deleteConfirmTarget) {
      pushHistoryGuard('overlay:delete');
    } else if (previewHistoryItem) {
      pushHistoryGuard('overlay:preview');
    } else if (isAuthModalOpen) {
      pushHistoryGuard('overlay:auth');
    } else if (isNoteFullScreen || isManagerSubOverlayOpen) {
      pushHistoryGuard(`overlay:${activeTab}`);
    }
  }, [
    activeTab,
    deleteConfirmTarget,
    isAuthModalOpen,
    isManagerSubOverlayOpen,
    isNoteFullScreen,
    previewHistoryItem,
    pushHistoryGuard,
    showSignOutConfirm,
  ]);

  // Intercept hardware Back button (Android browser / PWA popstate + WebView/Capacitor backbutton)
  useEffect(() => {
    if (typeof window === 'undefined') return;

    try {
      const baseState =
        typeof window.history.state === 'object' && window.history.state !== null
          ? window.history.state
          : {};
      if (!baseState.__calcMaxGuard && !baseState.__calcMaxSentinel) {
        window.history.replaceState(
          { ...baseState, __calcMaxGuard: false, __calcMaxSentinel: true },
          '',
          window.location.href
        );
        window.history.pushState(
          { ...baseState, __calcMaxGuard: true, __calcMaxSentinel: false, __calcMaxTag: 'home-root' },
          '',
          window.location.href
        );
      }
    } catch {
      // Ignore if History API is restricted
    }

    const ensureArmedOnGesture = () => {
      try {
        const st =
          typeof window.history.state === 'object' && window.history.state !== null
            ? window.history.state
            : {};
        if (!st.__calcMaxGuard) {
          pushHistoryGuard('home-root');
        }
      } catch {
        // Ignore
      }
    };

    const handleBackAttempt = (fromPopState: boolean) => {
      const handled = backHandlerRef.current();
      if (handled) {
        lastBackPressAtRef.current = 0;
        dismissNotification('exit-prompt');
        if (fromPopState && !window.history.state?.__calcMaxGuard) {
          pushHistoryGuard('home-root');
        }
        return;
      }

      // Already at root Home dashboard: prevent immediate accidental exit on first back press
      const now = Date.now();
      if (now - lastBackPressAtRef.current < 2000) {
        lastBackPressAtRef.current = 0;
        dismissNotification('exit-prompt');
        return;
      }

      lastBackPressAtRef.current = now;
      showNotification({
        id: 'exit-prompt',
        message: 'Press back again to exit',
        type: 'info',
        duration: 2000,
      });

      if (fromPopState) {
        pushHistoryGuard('home-exit-guard');
      }
    };

    const onPopState = () => {
      handleBackAttempt(true);
    };

    const onAndroidBackButton = (e: Event) => {
      e.preventDefault();
      handleBackAttempt(false);
    };

    window.addEventListener('pointerdown', ensureArmedOnGesture, { passive: true });
    window.addEventListener('keydown', ensureArmedOnGesture, { passive: true });
    window.addEventListener('popstate', onPopState);
    document.addEventListener('backbutton', onAndroidBackButton);

    return () => {
      window.removeEventListener('pointerdown', ensureArmedOnGesture);
      window.removeEventListener('keydown', ensureArmedOnGesture);
      window.removeEventListener('popstate', onPopState);
      document.removeEventListener('backbutton', onAndroidBackButton);
    };
  }, [pushHistoryGuard]);

  // View-scoped Pull-to-Refresh (Refreshes ONLY current active view; never redirects to Home Dashboard)
  const activeTabRef = useRef<ActiveTab>(activeTab);
  const isOverlayBlockedRef = useRef<boolean>(false);
  const isPullRefreshingRef = useRef<boolean>(false);
  const pullDistanceRef = useRef<number>(0);

  useEffect(() => {
    activeTabRef.current = activeTab;
  }, [activeTab]);

  useEffect(() => {
    isOverlayBlockedRef.current = Boolean(
      isNoteFullScreen ||
        isManagerSubOverlayOpen ||
        isAuthModalOpen ||
        deleteConfirmTarget ||
        previewHistoryItem ||
        showSignOutConfirm
    );
  }, [
    deleteConfirmTarget,
    isAuthModalOpen,
    isManagerSubOverlayOpen,
    isNoteFullScreen,
    previewHistoryItem,
    showSignOutConfirm,
  ]);

  const isCalcFullScreen = activeTab === 'calculator';
  const isProfileFullScreen = activeTab === 'profile';
  const showFloatingBottomNav = !isNoteFullScreen && !isCalcFullScreen && !isProfileFullScreen;

  useEffect(() => {
    setBottomNavVisible(showFloatingBottomNav);
    return () => {
      setBottomNavVisible(false);
    };
  }, [showFloatingBottomNav]);

  const handleRefreshActiveView = useCallback(async () => {
    if (isPullRefreshingRef.current) return;
    isPullRefreshingRef.current = true;
    setIsPullRefreshing(true);

    const targetTab = activeTabRef.current;
    try {
      if (targetTab === 'notes') {
        setNotesRefreshSignal((n) => n + 1);
        showNotification({ id: 'view-refresh', message: 'Notes refreshed', type: 'success', duration: 2200 });
      } else if (targetTab === 'tasks') {
        setTasksRefreshSignal((n) => n + 1);
        showNotification({ id: 'view-refresh', message: 'Tasks refreshed', type: 'success', duration: 2200 });
      } else if (targetTab === 'bill') {
        setBillRefreshSignal((n) => n + 1);
        showNotification({ id: 'view-refresh', message: 'POS & Inventory synced', type: 'success', duration: 2200 });
      } else if (targetTab === 'history') {
        await handleManualRefreshHistory();
        showNotification({ id: 'view-refresh', message: 'History refreshed', type: 'success', duration: 2200 });
      } else if (targetTab === 'home') {
        const notesList = getLocalNotes(currentUser?.id);
        const tasksList = getLocalTasks(currentUser?.id);
        setDashboardNotes(notesList);
        setDashboardTasksCount(tasksList.length);
        if (currentUser?.id) {
          await loadUserHistory(currentUser);
        }
        showNotification({ id: 'view-refresh', message: 'Dashboard refreshed', type: 'success', duration: 2200 });
      } else if (targetTab === 'profile') {
        setProfileRefreshSignal((n) => n + 1);
        if (currentUser?.id) {
          await loadUserHistory(currentUser);
        }
        showNotification({ id: 'view-refresh', message: 'Cloud storage synced', type: 'success', duration: 2200 });
      } else {
        if (currentUser?.id) {
          await loadUserHistory(currentUser);
        }
        showNotification({ id: 'view-refresh', message: 'View refreshed', type: 'success', duration: 2200 });
      }
    } catch {
      // Ignore transient refresh notice errors
    } finally {
      setTimeout(() => {
        isPullRefreshingRef.current = false;
        setIsPullRefreshing(false);
        setPullDistance(0);
        pullDistanceRef.current = 0;
      }, 450);
    }
  }, [currentUser, handleManualRefreshHistory, loadUserHistory]);

  const handleRefreshActiveViewRef = useRef(handleRefreshActiveView);
  useEffect(() => {
    handleRefreshActiveViewRef.current = handleRefreshActiveView;
  }, [handleRefreshActiveView]);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    let startY = 0;
    let startX = 0;
    let tracking = false;
    let activelyPulling = false;
    let touchMoveAttached = false;
    let pullRafId: number | null = null;
    let lastRenderedPull = 0;

    const hasScrolledInnerContainer = (target: EventTarget | null): boolean => {
      let el = target instanceof HTMLElement ? target : null;
      while (el && el !== document.body && el !== document.documentElement) {
        if (el.scrollTop > 2) {
          const style = window.getComputedStyle(el);
          const overflowY = style.overflowY;
          if (overflowY === 'auto' || overflowY === 'scroll') {
            return true;
          }
        }
        el = el.parentElement;
      }
      return false;
    };

    const getDocScrollTop = () =>
      Math.max(
        window.scrollY || 0,
        document.documentElement?.scrollTop || 0,
        document.body?.scrollTop || 0
      );

    const detachTouchMove = () => {
      if (touchMoveAttached) {
        touchMoveAttached = false;
        window.removeEventListener('touchmove', onTouchMove);
      }
      if (pullRafId !== null) {
        window.cancelAnimationFrame(pullRafId);
        pullRafId = null;
      }
    };

    const schedulePullDistanceRender = (nextVal: number) => {
      if (nextVal === lastRenderedPull) return;
      if (pullRafId !== null) return;
      pullRafId = window.requestAnimationFrame(() => {
        pullRafId = null;
        const latest = pullDistanceRef.current;
        if (latest !== lastRenderedPull) {
          lastRenderedPull = latest;
          setPullDistance(latest);
        }
      });
    };

    const onTouchMove = (e: TouchEvent) => {
      if (!tracking || e.touches.length !== 1 || isOverlayBlockedRef.current) {
        tracking = false;
        detachTouchMove();
        return;
      }
      const dy = e.touches[0].clientY - startY;
      const dx = e.touches[0].clientX - startX;

      if (!activelyPulling) {
        if (dy <= 0 || Math.abs(dx) > dy * 0.9 || getDocScrollTop() > 2) {
          tracking = false;
          detachTouchMove();
          return;
        }
        if (dy > 10) {
          activelyPulling = true;
        } else {
          return;
        }
      }

      if (dy > 10 && getDocScrollTop() <= 2) {
        e.preventDefault();
        const damped = Math.min(84, Math.round((dy - 10) * 0.45));
        pullDistanceRef.current = damped;
        schedulePullDistanceRender(damped);
      }
    };

    const onTouchStart = (e: TouchEvent) => {
      if (
        e.touches.length !== 1 ||
        activeTabRef.current === 'calculator' ||
        isOverlayBlockedRef.current ||
        isPullRefreshingRef.current
      ) {
        tracking = false;
        detachTouchMove();
        return;
      }
      if (getDocScrollTop() > 2 || hasScrolledInnerContainer(e.target)) {
        tracking = false;
        detachTouchMove();
        return;
      }
      tracking = true;
      activelyPulling = false;
      startY = e.touches[0].clientY;
      startX = e.touches[0].clientX;
      if (!touchMoveAttached) {
        touchMoveAttached = true;
        window.addEventListener('touchmove', onTouchMove, { passive: false });
      }
    };

    const finishPull = () => {
      detachTouchMove();
      if (!tracking) return;
      tracking = false;
      const pulled = pullDistanceRef.current;
      activelyPulling = false;
      if (pulled >= 54) {
        pullDistanceRef.current = 52;
        lastRenderedPull = 52;
        setPullDistance(52);
        void handleRefreshActiveViewRef.current();
      } else if (lastRenderedPull !== 0 || pullDistanceRef.current !== 0) {
        pullDistanceRef.current = 0;
        lastRenderedPull = 0;
        setPullDistance(0);
      }
    };

    window.addEventListener('touchstart', onTouchStart, { passive: true });
    window.addEventListener('touchend', finishPull, { passive: true });
    window.addEventListener('touchcancel', finishPull, { passive: true });

    return () => {
      detachTouchMove();
      window.removeEventListener('touchstart', onTouchStart);
      window.removeEventListener('touchend', finishPull);
      window.removeEventListener('touchcancel', finishPull);
    };
  }, []);

  // Deliberate left-edge right-swipe gesture to return to the Home screen for Age, Scientific, EMI, Discount, Wishlist, Price by Weight, Unit Converter, and Currency Exchange tools
  const handleTabChangeRef = useRef(handleTabChange);
  useEffect(() => {
    handleTabChangeRef.current = handleTabChange;
  }, [handleTabChange]);

  const swipeStartRef = useRef<{
    x: number;
    y: number;
    time: number;
    blocked: boolean;
  } | null>(null);
  const lastRightSwipeHandledAtRef = useRef<number>(0);

  const isRightSwipeIgnoredTarget = useCallback((target: EventTarget | null): boolean => {
    let el = target instanceof HTMLElement ? target : null;
    while (el && el !== document.body && el !== document.documentElement) {
      if (el.tagName === 'INPUT' && (el as HTMLInputElement).type === 'range') {
        return true;
      }
      if (el.hasAttribute('data-no-swipe')) {
        return true;
      }
      const style = window.getComputedStyle(el);
      const overflowX = style.overflowX;
      if (
        (overflowX === 'auto' || overflowX === 'scroll') &&
        el.scrollWidth > el.clientWidth + 4 &&
        el.scrollLeft > 2
      ) {
        return true;
      }
      el = el.parentElement;
    }
    return false;
  }, []);

  const evaluateRightSwipeToHome = useCallback(
    (endX: number, endY: number) => {
      const start = swipeStartRef.current;
      swipeStartRef.current = null;
      if (!start || start.blocked) return;
      if (!RIGHT_SWIPE_HOME_TABS.has(activeTabRef.current)) return;
      if (isOverlayBlockedRef.current || isPullRefreshingRef.current) return;

      const now = Date.now();
      if (now - lastRightSwipeHandledAtRef.current < 300) return;

      const dx = endX - start.x;
      const dy = endY - start.y;
      const elapsed = now - start.time;
      const minSwipeDistancePx = Math.min(
        160,
        Math.max(115, Math.round((typeof window !== 'undefined' ? window.innerWidth : 390) * 0.3))
      );

      if (
        elapsed >= 60 &&
        elapsed <= 850 &&
        dx >= minSwipeDistancePx &&
        Math.abs(dy) <= 85 &&
        dx > Math.abs(dy) * 1.8
      ) {
        lastRightSwipeHandledAtRef.current = now;
        handleTabChangeRef.current('home');
      }
    },
    []
  );

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const LEFT_EDGE_ZONE_PX = 36;

    const onSwipeTouchStart = (e: TouchEvent) => {
      if (e.touches.length !== 1) {
        swipeStartRef.current = null;
        return;
      }
      if (!RIGHT_SWIPE_HOME_TABS.has(activeTabRef.current) || isOverlayBlockedRef.current) {
        swipeStartRef.current = null;
        return;
      }
      const startX = e.touches[0].clientX;
      if (startX > LEFT_EDGE_ZONE_PX) {
        swipeStartRef.current = null;
        return;
      }
      swipeStartRef.current = {
        x: startX,
        y: e.touches[0].clientY,
        time: Date.now(),
        blocked: isRightSwipeIgnoredTarget(e.target),
      };
    };

    const onSwipeTouchEnd = (e: TouchEvent) => {
      if (!swipeStartRef.current || e.changedTouches.length === 0) return;
      const touch = e.changedTouches[0];
      evaluateRightSwipeToHome(touch.clientX, touch.clientY);
    };

    const onSwipeTouchCancel = () => {
      swipeStartRef.current = null;
    };

    window.addEventListener('touchstart', onSwipeTouchStart, { passive: true });
    window.addEventListener('touchend', onSwipeTouchEnd, { passive: true });
    window.addEventListener('touchcancel', onSwipeTouchCancel, { passive: true });

    return () => {
      window.removeEventListener('touchstart', onSwipeTouchStart);
      window.removeEventListener('touchend', onSwipeTouchEnd);
      window.removeEventListener('touchcancel', onSwipeTouchCancel);
    };
  }, [evaluateRightSwipeToHome, isRightSwipeIgnoredTarget]);

  const handleFocusDashboardSearch = () => {
    triggerVibration('click');
    if (activeTab !== 'home') {
      handleTabChange('home');
      pendingTabScrollTargetRef.current = 0;
    }
    setIsBottomSearchSelected(true);
    setTimeout(() => {
      window.scrollTo({ top: 0, behavior: 'smooth' });
      searchInputRef.current?.focus();
    }, 80);
  };

  const saveHistoryItem = async (
    type: 'Discount' | 'Weight' | 'Unit' | 'EMI' | 'Wishlist' | 'Currency' | string,
    details: string,
    result: string,
    explicitSavedAmount?: number
  ) => {
    const userId = currentUser?.id;
    const tempId = 'item-' + Date.now() + '-' + Math.random().toString(36).substring(2, 6);

    let savedAmount = explicitSavedAmount;
    if (savedAmount === undefined) {
      savedAmount = parseSavedAmountFromText(type, details, result);
    }

    const backupPerms = getBackupPermissions(userId);
    const allowHistoryBackup = backupPerms.calculatorHistory;

    const isOnline = typeof navigator !== 'undefined' ? navigator.onLine : true;
    const initialStatus: 'syncing' | 'local' =
      currentUser && allowHistoryBackup
        ? isOnline
          ? 'syncing'
          : 'local'
        : 'local';

    const initialItem: HistoryItem = {
      id: tempId,
      type,
      details,
      result,
      createdAt: new Date().toISOString(),
      timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
      syncStatus: initialStatus,
      dbId: null,
      savedAmount,
    };

    // Enforce plan storage limit before adding new History entry
    const quota = checkStorageQuotaBeforeAdd(userId, initialItem);
    if (!quota.allowed) {
      triggerStorageFullPopup(quota.snapshot, userId);
      return;
    }

    // Always immediately save locally first
    const updatedHistory = saveCalculationHistory(initialItem, userId);
    setHistory(updatedHistory);
    refreshLocalStorageSnapshot(userId);

    if (currentUser && allowHistoryBackup) {
      if (!isOnline) {
        // Enqueue into offline sync outbox queue for automatic sync when connected
        enqueueCalculationOfflineSync(
          {
            opKey: `upsert_calculation:${tempId}`,
            type: 'upsert_calculation',
            item: initialItem,
          },
          userId
        );
        return;
      }

      // Online: Attempt cloud database synchronization
      const res = await syncSingleCalculationToCloud(initialItem, currentUser.id);
      const finalStatus: 'synced' | 'local' | 'error' = res.success
        ? 'synced'
        : navigator.onLine
        ? 'error'
        : 'local';
      const finalDbId = res.success ? res.dbId || `cloud-${Date.now()}` : null;

      if (!res.success) {
        enqueueCalculationOfflineSync(
          {
            opKey: `upsert_calculation:${tempId}`,
            type: 'upsert_calculation',
            item: { ...initialItem, syncStatus: finalStatus },
          },
          userId
        );
      }

      // Update state and storage with authoritative DB ID and status
      setHistory((prev) => {
        const syncedList = prev.map((item) =>
          item.id === tempId
            ? {
                ...item,
                dbId: finalDbId,
                syncStatus: finalStatus,
              }
            : item
        );
        setCalculationHistory(syncedList, userId);
        return syncedList;
      });
    }
  };

  const handleRestoreToHistory = useCallback(
    async (source: SourceHistoryMeta) => {
      const userId = currentUser?.id;
      const backupPerms = getBackupPermissions(userId);
      const allowHistoryBackup = backupPerms.calculatorHistory;
      const isOnline = typeof navigator !== 'undefined' ? navigator.onLine : true;

      const initialStatus: 'syncing' | 'local' =
        currentUser && allowHistoryBackup ? (isOnline ? 'syncing' : 'local') : 'local';

      const restoredId =
        source.id || 'item-' + Date.now() + '-' + Math.random().toString(36).substring(2, 6);

      const restoredItem: HistoryItem = {
        id: restoredId,
        type: source.type,
        details: source.details,
        result: source.result,
        savedAmount: source.savedAmount,
        isFavorite: Boolean(source.isFavorite),
        createdAt: source.createdAt || new Date().toISOString(),
        timestamp:
          source.timestamp ||
          (source.createdAt
            ? new Date(source.createdAt).toLocaleTimeString([], {
                hour: '2-digit',
                minute: '2-digit',
              })
            : new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })),
        syncStatus: initialStatus,
        dbId: null,
      };

      const updatedHistory = saveCalculationHistory(restoredItem, userId);
      setHistory(updatedHistory);
      refreshLocalStorageSnapshot(userId);
      if (userId) {
        if (source.dbId) {
          clearCalculationOfflineOp(`delete_calculation:${source.dbId}`, userId);
        }
        if (source.id) {
          clearCalculationOfflineOp(`delete_calculation:${source.id}`, userId);
        }
      }

      suppressOfflineSyncNotifications(5000);
      setIsNoteFullScreen(false);
      setIsManagerSubOverlayOpen(false);
      showNotification({
        id: 'history-restore',
        message: 'Returned to History',
        type: 'success',
        duration: 2200,
      });

      if (currentUser && allowHistoryBackup) {
        if (!isOnline) {
          enqueueCalculationOfflineSync(
            {
              opKey: `upsert_calculation:${restoredId}`,
              type: 'upsert_calculation',
              item: restoredItem,
            },
            userId
          );
          return;
        }

        const res = await syncSingleCalculationToCloud(restoredItem, currentUser.id);
        const finalStatus: 'synced' | 'local' | 'error' = res.success
          ? 'synced'
          : navigator.onLine
          ? 'error'
          : 'local';
        const finalDbId = res.success ? res.dbId || `cloud-${Date.now()}` : null;

        if (!res.success) {
          enqueueCalculationOfflineSync(
            {
              opKey: `upsert_calculation:${restoredId}`,
              type: 'upsert_calculation',
              item: { ...restoredItem, syncStatus: finalStatus },
            },
            userId
          );
        }

        setHistory((prev) => {
          const syncedList = prev.map((item) =>
            item.id === restoredId
              ? {
                  ...item,
                  dbId: finalDbId,
                  syncStatus: finalStatus,
                }
              : item
          );
          setCalculationHistory(syncedList, userId);
          return syncedList;
        });
        refreshLocalStorageSnapshot(userId);
      }
    },
    [currentUser]
  );

  const retrySyncItem = async (itemToSync: HistoryItem) => {
    if (!currentUser) {
      triggerVibration('error');
      showNotification({
        id: 'retry-sync',
        message: 'Sign in to sync calculation to cloud',
        type: 'warning',
        duration: 3000,
      });
      return;
    }

    triggerVibration('click');
    setHistory((prev) =>
      prev.map((i) => (i.id === itemToSync.id ? { ...i, syncStatus: 'syncing' } : i))
    );

    const res = await syncSingleCalculationToCloud(itemToSync, currentUser.id);
    const finalStatus: 'synced' | 'error' | 'local' = res.success
      ? 'synced'
      : navigator.onLine
      ? 'error'
      : 'local';
    const finalDbId = res.success ? res.dbId || itemToSync.dbId || `cloud-${Date.now()}` : itemToSync.dbId;

    if (res.success) {
      clearCalculationOfflineOp(`upsert_calculation:${itemToSync.id}`, currentUser.id);
      triggerVibration('success');
      showNotification({
        id: 'retry-sync',
        message: 'Calculation synced to cloud',
        type: 'success',
        duration: 2200,
      });
    } else {
      enqueueCalculationOfflineSync(
        {
          opKey: `upsert_calculation:${itemToSync.id}`,
          type: 'upsert_calculation',
          item: { ...itemToSync, syncStatus: finalStatus },
        },
        currentUser.id
      );
      triggerVibration('error');
      showNotification({
        id: 'retry-sync',
        message: navigator.onLine ? 'Cloud sync failed — saved locally' : 'Offline — queued for sync',
        type: navigator.onLine ? 'error' : 'info',
        duration: 2800,
      });
    }

    setHistory((prev) => {
      const updated = prev.map((i) =>
        i.id === itemToSync.id
          ? { ...i, dbId: finalDbId, syncStatus: finalStatus }
          : i
      );
      setCalculationHistory(updated, currentUser?.id);
      return updated;
    });
  };

  // Quick Tools field error state trackers
  const [discPriceErr, setDiscPriceErr] = useState(false);
  const [discErr, setDiscErr] = useState(false);
  const [weightPriceErr, setWeightPriceErr] = useState(false);
  const [weightBudgetErr, setWeightBudgetErr] = useState(false);
  const [weightTargetErr, setWeightTargetErr] = useState(false);
  const [unitInputErr, setUnitInputErr] = useState(false);

  const handleToggleFavoriteHistory = useCallback(
    (itemId: string) => {
      triggerVibration('click');
      const updated = toggleCalculationHistoryFavorite(itemId, currentUser?.id);
      setHistory(updated);
      refreshLocalStorageSnapshot(currentUser?.id);
    },
    [currentUser?.id]
  );

  // Export History to CSV Handler
  const exportHistoryCSV = (itemsToExport?: HistoryItem[]) => {
    const sourceItems = Array.isArray(itemsToExport) ? itemsToExport : history;
    if (sourceItems.length === 0) {
      triggerVibration('error');
      showNotification({
        id: 'export-csv',
        message: 'No calculations to export',
        type: 'warning',
        duration: 2400,
      });
      return;
    }
    triggerVibration('success');

    const headers = ['ID', 'Database ID', 'Sync Status', 'Type', 'Result', 'Details', 'Timestamp', 'Favorite'];
    const rows = sourceItems.map((item) => [
      sanitizeCsvCell(item.id),
      sanitizeCsvCell(item.dbId || (item.syncStatus === 'synced' ? 'Synced' : 'Not in DB')),
      sanitizeCsvCell(item.syncStatus || (item.dbId ? 'synced' : 'local')),
      sanitizeCsvCell(item.type),
      sanitizeCsvCell(item.result),
      sanitizeCsvCell(item.details),
      sanitizeCsvCell(item.timestamp),
      sanitizeCsvCell(item.isFavorite ? 'Yes' : 'No'),
    ]);

    const csvContent = [headers.join(','), ...rows.map((r) => r.join(','))].join('\n');
    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.setAttribute('href', url);
    link.setAttribute('download', `retail_calculations_history_${new Date().toISOString().split('T')[0]}.csv`);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
    showNotification({
      id: 'export-csv',
      message: 'Exported calculations CSV',
      type: 'success',
      duration: 2200,
    });
  };

  // Export History to PDF Handler (All or Filtered Records)
  const handleDownloadAllPDF = (itemsToExport?: HistoryItem[]) => {
    const sourceItems = Array.isArray(itemsToExport) ? itemsToExport : history;
    if (sourceItems.length === 0) {
      triggerVibration('error');
      showNotification({
        id: 'export-pdf',
        message: 'No calculations to export',
        type: 'warning',
        duration: 2400,
      });
      return;
    }
    triggerVibration('success');
    void import('../lib/pdfExport').then(({ exportAllHistoryPDF }) =>
      exportAllHistoryPDF(sourceItems)
    );
    showNotification({
      id: 'export-pdf',
      message: 'Exported PDF report',
      type: 'success',
      duration: 2200,
    });
  };

  // Export Single History Item PDF Handler
  const handleDownloadSinglePDF = (item: HistoryItem) => {
    triggerVibration('click');
    void import('../lib/pdfExport').then(({ exportSingleItemPDF }) =>
      exportSingleItemPDF(item)
    );
    showNotification({
      id: 'export-pdf',
      message: 'Exported calculation PDF',
      type: 'success',
      duration: 2200,
    });
  };

  const calculateDiscount = () => {
    const price = safeEvaluate(originalPrice);
    const disc = safeEvaluate(discount);

    const priceInvalid = isNaN(price) || price <= 0 || originalPrice.trim() === '';
    const discInvalid = isNaN(disc) || disc < 0 || disc > 100 || discount.trim() === '';

    setDiscPriceErr(priceInvalid);
    setDiscErr(discInvalid);

    const computed = !priceInvalid && !discInvalid ? computeDiscount(price, disc) : null;
    if (computed) {
      triggerVibration('success');
      setDiscountSaved(computed.saved);
      setFinalPrice(computed.finalPrice);

      saveHistoryItem(
        'Discount',
        `Original Item Price: ${currency}${computed.originalPrice.toFixed(2)} | Discount Percentage: ${computed.discountPercent}%`,
        `Discounted Final Price: ${currency}${computed.finalPrice.toFixed(2)} | Total Savings: ${currency}${computed.saved.toFixed(2)} (${computed.discountPercent}% off)`,
        computed.saved
      );
    } else {
      triggerVibration('error');
    }
  };

  const calculateWeight = () => {
    const priceKg = safeEvaluate(pricePerKg);
    const priceKgInvalid = isNaN(priceKg) || priceKg <= 0 || pricePerKg.trim() === '';
    setWeightPriceErr(priceKgInvalid);

    if (weightMode === 'price') {
      const targetWt = safeEvaluate(targetWeight);
      const targetInvalid = isNaN(targetWt) || targetWt <= 0 || targetWeight.trim() === '';
      setWeightBudgetErr(false);
      setWeightTargetErr(targetInvalid);

      const computedCost =
        !priceKgInvalid && !targetInvalid
          ? computeWeightPrice(priceKg, targetWt, targetWeightUnit, unitSystem)
          : null;

      if (computedCost) {
        triggerVibration('success');
        setQuantityGrams(null);
        setCalculatedWeightPrice(computedCost.totalCost);
        const unitLabel = computedCost.unitSystem === 'imperial' ? 'lb' : 'kg';
        saveHistoryItem(
          'Weight',
          `Price Rate: ${currency}${computedCost.pricePerUnit.toFixed(2)} / ${unitLabel} | Target Weight: ${computedCost.formattedWeight}`,
          `Price = ${currency}${computedCost.totalCost.toFixed(2)}`
        );
      } else {
        triggerVibration('error');
      }
      return;
    }

    const bdgt = safeEvaluate(budget);
    const budgetInvalid = isNaN(bdgt) || bdgt <= 0 || budget.trim() === '';
    setWeightTargetErr(false);
    setWeightBudgetErr(budgetInvalid);

    const computed =
      !priceKgInvalid && !budgetInvalid
        ? computeWeightQuantity(priceKg, bdgt, unitSystem)
        : null;

    if (computed) {
      triggerVibration('success');
      setCalculatedWeightPrice(null);
      setQuantityGrams(computed.quantityBaseUnit);
      const unitLabel = computed.unitSystem === 'imperial' ? 'lb' : 'kg';
      saveHistoryItem(
        'Weight',
        `Price Rate: ${currency}${computed.pricePerUnit.toFixed(2)} / ${unitLabel} | Shopping Budget: ${currency}${computed.budget.toFixed(2)}`,
        `Quantity = ${computed.formattedQty}`
      );
    } else {
      triggerVibration('error');
    }
  };

  const calculateUnit = () => {
    const input = safeEvaluate(unitInput);
    const isErr = isNaN(input) || unitInput.trim() === '';
    setUnitInputErr(isErr);

    const converted = !isErr
      ? convertRetailUnit(input, unitType as RetailUnitConversionType)
      : null;
    if (converted) {
      triggerVibration('success');
      setUnitResult(converted.formattedResult);
      saveHistoryItem('Unit', converted.details, `Converted Result: ${converted.formattedResult}`);
    } else {
      triggerVibration('error');
    }
  };

  const resetDiscount = () => {
    triggerVibration('reset');
    setOriginalPrice('');
    setDiscount('');
    setFinalPrice(null);
    setDiscountSaved(null);
    setDiscPriceErr(false);
    setDiscErr(false);
  };

  const resetWeight = () => {
    triggerVibration('reset');
    setPricePerKg('');
    setBudget('');
    setTargetWeight('');
    setQuantityGrams(null);
    setCalculatedWeightPrice(null);
    setWeightPriceErr(false);
    setWeightBudgetErr(false);
    setWeightTargetErr(false);
  };

  const resetUnit = () => {
    triggerVibration('reset');
    setUnitInput('');
    setUnitResult(null);
    setUnitInputErr(false);
  };

  const handleRequestDeleteItem = (item: HistoryItem, e?: React.MouseEvent) => {
    if (e) e.stopPropagation();
    triggerVibration('click');
    setDeleteConfirmTarget({ type: 'single', item });
  };

  const handleRequestDeleteBatch = (items: HistoryItem[]) => {
    if (!items || items.length === 0) return;
    triggerVibration('click');
    if (items.length === 1) {
      setDeleteConfirmTarget({ type: 'single', item: items[0] });
    } else {
      setDeleteConfirmTarget({ type: 'batch', items });
    }
  };

  const handleRequestClearHistory = () => {
    triggerVibration('click');
    setDeleteConfirmTarget({ type: 'all' });
  };

  const executeDeleteBatchHistoryItems = (itemsToDelete: HistoryItem[]) => {
    triggerVibration('reset');
    const userId = currentUser?.id;
    let updated = [...history];
    for (const itemToDelete of itemsToDelete) {
      updated = deleteCalculationHistoryItem(itemToDelete, userId);
    }
    setHistory(updated);
    refreshLocalStorageSnapshot(userId);
    setDeleteConfirmTarget(null);
    showNotification({
      id: 'history-delete',
      message: `Deleted ${itemsToDelete.length} calculation${itemsToDelete.length === 1 ? '' : 's'}`,
      type: 'success',
      duration: 2200,
    });

    if (currentUser) {
      const activeUserId = currentUser.id;
      void (async () => {
        for (const itemToDelete of itemsToDelete) {
          const delOpKey = `delete_calculation:${itemToDelete.dbId || itemToDelete.id}`;
          enqueueCalculationOfflineSync(
            {
              opKey: delOpKey,
              type: 'delete_calculation',
              deletePayload: {
                id: itemToDelete.id,
                dbId: itemToDelete.dbId,
                details: itemToDelete.details,
                result: itemToDelete.result,
                type: itemToDelete.type,
              },
            },
            activeUserId
          );

          if (navigator.onLine) {
            let directDeleted = false;
            try {
              const supabase = createClient();
              if (itemToDelete.dbId) {
                const numId = parseInt(itemToDelete.dbId.toString(), 10);
                if (!isNaN(numId)) {
                  await supabase.from('calculations').delete().eq('user_id', activeUserId).eq('id', numId);
                }
                await supabase.from('calculations').delete().eq('user_id', activeUserId).eq('id', itemToDelete.dbId);
              }
              if (itemToDelete.details && itemToDelete.result) {
                await supabase
                  .from('calculations')
                  .delete()
                  .eq('user_id', activeUserId)
                  .eq('details', itemToDelete.details)
                  .eq('result', itemToDelete.result);
              }
              directDeleted = true;
            } catch (sErr) {
              console.warn('Direct client batch deletion notice:', sErr);
            }

            if (directDeleted) {
              clearCalculationOfflineOp(delOpKey, activeUserId);
            }
          }
        }
      })();
    }
  };

  const executeDeleteHistoryItem = (itemToDelete: HistoryItem, silent: boolean = false) => {
    triggerVibration(silent ? 'success' : 'reset');
    const userId = currentUser?.id;
    const updated = deleteCalculationHistoryItem(itemToDelete, userId);
    setHistory(updated);
    refreshLocalStorageSnapshot(userId);
    if (!silent) {
      setDeleteConfirmTarget(null);
      showNotification({
        id: 'history-delete',
        message: 'Calculation deleted',
        type: 'success',
        duration: 2200,
      });
    }

    if (currentUser) {
      const activeUserId = currentUser.id;
      void (async () => {
        const delOpKey = `delete_calculation:${itemToDelete.dbId || itemToDelete.id}`;
        enqueueCalculationOfflineSync(
          {
            opKey: delOpKey,
            type: 'delete_calculation',
            deletePayload: {
              id: itemToDelete.id,
              dbId: itemToDelete.dbId,
              details: itemToDelete.details,
              result: itemToDelete.result,
              type: itemToDelete.type,
            },
          },
          activeUserId
        );

        if (navigator.onLine) {
          let directDeleted = false;
          try {
            const supabase = createClient();
            if (itemToDelete.dbId) {
              const numId = parseInt(itemToDelete.dbId.toString(), 10);
              if (!isNaN(numId)) {
                await supabase.from('calculations').delete().eq('user_id', activeUserId).eq('id', numId);
              }
              await supabase.from('calculations').delete().eq('user_id', activeUserId).eq('id', itemToDelete.dbId);
            }
            if (itemToDelete.details && itemToDelete.result) {
              await supabase
                .from('calculations')
                .delete()
                .eq('user_id', activeUserId)
                .eq('details', itemToDelete.details)
                .eq('result', itemToDelete.result);
            }
            directDeleted = true;
          } catch (sErr) {
            console.warn('Direct client deletion notice:', sErr);
          }

          try {
            const supabase = createClient();
            const { data: { session } } = await supabase.auth.getSession();
            const headers: Record<string, string> = {
              'Content-Type': 'application/json',
              'x-user-id': activeUserId,
            };
            if (session?.access_token) {
              headers['Authorization'] = `Bearer ${session.access_token}`;
            }
            await fetch('/api/calculations', {
              method: 'DELETE',
              headers,
              body: JSON.stringify({
                id: itemToDelete.dbId || itemToDelete.id,
                details: itemToDelete.details,
                result: itemToDelete.result,
                type: itemToDelete.type,
              }),
            });
            directDeleted = true;
          } catch (err) {
            console.warn('Note on deleting calculation from cloud database:', err);
          }

          if (directDeleted) {
            clearCalculationOfflineOp(delOpKey, activeUserId);
          }
        }

        try {
          const supabase = createClient();
          await supabase.auth.updateUser({
            data: {
              calculation_history: [],
            },
          });
        } catch (err) {
          console.warn('Note on updating user metadata after deletion:', err);
        }

        if (typeof window !== 'undefined') {
          const storedUser = localStorage.getItem('retail_calc_auth_user');
          if (storedUser) {
            try {
              const parsed = JSON.parse(storedUser);
              parsed.user_metadata = {
                ...(parsed.user_metadata || {}),
                calculation_history: [],
              };
              localStorage.setItem('retail_calc_auth_user', JSON.stringify(parsed));
            } catch {}
          }
        }
      })();
    }
  };

  const executeClearAllHistory = () => {
    triggerVibration('reset');
    const userId = currentUser?.id;
    setHistory(clearCalculationHistory(userId));
    refreshLocalStorageSnapshot(userId);
    setDeleteConfirmTarget(null);
    showNotification({
      id: 'history-delete',
      message: 'Calculation history cleared',
      type: 'success',
      duration: 2200,
    });

    if (currentUser) {
      const activeUserId = currentUser.id;
      void (async () => {
        enqueueCalculationOfflineSync(
          {
            opKey: 'delete_calculation:all',
            type: 'delete_calculation',
            deletePayload: {
              id: 'all',
              all: true,
            },
          },
          activeUserId
        );

        if (navigator.onLine) {
          let directCleared = false;
          try {
            const supabase = createClient();
            await supabase.from('calculations').delete().eq('user_id', activeUserId);
            directCleared = true;
          } catch (sErr) {
            console.warn('Direct client clear notice:', sErr);
          }

          try {
            const supabase = createClient();
            const { data: { session } } = await supabase.auth.getSession();
            const headers: Record<string, string> = {
              'x-user-id': activeUserId,
            };
            if (session?.access_token) {
              headers['Authorization'] = `Bearer ${session.access_token}`;
            }
            await fetch('/api/calculations?all=true', {
              method: 'DELETE',
              headers,
            });
            directCleared = true;
          } catch (err) {
            console.warn('Note on clearing calculations in database:', err);
          }

          if (directCleared) {
            clearCalculationOfflineOp('delete_calculation:all', activeUserId);
          }
        }

        try {
          const supabase = createClient();
          await supabase.auth.updateUser({
            data: {
              calculation_history: [],
            },
          });
        } catch (err) {
          console.warn('Note on clearing user metadata history:', err);
        }

        if (typeof window !== 'undefined') {
          const storedUser = localStorage.getItem('retail_calc_auth_user');
          if (storedUser) {
            try {
              const parsed = JSON.parse(storedUser);
              parsed.user_metadata = {
                ...(parsed.user_metadata || {}),
                calculation_history: [],
              };
              localStorage.setItem('retail_calc_auth_user', JSON.stringify(parsed));
            } catch {}
          }
        }
      })();
    }
  };

  const renderDiscountCard = (isGrid = false) => (
    <div data-glass="surface" className={`w-full min-w-0 bg-white/60 rounded-3xl p-5 sm:p-6 shadow-[0_8px_30px_rgb(0,0,0,0.04)] border border-white/80 relative overflow-hidden flex flex-col justify-between ${isGrid ? 'h-full' : 'max-w-2xl lg:max-w-4xl mx-auto lg:p-7'}`}>
      <div className="absolute top-0 right-0 w-36 h-36 bg-sky-500/18 rounded-bl-full -mr-10 -mt-10 z-0 pointer-events-none"></div>
      <div className="relative z-10 flex items-center justify-between mb-4">
        <div className="flex items-center space-x-3">
          <div className="w-10 h-10 rounded-xl bg-gradient-to-br from-sky-500 to-blue-600 flex items-center justify-center text-white shadow-md shadow-sky-500/30">
            <Percent className="w-5 h-5" />
          </div>
          <div>
            <h2 className="font-bold text-lg text-slate-800 leading-tight">Discount Calculator</h2>
            <p className="text-xs text-slate-600">Calculate net price and total amount saved</p>
          </div>
        </div>
      </div>

      <div className="space-y-4">
        <div className="grid grid-cols-1 min-[360px]:grid-cols-2 gap-3 sm:gap-4">
          <div className="min-w-0">
            <label className="block text-xs font-semibold text-slate-500 uppercase tracking-wider mb-2 flex justify-between items-center">
              <span>Original Price</span>
              {discPriceErr && (
                <span className="text-red-500 text-[10px] lowercase font-semibold flex items-center gap-1">
                  <AlertCircle className="w-3 h-3" /> invalid
                </span>
              )}
            </label>
            <motion.div
              animate={discPriceErr ? { x: [-4, 4, -4, 4, 0] } : {}}
              transition={{ duration: 0.3 }}
              className="relative"
            >
              <span className="absolute left-4 top-1/2 -translate-y-1/2 text-sky-600 font-bold">
                {currency}
              </span>
              <input
                type="text"
                inputMode="decimal"
                maxLength={UI_INPUT_LIMITS.calcAmountDigits + 1}
                value={originalPrice}
                onChange={(e) => {
                  setOriginalPrice(clampDecimal(e.target.value, UI_INPUT_LIMITS.calcAmountDigits));
                  if (discPriceErr) setDiscPriceErr(false);
                }}
                onPaste={(e) =>
                  handleClampedPaste(
                    e,
                    originalPrice,
                    (raw) => clampDecimal(raw, UI_INPUT_LIMITS.calcAmountDigits),
                    (next) => {
                      setOriginalPrice(next);
                      if (discPriceErr) setDiscPriceErr(false);
                    }
                  )
                }
                className={`w-full border rounded-2xl py-3.5 pl-8 pr-4 font-semibold text-slate-800 focus:ring-2 transition-all outline-none ${
                  discPriceErr
                    ? 'bg-red-50/50 border-red-300 focus:ring-red-100 text-red-900'
                    : 'bg-slate-50 border-none focus:ring-sky-200'
                }`}
                placeholder="0"
              />
            </motion.div>
            {discPriceErr && (
              <p className="text-[10px] text-red-500 font-medium mt-1">Enter a price &gt; 0</p>
            )}
          </div>
          <div className="min-w-0">
            <label className="block text-xs font-semibold text-slate-500 uppercase tracking-wider mb-2 flex justify-between items-center">
              <span>Discount %</span>
              {discErr && (
                <span className="text-red-500 text-[10px] lowercase font-semibold flex items-center gap-1">
                  <AlertCircle className="w-3 h-3" /> invalid
                </span>
              )}
            </label>
            <motion.div
              animate={discErr ? { x: [-4, 4, -4, 4, 0] } : {}}
              transition={{ duration: 0.3 }}
              className="relative"
            >
              <input
                type="text"
                inputMode="decimal"
                maxLength={UI_INPUT_LIMITS.calcPercentDigits + 1}
                value={discount}
                onChange={(e) => {
                  setDiscount(clampDecimal(e.target.value, UI_INPUT_LIMITS.calcPercentDigits));
                  if (discErr) setDiscErr(false);
                }}
                onPaste={(e) =>
                  handleClampedPaste(
                    e,
                    discount,
                    (raw) => clampDecimal(raw, UI_INPUT_LIMITS.calcPercentDigits),
                    (next) => {
                      setDiscount(next);
                      if (discErr) setDiscErr(false);
                    }
                  )
                }
                className={`w-full border rounded-2xl py-3.5 px-4 font-semibold text-slate-800 focus:ring-2 transition-all outline-none ${
                  discErr
                    ? 'bg-red-50/50 border-red-300 focus:ring-red-100 text-red-900'
                    : 'bg-slate-50 border-none focus:ring-sky-200'
                }`}
                placeholder="0"
              />
              <span className="absolute right-4 top-1/2 -translate-y-1/2 text-sky-600 font-bold">
                %
              </span>
            </motion.div>
            {discErr && (
              <p className="text-[10px] text-red-500 font-medium mt-1">Enter 0-100%</p>
            )}
          </div>
        </div>

        {/* Quick discount percentage presets */}
        <div>
          <span className="text-[10px] font-bold text-slate-400 uppercase tracking-wider block mb-1.5">
            Quick Presets:
          </span>
          <div className="flex flex-wrap gap-1.5">
            {['5', '10', '15', '20', '25', '30', '50'].map((pct) => (
              <button
                key={pct}
                type="button"
                onClick={() => {
                  setDiscount(pct);
                  if (discErr) setDiscErr(false);
                  triggerVibration('click');
                }}
                className={`px-2.5 py-1 rounded-xl text-xs font-bold transition-all cursor-pointer ${
                  discount === pct
                    ? 'bg-gradient-to-r from-sky-500 to-blue-600 text-white shadow-sm shadow-sky-500/25'
                    : 'bg-sky-50 hover:bg-sky-100 text-sky-800 border border-sky-200/70'
                }`}
              >
                {pct}%
              </button>
            ))}
          </div>
        </div>

        <div className="flex gap-3 pt-2">
          <button
            onClick={calculateDiscount}
            className="flex-1 bg-gradient-to-r from-sky-500 to-blue-600 hover:from-sky-600 hover:to-blue-700 text-white font-bold py-3.5 rounded-2xl transition-all shadow-lg shadow-sky-500/30 active:scale-[0.98] cursor-pointer"
          >
            Calculate Discount
          </button>
          <button
            onClick={resetDiscount}
            className="w-14 flex items-center justify-center bg-slate-100 hover:bg-slate-200 text-slate-600 rounded-2xl transition-colors cursor-pointer"
            aria-label="Reset discount calculator"
          >
            <RotateCcw className="w-5 h-5" />
          </button>
        </div>

        <AnimatePresence>
          {finalPrice !== null && (
            <motion.div
              initial={{ opacity: 0, height: 0 }}
              animate={{ opacity: 1, height: 'auto' }}
              exit={{ opacity: 0, height: 0 }}
              className="pt-4 border-t border-slate-100 mt-4 overflow-hidden"
            >
              <div
                data-glass="panel"
                data-component-panel="completed"
                data-panel-tone="emerald"
                className="bg-emerald-100/85 rounded-2xl p-4 flex justify-between items-center border border-emerald-300 shadow-2xs"
              >
                <div>
                  <p className="text-emerald-800 text-xs font-bold uppercase tracking-wider mb-1">
                    Final Price
                  </p>
                  <p className="text-2xl font-black text-emerald-700">
                    {currency}
                    {finalPrice.toFixed(2)}
                  </p>
                </div>
                <div className="text-right">
                  <p className="text-emerald-800 text-xs font-bold uppercase tracking-wider mb-1">
                    You Save
                  </p>
                  <p className="text-lg font-bold text-emerald-600">
                    {currency}
                    {discountSaved?.toFixed(2)}
                  </p>
                </div>
              </div>
            </motion.div>
          )}
        </AnimatePresence>
      </div>
    </div>
  );

  const renderWeightCard = (isGrid = false) => (
    <div data-glass="surface" className={`w-full min-w-0 bg-white/60 rounded-3xl p-5 sm:p-6 shadow-[0_8px_30px_rgb(0,0,0,0.04)] border border-white/80 relative overflow-hidden flex flex-col justify-between ${isGrid ? 'h-full' : 'max-w-2xl lg:max-w-4xl mx-auto lg:p-7'}`}>
      <div className="absolute top-0 right-0 w-36 h-36 bg-orange-500/16 rounded-bl-full -mr-10 -mt-10 z-0 pointer-events-none"></div>
      <div className="relative z-10 flex items-center justify-between mb-4">
        <div className="flex items-center space-x-3">
          <div className="w-10 h-10 rounded-xl bg-gradient-to-br from-orange-500 to-amber-500 flex items-center justify-center text-white shadow-md shadow-orange-500/30">
            <Scale className="w-5 h-5" />
          </div>
          <div>
            <h2 className="font-bold text-lg text-slate-800 leading-tight">Price by Weight</h2>
            <p className="text-xs text-slate-600">
              {weightMode === 'quantity'
                ? `Calculate quantity based on price per ${unitSystem === 'imperial' ? 'lb' : 'kg'} and budget`
                : `Calculate total cost based on price per ${unitSystem === 'imperial' ? 'lb' : 'kg'} and target weight`}
            </p>
          </div>
        </div>
      </div>

      <div className="space-y-4">
        <div>
          <label className="block text-xs font-semibold text-slate-500 uppercase tracking-wider mb-2 flex justify-between items-center">
            <span>Price per {unitSystem === 'imperial' ? 'Lb' : 'Kg'}</span>
            {weightPriceErr && (
              <span className="text-red-500 text-[10px] lowercase font-semibold flex items-center gap-1">
                <AlertCircle className="w-3 h-3" /> invalid
              </span>
            )}
          </label>
          <motion.div
            animate={weightPriceErr ? { x: [-4, 4, -4, 4, 0] } : {}}
            transition={{ duration: 0.3 }}
            className="relative"
          >
            <span className="absolute left-4 top-1/2 -translate-y-1/2 text-orange-600 font-bold">
              {currency}
            </span>
            <input
              type="text"
              inputMode="decimal"
              maxLength={UI_INPUT_LIMITS.calcAmountDigits + 1}
              value={pricePerKg}
              onChange={(e) => {
                setPricePerKg(clampDecimal(e.target.value, UI_INPUT_LIMITS.calcAmountDigits));
                if (weightPriceErr) setWeightPriceErr(false);
              }}
              onPaste={(e) =>
                handleClampedPaste(
                  e,
                  pricePerKg,
                  (raw) => clampDecimal(raw, UI_INPUT_LIMITS.calcAmountDigits),
                  (next) => {
                    setPricePerKg(next);
                    if (weightPriceErr) setWeightPriceErr(false);
                  }
                )
              }
              className={`w-full border rounded-2xl py-3.5 pl-8 pr-4 font-semibold text-slate-800 focus:ring-2 transition-all outline-none ${
                weightPriceErr
                  ? 'bg-red-50/50 border-red-300 focus:ring-red-100 text-red-900'
                  : 'bg-slate-50 border-none focus:ring-orange-200'
              }`}
              placeholder="0"
            />
          </motion.div>
          {weightPriceErr && (
            <p className="text-[10px] text-red-500 font-medium mt-1">Enter a price &gt; 0</p>
          )}
        </div>

        <div className="flex flex-col min-[380px]:flex-row gap-3 items-stretch min-[380px]:items-start">
          <div className="flex-1 min-w-0">
            {weightMode === 'quantity' ? (
              <>
                <label className="block text-xs font-semibold text-slate-500 uppercase tracking-wider mb-2 flex justify-between items-center gap-1">
                  <span className="truncate">Your Budget</span>
                  {weightBudgetErr && (
                    <span className="text-red-500 text-[10px] lowercase font-semibold flex items-center gap-1 shrink-0">
                      <AlertCircle className="w-3 h-3" /> invalid
                    </span>
                  )}
                </label>
                <motion.div
                  animate={weightBudgetErr ? { x: [-4, 4, -4, 4, 0] } : {}}
                  transition={{ duration: 0.3 }}
                  className="relative"
                >
                  <span className="absolute left-4 top-1/2 -translate-y-1/2 text-orange-600 font-bold">
                    {currency}
                  </span>
                  <input
                    type="text"
                    inputMode="decimal"
                    maxLength={UI_INPUT_LIMITS.calcAmountDigits + 1}
                    value={budget}
                    onChange={(e) => {
                      setBudget(clampDecimal(e.target.value, UI_INPUT_LIMITS.calcAmountDigits));
                      if (weightBudgetErr) setWeightBudgetErr(false);
                    }}
                    onPaste={(e) =>
                      handleClampedPaste(
                        e,
                        budget,
                        (raw) => clampDecimal(raw, UI_INPUT_LIMITS.calcAmountDigits),
                        (next) => {
                          setBudget(next);
                          if (weightBudgetErr) setWeightBudgetErr(false);
                        }
                      )
                    }
                    className={`w-full border rounded-2xl py-3.5 pl-8 pr-4 font-semibold text-slate-800 focus:ring-2 transition-all outline-none ${
                      weightBudgetErr
                        ? 'bg-red-50/50 border-red-300 focus:ring-red-100 text-red-900'
                        : 'bg-slate-50 border-none focus:ring-orange-200'
                    }`}
                    placeholder="0"
                  />
                </motion.div>
                {weightBudgetErr && (
                  <p className="text-[10px] text-red-500 font-medium mt-1">Enter budget &gt; 0</p>
                )}
              </>
            ) : (
              <>
                <label className="block text-xs font-semibold text-slate-500 uppercase tracking-wider mb-2 flex justify-between items-center gap-1">
                  <span className="truncate">Target Weight</span>
                  {weightTargetErr && (
                    <span className="text-red-500 text-[10px] lowercase font-semibold flex items-center gap-1 shrink-0">
                      <AlertCircle className="w-3 h-3" /> invalid
                    </span>
                  )}
                </label>
                <motion.div
                  animate={weightTargetErr ? { x: [-4, 4, -4, 4, 0] } : {}}
                  transition={{ duration: 0.3 }}
                  className="relative flex items-center"
                >
                  <input
                    type="text"
                    inputMode="decimal"
                    maxLength={UI_INPUT_LIMITS.calcAmountDigits + 1}
                    value={targetWeight}
                    onChange={(e) => {
                      setTargetWeight(clampDecimal(e.target.value, UI_INPUT_LIMITS.calcAmountDigits));
                      if (weightTargetErr) setWeightTargetErr(false);
                    }}
                    onPaste={(e) =>
                      handleClampedPaste(
                        e,
                        targetWeight,
                        (raw) => clampDecimal(raw, UI_INPUT_LIMITS.calcAmountDigits),
                        (next) => {
                          setTargetWeight(next);
                          if (weightTargetErr) setWeightTargetErr(false);
                        }
                      )
                    }
                    className={`w-full border rounded-2xl py-3.5 pl-4 pr-16 font-semibold text-slate-800 focus:ring-2 transition-all outline-none ${
                      weightTargetErr
                        ? 'bg-red-50/50 border-red-300 focus:ring-red-100 text-red-900'
                        : 'bg-slate-50 border-none focus:ring-orange-200'
                    }`}
                    placeholder="0"
                  />
                  <select
                    aria-label="Target weight unit"
                    value={targetWeightUnit}
                    onChange={(e) => {
                      setTargetWeightUnit(e.target.value as WeightTargetUnit);
                      setCalculatedWeightPrice(null);
                    }}
                    className="absolute right-1.5 top-1/2 -translate-y-1/2 bg-white border border-slate-200/80 rounded-xl px-2 py-1.5 text-xs font-bold text-slate-700 focus:outline-none focus:ring-2 focus:ring-orange-200 cursor-pointer"
                  >
                    <option value="kg">kg</option>
                    <option value="g">g</option>
                    <option value="lb">lb</option>
                    <option value="oz">oz</option>
                  </select>
                </motion.div>
                {weightTargetErr && (
                  <p className="text-[10px] text-red-500 font-medium mt-1">Enter weight &gt; 0</p>
                )}
              </>
            )}
          </div>

          <div className="w-full min-[380px]:w-[44%] sm:w-44 shrink-0 min-w-0">
            <label
              htmlFor={isGrid ? 'weight-mode-grid' : 'weight-mode-single'}
              className="block text-xs font-semibold text-slate-500 uppercase tracking-wider mb-2 truncate"
            >
              Mode
            </label>
            <div className="relative">
              <select
                id={isGrid ? 'weight-mode-grid' : 'weight-mode-single'}
                aria-label="Price by weight calculation mode"
                value={weightMode}
                onChange={(e) => {
                  const nextMode = e.target.value as 'quantity' | 'price';
                  setWeightMode(nextMode);
                  setQuantityGrams(null);
                  setCalculatedWeightPrice(null);
                  setWeightBudgetErr(false);
                  setWeightTargetErr(false);
                  triggerVibration('click');
                }}
                className="w-full bg-slate-50 border-none rounded-2xl py-3.5 pl-3.5 pr-8 text-xs sm:text-sm font-semibold text-slate-800 focus:ring-2 focus:ring-orange-200 appearance-none cursor-pointer outline-none"
              >
                <option value="quantity">Qty for Budget</option>
                <option value="price">Cost for Weight</option>
              </select>
              <ChevronDown className="w-4 h-4 text-slate-400 pointer-events-none absolute right-2.5 top-1/2 -translate-y-1/2" />
            </div>
          </div>
        </div>

        <div className="flex gap-3 pt-2">
          <button
            onClick={calculateWeight}
            className="flex-1 bg-gradient-to-r from-orange-500 via-orange-600 to-amber-500 hover:from-orange-600 hover:to-amber-600 text-white font-bold py-3.5 rounded-2xl transition-all shadow-lg shadow-orange-500/30 active:scale-[0.98] cursor-pointer"
          >
            {weightMode === 'quantity' ? 'Calculate Quantity' : 'Calculate Price'}
          </button>
          <button
            onClick={resetWeight}
            className="w-14 flex items-center justify-center bg-slate-100 hover:bg-slate-200 text-slate-600 rounded-2xl transition-colors cursor-pointer"
            aria-label="Reset weight calculator"
          >
            <RotateCcw className="w-5 h-5" />
          </button>
        </div>

        <AnimatePresence>
          {weightMode === 'quantity' && quantityGrams !== null && (
            <motion.div
              initial={{ opacity: 0, height: 0 }}
              animate={{ opacity: 1, height: 'auto' }}
              exit={{ opacity: 0, height: 0 }}
              className="pt-4 border-t border-slate-100 mt-4 overflow-hidden"
            >
              <div
                data-glass="panel"
                data-component-panel="completed"
                data-panel-tone="orange"
                className="bg-orange-100/85 rounded-2xl p-4 flex justify-between items-center border border-orange-300 shadow-2xs"
              >
                <div>
                  <p className="text-orange-800 text-xs font-bold uppercase tracking-wider mb-1">
                    You Receive
                  </p>
                  <p className="text-2xl font-black text-orange-600">
                    {unitSystem === 'imperial'
                      ? quantityGrams >= 16
                        ? `${(quantityGrams / 16).toFixed(2)} lb`
                        : `${quantityGrams.toFixed(1)} oz`
                      : quantityGrams >= 1000
                      ? `${(quantityGrams / 1000).toFixed(2)} kg`
                      : `${quantityGrams.toFixed(0)} g`}
                  </p>
                </div>
              </div>
            </motion.div>
          )}
          {weightMode === 'price' && calculatedWeightPrice !== null && (
            <motion.div
              initial={{ opacity: 0, height: 0 }}
              animate={{ opacity: 1, height: 'auto' }}
              exit={{ opacity: 0, height: 0 }}
              className="pt-4 border-t border-slate-100 mt-4 overflow-hidden"
            >
              <div
                data-glass="panel"
                data-component-panel="completed"
                data-panel-tone="orange"
                className="bg-orange-100/85 rounded-2xl p-4 flex justify-between items-center border border-orange-300 shadow-2xs"
              >
                <div>
                  <p className="text-orange-800 text-xs font-bold uppercase tracking-wider mb-1">
                    Total Cost
                  </p>
                  <p className="text-2xl font-black text-orange-600">
                    {currency}
                    {calculatedWeightPrice.toFixed(2)}
                  </p>
                </div>
                <div className="text-right">
                  <p className="text-orange-800 text-xs font-bold uppercase tracking-wider mb-1">
                    Target Weight
                  </p>
                  <p className="text-sm font-bold text-orange-700">
                    {targetWeight.trim()} {targetWeightUnit}
                  </p>
                </div>
              </div>
            </motion.div>
          )}
        </AnimatePresence>
      </div>
    </div>
  );

  const renderUnitCard = (isGrid = false) => (
    <div data-glass="surface" className={`w-full min-w-0 bg-white/60 rounded-3xl p-5 sm:p-6 shadow-[0_8px_30px_rgb(0,0,0,0.04)] border border-white/80 relative overflow-hidden flex flex-col justify-between ${isGrid ? 'h-full' : 'max-w-2xl lg:max-w-4xl mx-auto lg:p-7'}`}>
      <div className="absolute top-0 right-0 w-36 h-36 bg-purple-500/16 rounded-bl-full -mr-10 -mt-10 z-0 pointer-events-none"></div>
      <div className="relative z-10 flex items-center justify-between mb-4">
        <div className="flex items-center space-x-3">
          <div className="w-10 h-10 rounded-xl bg-gradient-to-br from-violet-500 to-purple-600 flex items-center justify-center text-white shadow-md shadow-purple-500/30">
            <ArrowRightLeft className="w-5 h-5" />
          </div>
          <div>
            <h2 className="font-bold text-lg text-slate-800 leading-tight">Unit Converter</h2>
            <p className="text-xs text-slate-600">Convert between grams, kilograms, milliliters & liters</p>
          </div>
        </div>
      </div>

      <div className="space-y-4">
        <div className="flex flex-col min-[380px]:flex-row gap-3 sm:gap-4 items-stretch min-[380px]:items-end">
          <div className="flex-1 min-w-0">
            <label className="block text-xs font-semibold text-slate-500 uppercase tracking-wider mb-2 flex justify-between items-center">
              <span>Value</span>
              {unitInputErr && (
                <span className="text-red-500 text-[10px] lowercase font-semibold flex items-center gap-1">
                  <AlertCircle className="w-3 h-3" /> invalid
                </span>
              )}
            </label>
            <motion.div
              animate={unitInputErr ? { x: [-4, 4, -4, 4, 0] } : {}}
              transition={{ duration: 0.3 }}
            >
              <input
                type="text"
                inputMode="decimal"
                maxLength={UI_INPUT_LIMITS.calcAmountDigits + 1}
                value={unitInput}
                onChange={(e) => {
                  setUnitInput(clampDecimal(e.target.value, UI_INPUT_LIMITS.calcAmountDigits));
                  if (unitInputErr) setUnitInputErr(false);
                }}
                onPaste={(e) =>
                  handleClampedPaste(
                    e,
                    unitInput,
                    (raw) => clampDecimal(raw, UI_INPUT_LIMITS.calcAmountDigits),
                    (next) => {
                      setUnitInput(next);
                      if (unitInputErr) setUnitInputErr(false);
                    }
                  )
                }
                className={`w-full border rounded-2xl py-3.5 px-4 font-semibold text-slate-800 focus:ring-2 transition-all outline-none ${
                  unitInputErr
                    ? 'bg-red-50/50 border-red-300 focus:ring-red-100 text-red-900'
                    : 'bg-slate-50 border-none focus:ring-purple-200'
                }`}
                placeholder="0"
              />
            </motion.div>
            {unitInputErr && (
              <p className="text-[10px] text-red-500 font-medium mt-1">Enter a valid number</p>
            )}
          </div>
          <div className="flex-1 min-w-0">
            <label className="block text-xs font-semibold text-slate-500 uppercase tracking-wider mb-2">
              Conversion Type
            </label>
            <select
              value={unitType}
              onChange={(e) => setUnitType(e.target.value)}
              className="w-full bg-slate-50 border-none rounded-2xl py-3.5 px-4 font-semibold text-slate-800 focus:ring-2 focus:ring-purple-200 appearance-none cursor-pointer"
            >
              <option value="g_to_kg">Grams to Kg</option>
              <option value="kg_to_g">Kg to Grams</option>
              <option value="ml_to_l">mL to Liters</option>
              <option value="l_to_ml">Liters to mL</option>
              <option value="lb_to_kg">Pounds (lb) to Kg</option>
              <option value="kg_to_lb">Kg to Pounds (lb)</option>
              <option value="oz_to_g">Ounces (oz) to Grams</option>
              <option value="ft_to_m">Feet (ft) to Meters (m)</option>
              <option value="m_to_ft">Meters (m) to Feet (ft)</option>
              <option value="floz_to_ml">Fluid Oz to mL</option>
            </select>
          </div>
        </div>

        <div className="flex gap-3 pt-2">
          <button
            onClick={calculateUnit}
            className="flex-1 bg-gradient-to-r from-violet-600 to-purple-600 hover:from-violet-700 hover:to-purple-700 text-white font-bold py-3.5 rounded-2xl transition-all shadow-lg shadow-purple-500/30 active:scale-[0.98] cursor-pointer"
          >
            Convert Unit
          </button>
          <button
            onClick={resetUnit}
            className="w-14 flex items-center justify-center bg-slate-100 hover:bg-slate-200 text-slate-600 rounded-2xl transition-colors cursor-pointer"
            aria-label="Reset unit converter"
          >
            <RotateCcw className="w-5 h-5" />
          </button>
        </div>

        <AnimatePresence>
          {unitResult !== null && (
            <motion.div
              initial={{ opacity: 0, height: 0 }}
              animate={{ opacity: 1, height: 'auto' }}
              exit={{ opacity: 0, height: 0 }}
              className="pt-4 border-t border-slate-100 mt-4 overflow-hidden"
            >
              <div
                data-glass="panel"
                data-component-panel="completed"
                data-panel-tone="purple"
                className="bg-purple-100/85 rounded-2xl p-4 flex justify-between items-center border border-purple-300 shadow-2xs"
              >
                <div>
                  <p className="text-purple-800 text-xs font-bold uppercase tracking-wider mb-1">
                    Converted Result
                  </p>
                  <p className="text-2xl font-black text-purple-700">{unitResult}</p>
                </div>
              </div>
            </motion.div>
          )}
        </AnimatePresence>
      </div>
    </div>
  );

  return (
    <div
      data-edge-view="true"
      data-viewport={viewportBreakpoint}
      className="min-h-[100dvh] w-full max-w-full min-w-0 bg-transparent text-slate-800 flex flex-col font-sans antialiased m-0 p-0 overflow-x-clip overflow-y-visible"
    >
      <div
        data-edge-view="true"
        className="mobile-edge-shell w-full max-w-full min-w-0 relative flex-1 flex flex-col min-h-[100dvh] m-0 p-0 overflow-x-clip overflow-y-visible"
      >
        {/* Global Auth & Session Modal Manager (stays mounted across Home and all secondary screens) */}
        <AuthHeader
          headless
          openSignal={profileOpenSignal}
          closeSignal={profileCloseSignal}
          requestedAuthTab={requestedAuthTab}
          signOutSignal={signOutSignal}
          isSignOutConfirmOpen={showSignOutConfirm}
          onRequestSignOut={() => setShowSignOutConfirm(true)}
          onSyncHistory={handleSyncFromCloudSql}
          onUserChanged={handleUserChanged}
          onModalOpenChange={(isOpen) => {
            setIsAuthModalOpen(isOpen);
          }}
        />

        {/* Startup Loading Screen Overlay: GPU-composited orbital spinner & seamless handoff from update loading screen */}
        <AnimatePresence>
          {showStartupSplash && (
            <motion.div
              key="calcmax-startup-overlay"
              data-startup-splash="true"
              role="status"
              aria-live="polite"
              aria-label="Calculator Max loading screen"
              initial={{ opacity: 1 }}
              exit={{ opacity: 0, scale: 1.015 }}
              transition={{ duration: 0.28, ease: [0.22, 1, 0.36, 1] }}
              style={{ willChange: 'opacity, transform', contain: 'layout style paint' }}
              className="fixed inset-0 z-[100010] flex flex-col items-center justify-between bg-[#f5f7fa] dark:bg-[#0b1120] px-6 py-10 select-none pointer-events-auto overflow-hidden"
            >
              {/* Subtle static radial ambient glow */}
              <div
                aria-hidden="true"
                className="pointer-events-none absolute inset-0"
                style={{
                  background:
                    'radial-gradient(circle at 50% 46%, rgba(37, 99, 235, 0.12) 0%, rgba(79, 70, 229, 0.04) 28%, rgba(245, 247, 250, 0) 62%)',
                }}
              />
              <div className="h-12 relative z-10" aria-hidden="true" />
              <div className="relative z-10 flex flex-col items-center justify-center gap-6">
                <div className="relative w-[116px] h-[116px] flex items-center justify-center">
                  <span
                    aria-hidden="true"
                    className="absolute inset-0 rounded-full border border-blue-600/12 dark:border-blue-400/15"
                  />
                  <span
                    aria-hidden="true"
                    className="calcmax-spinner-ring calcmax-spinner-ring-auto"
                  />
                  <div className="relative z-10 w-[76px] h-[76px] rounded-[22px] bg-white dark:bg-slate-900 shadow-[0_14px_34px_rgba(37,99,235,0.16)] border border-slate-200/90 dark:border-slate-700/80 flex items-center justify-center p-2">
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
              </div>
              <div className="relative z-10 w-full flex flex-col items-center justify-end pb-4 sm:pb-6 text-center">
                <p className="text-[11px] font-bold uppercase tracking-[0.2em] text-blue-600 dark:text-blue-400 mb-1">
                  Smart Retail &amp; Math Suite
                </p>
                <p className="text-2xl sm:text-3xl font-extrabold tracking-tight text-slate-900 dark:text-white leading-tight m-0">
                  Calculator Max
                </p>
              </div>
            </motion.div>
          )}
        </AnimatePresence>

        {/* Translucent Feathered Status Bar Shield for views without a sticky header */}
        {!['home', 'history', 'bill', 'notes', 'tasks', 'profile', 'age', 'emi', 'wishlist', 'discount', 'weight', 'unit', 'currency', 'quick'].includes(activeTab) &&
          !isNoteFullScreen &&
          !isCalcFullScreen && (
            <div
              aria-hidden="true"
              data-status-bar-shield="true"
              className="fixed top-0 inset-x-0 h-[max(1rem,calc(env(safe-area-inset-top,0px)+0.5rem))] bg-transparent z-[90] pointer-events-none"
            />
          )}

        {/* Main Content Area (Applies safe-area inset padding while keeping overflow visible so content scrolls smoothly behind status and navigation bars without layout shift or clipping) */}
        <main
          data-main-layout="true"
          data-has-bottom-nav={showFloatingBottomNav ? 'true' : 'false'}
          className="w-full max-w-full min-w-0 flex-1 flex flex-col relative m-0 overflow-x-clip overflow-y-visible"
        >
          {/* Pull-to-Refresh Physical Gesture Indicator (Scoped strictly to active pull/refreshing gesture) */}
          {(pullDistance > 8 || isPullRefreshing) && !isNoteFullScreen && (
            <div
              role="status"
              aria-live="polite"
              style={{
                transform: `translate(-50%, ${isPullRefreshing ? 12 : Math.max(4, Math.min(28, pullDistance * 0.35))}px)`,
              }}
              className="fixed top-[calc(3.5rem+env(safe-area-inset-top,0px))] left-1/2 z-[70] pointer-events-none transition-transform duration-150"
            >
              <div data-frosted-glass="true" className="inline-flex items-center gap-2 px-3.5 py-1.5 rounded-full bg-white/70 border border-white/85 shadow-lg text-xs font-bold text-slate-800 whitespace-nowrap">
                {isPullRefreshing ? (
                  <>
                    <RefreshCw className="w-3.5 h-3.5 text-blue-600 animate-spin" />
                    <span>Refreshing view...</span>
                  </>
                ) : (
                  <>
                    <ArrowDown
                      className={`w-3.5 h-3.5 transition-transform duration-150 ${
                        pullDistance >= 54 ? 'rotate-180 text-blue-600' : 'text-slate-500'
                      }`}
                    />
                    <span>{pullDistance >= 54 ? 'Release to refresh' : 'Pull to refresh'}</span>
                  </>
                )}
              </div>
            </div>
          )}
          {/* Hoisted Sticky Headers live directly inside <main> outside transformed view wrappers so position: sticky never shifts or snaps during navigation */}
          {activeTab === 'home' && (
            <header
              data-sticky-home-header="true"
              className={`mobile-edge-header w-full shrink-0 bg-white/70 backdrop-blur-[10px] pt-1 sticky top-0 z-[60] transition-colors ${
                hasNavigated ? 'calcmax-header-enter-fade' : ''
              }`}
            >
              <div className="w-full max-w-6xl mx-auto h-14 px-3 sm:px-5 lg:px-8 flex justify-between items-center gap-3 min-w-0">
                {/* Left: App Icon + Calculator Max Title */}
                <h1 className="m-0 flex items-center min-w-0">
                  <button
                    type="button"
                    onClick={handleSelectHomeTab}
                    className="flex items-center gap-2.5 text-left cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 rounded-xl min-w-0"
                  >
                    <Image
                      src="/pwa-192x192.png"
                      alt="Calculator Max"
                      width={32}
                      height={32}
                      priority
                      className="w-8 h-8 rounded-xl shadow-xs shrink-0"
                      referrerPolicy="no-referrer"
                    />
                    <span className="text-base sm:text-lg font-extrabold tracking-tight text-slate-900 whitespace-nowrap leading-none">
                      Calculator Max
                    </span>
                  </button>
                </h1>

                {/* Right: Install App (when available) + Offline Wi-Fi Indicator + Profile Avatar */}
                <div className="flex items-center gap-1.5 shrink-0">
                  <PWAInstallButton compact />
                  <OfflineWifiIndicator />
                  <button
                    type="button"
                    data-glass="profile-icon"
                    onClick={() => handleTabChange('profile')}
                    onPointerEnter={() => prefetchTabChunk('profile')}
                    onPointerDown={() => prefetchTabChunk('profile')}
                    onFocus={() => prefetchTabChunk('profile')}
                    className="w-[42px] h-[42px] min-w-[42px] min-h-[42px] flex items-center justify-center rounded-full transition-transform duration-150 hover:scale-105 active:scale-92 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 shrink-0"
                    aria-label="Open Profile & Account Settings"
                    title={
                      currentUser
                        ? `Profile: ${currentUser.user_metadata?.full_name || currentUser.email}`
                        : 'Profile & Account Settings'
                    }
                  >
                    {currentUser?.user_metadata?.avatar_url ? (
                      <img
                        src={currentUser.user_metadata.avatar_url}
                        alt={currentUser.user_metadata?.full_name || 'Profile'}
                        className="w-8 h-8 rounded-full object-cover"
                        referrerPolicy="no-referrer"
                      />
                    ) : currentUser ? (
                      <span className="font-extrabold text-sm leading-none">
                        {(
                          (currentUser.user_metadata?.full_name || currentUser.email || 'U')[0] ||
                          'U'
                        ).toUpperCase()}
                      </span>
                    ) : (
                      <User className="w-[18px] h-[18px] stroke-[2.2]" />
                    )}
                  </button>
                </div>
              </div>

              {/* Sticky Full-Width Search Bar pinned inside the Main Header on Home Dashboard */}
              <div className="w-full max-w-6xl mx-auto px-3 sm:px-5 lg:px-8 pb-3 pt-0.5 min-w-0">
                <div className="relative w-full">
                  <Search className="w-5 h-5 stroke-[2.2] text-slate-600 absolute left-4 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    ref={searchInputRef}
                    type="text"
                    inputMode="search"
                    enterKeyHint="search"
                    maxLength={UI_INPUT_LIMITS.searchChars}
                    autoComplete="off"
                    data-glass="search"
                    value={dashboardSearch}
                    onChange={(e) =>
                      setDashboardSearch(clampChars(e.target.value, UI_INPUT_LIMITS.searchChars))
                    }
                    onPaste={(e) =>
                      handleClampedPaste(
                        e,
                        dashboardSearch,
                        (raw) => clampChars(raw, UI_INPUT_LIMITS.searchChars),
                        setDashboardSearch
                      )
                    }
                    placeholder="Search calculators, tools..."
                    aria-label="Search calculators, tools, and notes"
                    className="w-full min-h-[50px] sm:min-h-[52px] bg-white/70 border border-slate-400 rounded-2xl pl-12 pr-12 py-3 text-base sm:text-[17px] font-medium text-slate-950 placeholder:text-slate-600 shadow-[0_2px_10px_rgba(15,23,42,0.06)] focus:outline-none focus:border-blue-600 focus:ring-2 focus:ring-blue-100 transition-colors"
                  />
                  {dashboardSearch.length > 0 && (
                    <div className="absolute inset-y-0 right-1.5 flex items-center">
                      <button
                        type="button"
                        onMouseDown={(e) => e.preventDefault()}
                        onClick={() => {
                          setDashboardSearch('');
                          setIsBottomSearchSelected(false);
                        }}
                        className="w-10 h-10 flex items-center justify-center rounded-xl text-slate-500 hover:text-slate-800 hover:bg-slate-200/70 transition-colors cursor-pointer touch-manipulation"
                        aria-label="Clear search"
                      >
                        <X className="w-[18px] h-[18px] stroke-[2.25]" />
                      </button>
                    </div>
                  )}
                </div>
              </div>
            </header>
          )}

          {/* STICKY FROSTED TOOL HEADER FOR CALCULATOR SUB-VIEWS (Hoisted outside transformed container) */}
          {['age', 'emi', 'wishlist', 'discount', 'weight', 'unit', 'currency', 'quick'].includes(activeTab) && (
            <header
              data-sticky-secondary-header="tool"
              className={`sticky top-0 z-[60] w-full pt-2 pb-3 bg-white/70 backdrop-blur-[10px] transition-colors ${
                hasNavigated ? 'calcmax-header-enter-fade' : ''
              }`}
            >
              <div className="w-full max-w-5xl mx-auto px-3 sm:px-5 lg:px-8 flex items-center justify-between gap-2.5 min-w-0">
                <div className="flex items-center gap-2.5 min-w-0">
                  <button
                    type="button"
                    data-glass="back-btn"
                    onClick={() => {
                      if (!handleStepBackHierarchy()) {
                        handleTabChange('home');
                      }
                    }}
                    aria-label="Back to Home"
                    title="Back to Home"
                    className="min-w-[42px] min-h-[42px] rounded-2xl text-slate-800 flex items-center justify-center transition-colors cursor-pointer shrink-0 active:scale-95"
                  >
                    <ArrowLeft className="w-5 h-5" />
                  </button>
                  <h2 className="text-lg sm:text-xl font-black text-slate-900 tracking-tight truncate">
                    {activeTab === 'age'
                      ? 'Age Calculator'
                      : activeTab === 'emi'
                      ? 'EMI & Loan Calculator'
                      : activeTab === 'wishlist'
                      ? 'Wishlist Planner'
                      : activeTab === 'discount'
                      ? 'Discount Calculator'
                      : activeTab === 'weight'
                      ? 'Price by Weight'
                      : activeTab === 'unit'
                      ? 'Unit Converter'
                      : activeTab === 'currency'
                      ? 'Currency Exchange'
                      : 'Quick Tools'}
                  </h2>
                </div>

                <button
                  type="button"
                  data-glass="profile-icon"
                  onClick={() => handleTabChange('profile')}
                  onPointerEnter={() => prefetchTabChunk('profile')}
                  onPointerDown={() => prefetchTabChunk('profile')}
                  onFocus={() => prefetchTabChunk('profile')}
                  className="w-[42px] h-[42px] min-w-[42px] min-h-[42px] flex items-center justify-center rounded-full transition-transform duration-150 hover:scale-105 active:scale-92 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 shrink-0"
                  aria-label="Open Profile & Account Settings"
                  title="Profile & Account Settings"
                >
                  {currentUser?.user_metadata?.avatar_url ? (
                    <img
                      src={currentUser.user_metadata.avatar_url}
                      alt={currentUser.user_metadata?.full_name || 'Profile'}
                      className="w-8 h-8 rounded-full object-cover"
                      referrerPolicy="no-referrer"
                    />
                  ) : currentUser ? (
                    <span className="font-extrabold text-sm leading-none">
                      {(
                        (currentUser.user_metadata?.full_name || currentUser.email || 'U')[0] ||
                        'U'
                      ).toUpperCase()}
                    </span>
                  ) : (
                    <User className="w-[18px] h-[18px] stroke-[2.2]" />
                  )}
                </button>
              </div>
            </header>
          )}

          {/* Zero-stall GPU-composited view container (keep-alive pool keeps cached sections primed in RAM) */}
          {(() => {
            const activeViewTransitionClass = !hasNavigated
              ? ''
              : tabTransitionMode === 'settings' || activeTab === 'profile'
              ? 'calcmax-view-enter-settings'
              : tabTransitionMode === 'settings-exit'
              ? 'calcmax-view-enter-settings-exit'
              : tabTransitionMode === 'zoom'
              ? 'calcmax-view-enter-zoom'
              : tabTransitionMode === 'zoom-out'
              ? 'calcmax-view-enter-zoom-out'
              : direction > 0
              ? 'calcmax-view-enter-slide-next'
              : 'calcmax-view-enter-slide-prev';

            const effectiveWarmTabs =
              KEEP_ALIVE_TAB_SET.has(activeTab) && !warmTabs.includes(activeTab as KeepAliveTab)
                ? [...warmTabs, activeTab as KeepAliveTab]
                : warmTabs;

            return (
          <div
            data-tab-transition-surface="true"
            className={`w-full max-w-full min-w-0 flex-1 flex flex-col m-0 p-0 overflow-visible space-y-0 ${
              activeTab === 'calculator'
                ? 'min-h-0 h-[calc(100dvh-var(--safe-inset-top)-var(--safe-inset-bottom))] max-h-[calc(100dvh-var(--safe-inset-top)-var(--safe-inset-bottom))]'
                : showFloatingBottomNav
                ? 'min-h-[calc(100dvh-var(--safe-inset-top)-var(--safe-inset-bottom)-var(--bottom-nav-clearance))]'
                : 'min-h-[calc(100dvh-var(--safe-inset-top)-var(--safe-inset-bottom))]'
            }`}
          >
            <TabScrollRestore activeTab={activeTab} onMountApply={applyPendingTabScroll} />
            {/* TAB: CALCULATOR MAX HOME DASHBOARD (kept mounted in memory) */}
            <div
              className={
                activeTab === 'home'
                  ? `w-full flex-1 flex flex-col m-0 p-0 overflow-visible ${activeViewTransitionClass}`
                  : 'hidden'
              }
              aria-hidden={activeTab !== 'home'}
            >
              <DashboardHome
                searchQuery={dashboardSearch}
                onSearchChange={setDashboardSearch}
                onSelectTool={handleSelectDashboardTool}
                onPrefetchTool={prefetchTabChunk}
                notes={dashboardNotes}
                tasksCount={dashboardTasksCount}
              />
            </div>

            {/* On-demand Home Calculator Sub-Tools (chunks preloaded in background) */}
            {!KEEP_ALIVE_TAB_SET.has(activeTab) && activeTab !== 'home' && (
              <div
                key={activeTab}
                className={`w-full flex-1 flex flex-col m-0 p-0 overflow-visible ${activeViewTransitionClass}`}
              >

              {/* TAB: AGE CALCULATOR */}
              {activeTab === 'age' && (
                <section className="w-full max-w-5xl mx-auto px-3 sm:px-5 lg:px-8 pt-2 pb-4 overflow-visible min-w-0">
                  <AgeCalculator
                    triggerVibration={triggerVibration}
                    onSaveHistory={(type, details, result) => saveHistoryItem(type, details, result)}
                  />
                </section>
              )}

              {/* TAB: SCIENTIFIC CALCULATOR */}
              {activeTab === 'calculator' && (
                <section className="w-full h-full max-h-full min-h-0 flex-1 flex flex-col md:items-center md:justify-center md:py-4 md:px-6 overflow-visible m-0 p-0">
                  <CalculatorErrorBoundary>
                    <ScientificCalculator
                      triggerVibration={triggerCalcVibration}
                      hapticEnabled={hapticEnabled}
                      onToggleHaptic={handleToggleHaptic}
                      onSaveHistory={(type, details, result) => saveHistoryItem(type, details, result)}
                      onBackHome={() => handleTabChange('home')}
                      onHistoryOpenChange={(isOpen) => setIsManagerSubOverlayOpen(isOpen)}
                    />
                  </CalculatorErrorBoundary>
                </section>
              )}

              {/* TAB 1: EMI CALCULATOR */}
              {activeTab === 'emi' && (
                <section className="w-full max-w-5xl mx-auto px-3 sm:px-5 lg:px-8 pt-2 pb-4 overflow-visible min-w-0">
                  <EmiCalculator
                    currency={currency}
                    triggerVibration={triggerVibration}
                    onSaveHistory={(type, details, result) => saveHistoryItem(type, details, result)}
                  />
                </section>
              )}

              {/* TAB 2: WISHLIST SAVINGS PLANNER */}
              {activeTab === 'wishlist' && (
                <section className="w-full max-w-5xl mx-auto px-3 sm:px-5 lg:px-8 pt-2 pb-4 overflow-visible min-w-0">
                  <WishlistPlanner
                    currency={currency}
                    triggerVibration={triggerVibration}
                    onSaveHistory={(type, details, result, savedAmount) =>
                      saveHistoryItem(type, details, result, savedAmount)
                    }
                  />
                </section>
              )}

              {/* TAB: DISCOUNT CALCULATOR */}
              {activeTab === 'discount' && (
                <section className="w-full max-w-5xl mx-auto px-3 sm:px-5 lg:px-8 pt-2 pb-4 overflow-visible min-w-0">
                  {renderDiscountCard(false)}
                </section>
              )}

              {/* TAB: PRICE BY WEIGHT */}
              {activeTab === 'weight' && (
                <section className="w-full max-w-5xl mx-auto px-3 sm:px-5 lg:px-8 pt-2 pb-4 overflow-visible min-w-0">
                  {renderWeightCard(false)}
                </section>
              )}

              {/* TAB: UNIT CONVERTER */}
              {activeTab === 'unit' && (
                <section className="w-full max-w-5xl mx-auto px-3 sm:px-5 lg:px-8 pt-2 pb-4 overflow-visible min-w-0">
                  {renderUnitCard(false)}
                </section>
              )}

              {/* TAB: CURRENCY EXCHANGE */}
              {activeTab === 'currency' && (
                <section className="w-full max-w-5xl mx-auto px-3 sm:px-5 lg:px-8 pt-2 pb-4 overflow-visible min-w-0">
                  <div className="w-full max-w-2xl lg:max-w-4xl mx-auto">
                    <CurrencyExchange
                      appCurrency={currency}
                      triggerVibration={triggerVibration}
                      onSaveHistory={(type, details, result) => saveHistoryItem(type, details, result)}
                    />
                  </div>
                </section>
              )}

              {/* TAB 3: QUICK TOOLS (Combined Overview) */}
              {activeTab === 'quick' && (
                <section className="w-full max-w-6xl mx-auto px-3 sm:px-5 lg:px-8 pt-2 pb-4 overflow-visible grid grid-cols-1 md:grid-cols-2 gap-6 items-start min-w-0">
                  {renderDiscountCard(true)}
                  {renderWeightCard(true)}
                  {renderUnitCard(true)}
                  <CurrencyExchange
                    appCurrency={currency}
                    triggerVibration={triggerVibration}
                    onSaveHistory={(type, details, result) => saveHistoryItem(type, details, result)}
                  />
                </section>
              )}
              </div>
            )}

              {/* TAB: NOTES (Google Keep-style · Warm-mounted Keep-Alive) */}
              {effectiveWarmTabs.includes('notes') && (
                <section
                  aria-label="Notes Manager"
                  className={
                    activeTab === 'notes'
                      ? `w-full m-0 p-0 overflow-visible ${activeViewTransitionClass}`
                      : 'hidden'
                  }
                  aria-hidden={activeTab !== 'notes'}
                >
                  <NotesView
                    currentUser={currentUser}
                    triggerVibration={triggerVibration}
                    onFullScreenChange={(isFullscreen) => setIsNoteFullScreen(isFullscreen)}
                    onSubOverlayChange={(hasOverlay) => setIsManagerSubOverlayOpen(hasOverlay)}
                    closeEditorSignal={noteEditorCloseSignal}
                    refreshSignal={notesRefreshSignal}
                    onOpenProfile={() => handleTabChange('profile')}
                    onBack={() => {
                      if (!handleStepBackHierarchy()) {
                        handleTabChange('home');
                      }
                    }}
                    onReturnToHistory={(source) => handleRestoreToHistory(source)}
                    isActive={activeTab === 'notes'}
                  />
                </section>
              )}

              {/* TAB: TASKS (Google Tasks-style · Warm-mounted Keep-Alive) */}
              {effectiveWarmTabs.includes('tasks') && (
                <section
                  aria-label="Tasks Manager"
                  className={
                    activeTab === 'tasks'
                      ? `w-full m-0 p-0 overflow-visible ${activeViewTransitionClass}`
                      : 'hidden'
                  }
                  aria-hidden={activeTab !== 'tasks'}
                >
                  <TasksView
                    currentUser={currentUser}
                    triggerVibration={triggerVibration}
                    onFullScreenChange={(isFullscreen) => setIsNoteFullScreen(isFullscreen)}
                    onSubOverlayChange={(hasOverlay) => setIsManagerSubOverlayOpen(hasOverlay)}
                    closeEditorSignal={noteEditorCloseSignal}
                    refreshSignal={tasksRefreshSignal}
                    onOpenProfile={() => handleTabChange('profile')}
                    onBack={() => {
                      if (!handleStepBackHierarchy()) {
                        handleTabChange('home');
                      }
                    }}
                    onReturnToHistory={(source) => handleRestoreToHistory(source)}
                    isActive={activeTab === 'tasks'}
                  />
                </section>
              )}

              {/* TAB 4: REDESIGNED DATE-GROUPED CALCULATOR HISTORY (Warm-mounted Keep-Alive) */}
              {effectiveWarmTabs.includes('history') && (
                <section
                  aria-label="Calculation History"
                  className={
                    activeTab === 'history'
                      ? `w-full m-0 p-0 overflow-visible ${activeViewTransitionClass}`
                      : 'hidden'
                  }
                  aria-hidden={activeTab !== 'history'}
                >
                  <HistoryView
                    history={history}
                    currency={currency}
                    currentUser={currentUser}
                    onRefreshHistory={handleManualRefreshHistory}
                    onInspectItem={(item) => {
                      triggerVibration('click');
                      setPreviewHistoryItem(item);
                    }}
                    onToggleFavorite={handleToggleFavoriteHistory}
                    onRequestDeleteItem={(item) => handleRequestDeleteItem(item)}
                    onRequestDeleteBatch={(items) => handleRequestDeleteBatch(items)}
                    onRequestClearAll={handleRequestClearHistory}
                    onDownloadSinglePDF={handleDownloadSinglePDF}
                    onDownloadAllPDF={(items) => handleDownloadAllPDF(items)}
                    onExportCSV={(items) => exportHistoryCSV(items)}
                    onRetrySyncItem={retrySyncItem}
                    onRemoveItemSilent={(item) => executeDeleteHistoryItem(item, true)}
                    onOpenProfile={() => handleTabChange('profile')}
                    isActive={activeTab === 'history'}
                  />
                </section>
              )}

              {/* TAB 5: COMPREHENSIVE PROFILE & ACCOUNT SETTINGS (Warm-mounted Keep-Alive) */}
              {effectiveWarmTabs.includes('profile') && (
                <section
                  aria-label="Profile and Account Settings"
                  className={
                    activeTab === 'profile'
                      ? `w-full m-0 p-0 overflow-visible ${activeViewTransitionClass}`
                      : 'hidden'
                  }
                  aria-hidden={activeTab !== 'profile'}
                >
                  <ProfileSettingsView
                    currentUser={currentUser}
                    currency={currency}
                    selectedCountryCode={currencyCountryCode}
                    currencies={CURRENCIES}
                    onCurrencyChange={(sym) => {
                      setCurrency(sym);
                      triggerVibration('click');
                    }}
                    onCurrencySelect={(option) => {
                      setCurrency(option.symbol);
                      setCurrencyCountryCode(option.countryCode);
                      triggerVibration('click');
                    }}
                    unitSystem={unitSystem}
                    onUnitSystemChange={(sys) => {
                      setUnitSystem(sys);
                      setUnitType(sys === 'imperial' ? 'lb_to_kg' : 'g_to_kg');
                      setTargetWeightUnit(sys === 'imperial' ? 'lb' : 'kg');
                      setQuantityGrams(null);
                      setCalculatedWeightPrice(null);
                      setUnitResult(null);
                      triggerVibration('click');
                    }}
                    onOpenAuthModal={(mode = 'signin') => {
                      setRequestedAuthTab(mode);
                      setProfileOpenSignal((n) => n + 1);
                    }}
                    onSignOut={() => {
                      setShowSignOutConfirm(true);
                    }}
                    onSyncHistory={handleSyncFromCloudSql}
                    onExportCalculations={() => exportHistoryCSV()}
                    onBuildLocalBackup={() => ({
                      calculations: history,
                      notes: getLocalNotes(currentUser?.id),
                      tasks: getLocalTasks(currentUser?.id),
                    })}
                    onRestoreBackup={(payload: BackupPayload) => {
                      let count = 0;
                      const uid = currentUser?.id;
                      if (Array.isArray(payload.calculations) && payload.calculations.length > 0) {
                        const validCalcs = payload.calculations
                          .filter((c) => c && typeof c.type === 'string' && typeof c.result === 'string')
                          .map((c) => ({
                            id: c.id ? String(c.id) : `restored-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
                            type: c.type,
                            details: typeof c.details === 'string' ? c.details : '',
                            result: c.result,
                            timestamp: c.timestamp || new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
                            createdAt: c.createdAt || new Date().toISOString(),
                            syncStatus: 'local' as const,
                            dbId: c.dbId || null,
                            savedAmount: c.savedAmount,
                          }));
                        if (validCalcs.length > 0) {
                          const merged = [...validCalcs, ...history]
                            .filter((item, idx, arr) => arr.findIndex((x) => x.id === item.id) === idx)
                            .slice(0, 50);
                          setHistory(merged);
                          setCalculationHistory(merged, uid);
                          count += validCalcs.length;
                        }
                      }
                      if (Array.isArray(payload.notes) && payload.notes.length > 0) {
                        const existingNotes = getLocalNotes(uid);
                        const validNotes = payload.notes.filter((n) => n && typeof n.id === 'string');
                        if (validNotes.length > 0) {
                          const mergedNotes = [...validNotes, ...existingNotes].filter(
                            (n, idx, arr) => arr.findIndex((x) => x.id === n.id) === idx
                          );
                          saveLocalNotes(mergedNotes, uid);
                          setDashboardNotes(mergedNotes);
                          count += validNotes.length;
                        }
                      }
                      if (Array.isArray(payload.tasks) && payload.tasks.length > 0) {
                        const existingTasks = getLocalTasks(uid);
                        const validTasks = payload.tasks.filter((t) => t && typeof t.id === 'string');
                        if (validTasks.length > 0) {
                          const mergedTasks = [...validTasks, ...existingTasks].filter(
                            (t, idx, arr) => arr.findIndex((x) => x.id === t.id) === idx
                          );
                          saveLocalTasks(mergedTasks, uid);
                          setDashboardTasksCount(mergedTasks.length);
                          count += validTasks.length;
                        }
                      }
                      if (count > 0) {
                        refreshLocalStorageSnapshot(uid);
                      }
                      return count;
                    }}
                    onUserUpdated={(updatedUser) => setCurrentUser(updatedUser)}
                    calculationsCount={history.length}
                    onSubOverlayChange={(hasOverlay) => setIsManagerSubOverlayOpen(hasOverlay)}
                    closeSubViewSignal={noteEditorCloseSignal}
                    refreshSignal={profileRefreshSignal}
                    onBack={() => handleStepBackHierarchy()}
                    isSignOutConfirmOpen={showSignOutConfirm}
                    isActive={activeTab === 'profile'}
                  />
                </section>
              )}

              {/* 14. POS BILLING & INVENTORY TAB (Warm-mounted Keep-Alive) */}
              {effectiveWarmTabs.includes('bill') && (
                <section
                  aria-label="POS Billing and Inventory System"
                  className={
                    activeTab === 'bill'
                      ? `w-full m-0 p-0 overflow-visible ${activeViewTransitionClass}`
                      : 'hidden'
                  }
                  aria-hidden={activeTab !== 'bill'}
                >
                  <PosBillingView
                    currentUser={currentUser}
                    userId={currentUser?.id}
                    userEmail={currentUser?.email}
                    isDark={isDark}
                    activeSubTab={billSubTab}
                    onSubTabChange={setBillSubTab}
                    activeReportRange={billReportRange}
                    onReportRangeChange={setBillReportRange}
                    onBack={() => handleStepBackHierarchy()}
                    onOpenProfile={() => handleTabChange('profile')}
                    refreshSignal={billRefreshSignal}
                    onFullScreenChange={(isFull) => setIsNoteFullScreen(isFull)}
                    onSubOverlayChange={(hasOverlay) => setIsManagerSubOverlayOpen(hasOverlay)}
                    closeSubViewSignal={noteEditorCloseSignal}
                    isActive={activeTab === 'bill'}
                  />
                </section>
              )}
          </div>
            );
          })()}
        </main>

        {/* Floating Pill Bottom Navigation Bar with Fluid 120Hz Sliding Indicator */}
        {showFloatingBottomNav && (
          <FloatingBottomNav
            activeKey={
              (activeTab === 'home' ||
              activeTab === 'history' ||
              activeTab === 'bill' ||
              activeTab === 'notes' ||
              activeTab === 'tasks'
                ? activeTab
                : null) as BottomNavKey | null
            }
            onSelectHome={handleSelectHomeTab}
            onSelectHistory={handleSelectHistoryTab}
            onSelectBill={handleSelectBillTab}
            onSelectNotes={handleSelectNotesTab}
            onSelectTasks={handleSelectTasksTab}
            onPrefetchTab={prefetchTabChunk}
          />
        )}
      </div>

      {/* Delete Confirmation Modal Dialog */}
      <AnimatePresence>
        {deleteConfirmTarget && (
          <motion.div
            key="delete-confirmation-backdrop"
            id="delete-confirmation-backdrop"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={DELETE_BACKDROP_TRANSITION}
            style={{ willChange: 'opacity' }}
            data-glass="backdrop"
            className="fixed inset-0 z-[80] flex items-center justify-center p-4 bg-slate-950/40 backdrop-blur-xl"
            onClick={() => setDeleteConfirmTarget(null)}
          >
            <motion.div
              data-delete-modal="true"
              data-glass="modal"
              initial={{ opacity: 0, scale: 0.94, y: 14 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.95, y: 10 }}
              transition={DELETE_MODAL_TRANSITION}
              style={GPU_STYLE}
              onClick={(e) => e.stopPropagation()}
              className="bg-white/75 rounded-3xl shadow-2xl border border-white/85 max-w-md w-full p-6 relative overflow-hidden isolate"
            >
              <div className="flex items-start gap-3.5">
                <div className="w-11 h-11 rounded-2xl bg-rose-50 text-rose-600 border border-rose-200/80 flex items-center justify-center shrink-0 shadow-xs overflow-hidden">
                  <Trash2 className="w-5 h-5 text-rose-600" />
                </div>

                <div className="flex-1 min-w-0">
                  <h3 className="text-lg font-bold text-slate-900 leading-tight">
                    {deleteConfirmTarget.type === 'single'
                      ? 'Delete History Record?'
                      : deleteConfirmTarget.type === 'batch'
                      ? `Delete ${deleteConfirmTarget.items.length} Selected Records?`
                      : 'Clear All History?'}
                  </h3>
                  <p className="text-xs font-medium text-slate-500 mt-0.5">
                    {deleteConfirmTarget.type === 'single'
                      ? 'Confirm deletion of this calculation record'
                      : deleteConfirmTarget.type === 'batch'
                      ? `Confirm deletion of ${deleteConfirmTarget.items.length} selected calculation records`
                      : 'Confirm clearing all calculation history'}
                  </p>
                </div>

                <button
                  type="button"
                  onClick={() => setDeleteConfirmTarget(null)}
                  className="text-slate-400 hover:text-slate-600 p-1.5 rounded-xl hover:bg-slate-100 transition-colors cursor-pointer shrink-0"
                  aria-label="Close dialog"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>

              {/* Content preview & warning */}
              <div className="mt-4 space-y-3">
                {deleteConfirmTarget.type === 'single' ? (
                  <>
                    <div className="bg-slate-50 border border-slate-200/80 rounded-2xl p-3.5 space-y-1.5">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-[11px] font-bold uppercase tracking-wider text-slate-600 bg-white border border-slate-200 px-2 py-0.5 rounded-md">
                          {deleteConfirmTarget.item.type}
                        </span>
                        <span className="text-[10px] text-slate-400 font-medium">
                          {deleteConfirmTarget.item.timestamp}
                        </span>
                      </div>
                      <div className="text-sm font-bold text-slate-800 break-words">
                        {deleteConfirmTarget.item.result}
                      </div>
                      <div className="text-xs text-slate-500 line-clamp-2">
                        {deleteConfirmTarget.item.details}
                      </div>
                    </div>

                    <p className="text-xs text-slate-600 leading-relaxed">
                      Are you sure you want to delete this calculation record? It will be permanently removed from both your device and the <strong>cloud database</strong>.
                    </p>
                  </>
                ) : deleteConfirmTarget.type === 'batch' ? (
                  <div className="bg-rose-50/80 border border-rose-200/70 rounded-2xl p-3.5 space-y-1">
                    <div className="text-xs font-bold text-rose-900">
                      {deleteConfirmTarget.items.length} selected {deleteConfirmTarget.items.length === 1 ? 'record' : 'records'} will be deleted
                    </div>
                    <p className="text-xs text-rose-700 leading-relaxed">
                      Are you sure you want to delete the selected calculation records? They will be permanently removed from local storage and the cloud database.
                    </p>
                  </div>
                ) : (
                  <div className="bg-rose-50/80 border border-rose-200/70 rounded-2xl p-3.5 space-y-1">
                    <div className="text-xs font-bold text-rose-900">
                      Total {history.length} {history.length === 1 ? 'record' : 'records'} will be deleted
                    </div>
                    <p className="text-xs text-rose-700 leading-relaxed">
                      Are you sure you want to delete all saved calculation records? All records will be permanently removed from local storage and the cloud database, and this action cannot be undone.
                    </p>
                  </div>
                )}
              </div>

              {/* Action buttons */}
              <div className="relative mt-6 flex items-center justify-end gap-3 pt-3 pb-1 -mb-1 border-t border-slate-100 overflow-hidden">
                <button
                  type="button"
                  onClick={() => {
                    triggerVibration('click');
                    setDeleteConfirmTarget(null);
                  }}
                  className="px-4 py-2.5 rounded-xl border border-slate-200 text-slate-700 bg-white hover:bg-slate-50 font-bold text-xs shadow-xs transition-colors cursor-pointer"
                >
                  Cancel
                </button>
                <AnimatedDeleteButton
                  label={deleteConfirmTarget.type === 'all' ? 'Delete All' : 'Delete'}
                  onConfirm={() => {
                    if (deleteConfirmTarget.type === 'single') {
                      executeDeleteHistoryItem(deleteConfirmTarget.item);
                    } else if (deleteConfirmTarget.type === 'batch') {
                      executeDeleteBatchHistoryItems(deleteConfirmTarget.items);
                    } else {
                      executeClearAllHistory();
                    }
                  }}
                />
              </div>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Sign Out Confirmation Modal Dialog */}
      <AnimatePresence>
        {showSignOutConfirm && (
          <motion.div
            key="signout-confirmation-backdrop"
            id="signout-confirmation-backdrop"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={BACKDROP_TRANSITION}
            style={{ willChange: 'opacity' }}
            data-glass="backdrop"
            data-logout-confirm-backdrop="true"
            className="fixed inset-0 z-[100001] flex items-center justify-center p-4 bg-slate-950/40 backdrop-blur-xl"
            onClick={() => {
              if (!isConfirmingSignOut) setShowSignOutConfirm(false);
            }}
          >
            <motion.div
              data-logout-confirm-overlay="true"
              initial={{ opacity: 0, scale: 0.94, y: 14 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.95, y: 10 }}
              transition={SPRING_MODAL}
              style={GPU_STYLE}
              onClick={(e) => e.stopPropagation()}
              className="rounded-3xl shadow-2xl max-w-sm w-full p-6 space-y-4"
            >
              <div className="flex items-start gap-3.5">
                <div className="w-11 h-11 rounded-2xl bg-rose-500/12 text-rose-600 dark:text-rose-400 flex items-center justify-center shrink-0 border border-rose-500/20">
                  <LogOut className="w-5 h-5" />
                </div>
                <div className="flex-1 min-w-0">
                  <h3 className="text-base font-extrabold text-slate-900 dark:text-white leading-tight">
                    Sign Out of Calculator Max?
                  </h3>
                  <p className="text-xs text-slate-600 dark:text-slate-300 mt-1 leading-relaxed">
                    Your locally saved notes, tasks, and calculation history will remain on this device. Cloud sync will pause until you sign back in.
                  </p>
                </div>
              </div>

              <div className="flex items-center justify-end gap-2.5 pt-3 border-t border-slate-300/40">
                <button
                  type="button"
                  data-glass="control"
                  disabled={isConfirmingSignOut}
                  onClick={() => setShowSignOutConfirm(false)}
                  className="px-4 py-2.5 rounded-xl border border-slate-300 text-slate-900 bg-white hover:bg-slate-100 font-bold text-xs transition-colors cursor-pointer min-h-[40px] disabled:opacity-50 disabled:cursor-not-allowed"
                >
                  Cancel
                </button>
                <AnimatedLogoutButton
                  label="Confirm"
                  variant="confirm"
                  size="sm"
                  onAnimationStateChange={setIsConfirmingSignOut}
                  onClick={() => {
                    if (typeof window !== 'undefined') {
                      localStorage.removeItem('retail_calc_auth_user');
                    }
                    setIsConfirmingSignOut(false);
                    setShowSignOutConfirm(false);
                    setCurrentUser(null);
                    setHistory(getCalculationHistory());
                    setSignOutSignal((n) => n + 1);
                    setProfileRefreshSignal((n) => n + 1);
                    if (activeTab !== 'profile') {
                      handleTabChange('profile');
                    }
                  }}
                />
              </div>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Comprehensive Calculation History Session Preview Modal (lazily mounted on demand) */}
      {previewHistoryItem && (
        <HistoryPreviewModal
          item={history.find((h) => h.id === previewHistoryItem.id) || previewHistoryItem}
          currency={currency}
          onClose={() => setPreviewHistoryItem(null)}
        />
      )}

      {/* Detailed Storage Full Usage Modal with Direct History Link (lazily mounted on demand) */}
      {storageFullSnapshot && (
        <StorageFullModal
          isOpen={true}
          snapshot={storageFullSnapshot}
          onClose={() => setStorageFullSnapshot(null)}
          onManageStorage={() => {
            setStorageFullSnapshot(null);
            handleTabChange('history');
          }}
        />
      )}
    </div>
  );
}
