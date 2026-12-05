'use client';

import React, { useState, useEffect, useMemo, useRef, useCallback } from 'react';
import { createPortal } from 'react-dom';
import { motion, AnimatePresence, useMotionValue, useTransform, animate } from 'motion/react';
import {
  ArrowLeft,
  ArrowRight,
  ReceiptText,
  Package,
  BarChart3,
  Plus,
  Minus,
  Trash2,
  Search,
  Printer,
  Share2,
  Download,
  CheckCircle2,
  AlertTriangle,
  EllipsisVertical,
  Edit3,
  User,
  Phone,
  CreditCard,
  Banknote,
  Smartphone,
  Building2,
  Split,
  X,
  Store,
  FileSpreadsheet,
  Check,
  ShoppingCart,
  Layers,
  TrendingUp,
  Box,
  ChevronDown,
  Bell,
  BellOff,
  MessageCircle,
  FileText,
  QrCode,
  Ban,
} from 'lucide-react';
import { createClient } from '@/utils/supabase/client';
import FrostedMenuPortal from '@/components/FrostedMenuPortal';
import DownloadConfirmModal, { DownloadConfirmConfig } from '@/components/DownloadConfirmModal';
import HorizontalFadeBar from '@/components/HorizontalFadeBar';
import AnimatedDeleteButton from '@/components/AnimatedDeleteButton';
import { OfflineWifiIndicator } from '@/components/PwaRuntime';
import { useTheme } from '@/components/ThemeProvider';
import {
  requestNotificationPermission,
  sendServiceWorkerPushNotification,
} from '@/lib/reminderService';
import {
  POS_FIELD_LIMITS,
  countWords,
  limitAlphanumeric,
  limitChars,
  limitDecimalDigits,
  limitDigits,
  limitWords,
} from '@/lib/posInputLimits';
import { handleClampedPaste } from '@/lib/inputLimits';
import { LinkifiedText, ClickablePhoneLink } from '@/components/LinkifiedText';
import {
  PosProduct,
  PosInvoice,
  PosInvoiceItem,
  PaymentMode,
  ThermalPaperWidth,
  PosBusinessProfile,
  MAX_POS_INVENTORY_ITEMS,
  getPosBusinessProfile,
  savePosBusinessProfile,
  savePosBusinessProfileCloudFirst,
  normalizePosBusinessProfile,
  hasCustomPosBusinessProfile,
  getLocalPosProducts,
  getLocalPosInvoices,
  syncPosDataWithCloud,
  upsertPosProductOptimistic,
  adjustPosProductStockOptimistic,
  deletePosProductOptimistic,
  createPosInvoiceOptimistic,
  deletePosInvoiceOptimistic,
  deletePosInvoiceCloudFirst,
  registerPosRealtimeChannel,
  applyRealtimePosMutation,
  applyPostgresChangePayload,
  PosRealtimeMutationPayload,
  PosCustomerMatch,
  findCustomerMatchesByPhoneLocal,
  lookupCustomerMatchesByPhoneCloud,
  mergePosCustomerProfiles,
  generateNextInvoiceNumber,
  generateNextSku,
  formatPosCurrency,
  formatInvoiceTextForShare,
  printPosInvoice,
  downloadPosInvoicePdf,
  sharePosInvoicePdf,
  getPosAdvanceInvoiceDeleteEnabled,
  exportCsvFile,
  exportAllPosInvoicesToExcel,
  exportAllPosInvoicesToPdf,
} from '@/lib/posStorage';
import { scheduleBackgroundSync } from '@/lib/cacheFirst';

export type PosSubTab = 'pos' | 'inventory' | 'invoices' | 'reports';
export type PosReportRange = 'today' | '7days' | 'month' | 'all';

interface PosBillingViewProps {
  currentUser?: any;
  userId?: string | null;
  userEmail?: string | null;
  isDark?: boolean;
  activeSubTab?: PosSubTab;
  onSubTabChange?: (tab: PosSubTab) => void;
  activeReportRange?: PosReportRange;
  onReportRangeChange?: (range: PosReportRange) => void;
  onBack: () => void;
  onOpenProfile?: () => void;
  refreshSignal?: number;
  onFullScreenChange?: (isFullScreen: boolean) => void;
  onSubOverlayChange?: (isOpen: boolean) => void;
  closeSubViewSignal?: number;
  isActive?: boolean;
}

const PAYMENT_MODES: {
  id: PaymentMode;
  label: string;
  Icon: React.ComponentType<{ className?: string }>;
}[] = [
  { id: 'cash', label: 'Cash', Icon: Banknote },
  { id: 'upi', label: 'UPI / QR', Icon: Smartphone },
  { id: 'card', label: 'Card', Icon: CreditCard },
  { id: 'bank', label: 'Bank', Icon: Building2 },
  { id: 'split', label: 'Split', Icon: Split },
];

const UNIT_OPTIONS = ['pcs', 'pack', 'kg', 'g', 'L', 'ml', 'box', 'bag', 'btl', 'tetrapack'];

const CUSTOM_ITEM_UNIT_OPTIONS: { value: string; label: string }[] = [
  { value: 'pcs', label: 'Pieces (pcs)' },
  { value: 'pack', label: 'Packets (pack)' },
  { value: 'kg', label: 'Kilograms (kg)' },
  { value: 'g', label: 'Grams (g)' },
  { value: 'L', label: 'Liters (L)' },
  { value: 'ml', label: 'Milliliters (ml)' },
  { value: 'box', label: 'Boxes (box)' },
  { value: 'bag', label: 'Bags (bag)' },
  { value: 'btl', label: 'Bottles (btl)' },
  { value: 'tetrapack', label: 'Tetrapack' },
];

const STANDARD_PRODUCT_CATEGORIES = [
  'Grocery & Staples',
  'Beverages & Drinks',
  'Dairy & Bakery',
  'Snacks & Confectionery',
  'Fruits & Vegetables',
  'Personal Care',
  'Household & Cleaning',
  'Electronics & Accessories',
  'Apparel & Footwear',
  'Stationery & Books',
  'Health & Pharmacy',
  'Hardware & Tools',
  'Home & Kitchen',
  'Services & Custom',
  'General',
] as const;

const PERSISTED_CART_STORAGE_KEY = 'calc_pos_cart_items_v1';
let persistedCartItemsMemory: PosInvoiceItem[] | null = null;

function readPersistedCartItems(): PosInvoiceItem[] {
  if (persistedCartItemsMemory !== null) {
    return persistedCartItemsMemory;
  }
  if (typeof window === 'undefined') return [];
  try {
    const raw = window.localStorage.getItem(PERSISTED_CART_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (Array.isArray(parsed)) {
      persistedCartItemsMemory = parsed;
      return parsed;
    }
  } catch {
    // ignore storage read errors
  }
  return [];
}

function writePersistedCartItems(items: PosInvoiceItem[]): void {
  persistedCartItemsMemory = items;
  if (typeof window === 'undefined') return;
  try {
    if (items.length === 0) {
      window.localStorage.removeItem(PERSISTED_CART_STORAGE_KEY);
    } else {
      window.localStorage.setItem(PERSISTED_CART_STORAGE_KEY, JSON.stringify(items));
    }
  } catch {
    // ignore storage write errors
  }
}

export default function PosBillingView({
  currentUser,
  userId,
  isDark: isDarkProp,
  activeSubTab,
  onSubTabChange,
  activeReportRange,
  onReportRangeChange,
  onBack,
  onOpenProfile,
  refreshSignal = 0,
  onFullScreenChange,
  onSubOverlayChange,
  closeSubViewSignal = 0,
  isActive = true,
}: PosBillingViewProps) {
  const { isDark: themeContextIsDark } = useTheme();
  const isDark = isDarkProp !== undefined ? isDarkProp : themeContextIsDark;

  const [internalSubTab, setInternalSubTab] = useState<PosSubTab>(activeSubTab ?? 'pos');
  const subTab = activeSubTab ?? internalSubTab;
  const setSubTab = useCallback(
    (next: PosSubTab) => {
      setInternalSubTab(next);
      onSubTabChange?.(next);
    },
    [onSubTabChange]
  );
  const [products, setProducts] = useState<PosProduct[]>(() => getLocalPosProducts(userId));
  const [invoices, setInvoices] = useState<PosInvoice[]>(() => getLocalPosInvoices(userId));
  const [businessProfile, setBusinessProfile] = useState<PosBusinessProfile>(() =>
    getPosBusinessProfile(userId)
  );

  // Toast notification state
  const [toastMessage, setToastMessage] = useState<{
    message: string;
    tone: 'success' | 'error' | 'info';
  } | null>(null);

  // Header 3-dot menu
  const [isHeaderMenuOpen, setIsHeaderMenuOpen] = useState(false);
  const headerMenuBtnRef = useRef<HTMLButtonElement | null>(null);

  // POS Billing Cart state
  const [posSearchQuery, setPosSearchQuery] = useState('');
  const [selectedCategory, setSelectedCategory] = useState<string>('All');
  const [cartItems, setCartItems] = useState<PosInvoiceItem[]>(() => readPersistedCartItems());
  const [customerName, setCustomerName] = useState('');
  const [customerPhone, setCustomerPhone] = useState('');
  const [matchedCustomerProfiles, setMatchedCustomerProfiles] = useState<PosCustomerMatch[]>([]);
  const [isCustomerMatchesDropdownOpen, setIsCustomerMatchesDropdownOpen] = useState(false);
  const [checkoutValidationAttempted, setCheckoutValidationAttempted] = useState(false);
  const customerNameInputRef = useRef<HTMLInputElement | null>(null);
  const customerPhoneInputRef = useRef<HTMLInputElement | null>(null);
  const customerNameManuallyEditedForPhoneRef = useRef<boolean>(false);
  const [discountType, setDiscountType] = useState<'percent' | 'flat'>('percent');
  const [discountValue, setDiscountValue] = useState<string>('');
  const [billTaxRate, setBillTaxRate] = useState<string>('');
  const [paymentMode, setPaymentMode] = useState<PaymentMode>('cash');
  const [cashTendered, setCashTendered] = useState<string>('');
  const [splitCashAmount, setSplitCashAmount] = useState<string>('');
  const [splitDigitalAmount, setSplitDigitalAmount] = useState<string>('');
  const [invoiceNotes, setInvoiceNotes] = useState('');
  const [isCheckoutOpen, setIsCheckoutOpen] = useState(false);
  const [checkoutStep, setCheckoutStep] = useState<1 | 2 | 3>(1);
  const [checkoutStepDirection, setCheckoutStepDirection] = useState<-1 | 0 | 1>(0);
  const [isUpiQrOpen, setIsUpiQrOpen] = useState(false);
  const [upiQrDataUrl, setUpiQrDataUrl] = useState<string | null>(null);

  const goToCheckoutStep = useCallback((nextStep: 1 | 2 | 3) => {
    setCheckoutStep((prev) => {
      setCheckoutStepDirection(nextStep >= prev ? 1 : -1);
      return nextStep;
    });
  }, []);

  useEffect(() => {
    writePersistedCartItems(cartItems);
  }, [cartItems]);

  const applyPhoneMatchesToForm = useCallback((matches: PosCustomerMatch[]) => {
    setMatchedCustomerProfiles(matches);
    if (matches.length > 1) {
      if (!customerNameManuallyEditedForPhoneRef.current) {
        setIsCustomerMatchesDropdownOpen(true);
      }
      return;
    }
    setIsCustomerMatchesDropdownOpen(false);
    if (matches.length === 1 && !customerNameManuallyEditedForPhoneRef.current) {
      setCustomerName(matches[0].customerName);
    }
  }, []);

  const handleSelectMatchedCustomerName = useCallback((selectedName: string) => {
    customerNameManuallyEditedForPhoneRef.current = true;
    setCustomerName(selectedName);
    setIsCustomerMatchesDropdownOpen(false);
  }, []);

  const handleClearCustomerName = useCallback(
    (e: React.SyntheticEvent) => {
      e.preventDefault();
      e.stopPropagation();
      customerNameManuallyEditedForPhoneRef.current = true;
      setCustomerName('');
      if (matchedCustomerProfiles.length > 1) {
        setIsCustomerMatchesDropdownOpen(true);
      }
      requestAnimationFrame(() => {
        customerNameInputRef.current?.focus();
      });
    },
    [matchedCustomerProfiles.length]
  );

  const handleClearCustomerPhone = useCallback((e: React.SyntheticEvent) => {
    e.preventDefault();
    e.stopPropagation();
    customerNameManuallyEditedForPhoneRef.current = false;
    setCustomerPhone('');
    setMatchedCustomerProfiles([]);
    setIsCustomerMatchesDropdownOpen(false);
    requestAnimationFrame(() => {
      customerPhoneInputRef.current?.focus();
    });
  }, []);

  // Query local & cloud databases for all customer profiles linked to the entered Phone / Mobile number
  useEffect(() => {
    const trimmedPhone = customerPhone.trim();
    const digits = trimmedPhone.replace(/\D/g, '');
    if (!trimmedPhone || (digits.length < 3 && trimmedPhone.length < 3)) {
      setMatchedCustomerProfiles([]);
      setIsCustomerMatchesDropdownOpen(false);
      return;
    }

    const localMatches = findCustomerMatchesByPhoneLocal(trimmedPhone, invoices, userId);
    applyPhoneMatchesToForm(localMatches);

    if (!userId) return;

    const controller = new AbortController();
    const timer = setTimeout(() => {
      void lookupCustomerMatchesByPhoneCloud(trimmedPhone, userId, controller.signal).then(
        (cloudMatches) => {
          if (!controller.signal.aborted) {
            applyPhoneMatchesToForm(cloudMatches);
          }
        }
      );
    }, 120);

    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [customerPhone, invoices, userId, applyPhoneMatchesToForm]);

  // Advance Section: Allow Invoice Deletion setting
  const [allowInvoiceDelete, setAllowInvoiceDelete] = useState<boolean>(() =>
    getPosAdvanceInvoiceDeleteEnabled(userId)
  );

  useEffect(() => {
    setAllowInvoiceDelete(getPosAdvanceInvoiceDeleteEnabled(userId));
    const handleAdvanceDeleteSync = (e: Event) => {
      const next = (e as CustomEvent)?.detail?.enabled;
      if (typeof next === 'boolean') {
        setAllowInvoiceDelete(next);
      } else {
        setAllowInvoiceDelete(getPosAdvanceInvoiceDeleteEnabled(userId));
      }
    };
    window.addEventListener('calcmax:pos-advance-delete-changed', handleAdvanceDeleteSync);
    return () => {
      window.removeEventListener('calcmax:pos-advance-delete-changed', handleAdvanceDeleteSync);
    };
  }, [userId]);

  // Inventory stock alert push notification preference
  const stockAlertsStorageKey = `pos_stock_alerts_enabled_${userId || 'guest'}`;
  const [stockAlertsEnabled, setStockAlertsEnabled] = useState<boolean>(() => {
    if (typeof window === 'undefined') return false;
    try {
      return window.localStorage.getItem(`pos_stock_alerts_enabled_${userId || 'guest'}`) === 'true';
    } catch {
      return false;
    }
  });

  useEffect(() => {
    if (typeof window === 'undefined') return;
    try {
      setStockAlertsEnabled(window.localStorage.getItem(stockAlertsStorageKey) === 'true');
    } catch {
      setStockAlertsEnabled(false);
    }
  }, [stockAlertsStorageKey]);

  // Sticky Cart sheet pull-down-to-close state
  const cartDragY = useMotionValue(0);
  const cartBackdropOpacity = useTransform(cartDragY, [0, 260], [1, 0.35]);
  const cartScrollBodyRef = useRef<HTMLDivElement | null>(null);
  const cartPointerDownOnBackdropRef = useRef(false);
  const cartDragSessionRef = useRef<{
    active: boolean;
    mode: 'header' | 'body' | null;
    startY: number;
    startX: number;
    lastY: number;
    lastTime: number;
    velocityY: number;
    moved: boolean;
  }>({
    active: false,
    mode: null,
    startY: 0,
    startX: 0,
    lastY: 0,
    lastTime: 0,
    velocityY: 0,
    moved: false,
  });

  // Quick Custom Item modal
  const [showCustomItemModal, setShowCustomItemModal] = useState(false);
  const [customItemName, setCustomItemName] = useState('');
  const [customItemPrice, setCustomItemPrice] = useState('');
  const [customItemQty, setCustomItemQty] = useState('1');
  const [customItemUnit, setCustomItemUnit] = useState('pcs');
  const [customItemTax, setCustomItemTax] = useState('0');

  // Inventory filter & Product Modal state
  const [inventorySearch, setInventorySearch] = useState('');
  const [inventoryStockFilter, setInventoryStockFilter] = useState<'all' | 'low' | 'out'>('all');
  const [editingProduct, setEditingProduct] = useState<PosProduct | null>(null);
  const [isProductModalOpen, setIsProductModalOpen] = useState(false);
  const [confirmDeleteProduct, setConfirmDeleteProduct] = useState<PosProduct | null>(null);
  const [pendingDownload, setPendingDownload] = useState<DownloadConfirmConfig | null>(null);

  // Product Form fields
  const [formSku, setFormSku] = useState('');
  const [formName, setFormName] = useState('');
  const [formCategory, setFormCategory] = useState('General');
  const [formPrice, setFormPrice] = useState('');
  const [formCostPrice, setFormCostPrice] = useState('');
  const [formTaxRate, setFormTaxRate] = useState('5');
  const [formUnit, setFormUnit] = useState('pcs');
  const [formStockQty, setFormStockQty] = useState('10');
  const [formLowStockThreshold, setFormLowStockThreshold] = useState('5');

  // Invoice History & Thermal Print Preview Modal
  const [invoiceSearch, setInvoiceSearch] = useState('');
  const [invoiceModeFilter, setInvoiceModeFilter] = useState<'all' | PaymentMode>('all');
  const [activeInvoicePreview, setActiveInvoicePreview] = useState<PosInvoice | null>(null);
  const [previewPaperWidth, setPreviewPaperWidth] = useState<ThermalPaperWidth>(
    businessProfile.preferredPrintWidth || '80mm'
  );
  const [isInvoiceOptionsMenuOpen, setIsInvoiceOptionsMenuOpen] = useState(false);
  const invoiceOptionsMenuBtnRef = useRef<HTMLButtonElement | null>(null);

  const activeInvoicePreviewId = activeInvoicePreview?.id ?? null;
  useEffect(() => {
    setIsInvoiceOptionsMenuOpen(false);
  }, [activeInvoicePreviewId]);

  // Store Settings Modal
  const [isStoreSettingsOpen, setIsStoreSettingsOpen] = useState(false);
  const [profileForm, setProfileForm] = useState<PosBusinessProfile>(businessProfile);
  const [profileDefaultTaxInput, setProfileDefaultTaxInput] = useState<string>(() =>
    businessProfile.defaultTaxRate ? String(businessProfile.defaultTaxRate) : '0'
  );

  // Reports Filter
  const [internalReportRange, setInternalReportRange] = useState<PosReportRange>(
    activeReportRange ?? 'today'
  );
  const reportRange = activeReportRange ?? internalReportRange;
  const setReportRange = useCallback(
    (next: PosReportRange) => {
      setInternalReportRange(next);
      onReportRangeChange?.(next);
    },
    [onReportRangeChange]
  );

  const showToast = useCallback(
    (msg: string, tone: 'success' | 'error' | 'info' = 'success') => {
      setToastMessage({ message: msg, tone });
    },
    []
  );

  // Measured height for viewport-pinned top header (Billing 'Current Bill', Inventory status filters, Invoices payment mode filters)
  const stickyHeaderRef = useRef<HTMLDivElement | null>(null);
  const [stickyHeaderHeight, setStickyHeaderHeight] = useState<number>(0);

  const stockAlertLastSentKey = `pos_stock_alert_last_sent_date_${userId || 'guest'}`;

  const getLocalDateKey = () => {
    const now = new Date();
    const yyyy = now.getFullYear();
    const mm = String(now.getMonth() + 1).padStart(2, '0');
    const dd = String(now.getDate()).padStart(2, '0');
    return `${yyyy}-${mm}-${dd}`;
  };

  const notifyStockAlertsIfEnabled = useCallback(
    async (catalog: PosProduct[], overrideEnabled = false) => {
      if ((!stockAlertsEnabled && !overrideEnabled) || catalog.length === 0) return;
      if (typeof window === 'undefined' || !('Notification' in window)) return;
      if (Notification.permission !== 'granted') return;

      const todayKey = getLocalDateKey();
      try {
        if (window.localStorage.getItem(stockAlertLastSentKey) === todayKey) {
          return;
        }
      } catch {
        // ignore storage read error
      }

      const belowLimit = catalog.filter(
        (p) => p.isActive && (p.stockQty <= 0 || p.stockQty <= p.lowStockThreshold)
      );
      if (belowLimit.length === 0) return;

      const body =
        belowLimit.length === 1
          ? belowLimit[0].stockQty <= 0
            ? `${belowLimit[0].name} (${belowLimit[0].sku}) is out of stock (limit: ${belowLimit[0].lowStockThreshold} ${belowLimit[0].unit}).`
            : `${belowLimit[0].name} (${belowLimit[0].sku}) is below limit: ${belowLimit[0].stockQty} ${belowLimit[0].unit} remaining.`
          : `${belowLimit.length} items are at or below their stock limit: ${belowLimit
              .slice(0, 3)
              .map((p) => `${p.name} (${p.stockQty} ${p.unit})`)
              .join(', ')}${belowLimit.length > 3 ? '…' : ''}.`;

      const delivered = await sendServiceWorkerPushNotification('Daily Low Stock Alert', {
        body,
        tag: `calcmax-daily-stock-alert-${todayKey}`,
        url: '/',
      });

      if (delivered) {
        try {
          window.localStorage.setItem(stockAlertLastSentKey, todayKey);
        } catch {
          // ignore storage write error
        }
      }
    },
    [stockAlertsEnabled, stockAlertLastSentKey]
  );

  const handleToggleStockAlerts = useCallback(async () => {
    if (stockAlertsEnabled) {
      setStockAlertsEnabled(false);
      try {
        window.localStorage.setItem(stockAlertsStorageKey, 'false');
      } catch {
        // ignore storage errors
      }
      return;
    }

    if (typeof window === 'undefined' || !('Notification' in window)) {
      showToast('System push notifications are not supported on this device');
      return;
    }

    const permission = await requestNotificationPermission();
    if (permission !== 'granted') {
      setStockAlertsEnabled(false);
      try {
        window.localStorage.setItem(stockAlertsStorageKey, 'false');
      } catch {
        // ignore storage errors
      }
      showToast('Allow system notifications in browser settings to enable daily stock alerts');
      return;
    }

    setStockAlertsEnabled(true);
    try {
      window.localStorage.setItem(stockAlertsStorageKey, 'true');
    } catch {
      // ignore storage errors
    }

    void notifyStockAlertsIfEnabled(products, true);
  }, [
    stockAlertsEnabled,
    stockAlertsStorageKey,
    showToast,
    notifyStockAlertsIfEnabled,
    products,
  ]);

  // Run daily system-level stock alert check on mount, catalog updates, tab resume, and periodic intervals
  useEffect(() => {
    if (!stockAlertsEnabled) return;
    void notifyStockAlertsIfEnabled(products);

    const handleVisibility = () => {
      if (document.visibilityState === 'visible') {
        void notifyStockAlertsIfEnabled(products);
      }
    };
    const intervalId = window.setInterval(() => {
      void notifyStockAlertsIfEnabled(products);
    }, 30 * 60 * 1000);

    document.addEventListener('visibilitychange', handleVisibility);
    return () => {
      window.clearInterval(intervalId);
      document.removeEventListener('visibilitychange', handleVisibility);
    };
  }, [stockAlertsEnabled, products, notifyStockAlertsIfEnabled]);

  useEffect(() => {
    if (!toastMessage) return;
    const durationMs = toastMessage.tone === 'error' ? 4500 : 2800;
    const timer = setTimeout(() => setToastMessage(null), durationMs);
    return () => clearTimeout(timer);
  }, [toastMessage]);

  const hasAnyModalOpen =
    isProductModalOpen ||
    Boolean(activeInvoicePreview) ||
    isStoreSettingsOpen ||
    showCustomItemModal ||
    isCheckoutOpen ||
    Boolean(confirmDeleteProduct) ||
    Boolean(pendingDownload);

  useEffect(() => {
    onFullScreenChange?.(
      isActive &&
        (isProductModalOpen ||
          showCustomItemModal ||
          Boolean(activeInvoicePreview) ||
          isStoreSettingsOpen)
    );
    return () => {
      onFullScreenChange?.(false);
    };
  }, [
    isActive,
    isProductModalOpen,
    showCustomItemModal,
    activeInvoicePreview,
    isStoreSettingsOpen,
    onFullScreenChange,
  ]);

  useEffect(() => {
    onSubOverlayChange?.(isActive && hasAnyModalOpen);
    return () => {
      onSubOverlayChange?.(false);
    };
  }, [isActive, hasAnyModalOpen, onSubOverlayChange]);

  useEffect(() => {
    if (cartItems.length === 0) {
      setIsCheckoutOpen(false);
      setIsUpiQrOpen(false);
      setCheckoutStepDirection(0);
      setCheckoutStep(1);
    }
  }, [cartItems.length]);

  // Dynamic visualViewport tracking so on-screen keyboards never obscure inputs in Add SKU, Custom Item, Invoice Details, Store Setup, or Cart
  const [viewportMetrics, setViewportMetrics] = useState<{
    height: number | null;
    offsetTop: number;
    keyboardOpen: boolean;
  }>({
    height: null,
    offsetTop: 0,
    keyboardOpen: false,
  });

  const activeFocusedFieldRef = useRef<HTMLElement | null>(null);
  const baselineViewportHeightRef = useRef<number>(0);
  const savedWindowScrollYRef = useRef<number>(0);

  const scrollFocusedFieldIntoView = useCallback(
    (target: HTMLElement | null, immediate = false) => {
      if (!target || typeof window === 'undefined' || !document.contains(target)) return;
      if (window.scrollY !== 0 || window.scrollX !== 0) {
        window.scrollTo(0, 0);
      }

      const scrollContainer = target.closest(
        '[data-keyboard-scroll-container="true"]'
      ) as HTMLElement | null;

      if (scrollContainer) {
        const vv = window.visualViewport;
        const vvTop = vv ? Math.max(0, Math.round(vv.offsetTop)) : 0;
        const vvHeight = vv ? Math.round(vv.height) : window.innerHeight;

        const containerRect = scrollContainer.getBoundingClientRect();
        const targetRect = target.getBoundingClientRect();

        // Clamp the visible region of the scroll container to the active visualViewport above the keyboard
        const visibleTop = Math.max(containerRect.top, vvTop);
        const visibleBottom = Math.min(containerRect.bottom, vvTop + vvHeight);
        const visibleHeight = visibleBottom - visibleTop;
        if (visibleHeight <= 0) return;

        // Keep the field's label above it visible while clearing the sticky bottom action bar
        const maxTopOffset = Math.max(10, Math.floor((visibleHeight - targetRect.height) * 0.42));
        const topSafeOffset = Math.min(48, maxTopOffset);
        const bottomSafeOffset = Math.min(36, Math.max(14, Math.floor(visibleHeight * 0.14)));

        const safeTopEdge = visibleTop + topSafeOffset;
        const safeBottomEdge = visibleBottom - bottomSafeOffset;

        if (targetRect.bottom > safeBottomEdge || targetRect.top < safeTopEdge) {
          const preferredTop = Math.max(
            safeTopEdge,
            Math.min(
              visibleTop + Math.round((visibleHeight - targetRect.height) * 0.34),
              Math.max(safeTopEdge, safeBottomEdge - targetRect.height)
            )
          );
          const delta = targetRect.top - preferredTop;
          if (Math.abs(delta) > 2) {
            const nextTop = Math.max(0, scrollContainer.scrollTop + delta);
            if (immediate) {
              scrollContainer.scrollTop = nextTop;
            } else {
              scrollContainer.scrollTo({
                top: nextTop,
                behavior: 'smooth',
              });
            }
          }
        }
        return;
      }

      try {
        target.scrollIntoView({
          behavior: immediate ? 'auto' : 'smooth',
          block: 'center',
          inline: 'nearest',
        });
      } catch {
        // ignore environments where scrollIntoView options are unsupported
      }
    },
    []
  );

  const isKeyboardTrackedOverlayOpen =
    isActive &&
    (isProductModalOpen ||
      showCustomItemModal ||
      isCheckoutOpen ||
      Boolean(activeInvoicePreview) ||
      isStoreSettingsOpen);

  // Preserve & restore underlying page scroll when opening/closing full-screen overlays
  useEffect(() => {
    if (!isKeyboardTrackedOverlayOpen) return;
    const rawZoom = Number(document.documentElement.dataset.desktopZoom || '1');
    const activeZoom = Number.isFinite(rawZoom) && rawZoom > 0 ? rawZoom : 1;
    savedWindowScrollYRef.current = window.scrollY;
    baselineViewportHeightRef.current = Math.round(
      Math.max(
        window.innerHeight || 0,
        window.visualViewport?.height || 0
      ) / activeZoom
    );
    return () => {
      baselineViewportHeightRef.current = 0;
      if (savedWindowScrollYRef.current > 0 && window.scrollY === 0) {
        window.scrollTo(0, savedWindowScrollYRef.current);
      }
    };
  }, [isKeyboardTrackedOverlayOpen]);

  useEffect(() => {
    if (!isKeyboardTrackedOverlayOpen) {
      activeFocusedFieldRef.current = null;
      setViewportMetrics({ height: null, offsetTop: 0, keyboardOpen: false });
      return;
    }

    if (isCheckoutOpen) {
      cartDragY.set(0);
    }

    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';

    let postResizeTimer: number | null = null;
    let settleTimer: number | null = null;
    const syncViewport = () => {
      const vv = window.visualViewport;
      const rawZoom = Number(document.documentElement.dataset.desktopZoom || '1');
      const activeZoom = Number.isFinite(rawZoom) && rawZoom > 0 ? rawZoom : 1;
      const scaledInnerHeight = Math.round(window.innerHeight / activeZoom);
      const effectiveHeight = Math.round((vv ? vv.height : window.innerHeight) / activeZoom);
      const nextOffsetTop = vv ? Math.max(0, Math.round(vv.offsetTop / activeZoom)) : 0;

      // Track baseline height across both overlays-content and adjustResize WebViews
      const activeEl = document.activeElement as HTMLElement | null;
      const isFieldFocused = Boolean(activeEl && activeEl.matches('input, select, textarea'));
      if (!isFieldFocused && effectiveHeight > baselineViewportHeightRef.current) {
        baselineViewportHeightRef.current = effectiveHeight;
      } else if (baselineViewportHeightRef.current === 0) {
        baselineViewportHeightRef.current = Math.max(scaledInnerHeight, effectiveHeight);
      }

      const referenceHeight = Math.max(scaledInnerHeight, baselineViewportHeightRef.current);
      const kbOpen = isFieldFocused || referenceHeight - effectiveHeight > 80;

      setViewportMetrics((prev) =>
        prev.height === effectiveHeight &&
        prev.offsetTop === nextOffsetTop &&
        prev.keyboardOpen === kbOpen
          ? prev
          : { height: effectiveHeight, offsetTop: nextOffsetTop, keyboardOpen: kbOpen }
      );

      if (activeFocusedFieldRef.current) {
        if (postResizeTimer !== null) window.clearTimeout(postResizeTimer);
        if (settleTimer !== null) window.clearTimeout(settleTimer);
        window.requestAnimationFrame(() => {
          scrollFocusedFieldIntoView(activeFocusedFieldRef.current, true);
        });
        postResizeTimer = window.setTimeout(() => {
          scrollFocusedFieldIntoView(activeFocusedFieldRef.current, false);
        }, 120);
        settleTimer = window.setTimeout(() => {
          scrollFocusedFieldIntoView(activeFocusedFieldRef.current, false);
        }, 380);
      }
    };

    syncViewport();
    const vv = window.visualViewport;
    vv?.addEventListener('resize', syncViewport);
    vv?.addEventListener('scroll', syncViewport);
    window.addEventListener('resize', syncViewport);
    window.addEventListener('calcmax:desktop-zoom', syncViewport);

    const handleEsc = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (pendingDownload) setPendingDownload(null);
        else if (confirmDeleteProduct) setConfirmDeleteProduct(null);
        else if (isUpiQrOpen) setIsUpiQrOpen(false);
        else if (activeInvoicePreview) setActiveInvoicePreview(null);
        else if (isStoreSettingsOpen) setIsStoreSettingsOpen(false);
        else if (showCustomItemModal) setShowCustomItemModal(false);
        else if (isProductModalOpen) setIsProductModalOpen(false);
        else if (isCheckoutOpen) {
          if (checkoutStep > 1) {
            goToCheckoutStep(checkoutStep === 3 ? 2 : 1);
          } else {
            setIsCheckoutOpen(false);
          }
        }
      }
    };
    window.addEventListener('keydown', handleEsc);

    return () => {
      if (postResizeTimer !== null) window.clearTimeout(postResizeTimer);
      if (settleTimer !== null) window.clearTimeout(settleTimer);
      document.body.style.overflow = prevOverflow;
      vv?.removeEventListener('resize', syncViewport);
      vv?.removeEventListener('scroll', syncViewport);
      window.removeEventListener('resize', syncViewport);
      window.removeEventListener('calcmax:desktop-zoom', syncViewport);
      window.removeEventListener('keydown', handleEsc);
    };
  }, [
    isKeyboardTrackedOverlayOpen,
    pendingDownload,
    confirmDeleteProduct,
    isUpiQrOpen,
    activeInvoicePreview,
    isStoreSettingsOpen,
    showCustomItemModal,
    isProductModalOpen,
    isCheckoutOpen,
    checkoutStep,
    goToCheckoutStep,
    cartDragY,
    scrollFocusedFieldIntoView,
  ]);

  // Re-sync scroll position after React commits updated viewportMetrics.height on keyboard open/resize
  useEffect(() => {
    if (!isKeyboardTrackedOverlayOpen || !activeFocusedFieldRef.current) return;
    const rafId = window.requestAnimationFrame(() => {
      scrollFocusedFieldIntoView(activeFocusedFieldRef.current, true);
    });
    return () => window.cancelAnimationFrame(rafId);
  }, [
    isKeyboardTrackedOverlayOpen,
    viewportMetrics.height,
    viewportMetrics.keyboardOpen,
    scrollFocusedFieldIntoView,
  ]);

  const handleKeyboardFocusScroll = useCallback(
    (e: React.FocusEvent<HTMLElement>) => {
      const target = e.target as HTMLElement | null;
      if (!target || !target.matches('input, select, textarea')) return;

      activeFocusedFieldRef.current = target;
      setViewportMetrics((prev) => (prev.keyboardOpen ? prev : { ...prev, keyboardOpen: true }));
      window.requestAnimationFrame(() => scrollFocusedFieldIntoView(target, false));
      window.setTimeout(() => scrollFocusedFieldIntoView(target, false), 120);
      window.setTimeout(() => scrollFocusedFieldIntoView(target, false), 260);
      window.setTimeout(() => scrollFocusedFieldIntoView(target, false), 440);
      window.setTimeout(() => scrollFocusedFieldIntoView(target, false), 620);
    },
    [scrollFocusedFieldIntoView]
  );

  const handleKeyboardInputScroll = useCallback(
    (e: React.FormEvent<HTMLElement>) => {
      const target = e.target as HTMLElement | null;
      if (!target || !target.matches('input, select, textarea')) return;
      activeFocusedFieldRef.current = target;
      window.requestAnimationFrame(() => scrollFocusedFieldIntoView(target, true));
    },
    [scrollFocusedFieldIntoView]
  );

  const handleKeyboardBlur = useCallback(() => {
    window.requestAnimationFrame(() => {
      const activeEl = document.activeElement as HTMLElement | null;
      if (!activeEl || !activeEl.matches('input, select, textarea')) {
        activeFocusedFieldRef.current = null;
        setViewportMetrics((prev) =>
          !prev.keyboardOpen ? prev : { ...prev, keyboardOpen: false }
        );
      }
    });
  }, []);

  const finishCartDrag = useCallback(() => {
    const session = cartDragSessionRef.current;
    if (!session.active) return;
    const currentY = cartDragY.get();
    const shouldDismiss = currentY > 75 || (currentY > 20 && session.velocityY > 0.4);
    session.active = false;
    session.mode = null;
    if (shouldDismiss) {
      setIsCheckoutOpen(false);
    } else if (currentY > 0) {
      animate(cartDragY, 0, {
        type: 'spring',
        stiffness: 420,
        damping: 34,
      });
    }
  }, [cartDragY]);

  const handleCartDragStart = useCallback(
    (clientX: number, clientY: number, mode: 'header' | 'body', target: EventTarget | null) => {
      if (
        target instanceof Element &&
        target.closest('button, a, input, select, textarea, [data-no-drag="true"]')
      ) {
        return;
      }
      cartDragSessionRef.current = {
        active: true,
        mode,
        startY: clientY,
        startX: clientX,
        lastY: clientY,
        lastTime: performance.now(),
        velocityY: 0,
        moved: false,
      };
    },
    []
  );

  const handleCartDragMove = useCallback(
    (clientX: number, clientY: number, preventDefault?: () => void) => {
      const session = cartDragSessionRef.current;
      if (!session.active) return;
      const deltaY = clientY - session.startY;
      const deltaX = clientX - session.startX;

      if (session.mode === 'body') {
        const scrollTop = cartScrollBodyRef.current?.scrollTop ?? 0;
        if (!session.moved) {
          if (scrollTop > 0 || deltaY <= 4 || Math.abs(deltaX) > Math.abs(deltaY)) {
            if (deltaY < -4 || scrollTop > 0) {
              session.active = false;
            }
            return;
          }
        }
      }

      if (deltaY > 0 || session.moved) {
        const clampedY = Math.max(0, deltaY);
        if (clampedY > 3) {
          session.moved = true;
        }
        const now = performance.now();
        const dt = Math.max(1, now - session.lastTime);
        session.velocityY = (clientY - session.lastY) / dt;
        session.lastY = clientY;
        session.lastTime = now;
        cartDragY.set(clampedY);
        if (session.moved && preventDefault) {
          preventDefault();
        }
      }
    },
    [cartDragY]
  );

  useEffect(() => {
    if (!isCheckoutOpen) return;
    const onMouseMove = (e: MouseEvent) => {
      if (!cartDragSessionRef.current.active) return;
      handleCartDragMove(e.clientX, e.clientY, () => e.preventDefault());
    };
    const onMouseUp = () => {
      if (!cartDragSessionRef.current.active) return;
      finishCartDrag();
    };
    window.addEventListener('mousemove', onMouseMove);
    window.addEventListener('mouseup', onMouseUp);
    return () => {
      window.removeEventListener('mousemove', onMouseMove);
      window.removeEventListener('mouseup', onMouseUp);
    };
  }, [isCheckoutOpen, handleCartDragMove, finishCartDrag]);

  const prevCloseSignalRef = useRef(closeSubViewSignal);

  useEffect(() => {
    if (closeSubViewSignal === prevCloseSignalRef.current) return;
    prevCloseSignalRef.current = closeSubViewSignal;

    if (confirmDeleteProduct) setConfirmDeleteProduct(null);
    else if (isUpiQrOpen) setIsUpiQrOpen(false);
    else if (activeInvoicePreview) setActiveInvoicePreview(null);
    else if (isProductModalOpen) setIsProductModalOpen(false);
    else if (isStoreSettingsOpen) setIsStoreSettingsOpen(false);
    else if (showCustomItemModal) setShowCustomItemModal(false);
    else if (isCheckoutOpen) {
      if (checkoutStep > 1) {
        goToCheckoutStep(checkoutStep === 3 ? 2 : 1);
      } else {
        setIsCheckoutOpen(false);
      }
    }
  }, [
    closeSubViewSignal,
    confirmDeleteProduct,
    isUpiQrOpen,
    activeInvoicePreview,
    isProductModalOpen,
    isStoreSettingsOpen,
    showCustomItemModal,
    isCheckoutOpen,
    checkoutStep,
    goToCheckoutStep,
  ]);

  const isStoreSettingsOpenRef = useRef(isStoreSettingsOpen);
  useEffect(() => {
    isStoreSettingsOpenRef.current = isStoreSettingsOpen;
  }, [isStoreSettingsOpen]);

  const applySyncedBusinessProfile = useCallback((nextProfile: PosBusinessProfile) => {
    setBusinessProfile(nextProfile);
    setPreviewPaperWidth(nextProfile.preferredPrintWidth || '80mm');
    if (!isStoreSettingsOpenRef.current) {
      setProfileForm(nextProfile);
    }
  }, []);

  const handleCloudSync = useCallback(
    async (silent = false, delta = false, force = false) => {
      const res = await syncPosDataWithCloud(userId, { delta, force });
      setProducts(res.products);
      setInvoices(res.invoices);
      if (res.profile) {
        applySyncedBusinessProfile(res.profile);
      }
      if (!silent) {
        showToast(
          res.cloudConnected
            ? 'Cloud POS, Store Profile & Inventory synchronized'
            : userId
              ? 'Store Profile synced to account (run POS SQL for cloud inventory tables)'
              : 'Local mode active — sign in for real-time cloud sync'
        );
      }
    },
    [userId, showToast, applySyncedBusinessProfile]
  );

  // Hydrate immediately from authenticated user's cloud metadata when signing in on a new device
  useEffect(() => {
    if (!userId) return;
    const metaCustomerDir = currentUser?.user_metadata?.pos_customer_directory;
    if (Array.isArray(metaCustomerDir) && metaCustomerDir.length > 0) {
      mergePosCustomerProfiles(userId, [], metaCustomerDir, getLocalPosInvoices(userId));
    }
    const metaRaw = currentUser?.user_metadata?.pos_business_profile;
    if (!metaRaw || !hasCustomPosBusinessProfile(metaRaw)) return;
    const cloudMetaProfile = normalizePosBusinessProfile(metaRaw);
    const localProf = getPosBusinessProfile(userId);
    const localHasCustom = hasCustomPosBusinessProfile(localProf);
    const localTime = localProf.updatedAt ? Date.parse(localProf.updatedAt) : 0;
    const cloudTime = cloudMetaProfile.updatedAt ? Date.parse(cloudMetaProfile.updatedAt) : 0;

    if (!localHasCustom || cloudTime > localTime) {
      const saved = savePosBusinessProfile(cloudMetaProfile, userId, {
        preserveTimestamp: true,
        silent: true,
      });
      applySyncedBusinessProfile(saved);
    }
  }, [userId, currentUser, applySyncedBusinessProfile]);

  const prevPosRefreshSignalRef = useRef(refreshSignal);
  useEffect(() => {
    setProducts(getLocalPosProducts(userId));
    setInvoices(getLocalPosInvoices(userId));
    const prof = getPosBusinessProfile(userId);
    setBusinessProfile(prof);
    setProfileForm(prof);
    setPreviewPaperWidth(prof.preferredPrintWidth || '80mm');

    const isManualRefresh = refreshSignal > prevPosRefreshSignalRef.current;
    prevPosRefreshSignalRef.current = refreshSignal;

    if (isManualRefresh) {
      void handleCloudSync(true, false, true);
      return;
    }

    // Defer background cloud sync until after paint so Bill tab transition renders instantaneously
    return scheduleBackgroundSync(() => {
      void handleCloudSync(true, true, false);
    }, 250);
  }, [userId, refreshSignal, handleCloudSync]);

  useEffect(() => {
    const handleCrossTabPosUpdate = (evt: Event) => {
      const customEvt = evt as CustomEvent<{ source?: string }>;
      if (customEvt?.detail?.source === 'broadcast') {
        setProducts(getLocalPosProducts(userId));
        setInvoices(getLocalPosInvoices(userId));
        applySyncedBusinessProfile(getPosBusinessProfile(userId));
      }
    };
    window.addEventListener('calcmax:pos-updated', handleCrossTabPosUpdate);
    return () => {
      window.removeEventListener('calcmax:pos-updated', handleCrossTabPosUpdate);
    };
  }, [userId, applySyncedBusinessProfile]);

  useEffect(() => {
    if (!userId) return;
    let channel: any = null;
    try {
      const supabase = createClient();
      channel = supabase
        .channel(`pos_realtime_${userId}`, {
          config: {
            broadcast: { self: false },
          },
        })
        .on(
          'broadcast',
          { event: 'pos_mutation' },
          ({ payload }: { payload: PosRealtimeMutationPayload }) => {
            if (!payload) return;
            const applied = applyRealtimePosMutation(payload, userId);
            setProducts(applied.products);
            setInvoices(applied.invoices);
            if (payload.type === 'profile_upsert') {
              applySyncedBusinessProfile(applied.profile);
            }
          }
        )
        .on(
          'postgres_changes',
          {
            event: '*',
            schema: 'public',
            table: 'pos_products',
            filter: `user_id=eq.${userId}`,
          },
          (payload: any) => {
            const applied = applyPostgresChangePayload('pos_products', payload, userId);
            if (applied.handledDirectly) {
              setProducts(applied.products);
            } else {
              void handleCloudSync(true, true, true);
            }
          }
        )
        .on(
          'postgres_changes',
          {
            event: '*',
            schema: 'public',
            table: 'pos_invoices',
            filter: `user_id=eq.${userId}`,
          },
          (payload: any) => {
            const applied = applyPostgresChangePayload('pos_invoices', payload, userId);
            if (applied.handledDirectly) {
              setInvoices(applied.invoices);
            } else {
              void handleCloudSync(true, true, true);
            }
          }
        )
        .on(
          'postgres_changes',
          {
            event: '*',
            schema: 'public',
            table: 'pos_store_profiles',
            filter: `user_id=eq.${userId}`,
          },
          (payload: any) => {
            const applied = applyPostgresChangePayload('pos_store_profiles', payload, userId);
            if (applied.handledDirectly) {
              applySyncedBusinessProfile(applied.profile);
            } else {
              void handleCloudSync(true, true, true);
            }
          }
        )
        .on(
          'postgres_changes',
          {
            event: '*',
            schema: 'public',
            table: 'pos_customers',
            filter: `user_id=eq.${userId}`,
          },
          (payload: any) => {
            const applied = applyPostgresChangePayload('pos_customers', payload, userId);
            if (!applied.handledDirectly) {
              void handleCloudSync(true, true, true);
            }
          }
        )
        .subscribe((status: string) => {
          if (status === 'SUBSCRIBED') {
            registerPosRealtimeChannel(channel, userId);
          }
        });
    } catch {
      // ignore realtime subscription errors when offline
    }

    return () => {
      registerPosRealtimeChannel(null, null);
      if (channel) {
        try {
          const supabase = createClient();
          void supabase.removeChannel(channel);
        } catch {
          // ignore
        }
      }
    };
  }, [userId, handleCloudSync, applySyncedBusinessProfile]);

  const currencySymbol = businessProfile.currencySymbol || '₹';

  const lowStockProducts = useMemo(
    () =>
      products.filter(
        (p) => p.isActive && p.stockQty > 0 && p.stockQty <= p.lowStockThreshold
      ),
    [products]
  );

  const outOfStockProducts = useMemo(
    () => products.filter((p) => p.isActive && p.stockQty <= 0),
    [products]
  );

  const categories = useMemo(() => {
    const set = new Set<string>(['All']);
    for (const p of products) {
      if (p.category) set.add(p.category);
    }
    return Array.from(set);
  }, [products]);

  useEffect(() => {
    const el = stickyHeaderRef.current;
    if (!el || typeof window === 'undefined') return;
    const updateHeight = () => {
      const nextHeight = Math.ceil(el.getBoundingClientRect().height);
      if (nextHeight > 0) {
        setStickyHeaderHeight((prev) => (prev !== nextHeight ? nextHeight : prev));
      }
    };
    updateHeight();
    const rafId = window.requestAnimationFrame(updateHeight);
    let observer: ResizeObserver | null = null;
    if (typeof ResizeObserver !== 'undefined') {
      observer = new ResizeObserver(() => {
        updateHeight();
      });
      observer.observe(el);
    }
    window.addEventListener('resize', updateHeight, { passive: true });
    return () => {
      window.cancelAnimationFrame(rafId);
      observer?.disconnect();
      window.removeEventListener('resize', updateHeight);
    };
  }, [subTab, cartItems.length, categories.length]);

  const allProductCategories = useMemo(() => {
    const set = new Set<string>(STANDARD_PRODUCT_CATEGORIES);
    for (const p of products) {
      const trimmed = p.category?.trim();
      if (trimmed) set.add(trimmed);
    }
    return Array.from(set);
  }, [products]);

  const filteredPosProducts = useMemo(() => {
    const q = posSearchQuery.trim().toLowerCase();
    return products.filter((p) => {
      if (!p.isActive) return false;
      if (selectedCategory !== 'All' && p.category !== selectedCategory) return false;
      if (!q) return true;
      return (
        p.name.toLowerCase().includes(q) ||
        p.sku.toLowerCase().includes(q) ||
        (p.barcode && p.barcode.toLowerCase().includes(q)) ||
        p.category.toLowerCase().includes(q)
      );
    });
  }, [products, posSearchQuery, selectedCategory]);

  const computeLineItem = useCallback(
    (
      base: Omit<PosInvoiceItem, 'lineSubtotal' | 'lineDiscount' | 'lineTax' | 'lineTotal'>
    ): PosInvoiceItem => {
      const qty = Math.max(0.001, Number(base.quantity) || 1);
      const price = Math.max(0, Number(base.unitPrice) || 0);
      const discPct = Math.min(100, Math.max(0, Number(base.discountPercent) || 0));
      const taxPct = businessProfile.enableItemTax
        ? Math.min(100, Math.max(0, Number(base.taxRate) || 0))
        : 0;

      const lineSubtotal = Number((qty * price).toFixed(2));
      const lineDiscount = Number(((lineSubtotal * discPct) / 100).toFixed(2));
      const taxable = Math.max(0, lineSubtotal - lineDiscount);
      const lineTax = Number(((taxable * taxPct) / 100).toFixed(2));
      const lineTotal = Number((taxable + lineTax).toFixed(2));

      return {
        ...base,
        quantity: qty,
        unitPrice: price,
        discountPercent: discPct,
        taxRate: taxPct,
        lineSubtotal,
        lineDiscount,
        lineTax,
        lineTotal,
      };
    },
    [businessProfile.enableItemTax]
  );

  const productByIdMap = useMemo(
    () => new Map(products.map((p) => [p.id, p])),
    [products]
  );

  const addProductToCart = (product: PosProduct) => {
    const liveProduct = productByIdMap.get(product.id) ?? product;
    const availableStock = Number(liveProduct.stockQty) || 0;
    if (availableStock <= 0) {
      showToast(
        `${liveProduct.name} is out of stock. Update stock in Inventory to add it to billing.`,
        'error'
      );
      return;
    }

    const existingLine = cartItems.find((item) => item.productId === liveProduct.id);
    if (existingLine && existingLine.quantity >= availableStock) {
      showToast(
        `Only ${availableStock} ${liveProduct.unit} of ${liveProduct.name} available in stock.`,
        'error'
      );
      return;
    }

    setCartItems((prev) => {
      const existingIdx = prev.findIndex((item) => item.productId === liveProduct.id);
      if (existingIdx >= 0) {
        const current = prev[existingIdx];
        if (current.quantity >= availableStock) {
          return prev;
        }
        const nextQty = Math.min(availableStock, Number((current.quantity + 1).toFixed(3)));
        const updated = computeLineItem({
          ...current,
          quantity: nextQty,
        });
        return prev.map((item, idx) => (idx === existingIdx ? updated : item));
      }
      const initialQty = Math.min(availableStock, 1);
      const newItem = computeLineItem({
        id: `line_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
        productId: liveProduct.id,
        sku: liveProduct.sku,
        name: liveProduct.name,
        unit: liveProduct.unit || 'pcs',
        quantity: initialQty,
        unitPrice: liveProduct.price,
        taxRate: liveProduct.taxRate,
        discountPercent: 0,
      });
      return [...prev, newItem];
    });
  };

  const updateCartItemQuantity = (lineId: string, delta: number) => {
    const targetItem = cartItems.find((item) => item.id === lineId);
    if (!targetItem) return;

    if (delta > 0 && targetItem.productId) {
      const liveProduct = productByIdMap.get(targetItem.productId);
      if (liveProduct) {
        const availableStock = Number(liveProduct.stockQty) || 0;
        if (availableStock <= 0) {
          showToast(
            `${liveProduct.name} is out of stock. Restock it in Inventory first.`,
            'error'
          );
          return;
        }
        if (targetItem.quantity >= availableStock) {
          showToast(
            `Only ${availableStock} ${liveProduct.unit} of ${liveProduct.name} available in stock.`,
            'error'
          );
          return;
        }
      }
    }

    setCartItems((prev) =>
      prev
        .map((item) => {
          if (item.id !== lineId) return item;
          let nextQty = Number((item.quantity + delta).toFixed(3));
          if (nextQty <= 0) return null;
          if (delta > 0 && item.productId) {
            const liveProduct = productByIdMap.get(item.productId);
            if (liveProduct && liveProduct.stockQty > 0) {
              nextQty = Math.min(liveProduct.stockQty, nextQty);
            }
          }
          return computeLineItem({ ...item, quantity: nextQty });
        })
        .filter((x): x is PosInvoiceItem => x !== null)
    );
  };

  const setCartItemQuantityDirect = (lineId: string, rawQty: string) => {
    const parsed = parseFloat(rawQty);
    if (Number.isNaN(parsed) || parsed <= 0) return;
    const targetItem = cartItems.find((item) => item.id === lineId);
    let clampedQty = Number(parsed.toFixed(3));

    if (targetItem?.productId) {
      const liveProduct = productByIdMap.get(targetItem.productId);
      if (liveProduct) {
        const availableStock = Number(liveProduct.stockQty) || 0;
        if (availableStock <= 0) {
          showToast(
            `${liveProduct.name} is out of stock. Remove it or restock in Inventory.`,
            'error'
          );
          return;
        }
        if (clampedQty > availableStock) {
          clampedQty = availableStock;
          showToast(
            `Adjusted to max available stock (${availableStock} ${liveProduct.unit}).`,
            'error'
          );
        }
      }
    }

    setCartItems((prev) =>
      prev.map((item) =>
        item.id === lineId
          ? computeLineItem({ ...item, quantity: clampedQty })
          : item
      )
    );
  };

  const removeCartItem = (lineId: string) => {
    setCartItems((prev) => prev.filter((item) => item.id !== lineId));
  };

  const handleAddCustomLineItem = (e: React.FormEvent) => {
    e.preventDefault();
    const name = customItemName.trim();
    const price = parseFloat(customItemPrice);
    const qty = parseFloat(customItemQty) || 1;
    const tax = parseFloat(customItemTax) || 0;
    if (!name || Number.isNaN(price) || price < 0) return;

    const line = computeLineItem({
      id: `line_${Date.now()}`,
      productId: null,
      sku: 'CUSTOM',
      name,
      unit: customItemUnit || 'pcs',
      quantity: Math.max(0.01, qty),
      unitPrice: price,
      taxRate: Math.min(100, Math.max(0, tax)),
      discountPercent: 0,
    });
    setCartItems((prev) => [...prev, line]);
    setCustomItemName('');
    setCustomItemPrice('');
    setCustomItemQty('1');
    setCustomItemUnit('pcs');
    setCustomItemTax('0');
    setShowCustomItemModal(false);
  };

  const billSummary = useMemo(() => {
    const rawSubtotal = cartItems.reduce((acc, item) => acc + item.lineSubtotal, 0);
    const itemLevelDiscounts = cartItems.reduce((acc, item) => acc + item.lineDiscount, 0);
    const itemLevelTaxes = cartItems.reduce((acc, item) => acc + item.lineTax, 0);

    const parsedDiscVal = Math.max(0, parseFloat(discountValue) || 0);
    const billLevelDiscount =
      discountType === 'percent'
        ? ((rawSubtotal - itemLevelDiscounts) * Math.min(100, parsedDiscVal)) / 100
        : Math.min(rawSubtotal - itemLevelDiscounts, parsedDiscVal);

    const totalDiscount = Number((itemLevelDiscounts + billLevelDiscount).toFixed(2));
    const taxableAfterDiscount = Math.max(0, rawSubtotal - totalDiscount);

    const extraBillTaxPct = Math.min(100, Math.max(0, parseFloat(billTaxRate) || 0));
    const extraBillTax = (taxableAfterDiscount * extraBillTaxPct) / 100;
    const totalTax = Number((itemLevelTaxes + extraBillTax).toFixed(2));

    const grandTotal = Number((taxableAfterDiscount + totalTax).toFixed(2));
    const tendered = parseFloat(cashTendered);
    const effectivePaid =
      paymentMode === 'cash' && !Number.isNaN(tendered) && tendered >= grandTotal
        ? tendered
        : grandTotal;
    const changeDue =
      paymentMode === 'cash' && !Number.isNaN(tendered) && tendered > grandTotal
        ? Number((tendered - grandTotal).toFixed(2))
        : 0;

    return {
      subtotal: Number(rawSubtotal.toFixed(2)),
      discountAmount: totalDiscount,
      taxAmount: totalTax,
      grandTotal,
      amountPaid: Number(effectivePaid.toFixed(2)),
      changeDue,
    };
  }, [cartItems, discountType, discountValue, billTaxRate, cashTendered, paymentMode]);

  const isCustomerInfoValid =
    customerName.trim().length > 0 && customerPhone.trim().length > 0;

  const storedUpiId = (businessProfile.upiId || '').trim();

  const upiPayableAmount = useMemo(() => {
    if (paymentMode === 'split') {
      const cashVal = parseFloat(splitCashAmount) || 0;
      const rawDigital = parseFloat(splitDigitalAmount);
      const digitalVal = !Number.isNaN(rawDigital)
        ? rawDigital
        : Math.max(0, billSummary.grandTotal - cashVal);
      return Number(Math.max(0, digitalVal).toFixed(2));
    }
    return Number(Math.max(0, billSummary.grandTotal).toFixed(2));
  }, [paymentMode, splitCashAmount, splitDigitalAmount, billSummary.grandTotal]);

  const nextInvoiceNumForQr = useMemo(
    () => generateNextInvoiceNumber(invoices),
    [invoices]
  );

  const upiDeepLinkUri = useMemo(() => {
    if (!storedUpiId) return '';
    const payeeName = (businessProfile.storeName || 'Store').trim();
    const params = new URLSearchParams();
    params.set('pa', storedUpiId);
    params.set('pn', payeeName);
    if (upiPayableAmount > 0) {
      params.set('am', upiPayableAmount.toFixed(2));
    }
    params.set('cu', 'INR');
    params.set('tn', `Bill ${nextInvoiceNumForQr}`);
    return `upi://pay?${params.toString()}`;
  }, [storedUpiId, businessProfile.storeName, upiPayableAmount, nextInvoiceNumForQr]);

  useEffect(() => {
    let active = true;
    if (!isUpiQrOpen || !upiDeepLinkUri) {
      setUpiQrDataUrl(null);
      return;
    }
    import('qrcode')
      .then(({ default: QRCode }) =>
        QRCode.toDataURL(upiDeepLinkUri, {
          width: 280,
          margin: 2,
          color: {
            dark: '#020617',
            light: '#ffffff',
          },
        })
      )
      .then((url) => {
        if (active) setUpiQrDataUrl(url);
      })
      .catch(() => {
        if (active) setUpiQrDataUrl(null);
      });
    return () => {
      active = false;
    };
  }, [isUpiQrOpen, upiDeepLinkUri]);

  const findCartStockViolation = (): string | null => {
    const requestedByProduct = new Map<string, number>();
    for (const item of cartItems) {
      if (!item.productId) continue;
      requestedByProduct.set(
        item.productId,
        Number(((requestedByProduct.get(item.productId) || 0) + item.quantity).toFixed(3))
      );
    }

    for (const [productId, requestedQty] of requestedByProduct.entries()) {
      const liveProduct = productByIdMap.get(productId);
      if (!liveProduct) continue;
      const availableStock = Number(liveProduct.stockQty) || 0;
      if (availableStock <= 0) {
        return `${liveProduct.name} is out of stock. Remove it from the bill or update stock in Inventory.`;
      }
      if (requestedQty > availableStock) {
        return `Only ${availableStock} ${liveProduct.unit} of ${liveProduct.name} available in stock.`;
      }
    }
    return null;
  };

  const handleOpenGetPaymentQr = () => {
    if (cartItems.length === 0) {
      showToast('Add at least one item to generate a bill');
      return;
    }
    const stockViolation = findCartStockViolation();
    if (stockViolation) {
      showToast(stockViolation, 'error');
      goToCheckoutStep(1);
      return;
    }
    if (!customerName.trim() || !customerPhone.trim()) {
      setCheckoutValidationAttempted(true);
      showToast('Customer Name and Phone/Mobile are required', 'error');
      goToCheckoutStep(2);
      return;
    }
    if (!storedUpiId) {
      showToast(
        'Please add your UPI ID in Store Setup to generate a payment QR code',
        'error'
      );
      return;
    }
    setIsUpiQrOpen(true);
  };

  const handleCheckout = (shouldPrintAfter: boolean) => {
    if (cartItems.length === 0) {
      showToast('Add at least one item to generate a bill');
      return;
    }

    const stockViolation = findCartStockViolation();
    if (stockViolation) {
      showToast(stockViolation, 'error');
      goToCheckoutStep(1);
      return;
    }

    if (!customerName.trim() || !customerPhone.trim()) {
      setCheckoutValidationAttempted(true);
      showToast('Customer Name and Phone/Mobile are required');
      const missingInput = !customerName.trim()
        ? customerNameInputRef.current
        : customerPhoneInputRef.current;
      missingInput?.focus();
      missingInput?.scrollIntoView({ behavior: 'smooth', block: 'center' });
      return;
    }

    const now = new Date().toISOString();
    const invoiceNumber = generateNextInvoiceNumber(invoices);
    const splitCash = parseFloat(splitCashAmount) || 0;
    const splitDigital =
      parseFloat(splitDigitalAmount) || Math.max(0, billSummary.grandTotal - splitCash);

    const newInvoice: PosInvoice = {
      id: `inv_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
      invoiceNumber,
      customerName: limitChars(customerName.trim(), POS_FIELD_LIMITS.customerNameChars),
      customerPhone: limitDigits(customerPhone.trim(), POS_FIELD_LIMITS.customerPhoneDigits),
      items: cartItems,
      subtotal: billSummary.subtotal,
      discountType,
      discountValue: parseFloat(discountValue) || 0,
      discountAmount: billSummary.discountAmount,
      taxRate: parseFloat(billTaxRate) || 0,
      taxAmount: billSummary.taxAmount,
      grandTotal: billSummary.grandTotal,
      paymentMode,
      paymentSplits:
        paymentMode === 'split'
          ? [
              { mode: 'cash', amount: Number(splitCash.toFixed(2)) },
              { mode: 'upi', amount: Number(splitDigital.toFixed(2)) },
            ]
          : [],
      amountPaid: billSummary.amountPaid,
      changeDue: billSummary.changeDue,
      notes: limitWords(invoiceNotes.trim(), POS_FIELD_LIMITS.invoiceNoteWords),
      storeSnapshot: businessProfile,
      status: 'paid',
      createdAt: now,
      updatedAt: now,
    };

    const billedProductIds = new Set(
      cartItems.map((item) => item.productId).filter((id): id is string => Boolean(id))
    );

    // Zero-lag optimistic bill creation: updates stock & invoices synchronously and syncs cloud in background
    const result = createPosInvoiceOptimistic(newInvoice, products, invoices, userId);
    setProducts(result.products);
    setInvoices(result.invoices);

    const affectedAfterCheckout = result.products.filter((p) => billedProductIds.has(p.id));
    notifyStockAlertsIfEnabled(affectedAfterCheckout);

    setCartItems([]);
    setCustomerName('');
    setCustomerPhone('');
    setMatchedCustomerProfiles([]);
    setIsCustomerMatchesDropdownOpen(false);
    customerNameManuallyEditedForPhoneRef.current = false;
    setCheckoutValidationAttempted(false);
    setDiscountValue('');
    setCashTendered('');
    setSplitCashAmount('');
    setSplitDigitalAmount('');
    setInvoiceNotes('');
    setCheckoutStep(1);
    setIsUpiQrOpen(false);
    setIsCheckoutOpen(false);

    setActiveInvoicePreview(result.invoice);
    showToast(`Invoice ${invoiceNumber} saved`);

    if (shouldPrintAfter) {
      printPosInvoice(
        result.invoice,
        businessProfile,
        businessProfile.preferredPrintWidth || '80mm'
      );
    }

    void result.syncPromise.then((synced) => {
      if (!synced) return;
      setInvoices((prev) =>
        prev.map((inv) =>
          inv.id === result.invoice.id ? { ...inv, syncedToCloud: true } : inv
        )
      );
      setActiveInvoicePreview((prev) =>
        prev && prev.id === result.invoice.id ? { ...prev, syncedToCloud: true } : prev
      );
    });
  };

  const openAddProductModal = () => {
    if (products.length >= MAX_POS_INVENTORY_ITEMS) {
      showToast(
        `Inventory storage limit reached (${products.length}/${MAX_POS_INVENTORY_ITEMS} items). Remove an item to add a new one.`
      );
      return;
    }
    setEditingProduct(null);
    setFormSku(limitChars(generateNextSku(products).toUpperCase(), POS_FIELD_LIMITS.skuCodeChars));
    setFormName('');
    setFormCategory('');
    setFormPrice('');
    setFormCostPrice('');
    setFormTaxRate(
      businessProfile.defaultTaxRate && businessProfile.defaultTaxRate > 0
        ? limitDecimalDigits(String(businessProfile.defaultTaxRate), POS_FIELD_LIMITS.taxPercentDigits)
        : ''
    );
    setFormUnit('pcs');
    setFormStockQty('');
    setFormLowStockThreshold('');
    setIsProductModalOpen(true);
  };

  const openEditProductModal = (prod: PosProduct) => {
    setEditingProduct(prod);
    setFormSku(limitChars(prod.sku.toUpperCase(), POS_FIELD_LIMITS.skuCodeChars));
    setFormName(limitChars(prod.name, POS_FIELD_LIMITS.productNameChars));
    setFormCategory(prod.category || '');
    setFormPrice(limitDecimalDigits(String(prod.price), POS_FIELD_LIMITS.sellingPriceDigits));
    setFormCostPrice(
      prod.costPrice
        ? limitDecimalDigits(String(prod.costPrice), POS_FIELD_LIMITS.costPriceDigits)
        : ''
    );
    setFormTaxRate(
      prod.taxRate
        ? limitDecimalDigits(String(prod.taxRate), POS_FIELD_LIMITS.taxPercentDigits)
        : ''
    );
    setFormUnit(limitChars(prod.unit || 'pcs', POS_FIELD_LIMITS.unitChars) || 'pcs');
    setFormStockQty(limitDecimalDigits(String(prod.stockQty), POS_FIELD_LIMITS.currentStockDigits));
    setFormLowStockThreshold(
      limitDecimalDigits(String(prod.lowStockThreshold), POS_FIELD_LIMITS.lowStockAlertDigits)
    );
    setIsProductModalOpen(true);
  };

  const handleSaveProductForm = (e: React.FormEvent) => {
    e.preventDefault();
    const cleanName = limitChars(formName.trim(), POS_FIELD_LIMITS.productNameChars);
    const cleanSku = limitChars(formSku.trim().toUpperCase(), POS_FIELD_LIMITS.skuCodeChars);
    if (!cleanName || !cleanSku) {
      showToast('Product Name and SKU are required');
      return;
    }
    if (!formCategory.trim()) {
      showToast('Please select a product category');
      return;
    }

    const isEditing = Boolean(editingProduct);
    if (!isEditing && products.length >= MAX_POS_INVENTORY_ITEMS) {
      showToast(
        `Inventory storage limit reached (${products.length}/${MAX_POS_INVENTORY_ITEMS} items per user).`
      );
      return;
    }

    const now = new Date().toISOString();
    const product: PosProduct = {
      id: editingProduct?.id || `prod_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      sku: cleanSku,
      name: cleanName,
      category: formCategory.trim(),
      price: Math.max(
        0,
        parseFloat(limitDecimalDigits(formPrice, POS_FIELD_LIMITS.sellingPriceDigits)) || 0
      ),
      costPrice: Math.max(
        0,
        parseFloat(limitDecimalDigits(formCostPrice, POS_FIELD_LIMITS.costPriceDigits)) || 0
      ),
      taxRate: Math.min(
        100,
        Math.max(
          0,
          parseFloat(limitDecimalDigits(formTaxRate, POS_FIELD_LIMITS.taxPercentDigits)) || 0
        )
      ),
      unit: limitChars(formUnit.trim(), POS_FIELD_LIMITS.unitChars) || 'pcs',
      stockQty:
        parseFloat(limitDecimalDigits(formStockQty, POS_FIELD_LIMITS.currentStockDigits)) || 0,
      lowStockThreshold: Math.max(
        0,
        parseFloat(
          limitDecimalDigits(formLowStockThreshold, POS_FIELD_LIMITS.lowStockAlertDigits)
        ) || 0
      ),
      isActive: true,
      createdAt: editingProduct?.createdAt || now,
      updatedAt: now,
    };

    const result = upsertPosProductOptimistic(product, products, userId);
    if (result.limitReached) {
      showToast(
        `Inventory storage limit reached (${MAX_POS_INVENTORY_ITEMS}/${MAX_POS_INVENTORY_ITEMS} items per user).`
      );
      return;
    }

    // Instant optimistic UI & local persistence (0ms lag); cloud sync runs asynchronously in background
    setProducts(result.products);
    setIsProductModalOpen(false);
    showToast(isEditing ? `Updated ${product.sku}` : `Added ${product.sku} to catalog`);

    if (!isEditing) {
      void result.syncPromise.then((syncRes) => {
        if (syncRes.limitReached) {
          setProducts((curr) => curr.filter((p) => p.id !== product.id));
          showToast(
            `Inventory limit reached (${MAX_POS_INVENTORY_ITEMS}/${MAX_POS_INVENTORY_ITEMS} items per user).`
          );
        }
      });
    }
  };

  const handleQuickAdjustStock = (prod: PosProduct, delta: number) => {
    let adjustedProduct: PosProduct | null = null;
    // Functional state update guarantees rapid consecutive +/- taps always calculate from latest stockQty with 0ms UI lag
    setProducts((prev) => {
      const current = prev.find((p) => p.id === prod.id) || prod;
      const nextQty = Math.max(0, Number((current.stockQty + delta).toFixed(3)));
      const res = adjustPosProductStockOptimistic(prod.id, nextQty, prev, userId);
      adjustedProduct = res.updatedProduct;
      return res.products;
    });
    if (delta < 0 && adjustedProduct) {
      notifyStockAlertsIfEnabled([adjustedProduct]);
    }
  };

  const handleDeleteProduct = useCallback((prod: PosProduct) => {
    setConfirmDeleteProduct(prod);
  }, []);

  const executeConfirmedDeleteProduct = useCallback(
    (prod: PosProduct) => {
      setProducts((prev) => deletePosProductOptimistic(prod.id, prev, userId).products);
      setConfirmDeleteProduct(null);
      showToast(`Removed ${prod.sku} from catalog`);
    },
    [userId, showToast]
  );

  const handleShareInvoiceWhatsAppPdf = useCallback(
    async (invoice: PosInvoice, paperWidth?: ThermalPaperWidth) => {
      const targetWidth = paperWidth || businessProfile.preferredPrintWidth || '80mm';
      const result = await sharePosInvoicePdf(invoice, businessProfile, targetWidth, {
        preferDirectWhatsAppIntent: true,
      });

      if (result.status === 'shared') {
        showToast(
          result.method === 'native-intent'
            ? result.normalizedDigits
              ? `Opening WhatsApp with ${result.filename}`
              : `Launching WhatsApp for ${result.filename}`
            : `Ready to attach ${result.filename} via share sheet`,
          'success'
        );
        return;
      }

      if (result.status === 'cancelled') {
        return;
      }

      if (result.status === 'error' && result.error) {
        console.error('[POS WhatsApp PDF Share Error]', result.errorName, result.error);
      }

      showToast(
        result.error ||
          'Unable to share invoice PDF. Use PDF Receipt to download and share manually.',
        'error'
      );
    },
    [businessProfile, showToast]
  );

  const handleShareInvoice = useCallback(
    async (invoice: PosInvoice, paperWidth?: ThermalPaperWidth) => {
      const targetWidth = paperWidth || businessProfile.preferredPrintWidth || '80mm';
      const result = await sharePosInvoicePdf(invoice, businessProfile, targetWidth, {
        preferDirectWhatsAppIntent: false,
      });

      if (result.status === 'shared' || result.status === 'cancelled') {
        return;
      }

      const text = formatInvoiceTextForShare(invoice, businessProfile);
      if (typeof navigator !== 'undefined' && typeof navigator.share === 'function') {
        try {
          await navigator.share({
            title: `Invoice ${invoice.invoiceNumber}`,
            text,
          });
          showToast(
            result.status === 'unsupported'
              ? 'PDF attachment unsupported here — shared invoice summary instead'
              : `Shared invoice ${invoice.invoiceNumber} summary`,
            'info'
          );
          return;
        } catch (err: unknown) {
          if (err instanceof Error && err.name === 'AbortError') return;
        }
      }

      if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
        try {
          await navigator.clipboard.writeText(text);
          showToast(
            result.status === 'unsupported'
              ? `PDF sharing unsupported — invoice ${invoice.invoiceNumber} summary copied`
              : `PDF share failed — invoice ${invoice.invoiceNumber} copied to clipboard`,
            'info'
          );
          return;
        } catch (clipErr) {
          console.error('[POS Share Clipboard Fallback Error]', clipErr);
        }
      }

      if (result.status === 'error' && result.error) {
        console.error('[POS Invoice Share Error]', result.errorName, result.error);
      }

      showToast(
        result.error || 'Sharing is not supported on this device or browser.',
        'error'
      );
    },
    [businessProfile, showToast]
  );

  const handleDeleteInvoice = (invoice: PosInvoice) => {
    if (!allowInvoiceDelete) {
      showToast('Enable Invoice Deletion in Settings → Advanced Options first');
      return;
    }
    setInvoices((prev) => deletePosInvoiceOptimistic(invoice.id, prev, userId).invoices);
    if (activeInvoicePreview?.id === invoice.id) {
      setActiveInvoicePreview(null);
    }
    showToast(`Deleted invoice ${invoice.invoiceNumber}`);
  };

  const filteredInventoryProducts = useMemo(() => {
    const q = inventorySearch.trim().toLowerCase();
    return products.filter((p) => {
      if (
        inventoryStockFilter === 'low' &&
        !(p.stockQty > 0 && p.stockQty <= p.lowStockThreshold)
      ) {
        return false;
      }
      if (inventoryStockFilter === 'out' && p.stockQty > 0) {
        return false;
      }
      if (!q) return true;
      return (
        p.name.toLowerCase().includes(q) ||
        p.sku.toLowerCase().includes(q) ||
        p.category.toLowerCase().includes(q)
      );
    });
  }, [products, inventorySearch, inventoryStockFilter]);

  const filteredInvoices = useMemo(() => {
    const q = invoiceSearch.trim().toLowerCase();
    return invoices.filter((inv) => {
      if (invoiceModeFilter !== 'all' && inv.paymentMode !== invoiceModeFilter) {
        return false;
      }
      if (!q) return true;
      return (
        inv.invoiceNumber.toLowerCase().includes(q) ||
        inv.customerName.toLowerCase().includes(q) ||
        inv.customerPhone.toLowerCase().includes(q) ||
        inv.items.some(
          (i) => i.name.toLowerCase().includes(q) || i.sku.toLowerCase().includes(q)
        )
      );
    });
  }, [invoices, invoiceSearch, invoiceModeFilter]);

  const reportsData = useMemo(() => {
    const now = new Date();
    const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
    const startOf7Days = startOfToday - 6 * 24 * 60 * 60 * 1000;
    const startOfMonth = new Date(now.getFullYear(), now.getMonth(), 1).getTime();

    const scopedInvoices = invoices.filter((inv) => {
      const ts = new Date(inv.createdAt).getTime();
      if (reportRange === 'today') return ts >= startOfToday;
      if (reportRange === '7days') return ts >= startOf7Days;
      if (reportRange === 'month') return ts >= startOfMonth;
      return true;
    });

    let totalRevenue = 0;
    let totalTax = 0;
    let totalDiscount = 0;
    let totalItemsSold = 0;
    const byPaymentMode: Record<PaymentMode, { count: number; total: number }> = {
      cash: { count: 0, total: 0 },
      upi: { count: 0, total: 0 },
      card: { count: 0, total: 0 },
      bank: { count: 0, total: 0 },
      split: { count: 0, total: 0 },
    };

    const skuSalesMap = new Map<
      string,
      { sku: string; name: string; qtySold: number; revenue: number }
    >();

    for (const inv of scopedInvoices) {
      totalRevenue += inv.grandTotal;
      totalTax += inv.taxAmount;
      totalDiscount += inv.discountAmount;
      const mode = inv.paymentMode || 'cash';
      if (byPaymentMode[mode]) {
        byPaymentMode[mode].count += 1;
        byPaymentMode[mode].total += inv.grandTotal;
      }
      for (const item of inv.items) {
        totalItemsSold += item.quantity;
        const key = item.sku || item.name;
        const existing = skuSalesMap.get(key) || {
          sku: item.sku,
          name: item.name,
          qtySold: 0,
          revenue: 0,
        };
        existing.qtySold = Number((existing.qtySold + item.quantity).toFixed(3));
        existing.revenue = Number((existing.revenue + item.lineTotal).toFixed(2));
        skuSalesMap.set(key, existing);
      }
    }

    const topProducts = Array.from(skuSalesMap.values())
      .sort((a, b) => b.revenue - a.revenue)
      .slice(0, 8);

    let totalStockUnits = 0;
    let totalRetailValue = 0;
    let totalCostValue = 0;
    for (const p of products) {
      const qty = Math.max(0, p.stockQty);
      totalStockUnits += qty;
      totalRetailValue += qty * p.price;
      totalCostValue += qty * p.costPrice;
    }

    return {
      scopedInvoices,
      totalRevenue: Number(totalRevenue.toFixed(2)),
      totalTax: Number(totalTax.toFixed(2)),
      totalDiscount: Number(totalDiscount.toFixed(2)),
      totalItemsSold: Number(totalItemsSold.toFixed(2)),
      avgOrderValue:
        scopedInvoices.length > 0
          ? Number((totalRevenue / scopedInvoices.length).toFixed(2))
          : 0,
      byPaymentMode,
      topProducts,
      totalStockUnits: Number(totalStockUnits.toFixed(2)),
      totalRetailValue: Number(totalRetailValue.toFixed(2)),
      totalCostValue: Number(totalCostValue.toFixed(2)),
      estimatedMargin: Number((totalRetailValue - totalCostValue).toFixed(2)),
    };
  }, [invoices, products, reportRange]);

  const handleExportSalesCsv = () => {
    const rows: string[][] = [
      [
        'Invoice Number',
        'Date',
        'Customer Name',
        'Customer Phone',
        'Items Count',
        'Subtotal',
        'Discount',
        'Tax',
        'Grand Total',
        'Payment Mode',
      ],
      ...reportsData.scopedInvoices.map((inv) => [
        inv.invoiceNumber,
        new Date(inv.createdAt).toLocaleString(),
        inv.customerName || 'Walk-in',
        inv.customerPhone || '',
        String(inv.items.length),
        inv.subtotal.toFixed(2),
        inv.discountAmount.toFixed(2),
        inv.taxAmount.toFixed(2),
        inv.grandTotal.toFixed(2),
        inv.paymentMode.toUpperCase(),
      ]),
    ];
    exportCsvFile(`pos-sales-report-${reportRange}.csv`, rows);
  };

  const handleExportInventoryCsv = () => {
    const rows: string[][] = [
      [
        'SKU',
        'Product Name',
        'Category',
        'Unit Price',
        'Cost Price',
        'Tax Rate (%)',
        'Stock Qty',
        'Unit',
        'Low Stock Threshold',
        'Stock Status',
        'Retail Valuation',
      ],
      ...products.map((p) => [
        p.sku,
        p.name,
        p.category,
        p.price.toFixed(2),
        p.costPrice.toFixed(2),
        p.taxRate.toFixed(2),
        String(p.stockQty),
        p.unit,
        String(p.lowStockThreshold),
        p.stockQty <= 0
          ? 'OUT OF STOCK'
          : p.stockQty <= p.lowStockThreshold
            ? 'LOW STOCK'
            : 'IN STOCK',
        (Math.max(0, p.stockQty) * p.price).toFixed(2),
      ]),
    ];
    exportCsvFile('pos-inventory-catalog.csv', rows);
  };

  const handleExportAllInvoicesExcel = async () => {
    if (invoices.length === 0) {
      showToast('No invoices recorded to export');
      return;
    }
    try {
      const res = await exportAllPosInvoicesToExcel(invoices, businessProfile);
      showToast(`Exported ${res.count} invoices to Excel`);
    } catch {
      showToast('Failed to generate Excel export');
    }
  };

  const handleExportAllInvoicesPdf = async () => {
    if (invoices.length === 0) {
      showToast('No invoices recorded to export');
      return;
    }
    try {
      const res = await exportAllPosInvoicesToPdf(invoices, businessProfile);
      showToast(`Exported ${res.count} invoices to PDF`);
    } catch {
      showToast('Failed to generate PDF export');
    }
  };

  const requestExportSalesCsv = () => {
    const count = reportsData.scopedInvoices.length;
    setPendingDownload({
      title: 'Download Sales CSV Report?',
      subtitle: 'Confirm export of your POS sales report',
      fileKind: 'csv',
      fileName: `pos-sales-report-${reportRange}.csv`,
      summary: `${count} ${count === 1 ? 'invoice' : 'invoices'} (${reportRange})`,
      description: 'Are you sure you want to download this sales CSV file to your device?',
      confirmLabel: 'Download CSV',
      onConfirm: () => {
        handleExportSalesCsv();
      },
    });
  };

  const requestExportInventoryCsv = () => {
    const count = products.length;
    setPendingDownload({
      title: 'Download Inventory CSV?',
      subtitle: 'Confirm export of your inventory product catalog',
      fileKind: 'csv',
      fileName: 'pos-inventory-catalog.csv',
      summary: `${count} ${count === 1 ? 'product' : 'products'}`,
      description: 'Are you sure you want to download this inventory CSV file to your device?',
      confirmLabel: 'Download CSV',
      onConfirm: () => {
        handleExportInventoryCsv();
      },
    });
  };

  const requestExportAllInvoicesExcel = () => {
    if (invoices.length === 0) {
      showToast('No invoices recorded to export');
      return;
    }
    setPendingDownload({
      title: 'Export All Invoices (Excel)?',
      subtitle: 'Confirm download of all recorded bills as an Excel workbook',
      fileKind: 'excel',
      fileName: `pos-invoices-export-${new Date().toISOString().split('T')[0]}.xlsx`,
      summary: `${invoices.length} ${invoices.length === 1 ? 'invoice' : 'invoices'}`,
      description: 'Are you sure you want to download all invoices as an Excel spreadsheet?',
      confirmLabel: 'Download Excel',
      onConfirm: () => handleExportAllInvoicesExcel(),
    });
  };

  const requestExportAllInvoicesPdf = () => {
    if (invoices.length === 0) {
      showToast('No invoices recorded to export');
      return;
    }
    setPendingDownload({
      title: 'Export All Invoices (PDF)?',
      subtitle: 'Confirm download of all recorded bills as a PDF report',
      fileKind: 'pdf',
      fileName: `pos-invoices-report-${new Date().toISOString().split('T')[0]}.pdf`,
      summary: `${invoices.length} ${invoices.length === 1 ? 'invoice' : 'invoices'}`,
      description: 'Are you sure you want to download all invoices as a PDF document?',
      confirmLabel: 'Download PDF',
      onConfirm: () => handleExportAllInvoicesPdf(),
    });
  };

  const requestDownloadInvoicePdf = (invoice: PosInvoice, width: PrintPaperWidth) => {
    setPendingDownload({
      title: 'Download Invoice PDF?',
      subtitle: `Confirm download of receipt (${width.toUpperCase()})`,
      fileKind: 'pdf',
      fileName: `${invoice.invoiceNumber}.pdf`,
      summary: `${invoice.customerName || 'Walk-in'} · ${formatPosCurrency(invoice.grandTotal, currencySymbol)}`,
      description: 'Are you sure you want to download this PDF invoice to your device?',
      confirmLabel: 'Download PDF',
      onConfirm: () => {
        void downloadPosInvoicePdf(invoice, businessProfile, width);
      },
    });
  };

  const activeSearchValue =
    subTab === 'pos'
      ? posSearchQuery
      : subTab === 'inventory'
        ? inventorySearch
        : invoiceSearch;

  const activeSearchPlaceholder =
    subTab === 'pos'
      ? 'Search products or SKU...'
      : subTab === 'inventory'
        ? 'Search inventory by SKU or name...'
        : subTab === 'invoices'
          ? 'Search invoices, customer, or SKU...'
          : 'Search bills or products...';

  const handleActiveSearchChange = (value: string) => {
    if (subTab === 'pos') {
      setPosSearchQuery(value);
    } else if (subTab === 'inventory') {
      setInventorySearch(value);
    } else if (subTab === 'invoices') {
      setInvoiceSearch(value);
    } else {
      setInvoiceSearch(value);
      if (value.trim()) setSubTab('invoices');
    }
  };

  const activeHeaderTitle =
    subTab === 'inventory'
      ? 'Inventory'
      : subTab === 'invoices'
        ? 'Invoices'
        : subTab === 'reports'
          ? 'Reports'
          : 'Bill';

  return (
    <div
      data-manager-view="bill"
      className="w-full max-w-full min-w-0 space-y-3.5 sm:space-y-4 pb-28 overflow-x-clip overflow-y-visible"
    >
      {/* Toast Notification Banner (portaled above all modals including Invoice Details) */}
      {toastMessage &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            data-glass="toast"
            role={toastMessage.tone === 'error' ? 'alert' : 'status'}
            aria-live={toastMessage.tone === 'error' ? 'assertive' : 'polite'}
            className={`fixed top-[calc(4.5rem+env(safe-area-inset-top,0px))] left-1/2 -translate-x-1/2 z-[100050] max-w-[calc(100vw-2rem)] px-4 py-2.5 rounded-2xl text-white text-sm font-semibold shadow-xl border flex items-center gap-2.5 backdrop-blur-xl ${
              toastMessage.tone === 'error'
                ? 'bg-rose-950/95 border-rose-500/40'
                : 'bg-slate-900/95 dark:bg-slate-800/95 border-white/15'
            }`}
          >
            {toastMessage.tone === 'error' ? (
              <AlertTriangle className="w-4 h-4 text-rose-400 shrink-0" />
            ) : (
              <CheckCircle2
                className={`w-4 h-4 shrink-0 ${
                  toastMessage.tone === 'info' ? 'text-sky-400' : 'text-emerald-400'
                }`}
              />
            )}
            <span className="leading-snug">{toastMessage.message}</span>
          </div>,
          document.body
        )}

      {/* Sticky Top Header matching History & Notes layout: Back + Dynamic Title + Top-Right Store/Home Icon, Search Bar + 3-Dot Menu, and Contextual Filter Chips */}
      <div
        ref={stickyHeaderRef}
        data-sticky-secondary-header="bill"
        data-pinned-fixed={stickyHeaderHeight > 0 ? 'true' : undefined}
        className="sticky top-0 z-[60] w-full pt-2 pb-3 transition-colors"
      >
        <div className="w-full max-w-6xl mx-auto px-3 sm:px-5 lg:px-8 space-y-2.5">
          {/* Row 1: Back Button + Dynamic Section Title on Left | Relocated Home/Store Icon at Top-Right Corner */}
          <div className="flex items-center justify-between gap-2 min-w-0">
            <div className="flex items-center gap-2 min-w-0">
              <button
                type="button"
                data-glass="back-btn"
                onClick={onBack}
                className="min-w-[44px] min-h-[44px] flex items-center justify-center rounded-2xl text-slate-800 dark:text-slate-100 active:scale-95 transition-all cursor-pointer shrink-0"
                aria-label="Back"
                title="Back"
              >
                <ArrowLeft className="w-[22px] h-[22px] stroke-[2.25]" />
              </button>
              <h2 className="text-xl sm:text-2xl font-black text-slate-900 dark:text-white tracking-tight uppercase truncate">
                {activeHeaderTitle}
              </h2>
            </div>

            <div className="flex items-center gap-1.5 shrink-0">
              <OfflineWifiIndicator />
              <motion.button
                type="button"
                data-glass="profile-icon"
                whileTap={{ scale: 0.92 }}
                whileHover={{ scale: 1.04 }}
                onClick={() => {
                  setIsHeaderMenuOpen(false);
                  const sanitizedOpenProfile: PosBusinessProfile = {
                    ...businessProfile,
                    storeName: limitChars(businessProfile.storeName || '', POS_FIELD_LIMITS.storeNameChars),
                    phone: limitDigits(businessProfile.phone || '', POS_FIELD_LIMITS.storePhoneDigits),
                    taxId: limitAlphanumeric(businessProfile.taxId || '', POS_FIELD_LIMITS.taxIdChars).toUpperCase(),
                    upiId: limitChars(businessProfile.upiId || '', POS_FIELD_LIMITS.upiIdChars),
                    address: limitChars(businessProfile.address || '', POS_FIELD_LIMITS.storeAddressChars),
                    currencySymbol:
                      limitChars(businessProfile.currencySymbol || '₹', POS_FIELD_LIMITS.currencySymbolChars) ||
                      '₹',
                    receiptFooter: limitWords(
                      businessProfile.receiptFooter || '',
                      POS_FIELD_LIMITS.receiptFooterWords
                    ),
                  };
                  setProfileForm(sanitizedOpenProfile);
                  setProfileDefaultTaxInput(
                    limitDecimalDigits(
                      String(sanitizedOpenProfile.defaultTaxRate ?? 0),
                      POS_FIELD_LIMITS.defaultTaxDigits
                    )
                  );
                  setIsStoreSettingsOpen(true);
                }}
                className="w-[44px] h-[44px] min-w-[44px] min-h-[44px] flex items-center justify-center rounded-full text-slate-700 dark:text-slate-100 transition-all cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 shrink-0"
                aria-label="Open Store Setup"
                title="Store Setup"
              >
                <Store className="w-5 h-5 stroke-[2.2]" />
              </motion.button>
            </div>
          </div>

          {/* Row 2: Shortened Search Bar + Three-Dot Overflow Menu (matching History & Notes) */}
          <div className="relative flex items-center gap-2">
            <div className="relative flex-1 min-w-0">
              <Search className="w-[18px] h-[18px] stroke-[2.15] text-slate-600 dark:text-slate-300 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                inputMode="search"
                enterKeyHint="search"
                maxLength={POS_FIELD_LIMITS.searchChars}
                data-glass="search"
                value={activeSearchValue}
                onChange={(e) =>
                  handleActiveSearchChange(limitChars(e.target.value, POS_FIELD_LIMITS.searchChars))
                }
                onPaste={(e) =>
                  handleClampedPaste(
                    e,
                    activeSearchValue,
                    (raw) => limitChars(raw, POS_FIELD_LIMITS.searchChars),
                    handleActiveSearchChange
                  )
                }
                placeholder={activeSearchPlaceholder}
                aria-label={activeSearchPlaceholder}
                className="w-full min-h-[46px] bg-white/70 dark:bg-slate-900/75 backdrop-blur-[10px] border border-slate-400/70 dark:border-slate-700 text-slate-950 dark:text-white font-medium text-[15px] sm:text-base rounded-2xl py-2.5 pl-11 pr-10 shadow-[0_2px_8px_rgba(15,23,42,0.06)] placeholder:text-slate-600 dark:placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-100 focus:border-blue-600 transition-all"
              />
              {activeSearchValue && (
                <button
                  type="button"
                  onClick={() => handleActiveSearchChange('')}
                  className="absolute right-2 top-1/2 -translate-y-1/2 min-w-[34px] min-h-[34px] flex items-center justify-center text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 rounded-lg cursor-pointer"
                  aria-label="Clear search"
                >
                  <X className="w-4 h-4 stroke-[2.25]" />
                </button>
              )}
            </div>

            {/* Consolidated Three-Dot Menu (Billing, Inventory, Invoices, Reports + POS Tools) */}
            <div className="relative shrink-0">
              <button
                ref={headerMenuBtnRef}
                type="button"
                id="bill-header-menu-btn"
                data-glass={isHeaderMenuOpen ? 'control-active' : 'control'}
                onClick={() => setIsHeaderMenuOpen((v) => !v)}
                aria-label="Bill sections and actions menu"
                aria-expanded={isHeaderMenuOpen}
                title="Sections & Actions"
                className="relative min-w-[46px] min-h-[46px] rounded-2xl text-slate-700 dark:text-slate-100 active:scale-95 flex items-center justify-center transition-all cursor-pointer"
              >
                <EllipsisVertical className="w-5 h-5 stroke-[2.2]" />
              </button>

              <FrostedMenuPortal
                open={isHeaderMenuOpen}
                anchorRef={headerMenuBtnRef}
                onClose={() => setIsHeaderMenuOpen(false)}
                widthClassName="w-64"
                offsetY={8}
                zIndexClassName="z-[100030]"
                ariaLabel="Bill sections and actions"
              >
                {/* Consolidated Navigation Tabs: Billing, Inventory, Invoices, Reports */}
                {[
                  {
                    id: 'pos' as PosSubTab,
                    label: 'Billing',
                    Icon: ReceiptText,
                    badge: cartItems.length,
                    iconColor: 'text-blue-600',
                  },
                  {
                    id: 'inventory' as PosSubTab,
                    label: 'Inventory',
                    Icon: Package,
                    badge: lowStockProducts.length + outOfStockProducts.length,
                    iconColor: 'text-amber-600',
                  },
                  {
                    id: 'invoices' as PosSubTab,
                    label: 'Invoices',
                    Icon: Printer,
                    badge: invoices.length,
                    iconColor: 'text-indigo-600',
                  },
                  {
                    id: 'reports' as PosSubTab,
                    label: 'Reports',
                    Icon: BarChart3,
                    badge: 0,
                    iconColor: 'text-emerald-600',
                  },
                ].map(({ id, label, Icon, badge, iconColor }) => {
                  const active = subTab === id;
                  return (
                    <button
                      key={id}
                      type="button"
                      onClick={() => {
                        setIsHeaderMenuOpen(false);
                        setSubTab(id);
                      }}
                      className={`w-full px-4 py-3 text-left text-sm font-semibold flex items-center justify-between gap-2.5 cursor-pointer ${
                        active ? 'text-blue-700 font-bold' : 'text-slate-700'
                      }`}
                    >
                      <span className="flex items-center gap-2.5">
                        <Icon className={`w-[18px] h-[18px] stroke-[2.1] shrink-0 ${iconColor}`} />
                        <span>{label}</span>
                      </span>
                      <span className="flex items-center gap-1.5 shrink-0">
                        {badge > 0 && (
                          <span className="text-xs font-bold text-slate-500 tabular-nums">
                            {badge}
                          </span>
                        )}
                        {active && <Check className="w-4 h-4 stroke-[2.5] text-blue-600" />}
                      </span>
                    </button>
                  );
                })}

                <div className="my-1 border-t border-slate-100" />

                {/* Quick Custom Bill Item trigger in Billing menu when Current Bill is hidden */}
                {subTab === 'pos' && (
                  <button
                    type="button"
                    onClick={() => {
                      setIsHeaderMenuOpen(false);
                      setShowCustomItemModal(true);
                    }}
                    className="w-full px-4 py-3 text-left text-sm font-semibold text-slate-700 flex items-center gap-2.5 cursor-pointer"
                  >
                    <Plus className="w-[18px] h-[18px] stroke-[2.2] text-blue-600 shrink-0" />
                    <span>Add Custom Item</span>
                  </button>
                )}

                {/* Daily System Push Stock Alerts Toggle — located inside the 3-dot options menu above Receipt & Thermal Setup */}
                {subTab === 'inventory' && (
                  <button
                    type="button"
                    role="menuitemcheckbox"
                    aria-checked={stockAlertsEnabled}
                    onClick={() => void handleToggleStockAlerts()}
                    className="w-full px-4 py-3 text-left text-sm font-semibold text-slate-700 flex items-center justify-between gap-2.5 cursor-pointer"
                  >
                    <span className="flex items-center gap-2.5 min-w-0">
                      {stockAlertsEnabled ? (
                        <Bell className="w-[18px] h-[18px] stroke-[2.1] text-amber-500 shrink-0" />
                      ) : (
                        <BellOff className="w-[18px] h-[18px] stroke-[2.1] text-slate-500 shrink-0" />
                      )}
                      <span className="truncate">Stock Alerts</span>
                    </span>
                    <span
                      aria-hidden="true"
                      className={`w-9 h-5 rounded-full p-0.5 transition-colors flex items-center shrink-0 ${
                        stockAlertsEnabled
                          ? 'bg-blue-600'
                          : isDark
                            ? 'bg-slate-600'
                            : 'bg-slate-300'
                      }`}
                    >
                      <span
                        className={`w-4 h-4 rounded-full bg-white shadow-xs transition-transform ${
                          stockAlertsEnabled ? 'translate-x-4' : 'translate-x-0'
                        }`}
                      />
                    </span>
                  </button>
                )}

                {/* Reports CSV Exports — placed directly above Receipt & Thermal Setup */}
                {subTab === 'reports' && (
                  <>
                    <button
                      type="button"
                      onClick={() => {
                        setIsHeaderMenuOpen(false);
                        requestExportSalesCsv();
                      }}
                      className="w-full px-4 py-3 text-left text-sm font-semibold text-slate-700 flex items-center gap-2.5 cursor-pointer"
                    >
                      <FileSpreadsheet className="w-[18px] h-[18px] stroke-[2.1] text-emerald-600 shrink-0" />
                      <span>Sales CSV</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setIsHeaderMenuOpen(false);
                        requestExportInventoryCsv();
                      }}
                      className="w-full px-4 py-3 text-left text-sm font-semibold text-slate-700 flex items-center gap-2.5 cursor-pointer"
                    >
                      <Download className="w-[18px] h-[18px] stroke-[2.1] text-blue-600 shrink-0" />
                      <span>Inventory CSV</span>
                    </button>
                  </>
                )}

                {/* Comprehensive Batch Exports in Invoices three-dot menu — placed directly above Store & Thermal Receipt Setup */}
                {subTab === 'invoices' && (
                  <>
                    <button
                      type="button"
                      onClick={() => {
                        setIsHeaderMenuOpen(false);
                        requestExportAllInvoicesExcel();
                      }}
                      className="w-full px-4 py-3 text-left text-sm font-semibold text-slate-700 flex items-center justify-between gap-2.5 cursor-pointer"
                    >
                      <span className="flex items-center gap-2.5">
                        <FileSpreadsheet className="w-[18px] h-[18px] stroke-[2.1] text-emerald-600 shrink-0" />
                        <span>Export All (Excel)</span>
                      </span>
                      {invoices.length > 0 && (
                        <span className="text-xs font-bold text-slate-500 tabular-nums">
                          {invoices.length}
                        </span>
                      )}
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setIsHeaderMenuOpen(false);
                        requestExportAllInvoicesPdf();
                      }}
                      className="w-full px-4 py-3 text-left text-sm font-semibold text-slate-700 flex items-center justify-between gap-2.5 cursor-pointer"
                    >
                      <span className="flex items-center gap-2.5">
                        <FileText className="w-[18px] h-[18px] stroke-[2.1] text-rose-600 shrink-0" />
                        <span>Export All (PDF)</span>
                      </span>
                      {invoices.length > 0 && (
                        <span className="text-xs font-bold text-slate-500 tabular-nums">
                          {invoices.length}
                        </span>
                      )}
                    </button>
                  </>
                )}

              </FrostedMenuPortal>
            </div>
          </div>

          {/* Row 3: Sticky Contextual Filter Chips across Billing, Inventory, Invoices, and Reports */}
          {subTab === 'pos' && (
            <HorizontalFadeBar
              role="tablist"
              ariaLabel="Filter products by category"
              showScrollButton
              scrollStep={160}
              watchKey={categories.length}
              className="min-h-[42px]"
              trackClassName="gap-2 min-h-[42px]"
            >
              {categories.map((cat) => {
                const active = selectedCategory === cat;
                return (
                  <button
                    key={cat}
                    type="button"
                    role="tab"
                    aria-selected={active}
                    data-glass={active ? 'category-active' : 'category'}
                    onClick={() => setSelectedCategory(cat)}
                    className={`px-4 py-2 min-h-[42px] rounded-full text-[15px] sm:text-base font-extrabold border transition-all whitespace-nowrap shrink-0 cursor-pointer ${
                      active
                        ? 'bg-slate-900/90 text-white font-black border-white/25'
                        : 'bg-white/75 text-slate-800 border-white/85'
                    }`}
                  >
                    {cat}
                  </button>
                );
              })}
            </HorizontalFadeBar>
          )}

          {/* Sticky Current Bill Summary Header — conditionally rendered ONLY when items are actively added to the bill */}
          <AnimatePresence initial={false}>
            {subTab === 'pos' && cartItems.length > 0 && (
              <motion.section
                key="current-bill-strip"
                data-glass="surface"
                data-pinned-current-bill="true"
                initial={{ opacity: 0, y: 18, scale: 0.985 }}
                animate={{ opacity: 1, y: 0, scale: 1 }}
                exit={{ opacity: 0, y: 14, scale: 0.985 }}
                transition={{ duration: 0.24, ease: [0.22, 1, 0.36, 1] }}
                className={`rounded-2xl border overflow-hidden backdrop-blur-[16px] transition-colors ${
                  isDark
                    ? 'bg-slate-900/95 border-blue-500/55 shadow-md'
                    : 'bg-white/95 border-blue-300/95 shadow-sm'
                }`}
              >
                {/* Row 1: Structured Title + Invoice Meta (Left) & Grand Total (Right) — prevents crowding or clipping */}
                <div className="flex items-center justify-between gap-3 px-3.5 sm:px-4 py-2.5">
                  <button
                    type="button"
                    onClick={() => {
                      setCheckoutStepDirection(0);
                      setCheckoutStep(1);
                      setIsCheckoutOpen(true);
                    }}
                    className="flex items-center justify-between gap-3 min-w-0 flex-1 text-left min-h-[44px] cursor-pointer"
                  >
                    <div className="flex items-center gap-2.5 sm:gap-3 min-w-0 flex-1">
                      <div className="w-10 h-10 rounded-xl bg-blue-600/15 text-blue-600 dark:text-blue-400 flex items-center justify-center shrink-0">
                        <ShoppingCart className="w-5 h-5 stroke-[2.3]" />
                      </div>
                      <div className="min-w-0 flex-1">
                        <h3
                          className={`text-[15.5px] sm:text-[17px] font-extrabold leading-tight truncate ${
                            isDark ? 'text-white' : 'text-slate-900'
                          }`}
                        >
                          Current Bill
                        </h3>
                        <p className="text-[13px] sm:text-sm font-bold text-slate-600 dark:text-slate-300 truncate tabular-nums mt-0.5 leading-tight">
                          {generateNextInvoiceNumber(invoices)} · {cartItems.length}{' '}
                          {cartItems.length === 1 ? 'item' : 'items'}
                        </p>
                      </div>
                    </div>

                    <div className="shrink-0 text-right pl-2">
                      <p className="text-[17px] sm:text-xl font-black text-blue-600 dark:text-blue-400 tabular-nums leading-tight whitespace-nowrap">
                        {formatPosCurrency(billSummary.grandTotal, currencySymbol)}
                      </p>
                      <p className="text-[11.5px] font-bold text-slate-500 dark:text-slate-400 leading-tight mt-0.5 whitespace-nowrap">
                        Tap to review
                      </p>
                    </div>
                  </button>
                </div>

                {/* Row 2: Dedicated Action Row so buttons never squeeze text or pricing details */}
                <div
                  className={`flex items-center justify-between gap-2 px-3.5 sm:px-4 py-2 border-t ${
                    isDark ? 'border-slate-800/90 bg-slate-950/35' : 'border-slate-200/80 bg-slate-50/70'
                  }`}
                >
                  <button
                    type="button"
                    onClick={() => setShowCustomItemModal(true)}
                    aria-label="Add Custom Item"
                    title="Add Custom Item"
                    className={`min-h-[38px] px-3 rounded-xl text-[13.5px] sm:text-sm font-extrabold border flex items-center gap-1.5 whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
                      isDark
                        ? 'bg-slate-800 border-slate-700 text-slate-100 hover:bg-slate-700'
                        : 'bg-white border-slate-200 text-slate-800 hover:bg-slate-100'
                    }`}
                  >
                    <Plus className="w-4 h-4 stroke-[2.4] text-blue-500 shrink-0" />
                    <span>Custom Item</span>
                  </button>

                  <div className="flex items-center gap-1.5 shrink-0">
                    <button
                      type="button"
                      onClick={() => setCartItems([])}
                      className="min-h-[38px] px-3 rounded-xl text-[13.5px] sm:text-sm font-extrabold text-rose-600 dark:text-rose-400 hover:bg-rose-500/10 whitespace-nowrap transition-colors cursor-pointer"
                    >
                      Clear
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setCheckoutStepDirection(0);
                        setCheckoutStep(1);
                        setIsCheckoutOpen(true);
                      }}
                      className="min-h-[38px] px-4 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-[13.5px] sm:text-sm font-extrabold flex items-center gap-1 whitespace-nowrap shadow-xs transition-colors cursor-pointer"
                    >
                      <span>Next</span>
                      <ArrowRight className="w-3.5 h-3.5 stroke-[2.5] shrink-0" />
                    </button>
                  </div>
                </div>
              </motion.section>
            )}
          </AnimatePresence>

          {/* Sticky Inventory Status Filters (All, Low, Out) + Add SKU Button (50-item limit, zero horizontal overflow) */}
          {subTab === 'inventory' && (
            <div
              data-pinned-inventory-filters="true"
              className="flex flex-wrap items-center justify-between gap-1.5 sm:gap-2 min-w-0"
            >
              <div className="flex flex-wrap items-center gap-1.5 sm:gap-2 min-w-0">
                {(
                  [
                    { id: 'all', label: `All (${products.length}/${MAX_POS_INVENTORY_ITEMS})` },
                    { id: 'low', label: `Low (${lowStockProducts.length})` },
                    { id: 'out', label: `Out (${outOfStockProducts.length})` },
                  ] as const
                ).map((f) => (
                  <button
                    key={f.id}
                    type="button"
                    data-glass={inventoryStockFilter === f.id ? 'category-active' : 'category'}
                    onClick={() => setInventoryStockFilter(f.id)}
                    className={`px-2.5 sm:px-4 py-1.5 sm:py-2 min-h-[38px] sm:min-h-[42px] rounded-full text-[12.5px] sm:text-[15px] font-extrabold border transition-all whitespace-nowrap shrink-0 cursor-pointer ${
                      inventoryStockFilter === f.id
                        ? 'bg-slate-900/90 text-white font-black border-white/25'
                        : 'bg-white/75 text-slate-800 border-white/85'
                    }`}
                  >
                    {f.label}
                  </button>
                ))}
              </div>

              <button
                type="button"
                onClick={openAddProductModal}
                title={
                  products.length >= MAX_POS_INVENTORY_ITEMS
                    ? `Inventory limit reached (${MAX_POS_INVENTORY_ITEMS}/${MAX_POS_INVENTORY_ITEMS})`
                    : 'Add new product SKU'
                }
                className={`min-h-[38px] sm:min-h-[42px] px-3 sm:px-4 py-1.5 sm:py-2 rounded-full text-[12.5px] sm:text-[15px] font-extrabold flex items-center gap-1.5 shadow-sm whitespace-nowrap shrink-0 ml-auto transition-colors cursor-pointer ${
                  products.length >= MAX_POS_INVENTORY_ITEMS
                    ? 'bg-slate-600 hover:bg-slate-700 text-white'
                    : 'bg-blue-600 hover:bg-blue-700 text-white'
                }`}
              >
                <Plus className="w-3.5 h-3.5 sm:w-4 sm:h-4 stroke-[2.5] shrink-0" />
                <span>
                  {products.length >= MAX_POS_INVENTORY_ITEMS
                    ? `Limit ${MAX_POS_INVENTORY_ITEMS}/${MAX_POS_INVENTORY_ITEMS}`
                    : 'Add SKU'}
                </span>
              </button>
            </div>
          )}

          {/* Sticky Invoices Payment Mode Filter Row */}
          {subTab === 'invoices' && (
            <div data-pinned-invoice-filters="true">
              <HorizontalFadeBar
                role="tablist"
                ariaLabel="Filter invoices by payment mode"
                showScrollButton
                scrollStep={160}
                watchKey={invoiceModeFilter}
                className="min-h-[42px]"
                trackClassName="gap-2 min-h-[42px]"
              >
                {(
                  [
                    { id: 'all', label: 'All' },
                    { id: 'cash', label: 'Cash' },
                    { id: 'upi', label: 'UPI' },
                    { id: 'card', label: 'Card' },
                    { id: 'bank', label: 'Bank' },
                    { id: 'split', label: 'Split' },
                  ] as const
                ).map(({ id, label }) => {
                  const active = invoiceModeFilter === id;
                  return (
                    <button
                      key={id}
                      type="button"
                      role="tab"
                      aria-selected={active}
                      data-glass={active ? 'category-active' : 'category'}
                      onClick={() => setInvoiceModeFilter(id)}
                      className={`px-4 py-2 min-h-[42px] rounded-full text-[15px] sm:text-base font-extrabold border transition-all whitespace-nowrap shrink-0 cursor-pointer ${
                        active
                          ? 'bg-slate-900/90 text-white font-black border-white/25'
                          : 'bg-white/75 text-slate-800 border-white/85'
                      }`}
                    >
                      {label}
                    </button>
                  );
                })}
              </HorizontalFadeBar>
            </div>
          )}

          {subTab === 'reports' && (
            <HorizontalFadeBar
              role="tablist"
              ariaLabel="Filter reports by date range"
              showScrollButton
              scrollStep={160}
              watchKey={reportRange}
              className="min-h-[42px]"
              trackClassName="gap-2 min-h-[42px]"
            >
              {(
                [
                  { id: 'today', label: 'Today' },
                  { id: '7days', label: 'Last 7 Days' },
                  { id: 'month', label: 'This Month' },
                  { id: 'all', label: 'All Time' },
                ] as const
              ).map((r) => {
                const active = reportRange === r.id;
                return (
                  <button
                    key={r.id}
                    type="button"
                    role="tab"
                    aria-selected={active}
                    data-glass={active ? 'category-active' : 'category'}
                    onClick={() => setReportRange(r.id)}
                    className={`px-4 py-2 min-h-[42px] rounded-full text-[15px] sm:text-base font-extrabold border transition-all whitespace-nowrap shrink-0 cursor-pointer ${
                      active
                        ? 'bg-slate-900/90 text-white font-black border-white/25'
                        : 'bg-white/75 text-slate-800 border-white/85'
                    }`}
                  >
                    {r.label}
                  </button>
                );
              })}
            </HorizontalFadeBar>
          )}
        </div>
      </div>

      {/* Measured Spacer for Fixed Top Header so scrolling content never jumps or overlaps */}
      {stickyHeaderHeight > 0 && (
        <div
          aria-hidden="true"
          style={{
            height: `calc(${stickyHeaderHeight}px - var(--safe-inset-top, 0px))`,
            marginTop: 0,
          }}
          className="w-full shrink-0 pointer-events-none"
        />
      )}

      {/* Main Content Container matching History & Notes (max-w-6xl, px-3 sm:px-5 lg:px-8) */}
      <div className="w-full max-w-6xl mx-auto px-3 sm:px-5 lg:px-8 space-y-4 overflow-visible">

      {/* 1. POS BILLING SCREEN (Catalog-first; Current Bill pinned in sticky header above) */}
      {subTab === 'pos' && (
        <div className="space-y-4 pb-8">
          {/* Product Catalog Grid */}
          {filteredPosProducts.length === 0 ? (
            <div
              data-glass="surface"
              className="min-h-[340px] flex flex-col items-center justify-center bg-white/80 dark:bg-slate-900/75 backdrop-blur-[16px] border border-white/90 dark:border-slate-700/70 rounded-3xl p-8 text-center shadow-xs"
            >
              <div className="w-14 h-14 bg-white/80 dark:bg-slate-800/80 rounded-2xl flex items-center justify-center mx-auto mb-3 text-blue-600 dark:text-blue-400 border border-white/90 dark:border-slate-700">
                <Package className="w-7 h-7 stroke-[2.25]" />
              </div>
              <p className="text-lg sm:text-xl font-extrabold text-slate-900 dark:text-slate-100">
                {products.length === 0 ? 'No products in your catalog yet' : 'No matching products found'}
              </p>
              <p className="text-base font-semibold text-slate-600 dark:text-slate-300 mt-1.5 max-w-xs mx-auto leading-relaxed">
                Add a product SKU to your inventory or bill a quick custom item to get started.
              </p>
              <div className="flex flex-wrap items-center justify-center gap-2.5 mt-5">
                <button
                  type="button"
                  onClick={openAddProductModal}
                  className="min-h-[46px] px-4 py-2.5 rounded-xl bg-blue-600 text-white text-[15px] sm:text-base font-extrabold hover:bg-blue-700 whitespace-nowrap transition-colors cursor-pointer"
                >
                  + Add Product SKU
                </button>
                <button
                  type="button"
                  onClick={() => setShowCustomItemModal(true)}
                  className={`min-h-[46px] px-4 py-2.5 rounded-xl text-[15px] sm:text-base font-extrabold border whitespace-nowrap transition-colors cursor-pointer ${
                    isDark
                      ? 'border-slate-700 text-slate-100 hover:bg-slate-800'
                      : 'border-slate-300 text-slate-800 hover:bg-slate-50'
                  }`}
                >
                  + Custom Item
                </button>
              </div>
            </div>
          ) : (
            <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-3">
              {filteredPosProducts.map((product) => {
                const inCartLine = cartItems.find((c) => c.productId === product.id);
                const isOut = product.stockQty <= 0;
                const isLow = !isOut && product.stockQty <= product.lowStockThreshold;
                const isAtStockCap = !isOut && Boolean(inCartLine && inCartLine.quantity >= product.stockQty);
                return (
                  <button
                    key={product.id}
                    type="button"
                    disabled={isOut}
                    aria-disabled={isOut}
                    title={
                      isOut
                        ? `${product.name} is out of stock — restock in Inventory to enable billing`
                        : isAtStockCap
                          ? `Maximum available stock (${product.stockQty} ${product.unit}) already in cart`
                          : `Add ${product.name} to bill`
                    }
                    data-glass="list-item"
                    onClick={() => {
                      if (isOut) return;
                      addProductToCart(product);
                    }}
                    className={`group text-left p-4 rounded-2xl border backdrop-blur-[16px] transition-all relative flex flex-col justify-between min-h-[148px] ${
                      isOut
                        ? isDark
                          ? 'bg-slate-950/90 border-slate-800/80 opacity-55 saturate-[0.35] cursor-not-allowed'
                          : 'bg-slate-200/90 border-slate-300/90 opacity-65 saturate-[0.35] cursor-not-allowed shadow-none'
                        : inCartLine
                          ? isDark
                            ? 'bg-blue-950/45 border-blue-500/70 ring-1 ring-blue-500/40 active:scale-[0.98] cursor-pointer'
                            : 'bg-blue-50/85 border-blue-500 ring-1 ring-blue-400/50 active:scale-[0.98] cursor-pointer'
                          : isDark
                            ? 'bg-slate-900/80 border-slate-800 hover:border-slate-700 active:scale-[0.98] cursor-pointer'
                            : 'bg-white/80 border-white/90 hover:border-slate-300/80 shadow-[0_2px_10px_rgba(15,23,42,0.04)] active:scale-[0.98] cursor-pointer'
                    }`}
                  >
                    <div>
                      <div className="flex items-center justify-between gap-1.5 mb-2 text-[14px] sm:text-[14.5px]">
                        <span
                          className={`font-mono font-extrabold truncate ${
                            isOut
                              ? 'text-slate-500 dark:text-slate-500'
                              : 'text-slate-600 dark:text-slate-300'
                          }`}
                        >
                          {product.sku}
                        </span>
                        {isOut ? (
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-rose-600/15 dark:bg-rose-500/20 text-rose-700 dark:text-rose-300 border border-rose-500/30 text-[11px] font-black uppercase tracking-wide whitespace-nowrap">
                            Out of Stock
                          </span>
                        ) : (
                          <span
                            className={`font-extrabold whitespace-nowrap tabular-nums ${
                              isLow
                                ? 'text-amber-600 dark:text-amber-400'
                                : 'text-emerald-600 dark:text-emerald-400'
                            }`}
                          >
                            {product.stockQty} {product.unit}
                          </span>
                        )}
                      </div>

                      <p
                        className={`text-base sm:text-[17px] font-extrabold line-clamp-2 leading-snug ${
                          isOut
                            ? 'text-slate-500 dark:text-slate-400 line-through decoration-rose-500/50'
                            : isDark
                              ? 'text-white'
                              : 'text-slate-900'
                        }`}
                      >
                        {product.name}
                      </p>
                    </div>

                    <div className="flex items-end justify-between gap-1.5 mt-3.5 pt-2.5 border-t border-slate-500/15">
                      <div>
                        <p
                          className={`text-lg sm:text-xl font-black tabular-nums leading-tight ${
                            isOut
                              ? 'text-slate-500 dark:text-slate-400'
                              : isDark
                                ? 'text-white'
                                : 'text-slate-950'
                          }`}
                        >
                          {formatPosCurrency(product.price, currencySymbol)}
                        </p>
                        <p
                          className={`text-[13.5px] sm:text-sm font-bold mt-0.5 ${
                            isOut
                              ? 'text-rose-600/90 dark:text-rose-400/90'
                              : 'text-slate-600 dark:text-slate-300'
                          }`}
                        >
                          {isOut
                            ? 'Restock to bill'
                            : product.taxRate > 0
                              ? `GST ${product.taxRate}%`
                              : 'Tax Exempt'}
                        </p>
                      </div>

                      {isOut ? (
                        <span
                          className={`w-9 h-9 rounded-xl flex items-center justify-center border ${
                            isDark
                              ? 'bg-slate-900 border-rose-800/60 text-rose-400'
                              : 'bg-slate-300/80 border-rose-300/80 text-rose-700'
                          }`}
                        >
                          <Ban className="w-4 h-4 stroke-[2.4]" />
                        </span>
                      ) : inCartLine ? (
                        <span
                          className={`min-w-[38px] h-9 px-2.5 rounded-xl text-white text-[14.5px] sm:text-[15px] font-black tabular-nums flex items-center justify-center ${
                            isAtStockCap ? 'bg-amber-600' : 'bg-blue-600'
                          }`}
                        >
                          ×{inCartLine.quantity}
                        </span>
                      ) : (
                        <span
                          className={`w-9 h-9 rounded-xl flex items-center justify-center ${
                            isDark
                              ? 'bg-slate-800 text-blue-400 group-hover:bg-blue-600 group-hover:text-white'
                              : 'bg-slate-100 text-blue-600 group-hover:bg-blue-600 group-hover:text-white'
                          } transition-colors`}
                        >
                          <Plus className="w-5 h-5 stroke-[2.4]" />
                        </span>
                      )}
                    </div>
                  </button>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* STICKY ANCHORED CART PANEL (Portaled to document.body; pull down and release to close) */}
      {typeof document !== 'undefined' &&
        createPortal(
          <AnimatePresence>
            {isCheckoutOpen && cartItems.length > 0 && (
              <motion.div
                key="sticky-cart-backdrop"
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                exit={{ opacity: 0 }}
                transition={{ duration: 0.2 }}
                style={{
                  top: viewportMetrics.offsetTop,
                  height: viewportMetrics.height ? `${viewportMetrics.height}px` : '100dvh',
                }}
                onPointerDown={(e) => {
                  cartPointerDownOnBackdropRef.current = e.target === e.currentTarget;
                }}
                onClick={(e) => {
                  if (e.target === e.currentTarget && cartPointerDownOnBackdropRef.current) {
                    setIsCheckoutOpen(false);
                  }
                  cartPointerDownOnBackdropRef.current = false;
                }}
                className="fixed inset-x-0 z-[100010] flex flex-col justify-end bg-slate-950/45 backdrop-blur-sm overscroll-none"
              >
                <motion.div
                  key="sticky-cart-slide-wrapper"
                  initial={{ opacity: 0, y: '100%' }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0, y: '100%' }}
                  transition={{ duration: 0.26, ease: [0.22, 1, 0.36, 1] }}
                  onClick={(e) => e.stopPropagation()}
                  className={`w-full max-w-4xl lg:max-w-5xl mx-auto flex flex-col will-change-transform ${
                    viewportMetrics.keyboardOpen
                      ? 'h-[94%] max-h-[94%]'
                      : 'h-[86dvh] max-h-[86dvh]'
                  }`}
                >
                  <motion.div
                    key="sticky-cart-panel"
                    style={{ y: cartDragY, opacity: cartBackdropOpacity }}
                    className={`w-full h-full rounded-t-3xl border-t border-x flex flex-col overflow-hidden shadow-2xl will-change-transform ${
                      isDark
                        ? 'bg-slate-950 border-slate-800 text-slate-100'
                        : 'bg-slate-50 border-slate-200/90 text-slate-900'
                    }`}
                  >
              {/* Sticky Anchored Drag Header — pull down anywhere here to close */}
              <header
                data-drag-handle="true"
                onTouchStart={(e) => {
                  const t = e.touches[0];
                  if (t) handleCartDragStart(t.clientX, t.clientY, 'header', e.target);
                }}
                onTouchMove={(e) => {
                  const t = e.touches[0];
                  if (t) handleCartDragMove(t.clientX, t.clientY, () => e.preventDefault());
                }}
                onTouchEnd={() => finishCartDrag()}
                onTouchCancel={() => finishCartDrag()}
                onMouseDown={(e) => handleCartDragStart(e.clientX, e.clientY, 'header', e.target)}
                className={`shrink-0 border-b backdrop-blur-md select-none touch-none cursor-grab active:cursor-grabbing ${
                  isDark
                    ? 'bg-slate-950/95 border-slate-800/90'
                    : 'bg-white/95 border-slate-200/90'
                }`}
              >
                {/* Centered Pull-Down Grab Handle */}
                <div className="flex justify-center pt-2.5 pb-1">
                  <span
                    className={`w-11 h-1.5 rounded-full ${
                      isDark ? 'bg-slate-700' : 'bg-slate-300'
                    }`}
                    aria-hidden="true"
                  />
                </div>

                <div className="px-4 sm:px-5 pb-3 pt-1 flex items-center justify-between gap-3">
                  <div className="flex items-center gap-2.5 min-w-0 flex-1">
                    {checkoutStep > 1 && (
                      <button
                        type="button"
                        data-no-drag="true"
                        onClick={() => {
                          goToCheckoutStep(checkoutStep === 3 ? 2 : 1);
                          if (cartScrollBodyRef.current) cartScrollBodyRef.current.scrollTop = 0;
                        }}
                        aria-label="Previous checkout step"
                        className={`w-10 h-10 rounded-xl border flex items-center justify-center shrink-0 transition-colors cursor-pointer ${
                          isDark
                            ? 'bg-slate-900 border-slate-700 text-slate-200 hover:bg-slate-800'
                            : 'bg-white border-slate-200 text-slate-700 hover:bg-slate-100'
                        }`}
                      >
                        <ArrowLeft className="w-4 h-4 stroke-[2.25]" />
                      </button>
                    )}
                    <div className="min-w-0 flex-1">
                      <h2
                        className={`text-lg sm:text-xl font-black tracking-tight uppercase whitespace-nowrap overflow-visible ${
                          isDark ? 'text-white' : 'text-slate-900'
                        }`}
                      >
                        {checkoutStep === 1
                          ? 'Current Bill'
                          : checkoutStep === 2
                            ? 'Customer Details'
                            : 'Bill Adjustments'}
                      </h2>
                      <p className="text-[13px] font-medium text-slate-500 dark:text-slate-400 truncate tabular-nums">
                        {generateNextInvoiceNumber(invoices)} · {cartItems.length}{' '}
                        {cartItems.length === 1 ? 'item' : 'items'} ·{' '}
                        {formatPosCurrency(billSummary.grandTotal, currencySymbol)}
                      </p>
                    </div>
                  </div>

                  <div className="flex items-center gap-2 shrink-0" data-no-drag="true">
                    {checkoutStep === 1 && (
                      <button
                        type="button"
                        onClick={() => setShowCustomItemModal(true)}
                        className={`min-h-[40px] px-3 rounded-xl text-[13.5px] sm:text-sm font-bold border flex items-center gap-1.5 whitespace-nowrap transition-colors cursor-pointer ${
                          isDark
                            ? 'bg-slate-900 border-slate-700 text-slate-200 hover:bg-slate-800'
                            : 'bg-white border-slate-200 text-slate-700 hover:bg-slate-50'
                        }`}
                      >
                        <Plus className="w-4 h-4 stroke-[2.2] text-blue-500" />
                        <span>Custom</span>
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => {
                        setCartItems([]);
                        setCheckoutStepDirection(0);
                        setCheckoutStep(1);
                        setIsCheckoutOpen(false);
                      }}
                      className="min-h-[40px] px-3 rounded-xl text-[13.5px] sm:text-sm font-bold text-rose-600 dark:text-rose-400 hover:bg-rose-500/10 whitespace-nowrap transition-colors cursor-pointer"
                    >
                      Clear
                    </button>
                  </div>
                </div>
              </header>

              {/* Scrollable Cart Body with Smooth Page-to-Page Step Transitions */}
              <div
                ref={cartScrollBodyRef}
                onFocusCapture={handleKeyboardFocusScroll}
                onTouchStart={(e) => {
                  const t = e.touches[0];
                  if (t) handleCartDragStart(t.clientX, t.clientY, 'body', e.target);
                }}
                onTouchMove={(e) => {
                  const t = e.touches[0];
                  if (t) handleCartDragMove(t.clientX, t.clientY, () => e.preventDefault());
                }}
                onTouchEnd={() => finishCartDrag()}
                onTouchCancel={() => finishCartDrag()}
                className="flex-1 min-h-0 overflow-y-auto overflow-x-hidden overscroll-contain px-4 sm:px-5 py-4"
              >
                {/* STEP 1: Primary Billing Screen — Added Items List & Custom Item Option */}
                {checkoutStep === 1 && (
                  <motion.div
                    key="checkout-step-1"
                    initial={
                      checkoutStepDirection === 0
                        ? false
                        : { opacity: 0.72, x: checkoutStepDirection * 12 }
                    }
                    animate={{ opacity: 1, x: 0 }}
                    transition={{ duration: 0.1, ease: [0.22, 1, 0.36, 1] }}
                    className="max-w-3xl lg:max-w-4xl mx-auto space-y-4"
                  >
                      <div
                        className={`rounded-2xl border p-4 sm:p-5 space-y-3 ${
                          isDark
                            ? 'bg-slate-900/90 border-slate-800'
                            : 'bg-white border-slate-200/90 shadow-xs'
                        }`}
                      >
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <h3 className="text-[14px] sm:text-base font-black uppercase tracking-wider text-slate-600 dark:text-slate-300">
                            Added Items ({cartItems.length})
                          </h3>
                          <div className="flex items-center gap-3 shrink-0">
                            <button
                              type="button"
                              onClick={() => setShowCustomItemModal(true)}
                              className="text-[14px] sm:text-[15px] font-extrabold text-blue-600 dark:text-blue-400 hover:underline whitespace-nowrap flex items-center gap-1 cursor-pointer"
                            >
                              <Plus className="w-4 h-4 stroke-[2.4]" />
                              <span>Custom Item</span>
                            </button>
                            <button
                              type="button"
                              onClick={() => setIsCheckoutOpen(false)}
                              className="text-[14px] sm:text-[15px] font-extrabold text-slate-700 dark:text-slate-200 hover:underline whitespace-nowrap cursor-pointer"
                            >
                              + Catalog
                            </button>
                          </div>
                        </div>

                        <div className="divide-y divide-slate-500/15">
                          {cartItems.map((item) => {
                            const linkedProduct = item.productId
                              ? productByIdMap.get(item.productId)
                              : undefined;
                            const isItemOut = Boolean(linkedProduct && linkedProduct.stockQty <= 0);
                            const isItemOverStock = Boolean(
                              linkedProduct && !isItemOut && item.quantity > linkedProduct.stockQty
                            );
                            const isAtStockCap = Boolean(
                              linkedProduct && item.quantity >= linkedProduct.stockQty
                            );
                            return (
                              <div
                                key={item.id}
                                className={`py-3.5 first:pt-1 last:pb-1 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2.5 sm:gap-3 ${
                                  isItemOut
                                    ? 'opacity-70 bg-rose-500/5 -mx-2 px-2 rounded-xl'
                                    : ''
                                }`}
                              >
                                {/* Item Details & Mobile-Aligned Price Header */}
                                <div className="flex items-start justify-between gap-3 min-w-0 sm:flex-1">
                                  <div className="min-w-0 flex-1">
                                    <p
                                      className={`text-[15.5px] sm:text-[17px] font-extrabold leading-snug break-words ${
                                        isItemOut
                                          ? 'text-slate-500 dark:text-slate-400 line-through decoration-rose-500/50'
                                          : isDark
                                            ? 'text-white'
                                            : 'text-slate-900'
                                      }`}
                                    >
                                      {item.name}
                                    </p>
                                    <p className="text-[13px] sm:text-[14px] font-bold text-slate-600 dark:text-slate-300 tabular-nums mt-0.5 leading-snug break-words">
                                      {item.sku} · {formatPosCurrency(item.unitPrice, currencySymbol)}/{item.unit}
                                      {item.taxRate > 0 ? ` · GST ${item.taxRate}%` : ''}
                                    </p>
                                    {(isItemOut || isItemOverStock) && (
                                      <p className="mt-1 inline-flex items-center gap-1 text-[12px] font-extrabold text-rose-600 dark:text-rose-400">
                                        <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                                        {isItemOut
                                          ? 'Out of stock — remove or restock in Inventory'
                                          : `Exceeds stock (${linkedProduct?.stockQty} ${linkedProduct?.unit} left)`}
                                      </p>
                                    )}
                                  </div>

                                  <div className="sm:hidden text-right shrink-0 pl-1">
                                    <p
                                      className={`text-[16px] font-black tabular-nums whitespace-nowrap leading-snug ${
                                        isDark ? 'text-white' : 'text-slate-900'
                                      }`}
                                    >
                                      {formatPosCurrency(item.lineTotal, currencySymbol)}
                                    </p>
                                  </div>
                                </div>

                                {/* Quantity Controls & Remove / Desktop Price Column */}
                                <div className="flex items-center justify-between sm:justify-end gap-2.5 sm:gap-3 shrink-0">
                                  <div className="flex items-center gap-1.5 shrink-0">
                                    <button
                                      type="button"
                                      aria-label={`Decrease quantity for ${item.name}`}
                                      onClick={() => updateCartItemQuantity(item.id, -1)}
                                      className={`w-9 h-9 sm:w-10 sm:h-10 rounded-xl flex items-center justify-center border transition-colors cursor-pointer ${
                                        isDark
                                          ? 'bg-slate-800 border-slate-700 text-slate-200 hover:bg-slate-700'
                                          : 'bg-slate-50 border-slate-200 text-slate-800 hover:bg-slate-100'
                                      }`}
                                    >
                                      <Minus className="w-4 h-4 stroke-[2.4]" />
                                    </button>
                                    <input
                                      type="number"
                                      step="any"
                                      min="0.01"
                                      max={linkedProduct ? Math.max(0, linkedProduct.stockQty) : undefined}
                                      disabled={isItemOut}
                                      value={item.quantity}
                                      onChange={(e) =>
                                        setCartItemQuantityDirect(
                                          item.id,
                                          limitDecimalDigits(e.target.value, POS_FIELD_LIMITS.qtyDigits)
                                        )
                                      }
                                      onPaste={(e) =>
                                        handleClampedPaste(
                                          e,
                                          String(item.quantity),
                                          (raw) => limitDecimalDigits(raw, POS_FIELD_LIMITS.qtyDigits),
                                          (next) => setCartItemQuantityDirect(item.id, next)
                                        )
                                      }
                                      className={`w-14 h-9 sm:h-10 text-center text-[15px] sm:text-base font-extrabold rounded-xl border outline-none tabular-nums disabled:opacity-50 disabled:cursor-not-allowed ${
                                        isDark
                                          ? 'bg-slate-950 border-slate-700 text-white focus:border-blue-500'
                                          : 'bg-white border-slate-200 text-slate-900 focus:border-blue-500'
                                      }`}
                                    />
                                    <button
                                      type="button"
                                      disabled={isItemOut || isAtStockCap}
                                      aria-label={`Increase quantity for ${item.name}`}
                                      onClick={() => updateCartItemQuantity(item.id, 1)}
                                      className={`w-9 h-9 sm:w-10 sm:h-10 rounded-xl flex items-center justify-center border transition-colors disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer ${
                                        isDark
                                          ? 'bg-slate-800 border-slate-700 text-slate-200 hover:bg-slate-700'
                                          : 'bg-slate-50 border-slate-200 text-slate-800 hover:bg-slate-100'
                                      }`}
                                    >
                                      <Plus className="w-4 h-4 stroke-[2.4]" />
                                    </button>
                                  </div>

                                  <div className="text-right shrink-0 sm:min-w-[96px]">
                                    <p
                                      className={`hidden sm:block text-lg font-black tabular-nums whitespace-nowrap ${
                                        isDark ? 'text-white' : 'text-slate-900'
                                      }`}
                                    >
                                      {formatPosCurrency(item.lineTotal, currencySymbol)}
                                    </p>
                                    <button
                                      type="button"
                                      onClick={() => removeCartItem(item.id)}
                                      className="min-h-[36px] sm:min-h-0 px-2.5 sm:px-0 rounded-lg sm:rounded-none text-[13.5px] sm:text-sm font-extrabold text-rose-600 dark:text-rose-400 hover:bg-rose-500/10 sm:hover:bg-transparent sm:hover:underline whitespace-nowrap transition-colors cursor-pointer"
                                    >
                                      Remove
                                    </button>
                                  </div>
                                </div>
                              </div>
                            );
                          })}
                        </div>
                      </div>
                    </motion.div>
                  )}

                  {/* STEP 2: Dedicated Customer Details Screen */}
                  {checkoutStep === 2 && (
                    <motion.div
                      key="checkout-step-2"
                      initial={
                        checkoutStepDirection === 0
                          ? false
                          : { opacity: 0.72, x: checkoutStepDirection * 12 }
                      }
                      animate={{ opacity: 1, x: 0 }}
                      transition={{ duration: 0.1, ease: [0.22, 1, 0.36, 1] }}
                      className="max-w-2xl lg:max-w-4xl mx-auto space-y-4"
                    >
                      <div
                        className={`rounded-2xl border p-4 sm:p-5 space-y-4 ${
                          isDark
                            ? 'bg-slate-900/90 border-slate-800'
                            : 'bg-white border-slate-200/90 shadow-xs'
                        }`}
                      >
                        <div className="flex items-center justify-between gap-2">
                          <h3 className="text-[13.5px] sm:text-sm font-extrabold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                            Customer Details
                          </h3>
                          <span className="text-xs font-semibold text-rose-500">
                            * Required
                          </span>
                        </div>

                        <div className="grid grid-cols-1 md:grid-cols-2 gap-4 items-start">
                          <div>
                            <div className="flex items-center justify-between gap-2 mb-1.5 min-h-[24px]">
                                <label
                                  htmlFor="checkout-customer-name"
                                  className="block text-[14px] sm:text-[15px] font-bold text-slate-700 dark:text-slate-200"
                                >
                                  Customer Name <span className="text-rose-500">*</span>
                                </label>
                                <div className="flex items-center gap-2">
                                  <span className="text-[11px] font-semibold tabular-nums text-slate-400 dark:text-slate-500">
                                    {customerName.length}/{POS_FIELD_LIMITS.customerNameChars}
                                  </span>
                                  {matchedCustomerProfiles.length > 1 && (
                                    <button
                                      type="button"
                                      onClick={() =>
                                        setIsCustomerMatchesDropdownOpen((prev) => !prev)
                                      }
                                      className={`inline-flex items-center gap-1 text-xs font-bold px-2 py-0.5 rounded-lg transition-colors cursor-pointer ${
                                        isDark
                                          ? 'text-blue-300 bg-blue-500/15 hover:bg-blue-500/25'
                                          : 'text-blue-700 bg-blue-50 hover:bg-blue-100'
                                      }`}
                                      aria-expanded={isCustomerMatchesDropdownOpen}
                                    >
                                      <span>{matchedCustomerProfiles.length} saved profiles</span>
                                      <ChevronDown
                                        className={`w-3.5 h-3.5 stroke-[2.5] transition-transform ${
                                          isCustomerMatchesDropdownOpen ? 'rotate-180' : ''
                                        }`}
                                      />
                                    </button>
                                  )}
                                </div>
                              </div>
                            <div className="relative">
                              <User className="w-[18px] h-[18px] stroke-[2.1] text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                              <input
                                ref={customerNameInputRef}
                                id="checkout-customer-name"
                                type="text"
                                required
                                maxLength={POS_FIELD_LIMITS.customerNameChars}
                                value={customerName}
                                onChange={(e) => {
                                  customerNameManuallyEditedForPhoneRef.current = true;
                                  setCustomerName(
                                    limitChars(e.target.value, POS_FIELD_LIMITS.customerNameChars)
                                  );
                                }}
                                onPaste={(e) =>
                                  handleClampedPaste(
                                    e,
                                    customerName,
                                    (raw) => limitChars(raw, POS_FIELD_LIMITS.customerNameChars),
                                    (next) => {
                                      customerNameManuallyEditedForPhoneRef.current = true;
                                      setCustomerName(next);
                                    }
                                  )
                                }
                                placeholder="Enter customer name"
                                className={`w-full min-h-[48px] pl-10 ${customerName ? 'pr-12' : 'pr-3.5'} py-2.5 rounded-xl text-[15px] sm:text-base font-medium border outline-none transition-colors ${
                                  checkoutValidationAttempted && !customerName.trim()
                                    ? 'border-rose-500 ring-2 ring-rose-500/20 bg-rose-50/40 dark:bg-rose-950/20 text-slate-900 dark:text-white'
                                    : isDark
                                      ? 'bg-slate-950/70 border-slate-800 text-white placeholder:text-slate-500 focus:border-blue-500'
                                      : 'bg-slate-50 border-slate-200 text-slate-900 placeholder:text-slate-500 focus:border-blue-500'
                                }`}
                              />
                              {customerName.length > 0 && (
                                <button
                                  type="button"
                                  aria-label="Clear Customer Name"
                                  title="Clear Customer Name"
                                  onPointerDown={handleClearCustomerName}
                                  onClick={(e) => {
                                    if (e.detail === 0) {
                                      handleClearCustomerName(e);
                                    }
                                  }}
                                  className={`absolute right-1.5 top-1/2 -translate-y-1/2 z-20 w-10 h-10 rounded-full flex items-center justify-center touch-manipulation select-none cursor-pointer transition-all active:scale-90 ${
                                    isDark
                                      ? 'bg-slate-800/90 text-slate-200 hover:bg-slate-700 hover:text-white active:bg-slate-600'
                                      : 'bg-slate-200/85 text-slate-700 hover:bg-slate-300/90 hover:text-slate-900 active:bg-slate-300'
                                  }`}
                                >
                                  <X className="w-5 h-5 stroke-[2.6]" />
                                </button>
                              )}
                            </div>
                            {checkoutValidationAttempted && !customerName.trim() && (
                              <p className="text-xs font-semibold text-rose-500 mt-1">
                                Customer name is required
                              </p>
                            )}
                          </div>

                          <div>
                            <div className="flex items-center justify-between gap-2 mb-1.5 min-h-[24px]">
                              <label
                                htmlFor="checkout-customer-phone"
                                className="flex items-center text-[14px] sm:text-[15px] font-bold text-slate-700 dark:text-slate-200"
                              >
                                <span>Phone / Mobile <span className="text-rose-500">*</span></span>
                              </label>
                              <span className="text-[11px] font-semibold tabular-nums text-slate-400 dark:text-slate-500">
                                {customerPhone.length}/{POS_FIELD_LIMITS.customerPhoneDigits}
                              </span>
                            </div>
                            <div className="relative">
                              <Phone className="w-[18px] h-[18px] stroke-[2.1] text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                              <input
                                ref={customerPhoneInputRef}
                                id="checkout-customer-phone"
                                type="tel"
                                inputMode="numeric"
                                maxLength={POS_FIELD_LIMITS.customerPhoneDigits}
                                required
                                value={customerPhone}
                                onChange={(e) => {
                                  const nextPhone = limitDigits(
                                    e.target.value,
                                    POS_FIELD_LIMITS.customerPhoneDigits
                                  );
                                  customerNameManuallyEditedForPhoneRef.current = false;
                                  setCustomerPhone(nextPhone);
                                  const localMatches = findCustomerMatchesByPhoneLocal(
                                    nextPhone,
                                    invoices,
                                    userId
                                  );
                                  applyPhoneMatchesToForm(localMatches);
                                }}
                                onPaste={(e) =>
                                  handleClampedPaste(
                                    e,
                                    customerPhone,
                                    (raw) => limitDigits(raw, POS_FIELD_LIMITS.customerPhoneDigits),
                                    (nextPhone) => {
                                      customerNameManuallyEditedForPhoneRef.current = false;
                                      setCustomerPhone(nextPhone);
                                      const localMatches = findCustomerMatchesByPhoneLocal(
                                        nextPhone,
                                        invoices,
                                        userId
                                      );
                                      applyPhoneMatchesToForm(localMatches);
                                    }
                                  )
                                }
                                placeholder="Enter 10-digit mobile number"
                                className={`w-full min-h-[48px] pl-10 ${customerPhone ? 'pr-12' : 'pr-3.5'} py-2.5 rounded-xl text-[15px] sm:text-base font-medium border outline-none transition-colors ${
                                  checkoutValidationAttempted && !customerPhone.trim()
                                    ? 'border-rose-500 ring-2 ring-rose-500/20 bg-rose-50/40 dark:bg-rose-950/20 text-slate-900 dark:text-white'
                                    : isDark
                                      ? 'bg-slate-950/70 border-slate-800 text-white placeholder:text-slate-500 focus:border-blue-500'
                                      : 'bg-slate-50 border-slate-200 text-slate-900 placeholder:text-slate-500 focus:border-blue-500'
                                }`}
                              />
                              {customerPhone.length > 0 && (
                                <button
                                  type="button"
                                  aria-label="Clear Phone / Mobile"
                                  title="Clear Phone / Mobile"
                                  onPointerDown={handleClearCustomerPhone}
                                  onClick={(e) => {
                                    if (e.detail === 0) {
                                      handleClearCustomerPhone(e);
                                    }
                                  }}
                                  className={`absolute right-1.5 top-1/2 -translate-y-1/2 z-20 w-10 h-10 rounded-full flex items-center justify-center touch-manipulation select-none cursor-pointer transition-all active:scale-90 ${
                                    isDark
                                      ? 'bg-slate-800/90 text-slate-200 hover:bg-slate-700 hover:text-white active:bg-slate-600'
                                      : 'bg-slate-200/85 text-slate-700 hover:bg-slate-300/90 hover:text-slate-900 active:bg-slate-300'
                                  }`}
                                >
                                  <X className="w-5 h-5 stroke-[2.6]" />
                                </button>
                              )}
                            </div>

                            {/* Interactive Multi-Profile Customer Dropdown when multiple names match the entered phone number */}
                            <AnimatePresence initial={false}>
                              {isCustomerMatchesDropdownOpen &&
                                matchedCustomerProfiles.length > 1 && (
                                  <motion.div
                                    key="customer-multi-match-dropdown"
                                    initial={{ opacity: 0, y: -6 }}
                                    animate={{ opacity: 1, y: 0 }}
                                    exit={{ opacity: 0, y: -6 }}
                                    transition={{ duration: 0.14, ease: [0.22, 1, 0.36, 1] }}
                                    role="listbox"
                                    aria-label="Select matching customer name"
                                    className={`mt-2 rounded-xl border shadow-lg overflow-hidden ${
                                      isDark
                                        ? 'bg-slate-900 border-slate-700/90 shadow-black/40'
                                        : 'bg-white border-slate-200 shadow-slate-900/10'
                                    }`}
                                  >
                                    <div
                                      className={`flex items-center justify-between gap-2 px-3.5 py-2 border-b ${
                                        isDark
                                          ? 'bg-slate-950/60 border-slate-800'
                                          : 'bg-slate-50 border-slate-100'
                                      }`}
                                    >
                                      <span className="text-xs font-extrabold uppercase tracking-wider text-blue-600 dark:text-blue-400">
                                        Select Customer ({matchedCustomerProfiles.length})
                                      </span>
                                      <button
                                        type="button"
                                        onClick={() => setIsCustomerMatchesDropdownOpen(false)}
                                        aria-label="Close customer profile suggestions"
                                        className={`w-7 h-7 rounded-full flex items-center justify-center transition-colors cursor-pointer ${
                                          isDark
                                            ? 'text-slate-400 hover:text-white hover:bg-slate-800'
                                            : 'text-slate-500 hover:text-slate-800 hover:bg-slate-200/80'
                                        }`}
                                      >
                                        <X className="w-4 h-4 stroke-[2.5]" />
                                      </button>
                                    </div>
                                    <div
                                      className={`max-h-52 overflow-y-auto overscroll-contain divide-y ${
                                        isDark ? 'divide-slate-800/80' : 'divide-slate-100'
                                      }`}
                                    >
                                      {matchedCustomerProfiles.map((profile) => {
                                        const isSelected =
                                          customerName.trim().toLowerCase() ===
                                          profile.customerName.trim().toLowerCase();
                                        return (
                                          <button
                                            key={`${profile.customerPhone}-${profile.customerName}`}
                                            type="button"
                                            role="option"
                                            aria-selected={isSelected}
                                            onMouseDown={(e) => e.preventDefault()}
                                            onClick={() =>
                                              handleSelectMatchedCustomerName(
                                                profile.customerName
                                              )
                                            }
                                            className={`w-full min-h-[48px] px-3.5 py-2.5 text-left flex items-center justify-between gap-3 transition-colors cursor-pointer touch-manipulation ${
                                              isSelected
                                                ? isDark
                                                  ? 'bg-blue-500/15 text-blue-200'
                                                  : 'bg-blue-50 text-blue-800'
                                                : isDark
                                                  ? 'text-slate-100 hover:bg-slate-800/80 active:bg-slate-800'
                                                  : 'text-slate-800 hover:bg-slate-50 active:bg-slate-100'
                                            }`}
                                          >
                                            <span className="flex items-center gap-2.5 min-w-0">
                                              <span
                                                className={`w-8 h-8 rounded-full flex items-center justify-center shrink-0 ${
                                                  isSelected
                                                    ? 'bg-blue-600 text-white'
                                                    : isDark
                                                      ? 'bg-slate-800 text-slate-300'
                                                      : 'bg-slate-100 text-slate-600'
                                                }`}
                                              >
                                                <User className="w-4 h-4 stroke-[2.2]" />
                                              </span>
                                              <span className="font-bold text-[15px] truncate">
                                                {profile.customerName}
                                              </span>
                                            </span>
                                            {isSelected && (
                                              <Check className="w-4 h-4 stroke-[2.6] text-blue-600 dark:text-blue-400 shrink-0" />
                                            )}
                                          </button>
                                        );
                                      })}
                                    </div>
                                  </motion.div>
                                )}
                            </AnimatePresence>

                            {checkoutValidationAttempted && !customerPhone.trim() && (
                              <p className="text-xs font-semibold text-rose-500 mt-1">
                                Phone / Mobile number is required
                              </p>
                            )}
                          </div>

                          <div className="md:col-span-2">
                            <div className="flex items-center justify-between gap-2 mb-1.5">
                              <label
                                htmlFor="checkout-invoice-notes"
                                className="block text-[14px] sm:text-[15px] font-bold text-slate-700 dark:text-slate-200"
                              >
                                Invoice Note (Optional)
                              </label>
                              <span className="text-[11px] font-semibold tabular-nums text-slate-400 dark:text-slate-500">
                                {countWords(invoiceNotes)}/{POS_FIELD_LIMITS.invoiceNoteWords} words
                              </span>
                            </div>
                            <input
                              id="checkout-invoice-notes"
                              type="text"
                              maxLength={POS_FIELD_LIMITS.invoiceNoteChars}
                              value={invoiceNotes}
                              onChange={(e) =>
                                setInvoiceNotes(
                                  limitWords(
                                    e.target.value,
                                    POS_FIELD_LIMITS.invoiceNoteWords,
                                    POS_FIELD_LIMITS.invoiceNoteChars
                                  )
                                )
                              }
                              onPaste={(e) =>
                                handleClampedPaste(
                                  e,
                                  invoiceNotes,
                                  (raw) =>
                                    limitWords(
                                      raw,
                                      POS_FIELD_LIMITS.invoiceNoteWords,
                                      POS_FIELD_LIMITS.invoiceNoteChars
                                    ),
                                  setInvoiceNotes
                                )
                              }
                              placeholder="Add receipt note or delivery instructions..."
                              className={`w-full min-h-[48px] px-3.5 py-2.5 rounded-xl text-[15px] sm:text-base font-medium border outline-none ${
                                isDark
                                  ? 'bg-slate-950/70 border-slate-800 text-white placeholder:text-slate-500 focus:border-blue-500'
                                  : 'bg-slate-50 border-slate-200 text-slate-900 placeholder:text-slate-500 focus:border-blue-500'
                              }`}
                            />
                          </div>
                        </div>
                      </div>
                    </motion.div>
                  )}

                  {/* STEP 3: Financial Adjustments Screen — Distinct Aligned Cards for Customer Details, Adjustment Controls, Payment Methods & Financial Summary */}
                  {checkoutStep === 3 && (
                    <motion.div
                      key="checkout-step-3"
                      initial={
                        checkoutStepDirection === 0
                          ? false
                          : { opacity: 0.72, x: checkoutStepDirection * 12 }
                      }
                      animate={{ opacity: 1, x: 0 }}
                      transition={{ duration: 0.1, ease: [0.22, 1, 0.36, 1] }}
                      className="w-full max-w-2xl lg:max-w-5xl mx-auto grid grid-cols-1 lg:grid-cols-12 gap-3 lg:gap-4 items-start min-w-0 overflow-x-hidden"
                    >
                      <div className="lg:col-span-7 space-y-3 min-w-0">
                      {/* Card 1: Customer Details Summary Card */}
                      <section
                        className={`w-full min-w-0 rounded-2xl border p-3.5 sm:p-4 ${
                          isDark
                            ? 'bg-slate-900/90 border-slate-800'
                            : 'bg-white border-slate-200/90 shadow-xs'
                        }`}
                      >
                        <div className="flex items-center justify-between gap-2 mb-2">
                          <h3 className="text-[13px] font-extrabold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                            Customer Details
                          </h3>
                          <button
                            type="button"
                            onClick={() => goToCheckoutStep(2)}
                            className="text-xs font-bold text-blue-600 dark:text-blue-400 hover:underline shrink-0 cursor-pointer"
                          >
                            Edit
                          </button>
                        </div>

                        <div
                          className={`px-3.5 py-2.5 rounded-xl border flex items-center justify-between gap-3 min-w-0 ${
                            isDark
                              ? 'bg-slate-950/70 border-slate-800'
                              : 'bg-slate-50 border-slate-200/80'
                          }`}
                        >
                          <div className="min-w-0 flex-1">
                            <p
                              className={`text-sm font-bold truncate ${
                                isDark ? 'text-slate-100' : 'text-slate-900'
                              }`}
                            >
                              {customerName.trim() || 'Customer'}
                            </p>
                            <p className="text-xs font-medium text-slate-500 dark:text-slate-400 truncate tabular-nums mt-0.5">
                              {customerPhone.trim() ? (
                                <ClickablePhoneLink
                                  phone={customerPhone.trim()}
                                  stopPropagation
                                  className="text-emerald-700 dark:text-emerald-400 underline decoration-emerald-500/50 underline-offset-2 font-semibold"
                                />
                              ) : null}
                              {invoiceNotes.trim() ? (
                                <>
                                  {customerPhone.trim() ? ' · ' : ''}
                                  <LinkifiedText text={invoiceNotes.trim()} stopPropagation />
                                </>
                              ) : null}
                            </p>
                          </div>
                        </div>
                      </section>

                      {/* Card 2: Adjustment Controls Card (Discount & Extra Bill Tax) */}
                      <section
                        className={`w-full min-w-0 rounded-2xl border p-3.5 sm:p-4 space-y-3 ${
                          isDark
                            ? 'bg-slate-900/90 border-slate-800'
                            : 'bg-white border-slate-200/90 shadow-xs'
                        }`}
                      >
                        <h3 className="text-[13px] font-extrabold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                          Adjustment Controls
                        </h3>

                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 min-w-0">
                          <div className="min-w-0">
                            <div className="flex items-center justify-between gap-2 mb-1.5 min-w-0">
                              <label className="text-[13px] font-bold text-slate-600 dark:text-slate-300 truncate">
                                Discount
                              </label>
                              <div className="inline-flex rounded-lg overflow-hidden border border-slate-500/20 text-xs font-bold shrink-0">
                                <button
                                  type="button"
                                  onClick={() => setDiscountType('percent')}
                                  className={`px-2 py-0.5 cursor-pointer ${
                                    discountType === 'percent'
                                      ? 'bg-blue-600 text-white'
                                      : isDark
                                        ? 'bg-slate-800 text-slate-300'
                                        : 'bg-slate-100 text-slate-600'
                                  }`}
                                >
                                  %
                                </button>
                                <button
                                  type="button"
                                  onClick={() => setDiscountType('flat')}
                                  className={`px-2 py-0.5 cursor-pointer ${
                                    discountType === 'flat'
                                      ? 'bg-blue-600 text-white'
                                      : isDark
                                        ? 'bg-slate-800 text-slate-300'
                                        : 'bg-slate-100 text-slate-600'
                                  }`}
                                >
                                  {currencySymbol}
                                </button>
                              </div>
                            </div>
                            <input
                              type="number"
                              inputMode="decimal"
                              min="0"
                              step="any"
                              value={discountValue}
                              onChange={(e) =>
                                setDiscountValue(
                                  limitDecimalDigits(
                                    e.target.value,
                                    discountType === 'percent'
                                      ? POS_FIELD_LIMITS.taxPercentDigits
                                      : POS_FIELD_LIMITS.amountDigits
                                  )
                                )
                              }
                              onPaste={(e) =>
                                handleClampedPaste(
                                  e,
                                  discountValue,
                                  (raw) =>
                                    limitDecimalDigits(
                                      raw,
                                      discountType === 'percent'
                                        ? POS_FIELD_LIMITS.taxPercentDigits
                                        : POS_FIELD_LIMITS.amountDigits
                                    ),
                                  setDiscountValue
                                )
                              }
                              placeholder={discountType === 'percent' ? '0 %' : '0.00'}
                              className={`w-full min-w-0 min-h-[44px] px-3.5 py-2.5 rounded-xl text-[15px] font-bold border outline-none tabular-nums ${
                                isDark
                                  ? 'bg-slate-950/70 border-slate-800 text-white focus:border-blue-500'
                                  : 'bg-slate-50 border-slate-200 text-slate-900 focus:border-blue-500'
                              }`}
                            />
                          </div>

                          <div className="min-w-0 flex flex-col justify-end">
                            <label className="block text-[13px] font-bold text-slate-600 dark:text-slate-300 mb-1.5 truncate">
                              Extra Bill Tax (%)
                            </label>
                            <input
                              type="number"
                              inputMode="decimal"
                              min="0"
                              max="100"
                              step="any"
                              value={billTaxRate}
                              onChange={(e) =>
                                setBillTaxRate(
                                  limitDecimalDigits(
                                    e.target.value,
                                    POS_FIELD_LIMITS.taxPercentDigits
                                  )
                                )
                              }
                              onPaste={(e) =>
                                handleClampedPaste(
                                  e,
                                  billTaxRate,
                                  (raw) =>
                                    limitDecimalDigits(raw, POS_FIELD_LIMITS.taxPercentDigits),
                                  setBillTaxRate
                                )
                              }
                              placeholder={
                                businessProfile.enableItemTax ? 'Per-item active' : 'e.g. 5 or 18'
                              }
                              className={`w-full min-w-0 min-h-[44px] px-3.5 py-2.5 rounded-xl text-[15px] font-bold border outline-none tabular-nums ${
                                isDark
                                  ? 'bg-slate-950/70 border-slate-800 text-white focus:border-blue-500'
                                  : 'bg-slate-50 border-slate-200 text-slate-900 focus:border-blue-500'
                              }`}
                            />
                          </div>
                        </div>
                      </section>

                      {/* Card 3: Payment Methods Card */}
                      <section
                        className={`w-full min-w-0 rounded-2xl border p-3.5 sm:p-4 space-y-3 ${
                          isDark
                            ? 'bg-slate-900/90 border-slate-800'
                            : 'bg-white border-slate-200/90 shadow-xs'
                        }`}
                      >
                        <div className="flex items-center justify-between gap-2 min-w-0">
                          <label className="block text-[13px] font-extrabold uppercase tracking-wider text-slate-500 dark:text-slate-400 truncate">
                            Payment Mode
                          </label>
                          {(paymentMode === 'upi' || paymentMode === 'split') && (
                            <span
                              className={`text-xs font-bold truncate ${
                                storedUpiId
                                  ? 'text-emerald-600 dark:text-emerald-400'
                                  : 'text-amber-600 dark:text-amber-400'
                              }`}
                            >
                              {storedUpiId ? `UPI: ${storedUpiId}` : 'No UPI ID configured'}
                            </span>
                          )}
                        </div>

                        <div className="grid grid-cols-5 gap-1.5 min-w-0">
                          {PAYMENT_MODES.map(({ id, label, Icon }) => {
                            const active = paymentMode === id;
                            return (
                              <button
                                key={id}
                                type="button"
                                onClick={() => setPaymentMode(id)}
                                className={`min-w-0 min-h-[54px] py-2 px-1 rounded-xl border text-xs font-bold flex flex-col items-center justify-center gap-1 transition-all cursor-pointer ${
                                  active
                                    ? 'bg-blue-600 border-blue-600 text-white shadow-xs'
                                    : isDark
                                      ? 'bg-slate-950/60 border-slate-800 text-slate-300 hover:bg-slate-800'
                                      : 'bg-slate-50 border-slate-200 text-slate-700 hover:bg-slate-100'
                                }`}
                              >
                                <Icon className="w-4 h-4 shrink-0" />
                                <span className="truncate max-w-full leading-tight">{label}</span>
                              </button>
                            );
                          })}
                        </div>

                        {/* Cash Received & Change Calculator */}
                        {paymentMode === 'cash' && (
                          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 items-stretch pt-1 min-w-0">
                            <div className="min-w-0">
                              <label className="block text-[13px] font-bold text-slate-600 dark:text-slate-300 mb-1 truncate">
                                Cash Received ({currencySymbol})
                              </label>
                              <input
                                type="number"
                                inputMode="decimal"
                                min="0"
                                step="any"
                                value={cashTendered}
                                onChange={(e) =>
                                  setCashTendered(
                                    limitDecimalDigits(e.target.value, POS_FIELD_LIMITS.amountDigits)
                                  )
                                }
                                onPaste={(e) =>
                                  handleClampedPaste(
                                    e,
                                    cashTendered,
                                    (raw) => limitDecimalDigits(raw, POS_FIELD_LIMITS.amountDigits),
                                    setCashTendered
                                  )
                                }
                                placeholder={billSummary.grandTotal.toFixed(2)}
                                className={`w-full min-w-0 min-h-[44px] px-3 py-2 rounded-xl text-[15px] font-bold border outline-none tabular-nums ${
                                  isDark
                                    ? 'bg-slate-950/70 border-slate-800 text-white focus:border-blue-500'
                                    : 'bg-slate-50 border-slate-200 text-slate-900 focus:border-blue-500'
                                }`}
                              />
                            </div>
                            <div
                              className={`p-3 rounded-xl border flex flex-col justify-center min-w-0 ${
                                isDark
                                  ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-300'
                                  : 'bg-emerald-50 border-emerald-200 text-emerald-800'
                              }`}
                            >
                              <p className="text-xs font-bold truncate">Change to Return</p>
                              <p className="text-base font-extrabold tabular-nums truncate">
                                {formatPosCurrency(billSummary.changeDue, currencySymbol)}
                              </p>
                            </div>
                          </div>
                        )}

                        {/* Split Payment Inputs */}
                        {paymentMode === 'split' && (
                          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 pt-1 min-w-0">
                            <div className="min-w-0">
                              <label className="block text-[13px] font-bold text-slate-600 dark:text-slate-300 mb-1 truncate">
                                Cash Portion ({currencySymbol})
                              </label>
                              <input
                                type="number"
                                inputMode="decimal"
                                min="0"
                                step="any"
                                value={splitCashAmount}
                                onChange={(e) => {
                                  const nextCash = limitDecimalDigits(
                                    e.target.value,
                                    POS_FIELD_LIMITS.amountDigits
                                  );
                                  setSplitCashAmount(nextCash);
                                  const cashVal = parseFloat(nextCash) || 0;
                                  setSplitDigitalAmount(
                                    Math.max(0, billSummary.grandTotal - cashVal).toFixed(2)
                                  );
                                }}
                                onPaste={(e) =>
                                  handleClampedPaste(
                                    e,
                                    splitCashAmount,
                                    (raw) => limitDecimalDigits(raw, POS_FIELD_LIMITS.amountDigits),
                                    (nextCash) => {
                                      setSplitCashAmount(nextCash);
                                      const cashVal = parseFloat(nextCash) || 0;
                                      setSplitDigitalAmount(
                                        Math.max(0, billSummary.grandTotal - cashVal).toFixed(2)
                                      );
                                    }
                                  )
                                }
                                placeholder="0.00"
                                className={`w-full min-w-0 min-h-[44px] px-3 py-2 rounded-xl text-[15px] font-bold border outline-none tabular-nums ${
                                  isDark
                                    ? 'bg-slate-950/70 border-slate-800 text-white focus:border-blue-500'
                                    : 'bg-slate-50 border-slate-200 text-slate-900 focus:border-blue-500'
                                }`}
                              />
                            </div>
                            <div className="min-w-0">
                              <label className="block text-[13px] font-bold text-slate-600 dark:text-slate-300 mb-1 truncate">
                                UPI / Card Portion ({currencySymbol})
                              </label>
                              <input
                                type="number"
                                inputMode="decimal"
                                min="0"
                                step="any"
                                value={splitDigitalAmount}
                                onChange={(e) =>
                                  setSplitDigitalAmount(
                                    limitDecimalDigits(e.target.value, POS_FIELD_LIMITS.amountDigits)
                                  )
                                }
                                onPaste={(e) =>
                                  handleClampedPaste(
                                    e,
                                    splitDigitalAmount,
                                    (raw) => limitDecimalDigits(raw, POS_FIELD_LIMITS.amountDigits),
                                    setSplitDigitalAmount
                                  )
                                }
                                placeholder={billSummary.grandTotal.toFixed(2)}
                                className={`w-full min-w-0 min-h-[44px] px-3 py-2 rounded-xl text-[15px] font-bold border outline-none tabular-nums ${
                                  isDark
                                    ? 'bg-slate-950/70 border-slate-800 text-white focus:border-blue-500'
                                    : 'bg-slate-50 border-slate-200 text-slate-900 focus:border-blue-500'
                                }`}
                              />
                            </div>
                          </div>
                        )}
                      </section>
                      </div>

                      {/* Card 4: Financial Summary Card */}
                      <section
                        className={`lg:col-span-5 lg:sticky lg:top-0 w-full min-w-0 rounded-2xl border p-3.5 sm:p-4 space-y-2.5 ${
                          isDark
                            ? 'bg-slate-900/90 border-slate-800'
                            : 'bg-white border-slate-200/90 shadow-xs'
                        }`}
                      >
                        <h3 className="text-[13px] font-extrabold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                          Financial Summary
                        </h3>

                        <div
                          className={`p-3.5 sm:p-4 rounded-xl border space-y-2.5 min-w-0 ${
                            isDark
                              ? 'bg-slate-950/80 border-slate-800'
                              : 'bg-slate-50/90 border-slate-200/80'
                          }`}
                        >
                          <div className="flex items-center justify-between gap-2 text-sm text-slate-500 dark:text-slate-400 min-w-0">
                            <span className="truncate">Subtotal</span>
                            <span
                              className={`font-semibold tabular-nums shrink-0 ${
                                isDark ? 'text-slate-200' : 'text-slate-800'
                              }`}
                            >
                              {formatPosCurrency(billSummary.subtotal, currencySymbol)}
                            </span>
                          </div>
                          <div className="flex items-center justify-between gap-2 text-sm text-slate-500 dark:text-slate-400 min-w-0">
                            <span className="truncate">Discount</span>
                            <span className="text-emerald-600 dark:text-emerald-400 font-semibold tabular-nums shrink-0">
                              -{formatPosCurrency(billSummary.discountAmount, currencySymbol)}
                            </span>
                          </div>
                          <div className="flex items-center justify-between gap-2 text-sm text-slate-500 dark:text-slate-400 min-w-0">
                            <span className="truncate">Tax / GST</span>
                            <span
                              className={`font-semibold tabular-nums shrink-0 ${
                                isDark ? 'text-slate-200' : 'text-slate-800'
                              }`}
                            >
                              +{formatPosCurrency(billSummary.taxAmount, currencySymbol)}
                            </span>
                          </div>
                          <div className="flex items-baseline justify-between gap-2 pt-2.5 border-t border-slate-500/15 min-w-0">
                            <span
                              className={`text-sm font-extrabold uppercase tracking-wider truncate ${
                                isDark ? 'text-slate-200' : 'text-slate-800'
                              }`}
                            >
                              Grand Total
                            </span>
                            <span className="text-2xl font-black text-blue-600 dark:text-blue-400 tabular-nums shrink-0">
                              {formatPosCurrency(billSummary.grandTotal, currencySymbol)}
                            </span>
                          </div>
                        </div>
                      </section>
                    </motion.div>
                  )}
              </div>

              {/* Sticky Anchored Bottom Checkout Actions inside Cart Panel (3-Step Workflow) */}
              <div
                className={`shrink-0 border-t backdrop-blur-md px-4 sm:px-5 pt-3 pb-[calc(0.95rem+env(safe-area-inset-bottom,0px))] ${
                  isDark
                    ? 'bg-slate-950/95 border-slate-800/90'
                    : 'bg-white/95 border-slate-200/90'
                }`}
              >
                {checkoutStep === 1 && (
                  <button
                    type="button"
                    onClick={() => {
                      goToCheckoutStep(2);
                      if (cartScrollBodyRef.current) cartScrollBodyRef.current.scrollTop = 0;
                    }}
                    className="w-full min-h-[50px] py-3 px-5 rounded-2xl text-[15px] sm:text-base font-extrabold bg-blue-600 hover:bg-blue-700 text-white shadow-lg shadow-blue-600/25 flex items-center justify-center gap-2 transition-all active:scale-[0.98] cursor-pointer"
                  >
                    <span>Next</span>
                    <ArrowRight className="w-4 h-4 stroke-[2.4]" />
                  </button>
                )}

                {checkoutStep === 2 && (
                  <div className="space-y-2">
                    {checkoutValidationAttempted && !isCustomerInfoValid && (
                      <p className="text-xs font-semibold text-amber-600 dark:text-amber-400 text-center">
                        Enter Customer Name and Phone / Mobile to continue
                      </p>
                    )}
                    <button
                      type="button"
                      onClick={() => {
                        if (!customerName.trim() || !customerPhone.trim()) {
                          setCheckoutValidationAttempted(true);
                          showToast('Customer Name and Phone/Mobile are required');
                          const missingInput = !customerName.trim()
                            ? customerNameInputRef.current
                            : customerPhoneInputRef.current;
                          missingInput?.focus();
                          return;
                        }
                        setCheckoutValidationAttempted(false);
                        goToCheckoutStep(3);
                        if (cartScrollBodyRef.current) cartScrollBodyRef.current.scrollTop = 0;
                      }}
                      className="w-full min-h-[50px] py-3 px-5 rounded-2xl text-[15px] sm:text-base font-extrabold bg-blue-600 hover:bg-blue-700 text-white shadow-lg shadow-blue-600/25 flex items-center justify-center gap-2 transition-all active:scale-[0.98] cursor-pointer"
                    >
                      <span>Next</span>
                      <ArrowRight className="w-4 h-4 stroke-[2.4]" />
                    </button>
                  </div>
                )}

                {checkoutStep === 3 && (
                  <div className="space-y-2 min-w-0">
                    {!isCustomerInfoValid && (
                      <p className="text-xs font-semibold text-amber-600 dark:text-amber-400 text-center">
                        Enter Customer Name and Phone / Mobile to save or print bill
                      </p>
                    )}
                    <div
                      className={`grid gap-2 sm:gap-2.5 min-w-0 ${
                        paymentMode === 'upi' || paymentMode === 'split'
                          ? 'grid-cols-3'
                          : 'grid-cols-2'
                      }`}
                    >
                      {(paymentMode === 'upi' || paymentMode === 'split') && (
                        <button
                          type="button"
                          disabled={!isCustomerInfoValid}
                          onClick={handleOpenGetPaymentQr}
                          className="min-w-0 min-h-[48px] py-2.5 px-2 sm:px-3.5 rounded-2xl text-xs sm:text-sm font-extrabold bg-emerald-600 hover:bg-emerald-700 text-white shadow-lg shadow-emerald-600/25 flex items-center justify-center gap-1.5 transition-all active:scale-[0.98] whitespace-nowrap cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed disabled:shadow-none disabled:active:scale-100"
                        >
                          <QrCode className="w-4 h-4 shrink-0" />
                          <span className="truncate">Get Payment</span>
                        </button>
                      )}
                      <button
                        type="button"
                        disabled={!isCustomerInfoValid}
                        onClick={() => handleCheckout(false)}
                        className={`min-w-0 min-h-[48px] py-2.5 px-2 sm:px-3.5 rounded-2xl text-xs sm:text-sm font-extrabold border flex items-center justify-center gap-1.5 transition-all active:scale-[0.98] whitespace-nowrap cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed disabled:active:scale-100 ${
                          isDark
                            ? 'bg-slate-800 border-slate-700 text-white hover:bg-slate-700'
                            : 'bg-slate-100 border-slate-200 text-slate-800 hover:bg-slate-200'
                        }`}
                      >
                        <Check className="w-4 h-4 text-emerald-500 shrink-0" />
                        <span className="truncate">Save Bill</span>
                      </button>
                      <button
                        type="button"
                        disabled={!isCustomerInfoValid}
                        onClick={() => handleCheckout(true)}
                        className="min-w-0 min-h-[48px] py-2.5 px-2 sm:px-3.5 rounded-2xl text-xs sm:text-sm font-extrabold bg-blue-600 hover:bg-blue-700 text-white shadow-lg shadow-blue-600/25 flex items-center justify-center gap-1.5 transition-all active:scale-[0.98] whitespace-nowrap cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed disabled:shadow-none disabled:active:scale-100"
                      >
                        <Printer className="w-4 h-4 shrink-0" />
                        <span className="truncate">Save &amp; Print</span>
                      </button>
                    </div>
                  </div>
                )}
              </div>
                  </motion.div>
                </motion.div>
              </motion.div>
            )}
          </AnimatePresence>,
          document.body
        )}

      {/* 2. PRODUCT CATALOG & SKU INVENTORY MANAGEMENT */}
      {subTab === 'inventory' && (
        <div className="space-y-3 sm:space-y-4 pb-8 min-w-0 w-full">
          {filteredInventoryProducts.length === 0 ? (
            <div
              data-glass="surface"
              className="min-h-[280px] sm:min-h-[300px] flex flex-col items-center justify-center bg-white/80 dark:bg-slate-900/75 backdrop-blur-[16px] border border-white/90 dark:border-slate-700/70 rounded-3xl p-6 sm:p-8 text-center shadow-xs"
            >
              <div className="w-14 h-14 bg-white/80 dark:bg-slate-800/80 rounded-2xl flex items-center justify-center mx-auto mb-3 text-blue-600 dark:text-blue-400 border border-white/90 dark:border-slate-700">
                <Package className="w-7 h-7 stroke-[2.25]" />
              </div>
              <p className="text-lg sm:text-xl font-extrabold text-slate-900 dark:text-slate-100">
                {products.length === 0 ? 'No inventory items yet' : 'No matching inventory items'}
              </p>
              <p className="text-sm sm:text-base font-semibold text-slate-600 dark:text-slate-300 mt-1.5 max-w-xs mx-auto leading-relaxed">
                {products.length === 0
                  ? 'Add your first product SKU to track stock levels and pricing.'
                  : 'Adjust your search filter or add a new SKU to start tracking stock levels.'}
              </p>
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-3 sm:gap-3.5 min-w-0 w-full">
              <AnimatePresence mode="popLayout" initial={false}>
                {filteredInventoryProducts.map((prod) => {
                  const isOut = prod.stockQty <= 0;
                  const isLow = !isOut && prod.stockQty <= prod.lowStockThreshold;
                  return (
                    <motion.div
                      key={prod.id}
                      layout="position"
                      initial={{ opacity: 0, scale: 0.96 }}
                      animate={{ opacity: 1, scale: 1 }}
                      exit={{ opacity: 0, scale: 0.9, x: 28 }}
                      transition={{ duration: 0.2, ease: [0.22, 1, 0.36, 1] }}
                      data-glass="list-item"
                      className={`min-w-0 w-full overflow-hidden p-3.5 sm:p-4 rounded-2xl border backdrop-blur-[16px] transition-all flex flex-col justify-between ${
                        isOut
                          ? isDark
                            ? 'bg-slate-950/95 border-rose-900/60 shadow-inner'
                            : 'bg-slate-200/85 border-slate-300/95 shadow-none'
                          : isDark
                            ? 'bg-slate-900/80 border-slate-800 hover:border-slate-700'
                            : 'bg-white/80 border-white/90 hover:border-slate-300/80 shadow-[0_2px_10px_rgba(15,23,42,0.04)]'
                      }`}
                    >
                      <div className={isOut ? 'opacity-65 saturate-[0.35] transition-opacity' : ''}>
                        {/* Top Row: Product Title & SKU/Category on Left | Price & Stock Status on Right */}
                        <div className="flex items-start justify-between gap-2.5 min-w-0">
                          <div className="min-w-0 flex-1">
                            <p
                              className={`text-[15px] sm:text-[17px] font-extrabold truncate leading-snug ${
                                isOut
                                  ? 'text-slate-500 dark:text-slate-400 line-through decoration-rose-500/50'
                                  : isDark
                                    ? 'text-white'
                                    : 'text-slate-900'
                              }`}
                            >
                              {prod.name}
                            </p>
                            <p className="text-[12.5px] sm:text-[14px] font-bold text-slate-600 dark:text-slate-300 mt-0.5 truncate">
                              <span className="font-mono font-extrabold">{prod.sku}</span>
                              <span className="mx-1 text-slate-400 dark:text-slate-400" aria-hidden="true">
                                ·
                              </span>
                              <span>{prod.category}</span>
                            </p>
                          </div>

                          <div className="text-right shrink-0 max-w-[48%]">
                            <p
                              className={`text-[16px] sm:text-lg font-black tabular-nums leading-tight truncate ${
                                isOut
                                  ? 'text-slate-500 dark:text-slate-400'
                                  : isDark
                                    ? 'text-white'
                                    : 'text-slate-950'
                              }`}
                            >
                              {formatPosCurrency(prod.price, currencySymbol)}
                            </p>
                            {isOut ? (
                              <span className="mt-1 inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-rose-600/15 dark:bg-rose-500/20 text-rose-700 dark:text-rose-300 border border-rose-500/30 text-[11px] font-black uppercase tracking-wide whitespace-nowrap">
                                <Ban className="w-3 h-3 shrink-0" />
                                Out · Blocked
                              </span>
                            ) : (
                              <p
                                className={`text-[12px] sm:text-[13px] font-extrabold mt-0.5 tabular-nums whitespace-nowrap ${
                                  isLow
                                    ? 'text-amber-600 dark:text-amber-400'
                                    : 'text-emerald-600 dark:text-emerald-400'
                                }`}
                              >
                                {isLow ? 'Low Stock' : 'In Stock'}
                              </p>
                            )}
                          </div>
                        </div>

                        {/* Middle Meta Row: Cost & Tax Details */}
                        <p className="mt-2 text-[12.5px] sm:text-[13.5px] font-bold text-slate-600 dark:text-slate-300 tabular-nums truncate">
                          Cost {formatPosCurrency(prod.costPrice, currencySymbol)}
                          <span className="mx-1.5 text-slate-400 dark:text-slate-400" aria-hidden="true">
                            ·
                          </span>
                          {prod.taxRate > 0 ? `GST ${prod.taxRate}%` : 'Tax Exempt'}
                          <span className="mx-1.5 text-slate-400 dark:text-slate-400" aria-hidden="true">
                            ·
                          </span>
                          Alert ≤ {prod.lowStockThreshold}
                        </p>
                      </div>

                      {/* Bottom Controls Row: Responsive Stock Stepper + Edit/Delete fit securely inside narrow screens */}
                      <div className="mt-3 pt-3 border-t border-slate-300/60 dark:border-slate-700/70 flex items-center justify-between gap-2 min-w-0">
                        <div
                          className={`flex items-center p-0.5 sm:p-1 rounded-xl border min-w-0 flex-1 max-w-[200px] ${
                            isOut
                              ? isDark
                                ? 'bg-slate-900 border-rose-800/60'
                                : 'bg-white border-rose-300/80'
                              : isDark
                                ? 'bg-slate-950/70 border-slate-800'
                                : 'bg-slate-50 border-slate-200'
                          }`}
                        >
                          <button
                            type="button"
                            disabled={isOut}
                            onClick={() => void handleQuickAdjustStock(prod, -1)}
                            aria-label={`Decrease stock for ${prod.name}`}
                            title="Decrease stock by 1"
                            className={`w-9 h-9 sm:w-10 sm:h-10 shrink-0 rounded-lg flex items-center justify-center transition-colors disabled:opacity-35 disabled:cursor-not-allowed cursor-pointer ${
                              isDark
                                ? 'hover:bg-slate-800 text-slate-100'
                                : 'hover:bg-white text-slate-800'
                            }`}
                          >
                            <Minus className="w-4 h-4 stroke-[2.4]" />
                          </button>
                          <div className="min-w-0 flex-1 px-1.5 text-center truncate">
                            <span
                              className={`text-[14.5px] sm:text-base font-black tabular-nums ${
                                isOut
                                  ? 'text-rose-600 dark:text-rose-400'
                                  : isLow
                                    ? 'text-amber-600 dark:text-amber-400'
                                    : isDark
                                      ? 'text-white'
                                      : 'text-slate-900'
                              }`}
                            >
                              {prod.stockQty}
                            </span>
                            <span className="text-[12px] sm:text-[13px] font-bold text-slate-600 dark:text-slate-300 ml-1">
                              {prod.unit}
                            </span>
                          </div>
                          <button
                            type="button"
                            onClick={() => void handleQuickAdjustStock(prod, 1)}
                            aria-label={`Increase stock for ${prod.name}`}
                            title={isOut ? 'Restock item (+1)' : 'Increase stock by 1'}
                            className={`w-9 h-9 sm:w-10 sm:h-10 shrink-0 rounded-lg flex items-center justify-center transition-colors cursor-pointer ${
                              isOut
                                ? 'bg-emerald-600 hover:bg-emerald-700 text-white'
                                : isDark
                                  ? 'hover:bg-slate-800 text-slate-100'
                                  : 'hover:bg-white text-slate-800'
                            }`}
                          >
                            <Plus className="w-4 h-4 stroke-[2.4]" />
                          </button>
                        </div>

                        <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
                          <button
                            type="button"
                            onClick={() => openEditProductModal(prod)}
                            aria-label={`Edit ${prod.name}`}
                            title={`Edit ${prod.name}`}
                            className={`w-10 h-10 sm:w-11 sm:h-11 rounded-xl border flex items-center justify-center transition-colors cursor-pointer shrink-0 ${
                              isDark
                                ? 'bg-slate-800 border-slate-700 text-slate-100 hover:bg-slate-700'
                                : 'bg-slate-100 border-slate-200 text-slate-800 hover:bg-slate-200'
                            }`}
                          >
                            <Edit3 className="w-[18px] h-[18px] sm:w-5 sm:h-5 stroke-[2.25]" />
                          </button>
                          <button
                            type="button"
                            onClick={() => handleDeleteProduct(prod)}
                            aria-label={`Delete ${prod.name}`}
                            title={`Delete ${prod.name}`}
                            className={`w-10 h-10 sm:w-11 sm:h-11 rounded-xl border flex items-center justify-center transition-colors cursor-pointer shrink-0 ${
                              isDark
                                ? 'bg-rose-950/30 border-rose-500/30 text-rose-300 hover:bg-rose-900/40'
                                : 'bg-rose-50 border-rose-200 text-rose-600 hover:bg-rose-100'
                            }`}
                          >
                            <Trash2 className="w-[18px] h-[18px] sm:w-5 sm:h-5 stroke-[2.25]" />
                          </button>
                        </div>
                      </div>
                    </motion.div>
                  );
                })}
              </AnimatePresence>
            </div>
          )}
        </div>
      )}

      {/* 3. SAVED INVOICES & THERMAL PRINTER RECEIPTS */}
      {subTab === 'invoices' && (
        <div className="space-y-4 pb-8">
          {filteredInvoices.length === 0 ? (
            <div
              data-glass="surface"
              className="min-h-[300px] flex flex-col items-center justify-center bg-white/80 dark:bg-slate-900/75 backdrop-blur-[16px] border border-white/90 dark:border-slate-700/70 rounded-3xl p-8 text-center shadow-xs"
            >
              <div className="w-14 h-14 bg-white/80 dark:bg-slate-800/80 rounded-2xl flex items-center justify-center mx-auto mb-3 text-blue-600 dark:text-blue-400 border border-white/90 dark:border-slate-700">
                <Printer className="w-7 h-7 stroke-[2.25]" />
              </div>
              <p className="text-lg sm:text-xl font-extrabold text-slate-900 dark:text-slate-100">
                No invoices recorded yet
              </p>
              <p className="text-base font-semibold text-slate-600 dark:text-slate-300 mt-1.5 max-w-xs mx-auto leading-relaxed">
                Complete a sale on the Billing screen to generate thermal &amp; A4 invoices.
              </p>
            </div>
          ) : (
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-3 sm:gap-3.5">
              {filteredInvoices.map((inv) => (
                <div
                  key={inv.id}
                  data-glass="list-item"
                  onClick={() => setActiveInvoicePreview(inv)}
                  role="button"
                  tabIndex={0}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') setActiveInvoicePreview(inv);
                  }}
                  className={`p-4 sm:p-5 rounded-2xl border backdrop-blur-[16px] cursor-pointer transition-all ${
                    isDark
                      ? 'bg-slate-900/80 border-slate-800 hover:border-slate-700'
                      : 'bg-white/80 border-white/90 hover:border-slate-300/80 shadow-[0_2px_10px_rgba(15,23,42,0.04)]'
                  }`}
                >
                  {/* Top Row: Customer & Invoice Meta on Left | Grand Total & Tax on Right */}
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0 flex-1">
                      <p
                        className={`text-base sm:text-lg font-extrabold truncate leading-snug ${
                          isDark ? 'text-white' : 'text-slate-900'
                        }`}
                      >
                        {inv.customerName || 'Walk-in Customer'}
                        {inv.customerPhone ? (
                          <>
                            {' · '}
                            <ClickablePhoneLink
                              phone={inv.customerPhone}
                              stopPropagation
                              className="text-emerald-700 dark:text-emerald-400 underline decoration-emerald-500/50 underline-offset-2 font-extrabold"
                            />
                          </>
                        ) : null}
                      </p>
                      <p className="text-[14px] sm:text-[15px] font-bold mt-0.5 truncate">
                        <span className="font-mono font-extrabold text-blue-600 dark:text-blue-400">
                          {inv.invoiceNumber}
                        </span>
                        <span className="mx-1.5 text-slate-400 dark:text-slate-400" aria-hidden="true">
                          ·
                        </span>
                        <span className="uppercase font-extrabold text-slate-600 dark:text-slate-300">
                          {inv.paymentMode}
                        </span>
                        <span className="mx-1.5 text-slate-400 dark:text-slate-400" aria-hidden="true">
                          ·
                        </span>
                        <span className="capitalize font-extrabold text-emerald-600 dark:text-emerald-400">
                          {inv.status}
                        </span>
                      </p>
                      {inv.notes && inv.notes.trim() ? (
                        <p className="text-xs sm:text-[13px] font-medium text-slate-600 dark:text-slate-300 mt-1 line-clamp-1 break-words">
                          <LinkifiedText text={inv.notes} stopPropagation />
                        </p>
                      ) : null}
                    </div>

                    <div className="text-right shrink-0">
                      <p
                        className={`text-lg sm:text-xl font-black tabular-nums leading-tight ${
                          isDark ? 'text-white' : 'text-slate-950'
                        }`}
                      >
                        {formatPosCurrency(inv.grandTotal, currencySymbol)}
                      </p>
                      {inv.taxAmount > 0 && (
                        <p className="text-[13.5px] sm:text-sm font-bold text-slate-600 dark:text-slate-300 mt-0.5 tabular-nums">
                          incl. {formatPosCurrency(inv.taxAmount, currencySymbol)} tax
                        </p>
                      )}
                    </div>
                  </div>

                  {/* Bottom Row: Item Count & Timestamp on Left | Reorganized Action Tools + WhatsApp on Right */}
                  <div
                    className="mt-3.5 pt-3.5 border-t border-slate-300/60 dark:border-slate-700/70 flex flex-wrap items-center justify-between gap-2.5"
                    onClick={(e) => e.stopPropagation()}
                  >
                    <p className="text-[14px] sm:text-[15px] font-bold text-slate-600 dark:text-slate-300 truncate tabular-nums">
                      {inv.items.length} {inv.items.length === 1 ? 'item' : 'items'}
                      <span className="mx-1.5 text-slate-400 dark:text-slate-400" aria-hidden="true">
                        ·
                      </span>
                      {new Date(inv.createdAt).toLocaleDateString([], {
                        month: 'short',
                        day: 'numeric',
                      })}{' '}
                      {new Date(inv.createdAt).toLocaleTimeString([], {
                        hour: '2-digit',
                        minute: '2-digit',
                      })}
                    </p>

                    <div className="flex items-center gap-2 shrink-0">
                      <button
                        type="button"
                        onClick={() =>
                          void handleShareInvoiceWhatsAppPdf(
                            inv,
                            businessProfile.preferredPrintWidth || '80mm'
                          )
                        }
                        aria-label={`Send invoice ${inv.invoiceNumber} PDF on WhatsApp`}
                        title={
                          inv.customerPhone
                            ? `Send PDF on WhatsApp (${inv.customerPhone})`
                            : 'Send PDF on WhatsApp'
                        }
                        className="w-11 h-11 rounded-xl bg-emerald-600 text-white hover:bg-emerald-700 flex items-center justify-center transition-colors cursor-pointer"
                      >
                        <MessageCircle className="w-5 h-5 stroke-[2.25]" />
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          printPosInvoice(
                            inv,
                            businessProfile,
                            businessProfile.preferredPrintWidth || '80mm'
                          )
                        }
                        aria-label={`Print invoice ${inv.invoiceNumber}`}
                        title="Print Thermal Receipt"
                        className="w-11 h-11 rounded-xl bg-blue-600 text-white hover:bg-blue-700 flex items-center justify-center transition-colors cursor-pointer"
                      >
                        <Printer className="w-5 h-5 stroke-[2.25]" />
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          requestDownloadInvoicePdf(
                            inv,
                            businessProfile.preferredPrintWidth || '80mm'
                          )
                        }
                        aria-label={`Download PDF for ${inv.invoiceNumber}`}
                        title="Download PDF"
                        className={`w-11 h-11 rounded-xl border flex items-center justify-center transition-colors cursor-pointer ${
                          isDark
                            ? 'bg-slate-800 border-slate-700 text-slate-100 hover:bg-slate-700'
                            : 'bg-slate-100 border-slate-200 text-slate-800 hover:bg-slate-200'
                        }`}
                      >
                        <Download className="w-5 h-5 stroke-[2.25]" />
                      </button>
                      <button
                        type="button"
                        onClick={() => void handleShareInvoice(inv)}
                        aria-label={`Share invoice ${inv.invoiceNumber}`}
                        title="Share Invoice"
                        className={`w-11 h-11 rounded-xl border flex items-center justify-center transition-colors cursor-pointer ${
                          isDark
                            ? 'bg-slate-800 border-slate-700 text-slate-100 hover:bg-slate-700'
                            : 'bg-slate-100 border-slate-200 text-slate-800 hover:bg-slate-200'
                        }`}
                      >
                        <Share2 className="w-5 h-5 stroke-[2.25]" />
                      </button>
                      {allowInvoiceDelete && (
                        <button
                          type="button"
                          onClick={() => void handleDeleteInvoice(inv)}
                          aria-label={`Delete invoice ${inv.invoiceNumber}`}
                          title="Delete Invoice"
                          className={`w-11 h-11 rounded-xl border flex items-center justify-center transition-colors cursor-pointer ${
                            isDark
                              ? 'bg-rose-950/35 border-rose-500/35 text-rose-300 hover:bg-rose-900/45'
                              : 'bg-rose-50 border-rose-200 text-rose-600 hover:bg-rose-100'
                          }`}
                        >
                          <Trash2 className="w-5 h-5 stroke-[2.25]" />
                        </button>
                      )}
                    </div>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* 4. DAILY SALES & INVENTORY REPORTS */}
      {subTab === 'reports' && (
        <div className="space-y-4 pb-8">
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            {[
              {
                label: 'Total Revenue',
                value: formatPosCurrency(reportsData.totalRevenue, currencySymbol),
                sub: `${reportsData.scopedInvoices.length} paid bills`,
                accent: 'text-blue-600 dark:text-blue-400',
              },
              {
                label: 'Tax Collected',
                value: formatPosCurrency(reportsData.totalTax, currencySymbol),
                sub: `Discounts: ${formatPosCurrency(reportsData.totalDiscount, currencySymbol)}`,
                accent: 'text-emerald-600 dark:text-emerald-400',
              },
              {
                label: 'Items Sold',
                value: `${reportsData.totalItemsSold}`,
                sub: `Avg Bill: ${formatPosCurrency(reportsData.avgOrderValue, currencySymbol)}`,
                accent: 'text-indigo-600 dark:text-indigo-400',
              },
              {
                label: 'Stock Valuation',
                value: formatPosCurrency(reportsData.totalRetailValue, currencySymbol),
                sub: `Est. Margin: ${formatPosCurrency(reportsData.estimatedMargin, currencySymbol)}`,
                accent: 'text-amber-600 dark:text-amber-400',
              },
            ].map((card) => (
              <div
                key={card.label}
                data-glass="list-item"
                className={`p-4 sm:p-5 rounded-2xl border backdrop-blur-[16px] ${
                  isDark
                    ? 'bg-slate-900/80 border-slate-800'
                    : 'bg-white/80 border-white/90 shadow-[0_2px_10px_rgba(15,23,42,0.04)]'
                }`}
              >
                <p className="text-[14.5px] sm:text-[15px] font-extrabold text-slate-600 dark:text-slate-300">
                  {card.label}
                </p>
                <p
                  className={`text-lg sm:text-xl font-black tabular-nums leading-tight mt-1.5 ${card.accent}`}
                >
                  {card.value}
                </p>
                <p className="text-[13.5px] sm:text-sm font-bold text-slate-600 dark:text-slate-300 mt-1 tabular-nums">
                  {card.sub}
                </p>
              </div>
            ))}
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            <div
              data-glass="surface"
              className={`p-4 sm:p-5 rounded-2xl border backdrop-blur-[16px] space-y-4 ${
                isDark
                  ? 'bg-slate-900/85 border-slate-800'
                  : 'bg-white/85 border-white/90 shadow-xs'
              }`}
            >
              <div className="flex items-center justify-between gap-2">
                <h3
                  className={`text-base sm:text-lg font-extrabold flex items-center gap-2 ${
                    isDark ? 'text-white' : 'text-slate-900'
                  }`}
                >
                  <TrendingUp className="w-5 h-5 stroke-[2.25] text-blue-500 shrink-0" />
                  <span>Sales by Payment Mode</span>
                </h3>
                <span className="text-[14px] sm:text-[15px] font-bold text-slate-600 dark:text-slate-300 tabular-nums whitespace-nowrap">
                  {reportsData.scopedInvoices.length} Transactions
                </span>
              </div>

              <div className="space-y-3.5">
                {PAYMENT_MODES.map(({ id, label, Icon }) => {
                  const stat = reportsData.byPaymentMode[id];
                  const pct =
                    reportsData.totalRevenue > 0
                      ? Math.min(100, (stat.total / reportsData.totalRevenue) * 100)
                      : 0;
                  return (
                    <div key={id} className="space-y-1.5">
                      <div className="flex items-center justify-between gap-2 text-[15px] sm:text-base">
                        <span className="font-extrabold flex items-center gap-2 text-slate-800 dark:text-slate-100">
                          <Icon className="w-4 h-4 text-blue-500 shrink-0" />
                          <span>{label}</span>
                          <span className="text-[14px] font-bold text-slate-500 dark:text-slate-400 tabular-nums">
                            ({stat.count})
                          </span>
                        </span>
                        <span
                          className={`font-black tabular-nums ${
                            isDark ? 'text-white' : 'text-slate-900'
                          }`}
                        >
                          {formatPosCurrency(stat.total, currencySymbol)} ({pct.toFixed(0)}%)
                        </span>
                      </div>
                      <div
                        className={`w-full h-2.5 rounded-full overflow-hidden ${
                          isDark ? 'bg-slate-800' : 'bg-slate-100'
                        }`}
                      >
                        <div
                          className="h-full rounded-full bg-blue-600 transition-all duration-300"
                          style={{ width: `${pct}%` }}
                        />
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>

            <div
              data-glass="surface"
              className={`p-4 sm:p-5 rounded-2xl border backdrop-blur-[16px] space-y-4 ${
                isDark
                  ? 'bg-slate-900/85 border-slate-800'
                  : 'bg-white/85 border-white/90 shadow-xs'
              }`}
            >
              <div className="flex items-center justify-between gap-2">
                <h3
                  className={`text-base sm:text-lg font-extrabold flex items-center gap-2 ${
                    isDark ? 'text-white' : 'text-slate-900'
                  }`}
                >
                  <Layers className="w-5 h-5 stroke-[2.25] text-emerald-500 shrink-0" />
                  <span>Top-Selling Products (SKUs)</span>
                </h3>
              </div>

              {reportsData.topProducts.length === 0 ? (
                <p className="text-base font-bold text-slate-500 dark:text-slate-400 py-8 text-center">
                  No sales recorded in the selected period.
                </p>
              ) : (
                <div className="space-y-2.5">
                  {reportsData.topProducts.map((tp, index) => (
                    <div
                      key={tp.sku + tp.name}
                      className={`px-4 py-3.5 rounded-xl border flex items-center justify-between gap-2.5 ${
                        isDark
                          ? 'bg-slate-950/60 border-slate-800'
                          : 'bg-slate-50/90 border-slate-200/80'
                      }`}
                    >
                      <div className="min-w-0 flex-1">
                        <p
                          className={`text-base sm:text-[17px] font-extrabold truncate ${
                            isDark ? 'text-white' : 'text-slate-900'
                          }`}
                        >
                          #{index + 1} {tp.name}
                        </p>
                        <p className="text-[14px] sm:text-[15px] font-bold text-slate-600 dark:text-slate-300 tabular-nums mt-0.5">
                          {tp.sku} · Qty Sold: {tp.qtySold}
                        </p>
                      </div>
                      <span className="text-base sm:text-lg font-black text-blue-600 dark:text-blue-400 tabular-nums shrink-0">
                        {formatPosCurrency(tp.revenue, currencySymbol)}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>

          <div
            data-glass="surface"
            className={`p-4 sm:p-5 rounded-2xl border backdrop-blur-[16px] space-y-4 ${
              isDark
                ? 'bg-slate-900/85 border-slate-800'
                : 'bg-white/85 border-white/90 shadow-xs'
            }`}
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3
                className={`text-base sm:text-lg font-extrabold flex items-center gap-2 ${
                  isDark ? 'text-white' : 'text-slate-900'
                }`}
              >
                <Box className="w-5 h-5 stroke-[2.25] text-amber-500 shrink-0" />
                <span>Inventory Stock Health</span>
              </h3>
              <span className="text-[14px] sm:text-[15px] font-bold text-slate-600 dark:text-slate-300 tabular-nums">
                {reportsData.totalStockUnits} total units · {products.length} SKUs
              </span>
            </div>

            {products.length === 0 ? (
              <p className="text-base font-bold text-slate-500 dark:text-slate-400 py-6 text-center">
                No products added to inventory yet.
              </p>
            ) : lowStockProducts.length === 0 && outOfStockProducts.length === 0 ? (
              <div className="p-4 rounded-xl bg-emerald-500/10 border border-emerald-500/25 text-[15px] sm:text-base text-emerald-600 dark:text-emerald-400 font-bold flex items-center gap-2">
                <CheckCircle2 className="w-5 h-5 shrink-0" />
                <span>All catalog SKUs are well-stocked above their alert thresholds.</span>
              </div>
            ) : (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                {[...outOfStockProducts, ...lowStockProducts].map((p) => (
                  <div
                    key={p.id}
                    className={`p-4 rounded-xl border flex items-center justify-between gap-2.5 ${
                      p.stockQty <= 0
                        ? isDark
                          ? 'bg-rose-950/30 border-rose-500/35'
                          : 'bg-rose-50 border-rose-200'
                        : isDark
                          ? 'bg-amber-950/30 border-amber-500/35'
                          : 'bg-amber-50 border-amber-200'
                    }`}
                  >
                    <div className="min-w-0 flex-1">
                      <p
                        className={`text-base sm:text-[17px] font-extrabold truncate ${
                          isDark ? 'text-white' : 'text-slate-900'
                        }`}
                      >
                        {p.name}
                      </p>
                      <p className="text-[14px] sm:text-[15px] font-bold text-slate-700 dark:text-slate-200 tabular-nums mt-0.5">
                        {p.sku} · Left: <strong>{p.stockQty}</strong> / Alert ≤{' '}
                        {p.lowStockThreshold} {p.unit}
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => void handleQuickAdjustStock(p, 10)}
                      className="min-h-[42px] px-4 py-2 rounded-xl bg-blue-600 text-white text-[14.5px] sm:text-[15px] font-extrabold shrink-0 hover:bg-blue-700 transition-colors whitespace-nowrap cursor-pointer"
                    >
                      +10 Restock
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}
      </div>

      {/* FULL-PAGE VIEW 1: ADD / EDIT PRODUCT SKU (Portaled to document.body for true edge-to-edge full-screen layout) */}
      {typeof document !== 'undefined' &&
        createPortal(
          <AnimatePresence>
            {isProductModalOpen && (
              <motion.div
                key="add-sku-fullpage"
                initial={{ opacity: 0, y: 14 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: 14 }}
                transition={{ duration: 0.18, ease: [0.16, 1, 0.3, 1] }}
                style={{
                  top: viewportMetrics.offsetTop,
                  height: viewportMetrics.height ? `${viewportMetrics.height}px` : '100dvh',
                }}
                className={`fixed inset-x-0 z-[100020] flex flex-col overflow-hidden ${
                  isDark ? 'bg-slate-950 text-slate-100' : 'bg-slate-50 text-slate-900'
                }`}
              >
                {/* Dedicated Full-Page Top Header — flush with viewport top, compact when keyboard is open */}
                <header
                  className={`shrink-0 border-b pt-[calc(env(safe-area-inset-top,0px)+0.45rem)] transition-colors ${
                    viewportMetrics.keyboardOpen ? 'pb-2' : 'pb-2.5'
                  } ${
                    isDark
                      ? 'bg-slate-950 border-slate-800/90'
                      : 'bg-white border-slate-200/90'
                  }`}
                >
                  <div className="w-full max-w-3xl lg:max-w-4xl mx-auto px-3 sm:px-5 lg:px-6 flex items-center justify-between gap-2.5">
                    <div className="flex items-center gap-2 min-w-0">
                      <button
                        type="button"
                        data-glass="back-btn"
                        onClick={() => setIsProductModalOpen(false)}
                        aria-label="Back"
                        title="Back"
                        className="min-w-[42px] min-h-[42px] sm:min-w-[44px] sm:min-h-[44px] flex items-center justify-center rounded-2xl text-slate-800 dark:text-slate-100 active:scale-95 transition-all cursor-pointer shrink-0"
                      >
                        <ArrowLeft className="w-[21px] h-[21px] sm:w-[22px] sm:h-[22px] stroke-[2.25]" />
                      </button>
                      <h2 className="text-[17px] sm:text-xl font-black text-slate-900 dark:text-white tracking-tight uppercase truncate">
                        {editingProduct ? 'Edit SKU' : 'Add SKU'}
                      </h2>
                    </div>
                    {editingProduct && (
                      <span className="text-xs sm:text-sm font-mono font-bold text-slate-500 dark:text-slate-400 tabular-nums shrink-0">
                        {editingProduct.sku}
                      </span>
                    )}
                  </div>
                </header>

                {/* Full-Page Scrollable Form (auto-adjusts to virtual keyboard height & keeps active input + bottom bar fully visible) */}
                <form
                  id="pos-sku-fullpage-form"
                  onSubmit={(e) => void handleSaveProductForm(e)}
                  onFocusCapture={handleKeyboardFocusScroll}
                  onInputCapture={handleKeyboardInputScroll}
                  onBlurCapture={handleKeyboardBlur}
                  className="flex-1 min-h-0 flex flex-col overflow-hidden"
                >
                  <div
                    data-keyboard-scroll-container="true"
                    className="flex-1 min-h-0 overflow-y-auto overscroll-contain"
                  >
                    <div
                      className={`w-full max-w-3xl lg:max-w-4xl mx-auto px-3 sm:px-5 lg:px-6 py-3 sm:py-4 space-y-3 sm:space-y-4 ${
                        viewportMetrics.keyboardOpen ? 'pb-48 sm:pb-24' : 'pb-12'
                      }`}
                    >
                  {/* Section 1: Product Identity & Mandatory Category */}
                  <section
                    className={`rounded-2xl border p-3.5 sm:p-5 space-y-3 sm:space-y-4 ${
                      isDark
                        ? 'bg-slate-900/90 border-slate-800'
                        : 'bg-white border-slate-200/90 shadow-xs'
                    }`}
                  >
                    <h3 className="text-[15px] sm:text-lg font-extrabold text-slate-900 dark:text-white">
                      Product Details
                    </h3>

                    <div>
                      <div className="flex items-center justify-between gap-2 mb-1.5 sm:mb-2">
                        <label
                          htmlFor="sku-product-name"
                          className="block text-[14px] sm:text-base font-bold text-slate-800 dark:text-slate-100"
                        >
                          Product Name <span className="text-rose-500">*</span>
                        </label>
                        <span className="text-[11px] font-semibold tabular-nums text-slate-400 dark:text-slate-500">
                          {formName.length}/{POS_FIELD_LIMITS.productNameChars}
                        </span>
                      </div>
                      <input
                        id="sku-product-name"
                        type="text"
                        required
                        maxLength={POS_FIELD_LIMITS.productNameChars}
                        enterKeyHint="next"
                        value={formName}
                        onChange={(e) =>
                          setFormName(limitChars(e.target.value, POS_FIELD_LIMITS.productNameChars))
                        }
                        onPaste={(e) =>
                          handleClampedPaste(
                            e,
                            formName,
                            (raw) => limitChars(raw, POS_FIELD_LIMITS.productNameChars),
                            setFormName
                          )
                        }
                        placeholder="Enter product name"
                        className={`w-full min-h-[46px] sm:min-h-[52px] px-3.5 sm:px-4 py-2.5 sm:py-3 rounded-2xl text-[15px] sm:text-base font-semibold border outline-none transition-all focus:ring-2 focus:ring-blue-500/25 focus:border-blue-600 ${
                          isDark
                            ? 'bg-slate-950 border-slate-800 text-white placeholder:text-slate-500'
                            : 'bg-slate-50 border-slate-300/80 text-slate-950 placeholder:text-slate-400'
                        }`}
                      />
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 sm:gap-4">
                      <div>
                        <label
                          htmlFor="sku-category-select"
                          className="block text-[14px] sm:text-base font-bold text-slate-800 dark:text-slate-100 mb-1.5 sm:mb-2"
                        >
                          Category <span className="text-rose-500">*</span>
                        </label>
                        <div className="relative">
                          <select
                            id="sku-category-select"
                            required
                            value={formCategory}
                            onChange={(e) => setFormCategory(e.target.value)}
                            className={`w-full min-h-[46px] sm:min-h-[52px] pl-3.5 sm:pl-4 pr-10 sm:pr-11 py-2.5 sm:py-3 rounded-2xl text-[15px] sm:text-base font-semibold border outline-none appearance-none transition-all cursor-pointer focus:ring-2 focus:ring-blue-500/25 focus:border-blue-600 ${
                              !formCategory
                                ? isDark
                                  ? 'bg-slate-950 border-slate-800 text-slate-400'
                                  : 'bg-slate-50 border-slate-300/80 text-slate-500'
                                : isDark
                                  ? 'bg-slate-950 border-slate-800 text-white'
                                  : 'bg-slate-50 border-slate-300/80 text-slate-950'
                            }`}
                          >
                            <option value="" disabled>
                              Select a product category
                            </option>
                            {allProductCategories.map((cat) => (
                              <option key={cat} value={cat}>
                                {cat}
                              </option>
                            ))}
                          </select>
                          <ChevronDown className="w-5 h-5 text-slate-500 dark:text-slate-400 pointer-events-none absolute right-3.5 top-1/2 -translate-y-1/2" />
                        </div>
                      </div>

                      <div>
                        <div className="flex items-center justify-between gap-2 mb-1.5 sm:mb-2">
                          <label
                            htmlFor="sku-code-input"
                            className="block text-[14px] sm:text-base font-bold text-slate-800 dark:text-slate-100"
                          >
                            SKU Code <span className="text-rose-500">*</span>
                          </label>
                          <span className="text-[11px] font-semibold tabular-nums text-slate-400 dark:text-slate-500">
                            {formSku.length}/{POS_FIELD_LIMITS.skuCodeChars}
                          </span>
                        </div>
                        <input
                          id="sku-code-input"
                          type="text"
                          required
                          maxLength={POS_FIELD_LIMITS.skuCodeChars}
                          enterKeyHint="next"
                          value={formSku}
                          onChange={(e) =>
                            setFormSku(
                              limitChars(e.target.value.toUpperCase(), POS_FIELD_LIMITS.skuCodeChars)
                            )
                          }
                          onPaste={(e) =>
                            handleClampedPaste(
                              e,
                              formSku,
                              (raw) => limitChars(raw.toUpperCase(), POS_FIELD_LIMITS.skuCodeChars),
                              setFormSku
                            )
                          }
                          placeholder="SKU-1001"
                          className={`w-full min-h-[46px] sm:min-h-[52px] px-3.5 sm:px-4 py-2.5 sm:py-3 rounded-2xl text-[15px] sm:text-base font-mono font-bold tabular-nums border outline-none transition-all focus:ring-2 focus:ring-blue-500/25 focus:border-blue-600 ${
                            isDark
                              ? 'bg-slate-950 border-slate-800 text-white placeholder:text-slate-500'
                              : 'bg-slate-50 border-slate-300/80 text-slate-950 placeholder:text-slate-400'
                          }`}
                        />
                      </div>
                    </div>
                  </section>

                  {/* Section 2: Pricing & Tax */}
                  <section
                    className={`rounded-2xl border p-3.5 sm:p-5 space-y-3 sm:space-y-4 ${
                      isDark
                        ? 'bg-slate-900/90 border-slate-800'
                        : 'bg-white border-slate-200/90 shadow-xs'
                    }`}
                  >
                    <h3 className="text-[15px] sm:text-lg font-extrabold text-slate-900 dark:text-white">
                      Pricing &amp; Tax
                    </h3>

                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 sm:gap-4">
                      <div>
                        <div className="flex items-center justify-between gap-2 mb-1.5 sm:mb-2">
                          <label
                            htmlFor="sku-selling-price"
                            className="block text-[14px] sm:text-base font-bold text-slate-800 dark:text-slate-100"
                          >
                            Selling Price ({currencySymbol}) <span className="text-rose-500">*</span>
                          </label>
                          <span className="text-[11px] font-semibold tabular-nums text-slate-400 dark:text-slate-500">
                            {formPrice.replace(/\D/g, '').length}/{POS_FIELD_LIMITS.sellingPriceDigits}
                          </span>
                        </div>
                        <input
                          id="sku-selling-price"
                          type="text"
                          inputMode="decimal"
                          maxLength={POS_FIELD_LIMITS.sellingPriceDigits + 1}
                          required
                          enterKeyHint="next"
                          value={formPrice}
                          onChange={(e) =>
                            setFormPrice(
                              limitDecimalDigits(e.target.value, POS_FIELD_LIMITS.sellingPriceDigits)
                            )
                          }
                          onPaste={(e) =>
                            handleClampedPaste(
                              e,
                              formPrice,
                              (raw) =>
                                limitDecimalDigits(raw, POS_FIELD_LIMITS.sellingPriceDigits),
                              setFormPrice
                            )
                          }
                          placeholder="0.00"
                          className={`w-full min-h-[46px] sm:min-h-[52px] px-3.5 sm:px-4 py-2.5 sm:py-3 rounded-2xl text-[15px] sm:text-base font-bold tabular-nums border outline-none transition-all focus:ring-2 focus:ring-blue-500/25 focus:border-blue-600 ${
                            isDark
                              ? 'bg-slate-950 border-slate-800 text-white placeholder:text-slate-500'
                              : 'bg-slate-50 border-slate-300/80 text-slate-950 placeholder:text-slate-400'
                          }`}
                        />
                      </div>

                      <div>
                        <div className="flex items-center justify-between gap-2 mb-1.5 sm:mb-2">
                          <label
                            htmlFor="sku-cost-price"
                            className="block text-[14px] sm:text-base font-bold text-slate-800 dark:text-slate-100"
                          >
                            Cost Price ({currencySymbol})
                          </label>
                          <span className="text-[11px] font-semibold tabular-nums text-slate-400 dark:text-slate-500">
                            {formCostPrice.replace(/\D/g, '').length}/{POS_FIELD_LIMITS.costPriceDigits}
                          </span>
                        </div>
                        <input
                          id="sku-cost-price"
                          type="text"
                          inputMode="decimal"
                          maxLength={POS_FIELD_LIMITS.costPriceDigits + 1}
                          enterKeyHint="next"
                          value={formCostPrice}
                          onChange={(e) =>
                            setFormCostPrice(
                              limitDecimalDigits(e.target.value, POS_FIELD_LIMITS.costPriceDigits)
                            )
                          }
                          onPaste={(e) =>
                            handleClampedPaste(
                              e,
                              formCostPrice,
                              (raw) => limitDecimalDigits(raw, POS_FIELD_LIMITS.costPriceDigits),
                              setFormCostPrice
                            )
                          }
                          placeholder="0.00"
                          className={`w-full min-h-[46px] sm:min-h-[52px] px-3.5 sm:px-4 py-2.5 sm:py-3 rounded-2xl text-[15px] sm:text-base font-bold tabular-nums border outline-none transition-all focus:ring-2 focus:ring-blue-500/25 focus:border-blue-600 ${
                            isDark
                              ? 'bg-slate-950 border-slate-800 text-white placeholder:text-slate-500'
                              : 'bg-slate-50 border-slate-300/80 text-slate-950 placeholder:text-slate-400'
                          }`}
                        />
                      </div>

                      <div>
                        <div className="flex items-center justify-between gap-2 mb-1.5 sm:mb-2">
                          <label
                            htmlFor="sku-tax-rate"
                            className="block text-[14px] sm:text-base font-bold text-slate-800 dark:text-slate-100"
                          >
                            Tax / GST (%)
                          </label>
                          <span className="text-[11px] font-semibold tabular-nums text-slate-400 dark:text-slate-500">
                            {formTaxRate.replace(/\D/g, '').length}/{POS_FIELD_LIMITS.taxPercentDigits}
                          </span>
                        </div>
                        <input
                          id="sku-tax-rate"
                          type="text"
                          inputMode="decimal"
                          maxLength={POS_FIELD_LIMITS.taxPercentDigits + 1}
                          enterKeyHint="next"
                          value={formTaxRate}
                          onChange={(e) =>
                            setFormTaxRate(
                              limitDecimalDigits(e.target.value, POS_FIELD_LIMITS.taxPercentDigits)
                            )
                          }
                          onPaste={(e) =>
                            handleClampedPaste(
                              e,
                              formTaxRate,
                              (raw) => limitDecimalDigits(raw, POS_FIELD_LIMITS.taxPercentDigits),
                              setFormTaxRate
                            )
                          }
                          placeholder="0"
                          className={`w-full min-h-[46px] sm:min-h-[52px] px-3.5 sm:px-4 py-2.5 sm:py-3 rounded-2xl text-[15px] sm:text-base font-bold tabular-nums border outline-none transition-all focus:ring-2 focus:ring-blue-500/25 focus:border-blue-600 ${
                            isDark
                              ? 'bg-slate-950 border-slate-800 text-white placeholder:text-slate-500'
                              : 'bg-slate-50 border-slate-300/80 text-slate-950 placeholder:text-slate-400'
                          }`}
                        />
                      </div>
                    </div>
                  </section>

                  {/* Section 3: Stock & Measurement */}
                  <section
                    className={`rounded-2xl border p-3.5 sm:p-5 space-y-3 sm:space-y-4 ${
                      isDark
                        ? 'bg-slate-900/90 border-slate-800'
                        : 'bg-white border-slate-200/90 shadow-xs'
                    }`}
                  >
                    <h3 className="text-[15px] sm:text-lg font-extrabold text-slate-900 dark:text-white">
                      Inventory &amp; Unit
                    </h3>

                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 sm:gap-4">
                      <div>
                        <div className="flex items-center justify-between gap-2 mb-1.5 sm:mb-2">
                          <label
                            htmlFor="sku-stock-qty"
                            className="block text-[14px] sm:text-base font-bold text-slate-800 dark:text-slate-100"
                          >
                            Current Stock
                          </label>
                          <span className="text-[11px] font-semibold tabular-nums text-slate-400 dark:text-slate-500">
                            {formStockQty.replace(/\D/g, '').length}/{POS_FIELD_LIMITS.currentStockDigits}
                          </span>
                        </div>
                        <input
                          id="sku-stock-qty"
                          type="text"
                          inputMode="decimal"
                          maxLength={POS_FIELD_LIMITS.currentStockDigits + 1}
                          enterKeyHint="next"
                          value={formStockQty}
                          onChange={(e) =>
                            setFormStockQty(
                              limitDecimalDigits(e.target.value, POS_FIELD_LIMITS.currentStockDigits)
                            )
                          }
                          onPaste={(e) =>
                            handleClampedPaste(
                              e,
                              formStockQty,
                              (raw) =>
                                limitDecimalDigits(raw, POS_FIELD_LIMITS.currentStockDigits),
                              setFormStockQty
                            )
                          }
                          placeholder="0"
                          className={`w-full min-h-[46px] sm:min-h-[52px] px-3.5 sm:px-4 py-2.5 sm:py-3 rounded-2xl text-[15px] sm:text-base font-bold tabular-nums border outline-none transition-all focus:ring-2 focus:ring-blue-500/25 focus:border-blue-600 ${
                            isDark
                              ? 'bg-slate-950 border-slate-800 text-white placeholder:text-slate-500'
                              : 'bg-slate-50 border-slate-300/80 text-slate-950 placeholder:text-slate-400'
                          }`}
                        />
                      </div>

                      <div>
                        <div className="flex items-center justify-between gap-2 mb-1.5 sm:mb-2">
                          <label
                            htmlFor="sku-low-stock"
                            className="block text-[14px] sm:text-base font-bold text-slate-800 dark:text-slate-100"
                          >
                            Low-Stock Alert
                          </label>
                          <span className="text-[11px] font-semibold tabular-nums text-slate-400 dark:text-slate-500">
                            {formLowStockThreshold.replace(/\D/g, '').length}/{POS_FIELD_LIMITS.lowStockAlertDigits}
                          </span>
                        </div>
                        <input
                          id="sku-low-stock"
                          type="text"
                          inputMode="decimal"
                          maxLength={POS_FIELD_LIMITS.lowStockAlertDigits + 1}
                          enterKeyHint="done"
                          value={formLowStockThreshold}
                          onChange={(e) =>
                            setFormLowStockThreshold(
                              limitDecimalDigits(
                                e.target.value,
                                POS_FIELD_LIMITS.lowStockAlertDigits
                              )
                            )
                          }
                          onPaste={(e) =>
                            handleClampedPaste(
                              e,
                              formLowStockThreshold,
                              (raw) =>
                                limitDecimalDigits(raw, POS_FIELD_LIMITS.lowStockAlertDigits),
                              setFormLowStockThreshold
                            )
                          }
                          placeholder="5"
                          className={`w-full min-h-[46px] sm:min-h-[52px] px-3.5 sm:px-4 py-2.5 sm:py-3 rounded-2xl text-[15px] sm:text-base font-bold tabular-nums border outline-none transition-all focus:ring-2 focus:ring-blue-500/25 focus:border-blue-600 ${
                            isDark
                              ? 'bg-slate-950 border-slate-800 text-white placeholder:text-slate-500'
                              : 'bg-slate-50 border-slate-300/80 text-slate-950 placeholder:text-slate-400'
                          }`}
                        />
                      </div>

                      <div>
                        <label
                          htmlFor="sku-unit-select"
                          className="block text-[14px] sm:text-base font-bold text-slate-800 dark:text-slate-100 mb-1.5 sm:mb-2"
                        >
                          Unit
                        </label>
                        <div className="relative">
                          <select
                            id="sku-unit-select"
                            value={formUnit}
                            onChange={(e) =>
                              setFormUnit(limitChars(e.target.value, POS_FIELD_LIMITS.unitChars))
                            }
                            className={`w-full min-h-[46px] sm:min-h-[52px] pl-3.5 sm:pl-4 pr-10 sm:pr-11 py-2.5 sm:py-3 rounded-2xl text-[15px] sm:text-base font-semibold border outline-none appearance-none transition-all cursor-pointer focus:ring-2 focus:ring-blue-500/25 focus:border-blue-600 ${
                              isDark
                                ? 'bg-slate-950 border-slate-800 text-white'
                                : 'bg-slate-50 border-slate-300/80 text-slate-950'
                            }`}
                          >
                            {UNIT_OPTIONS.map((u) => (
                              <option key={u} value={u}>
                                {u}
                              </option>
                            ))}
                          </select>
                          <ChevronDown className="w-5 h-5 text-slate-500 dark:text-slate-400 pointer-events-none absolute right-3.5 top-1/2 -translate-y-1/2" />
                        </div>
                      </div>
                    </div>
                  </section>
                </div>
              </div>

              {/* Sticky Keyboard-Safe Bottom Action Bar — tightens gracefully when keyboard is open so active inputs get maximum height */}
              <div
                className={`shrink-0 border-t px-3 sm:px-5 lg:px-6 transition-all ${
                  viewportMetrics.keyboardOpen
                    ? 'py-2'
                    : 'pt-3 pb-[calc(0.85rem+env(safe-area-inset-bottom,0px))]'
                } ${
                  isDark
                    ? 'bg-slate-950 border-slate-800/90'
                    : 'bg-white border-slate-200/90'
                }`}
              >
                <div className="w-full max-w-3xl lg:max-w-4xl mx-auto flex items-center gap-2.5 sm:gap-3">
                  <button
                    type="button"
                    onClick={() => setIsProductModalOpen(false)}
                    className={`${
                      viewportMetrics.keyboardOpen ? 'min-h-[44px]' : 'min-h-[50px]'
                    } px-4 sm:px-5 rounded-2xl text-[14.5px] sm:text-base font-bold border transition-colors cursor-pointer ${
                      isDark
                        ? 'bg-slate-900 border-slate-800 text-slate-200 hover:bg-slate-800'
                        : 'bg-slate-100 border-slate-200 text-slate-800 hover:bg-slate-200'
                    }`}
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    className={`flex-1 ${
                      viewportMetrics.keyboardOpen ? 'min-h-[44px]' : 'min-h-[50px]'
                    } px-5 sm:px-6 rounded-2xl text-[14.5px] sm:text-base font-extrabold bg-blue-600 hover:bg-blue-700 active:scale-[0.99] text-white shadow-lg shadow-blue-600/25 transition-all cursor-pointer`}
                  >
                    {editingProduct ? 'Update SKU' : 'Save SKU'}
                  </button>
                </div>
              </div>
            </form>
          </motion.div>
            )}
          </AnimatePresence>,
          document.body
        )}

      {/* MODAL 2: ADD CUSTOM BILL ITEM (Portaled Full-Height Keyboard-Safe View) */}
      {typeof document !== 'undefined' &&
        createPortal(
          <AnimatePresence>
            {showCustomItemModal && (
              <motion.div
                key="add-custom-item-view"
                initial={{ opacity: 0, y: 14 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: 14 }}
                transition={{ duration: 0.18, ease: [0.16, 1, 0.3, 1] }}
                style={{
                  top: viewportMetrics.offsetTop,
                  height: viewportMetrics.height ? `${viewportMetrics.height}px` : '100dvh',
                }}
                className={`fixed inset-x-0 z-[100025] flex flex-col overflow-hidden ${
                  isDark ? 'bg-slate-950 text-slate-100' : 'bg-slate-50 text-slate-900'
                }`}
              >
                {/* Flush Full-Width Header — compacts cleanly when keyboard is open */}
                <header
                  className={`shrink-0 border-b pt-[calc(env(safe-area-inset-top,0px)+0.45rem)] transition-colors ${
                    viewportMetrics.keyboardOpen ? 'pb-2' : 'pb-2.5'
                  } ${
                    isDark
                      ? 'bg-slate-950 border-slate-800/90'
                      : 'bg-white border-slate-200/90'
                  }`}
                >
                  <div className="w-full max-w-3xl lg:max-w-4xl mx-auto px-3 sm:px-5 lg:px-6 flex items-center justify-between gap-2.5">
                    <div className="flex items-center gap-2 min-w-0">
                      <button
                        type="button"
                        data-glass="back-btn"
                        onClick={() => setShowCustomItemModal(false)}
                        aria-label="Close Add Custom Bill Item"
                        title="Back"
                        className="min-w-[42px] min-h-[42px] sm:min-w-[44px] sm:min-h-[44px] flex items-center justify-center rounded-2xl text-slate-800 dark:text-slate-100 active:scale-95 transition-all cursor-pointer shrink-0"
                      >
                        <ArrowLeft className="w-[21px] h-[21px] sm:w-[22px] sm:h-[22px] stroke-[2.25]" />
                      </button>
                      <h2 className="text-[17px] sm:text-xl font-black text-slate-900 dark:text-white tracking-tight uppercase truncate">
                        Add Custom Bill Item
                      </h2>
                    </div>
                  </div>
                </header>

                {/* Scrollable Keyboard-Aware Form */}
                <form
                  onSubmit={handleAddCustomLineItem}
                  onFocusCapture={handleKeyboardFocusScroll}
                  onInputCapture={handleKeyboardInputScroll}
                  onBlurCapture={handleKeyboardBlur}
                  className="flex-1 min-h-0 flex flex-col overflow-hidden"
                >
                  <div
                    data-keyboard-scroll-container="true"
                    className="flex-1 min-h-0 overflow-y-auto overscroll-contain"
                  >
                    <div
                      className={`w-full max-w-3xl lg:max-w-4xl mx-auto px-3 sm:px-5 lg:px-6 py-3 sm:py-4 space-y-3 sm:space-y-4 ${
                        viewportMetrics.keyboardOpen ? 'pb-48 sm:pb-24' : 'pb-12'
                      }`}
                    >
                      <section
                        className={`rounded-2xl border p-3.5 sm:p-5 space-y-3 sm:space-y-4 ${
                          isDark
                            ? 'bg-slate-900/90 border-slate-800'
                            : 'bg-white border-slate-200/90 shadow-xs'
                        }`}
                      >
                        <h3 className="text-[15px] sm:text-lg font-extrabold text-slate-900 dark:text-white">
                          Item Details
                        </h3>

                        <div>
                          <label
                            htmlFor="custom-item-description"
                            className="block text-[14px] sm:text-base font-bold text-slate-800 dark:text-slate-100 mb-1.5 sm:mb-2"
                          >
                            Item Description <span className="text-rose-500">*</span>
                          </label>
                          <input
                            id="custom-item-description"
                            type="text"
                            required
                            maxLength={POS_FIELD_LIMITS.customItemNameChars}
                            enterKeyHint="next"
                            value={customItemName}
                            onChange={(e) =>
                              setCustomItemName(
                                limitChars(e.target.value, POS_FIELD_LIMITS.customItemNameChars)
                              )
                            }
                            onPaste={(e) =>
                              handleClampedPaste(
                                e,
                                customItemName,
                                (raw) => limitChars(raw, POS_FIELD_LIMITS.customItemNameChars),
                                setCustomItemName
                              )
                            }
                            placeholder="e.g. Delivery Charge / Custom Service"
                            className={`w-full min-h-[46px] sm:min-h-[52px] px-3.5 sm:px-4 py-2.5 sm:py-3 rounded-2xl text-[15px] sm:text-base font-semibold placeholder:text-[15px] sm:placeholder:text-base placeholder:font-normal border outline-none transition-all focus:ring-2 focus:ring-blue-500/25 focus:border-blue-600 ${
                              isDark
                                ? 'bg-slate-950 border-slate-800 text-white placeholder:text-slate-400'
                                : 'bg-slate-50 border-slate-300/80 text-slate-950 placeholder:text-slate-500'
                            }`}
                          />
                        </div>

                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 sm:gap-4">
                          <div>
                            <label
                              htmlFor="custom-item-price"
                              className="block text-[14px] sm:text-base font-bold text-slate-800 dark:text-slate-100 mb-1.5 sm:mb-2"
                            >
                              Price ({currencySymbol}) <span className="text-rose-500">*</span>
                            </label>
                            <input
                              id="custom-item-price"
                              type="number"
                              inputMode="decimal"
                              step="any"
                              min="0"
                              required
                              enterKeyHint="next"
                              value={customItemPrice}
                              onChange={(e) =>
                                setCustomItemPrice(
                                  limitDecimalDigits(e.target.value, POS_FIELD_LIMITS.amountDigits)
                                )
                              }
                              onPaste={(e) =>
                                handleClampedPaste(
                                  e,
                                  customItemPrice,
                                  (raw) => limitDecimalDigits(raw, POS_FIELD_LIMITS.amountDigits),
                                  setCustomItemPrice
                                )
                              }
                              placeholder="0.00"
                              className={`w-full min-h-[46px] sm:min-h-[52px] px-3.5 sm:px-4 py-2.5 sm:py-3 rounded-2xl text-[15px] sm:text-base font-bold tabular-nums placeholder:text-[15px] sm:placeholder:text-base placeholder:font-normal border outline-none transition-all focus:ring-2 focus:ring-blue-500/25 focus:border-blue-600 ${
                                isDark
                                  ? 'bg-slate-950 border-slate-800 text-white placeholder:text-slate-400'
                                  : 'bg-slate-50 border-slate-300/80 text-slate-950 placeholder:text-slate-500'
                              }`}
                            />
                          </div>

                          <div>
                            <label
                              htmlFor="custom-item-unit"
                              className="block text-[14px] sm:text-base font-bold text-slate-800 dark:text-slate-100 mb-1.5 sm:mb-2"
                            >
                              Unit
                            </label>
                            <div className="relative">
                              <select
                                id="custom-item-unit"
                                value={customItemUnit}
                                onChange={(e) => setCustomItemUnit(e.target.value)}
                                className={`w-full min-h-[46px] sm:min-h-[52px] pl-3.5 sm:pl-4 pr-10 sm:pr-11 py-2.5 sm:py-3 rounded-2xl text-[15px] sm:text-base font-bold border outline-none appearance-none transition-all cursor-pointer focus:ring-2 focus:ring-blue-500/25 focus:border-blue-600 ${
                                  isDark
                                    ? 'bg-slate-950 border-slate-800 text-white'
                                    : 'bg-slate-50 border-slate-300/80 text-slate-950'
                                }`}
                              >
                                {CUSTOM_ITEM_UNIT_OPTIONS.map((opt) => (
                                  <option key={opt.value} value={opt.value}>
                                    {opt.label}
                                  </option>
                                ))}
                              </select>
                              <ChevronDown className="w-5 h-5 text-slate-500 dark:text-slate-400 pointer-events-none absolute right-3.5 top-1/2 -translate-y-1/2" />
                            </div>
                          </div>

                          <div>
                            <label
                              htmlFor="custom-item-qty"
                              className="block text-[14px] sm:text-base font-bold text-slate-800 dark:text-slate-100 mb-1.5 sm:mb-2"
                            >
                              Quantity
                            </label>
                            <input
                              id="custom-item-qty"
                              type="number"
                              inputMode="decimal"
                              step="any"
                              min="0.01"
                              enterKeyHint="next"
                              value={customItemQty}
                              onChange={(e) =>
                                setCustomItemQty(
                                  limitDecimalDigits(e.target.value, POS_FIELD_LIMITS.qtyDigits)
                                )
                              }
                              onPaste={(e) =>
                                handleClampedPaste(
                                  e,
                                  customItemQty,
                                  (raw) => limitDecimalDigits(raw, POS_FIELD_LIMITS.qtyDigits),
                                  setCustomItemQty
                                )
                              }
                              placeholder="1"
                              className={`w-full min-h-[46px] sm:min-h-[52px] px-3.5 sm:px-4 py-2.5 sm:py-3 rounded-2xl text-[15px] sm:text-base font-bold tabular-nums placeholder:text-[15px] sm:placeholder:text-base placeholder:font-normal border outline-none transition-all focus:ring-2 focus:ring-blue-500/25 focus:border-blue-600 ${
                                isDark
                                  ? 'bg-slate-950 border-slate-800 text-white placeholder:text-slate-400'
                                  : 'bg-slate-50 border-slate-300/80 text-slate-950 placeholder:text-slate-500'
                              }`}
                            />
                          </div>

                          <div>
                            <label
                              htmlFor="custom-item-tax"
                              className="block text-[14px] sm:text-base font-bold text-slate-800 dark:text-slate-100 mb-1.5 sm:mb-2"
                            >
                              Tax (%)
                            </label>
                            <input
                              id="custom-item-tax"
                              type="number"
                              inputMode="decimal"
                              step="any"
                              min="0"
                              max="100"
                              enterKeyHint="done"
                              value={customItemTax}
                              onChange={(e) =>
                                setCustomItemTax(
                                  limitDecimalDigits(
                                    e.target.value,
                                    POS_FIELD_LIMITS.taxPercentDigits
                                  )
                                )
                              }
                              onPaste={(e) =>
                                handleClampedPaste(
                                  e,
                                  customItemTax,
                                  (raw) =>
                                    limitDecimalDigits(raw, POS_FIELD_LIMITS.taxPercentDigits),
                                  setCustomItemTax
                                )
                              }
                              placeholder="0"
                              className={`w-full min-h-[46px] sm:min-h-[52px] px-3.5 sm:px-4 py-2.5 sm:py-3 rounded-2xl text-[15px] sm:text-base font-bold tabular-nums placeholder:text-[15px] sm:placeholder:text-base placeholder:font-normal border outline-none transition-all focus:ring-2 focus:ring-blue-500/25 focus:border-blue-600 ${
                                isDark
                                  ? 'bg-slate-950 border-slate-800 text-white placeholder:text-slate-400'
                                  : 'bg-slate-50 border-slate-300/80 text-slate-950 placeholder:text-slate-500'
                              }`}
                            />
                          </div>
                        </div>
                      </section>
                    </div>
                  </div>

                  {/* Sticky Keyboard-Safe Bottom Action Bar — tightens gracefully when keyboard is open so active inputs and CTA remain visible */}
                  <div
                    className={`shrink-0 border-t px-3 sm:px-5 lg:px-6 transition-all ${
                      viewportMetrics.keyboardOpen
                        ? 'py-2'
                        : 'pt-3 pb-[calc(0.85rem+env(safe-area-inset-bottom,0px))]'
                    } ${
                      isDark
                        ? 'bg-slate-950 border-slate-800/90'
                        : 'bg-white border-slate-200/90'
                    }`}
                  >
                    <div className="w-full max-w-3xl lg:max-w-4xl mx-auto flex items-center gap-2.5 sm:gap-3">
                      <button
                        type="button"
                        onClick={() => setShowCustomItemModal(false)}
                        className={`${
                          viewportMetrics.keyboardOpen ? 'min-h-[44px]' : 'min-h-[52px]'
                        } px-4 sm:px-5 rounded-2xl text-[14.5px] sm:text-base font-bold border transition-colors cursor-pointer ${
                          isDark
                            ? 'bg-slate-900 border-slate-800 text-slate-200 hover:bg-slate-800'
                            : 'bg-slate-100 border-slate-200 text-slate-800 hover:bg-slate-200'
                        }`}
                      >
                        Cancel
                      </button>
                      <button
                        type="submit"
                        className={`flex-1 ${
                          viewportMetrics.keyboardOpen ? 'min-h-[44px]' : 'min-h-[52px]'
                        } px-5 sm:px-6 rounded-2xl text-[14.5px] sm:text-base font-extrabold bg-blue-600 hover:bg-blue-700 active:scale-[0.99] text-white shadow-lg shadow-blue-600/25 transition-all cursor-pointer`}
                      >
                        Add to Current Bill
                      </button>
                    </div>
                  </div>
                </form>
              </motion.div>
            )}
          </AnimatePresence>,
          document.body
        )}

      {/* FULL-PAGE VIEW 3: INVOICE DETAILS & THERMAL PRINTER PREVIEW (58mm / 80mm / A4) */}
      {typeof document !== 'undefined' &&
        createPortal(
          <AnimatePresence>
            {activeInvoicePreview && (
              <motion.div
                key="invoice-details-fullpage"
                initial={{ opacity: 0, x: 24 }}
                animate={{ opacity: 1, x: 0 }}
                exit={{ opacity: 0, x: 24 }}
                transition={{ duration: 0.22, ease: [0.22, 1, 0.36, 1] }}
                style={{
                  top: viewportMetrics.offsetTop,
                  height: viewportMetrics.height ? `${viewportMetrics.height}px` : '100dvh',
                }}
                className={`fixed inset-x-0 z-[100022] flex flex-col overflow-hidden ${
                  isDark ? 'bg-slate-950 text-slate-100' : 'bg-slate-50 text-slate-900'
                }`}
              >
                {/* Dedicated Full-Page Top Header with Three-Dot Print Size Options Menu */}
                <header
                  className={`shrink-0 border-b pt-[calc(env(safe-area-inset-top,0px)+0.5rem)] pb-2.5 transition-colors ${
                    isDark
                      ? 'bg-slate-950 border-slate-800/90'
                      : 'bg-white border-slate-200/90'
                  }`}
                >
                  <div className="w-full max-w-3xl lg:max-w-4xl mx-auto px-3 sm:px-5 lg:px-6 flex items-center justify-between gap-2.5">
                    <div className="flex items-center gap-2 min-w-0 flex-1">
                      <button
                        type="button"
                        data-glass="back-btn"
                        onClick={() => setActiveInvoicePreview(null)}
                        aria-label="Back to Invoices"
                        title="Back"
                        className="min-w-[44px] min-h-[44px] flex items-center justify-center rounded-2xl text-slate-800 dark:text-slate-100 active:scale-95 transition-all cursor-pointer shrink-0"
                      >
                        <ArrowLeft className="w-[22px] h-[22px] stroke-[2.25]" />
                      </button>
                      <div className="min-w-0 flex-1">
                        <h2 className="text-xl sm:text-2xl font-black text-slate-900 dark:text-white tracking-tight uppercase truncate">
                          Invoice Details
                        </h2>
                        <p className="text-xs sm:text-[13px] font-mono font-bold text-blue-600 dark:text-blue-400 truncate">
                          {activeInvoicePreview.invoiceNumber} ·{' '}
                          {previewPaperWidth === 'a4'
                            ? 'A4 Roll'
                            : `${previewPaperWidth} Roll`}
                        </p>
                      </div>
                    </div>

                    {/* Three-Dot Options Menu containing Print Size Options (58mm, 80mm, A4 Roll) */}
                    <div className="relative shrink-0">
                      <button
                        ref={invoiceOptionsMenuBtnRef}
                        type="button"
                        data-glass={isInvoiceOptionsMenuOpen ? 'control-active' : 'control'}
                        onClick={() => setIsInvoiceOptionsMenuOpen((prev) => !prev)}
                        aria-label="Invoice print size options"
                        aria-expanded={isInvoiceOptionsMenuOpen}
                        title="Print Size Options"
                        className={`min-w-[44px] min-h-[44px] rounded-2xl border flex items-center justify-center active:scale-95 transition-all cursor-pointer ${
                          isDark
                            ? 'bg-slate-900 border-slate-700 text-slate-100 hover:bg-slate-800'
                            : 'bg-slate-100/90 border-slate-200 text-slate-800 hover:bg-slate-200/80'
                        }`}
                      >
                        <EllipsisVertical className="w-5 h-5 stroke-[2.2]" />
                      </button>

                      <FrostedMenuPortal
                        open={isInvoiceOptionsMenuOpen}
                        anchorRef={invoiceOptionsMenuBtnRef}
                        onClose={() => setIsInvoiceOptionsMenuOpen(false)}
                        widthClassName="w-56"
                        offsetY={8}
                        zIndexClassName="z-[100040]"
                        ariaLabel="Print size options"
                      >
                        <div className="px-4 pt-2.5 pb-1.5 text-[11px] font-black uppercase tracking-wider text-slate-500">
                          Print Size
                        </div>
                        {(
                          [
                            { id: '58mm' as ThermalPaperWidth, label: '58mm Roll' },
                            { id: '80mm' as ThermalPaperWidth, label: '80mm Roll' },
                            { id: 'a4' as ThermalPaperWidth, label: 'A4 Roll' },
                          ] as const
                        ).map((opt) => {
                          const selected = previewPaperWidth === opt.id;
                          return (
                            <button
                              key={opt.id}
                              type="button"
                              onClick={() => {
                                setPreviewPaperWidth(opt.id);
                                setIsInvoiceOptionsMenuOpen(false);
                              }}
                              className={`w-full px-4 py-3 text-left text-sm font-semibold flex items-center justify-between gap-2.5 cursor-pointer ${
                                selected ? 'text-blue-700 font-bold' : 'text-slate-700'
                              }`}
                            >
                              <span className="flex items-center gap-2.5">
                                <Printer
                                  className={`w-[17px] h-[17px] stroke-[2.1] shrink-0 ${
                                    selected ? 'text-blue-600' : 'text-slate-500'
                                  }`}
                                />
                                <span>{opt.label}</span>
                              </span>
                              {selected && (
                                <Check className="w-4 h-4 stroke-[2.5] text-blue-600 shrink-0" />
                              )}
                            </button>
                          );
                        })}
                      </FrostedMenuPortal>
                    </div>
                  </div>
                </header>

                {/* Full-Page Scrollable Invoice Details & Receipt Preview Body */}
                <div className="flex-1 min-h-0 overflow-y-auto overscroll-contain">
                  <div className="w-full max-w-3xl lg:max-w-4xl mx-auto px-3 sm:px-5 lg:px-6 py-4 pb-8 space-y-4">
                    {/* Live Thermal / A4 Receipt Document Preview */}
                    <section
                      className={`rounded-2xl border p-4 sm:p-6 flex justify-center overflow-x-auto ${
                        isDark
                          ? 'bg-slate-900/75 border-slate-800'
                          : 'bg-slate-200/55 border-slate-200/90'
                      }`}
                    >
                      <div
                        data-receipt-paper="true"
                        className={`bg-white text-black rounded-xl shadow-lg p-5 font-mono text-xs transition-all ${
                          previewPaperWidth === '58mm'
                            ? 'w-[260px] text-[11px]'
                            : previewPaperWidth === '80mm'
                              ? 'w-[340px] text-[12px]'
                              : 'w-full max-w-[540px] font-sans text-sm'
                        }`}
                      >
                        <div className="text-center border-b border-dashed border-black/40 pb-2.5 mb-2.5">
                          <p className="font-extrabold text-sm sm:text-base uppercase">
                            {businessProfile.storeName || 'Calculator Max POS'}
                          </p>
                          {businessProfile.address && (
                            <p className="text-[11px] opacity-80">
                              <LinkifiedText
                                text={businessProfile.address}
                                linkClassName="text-blue-700 underline decoration-blue-600/60 underline-offset-2 font-semibold"
                                phoneClassName="text-emerald-700 underline decoration-emerald-600/60 underline-offset-2 font-semibold"
                              />
                            </p>
                          )}
                          {businessProfile.phone && (
                            <p className="text-[11px] opacity-80">
                              Tel:{' '}
                              <ClickablePhoneLink
                                phone={businessProfile.phone}
                                className="text-emerald-700 underline decoration-emerald-600/60 underline-offset-2 font-bold"
                              />
                            </p>
                          )}
                          {businessProfile.taxId && (
                            <p className="text-[11px] font-bold">{businessProfile.taxId}</p>
                          )}
                        </div>

                        <div className="border-b border-dashed border-black/40 pb-2.5 mb-2.5 space-y-1 text-[11.5px]">
                          <div className="flex justify-between">
                            <span>Invoice:</span>
                            <span className="font-bold">{activeInvoicePreview.invoiceNumber}</span>
                          </div>
                          <div className="flex justify-between">
                            <span>Date:</span>
                            <span>
                              {new Date(activeInvoicePreview.createdAt).toLocaleDateString()}{' '}
                              {new Date(activeInvoicePreview.createdAt).toLocaleTimeString([], {
                                hour: '2-digit',
                                minute: '2-digit',
                              })}
                            </span>
                          </div>
                          {activeInvoicePreview.customerName && (
                            <div className="flex justify-between">
                              <span>Customer:</span>
                              <span>{activeInvoicePreview.customerName}</span>
                            </div>
                          )}
                          {activeInvoicePreview.customerPhone && (
                            <div className="flex justify-between">
                              <span>Phone:</span>
                              <ClickablePhoneLink
                                phone={activeInvoicePreview.customerPhone}
                                className="text-emerald-700 underline decoration-emerald-600/60 underline-offset-2 font-bold"
                              />
                            </div>
                          )}
                          <div className="flex justify-between">
                            <span>Payment:</span>
                            <span className="font-bold uppercase">
                              {activeInvoicePreview.paymentMode}
                            </span>
                          </div>
                        </div>

                        <div className="space-y-2 border-b border-dashed border-black/40 pb-2.5 mb-2.5">
                          {activeInvoicePreview.items.map((item) => (
                            <div key={item.id} className="flex justify-between gap-2">
                              <div className="min-w-0">
                                <p className="font-bold leading-tight">{item.name}</p>
                                <p className="text-[10.5px] opacity-75">
                                  {item.sku} • {item.quantity} {item.unit} ×{' '}
                                  {formatPosCurrency(item.unitPrice, currencySymbol)}
                                </p>
                              </div>
                              <span className="font-bold shrink-0">
                                {formatPosCurrency(item.lineTotal, currencySymbol)}
                              </span>
                            </div>
                          ))}
                        </div>

                        <div className="space-y-1 text-[11.5px]">
                          <div className="flex justify-between">
                            <span>Subtotal</span>
                            <span>
                              {formatPosCurrency(activeInvoicePreview.subtotal, currencySymbol)}
                            </span>
                          </div>
                          {activeInvoicePreview.discountAmount > 0 && (
                            <div className="flex justify-between">
                              <span>Discount</span>
                              <span>
                                -{formatPosCurrency(activeInvoicePreview.discountAmount, currencySymbol)}
                              </span>
                            </div>
                          )}
                          {activeInvoicePreview.taxAmount > 0 && (
                            <div className="flex justify-between">
                              <span>Tax / GST</span>
                              <span>
                                +{formatPosCurrency(activeInvoicePreview.taxAmount, currencySymbol)}
                              </span>
                            </div>
                          )}
                          <div className="flex justify-between font-extrabold text-sm border-y border-black py-1.5 my-1">
                            <span>TOTAL</span>
                            <span>
                              {formatPosCurrency(activeInvoicePreview.grandTotal, currencySymbol)}
                            </span>
                          </div>
                          <div className="flex justify-between">
                            <span>Paid</span>
                            <span>
                              {formatPosCurrency(activeInvoicePreview.amountPaid, currencySymbol)}
                            </span>
                          </div>
                          {activeInvoicePreview.changeDue > 0 && (
                            <div className="flex justify-between">
                              <span>Change Returned</span>
                              <span>
                                {formatPosCurrency(activeInvoicePreview.changeDue, currencySymbol)}
                              </span>
                            </div>
                          )}
                        </div>

                        {activeInvoicePreview.notes && (
                          <div className="mt-2.5 pt-2 border-t border-dashed border-black/30 text-[11px] break-words">
                            <strong>Note:</strong>{' '}
                            <LinkifiedText
                              text={activeInvoicePreview.notes}
                              linkClassName="text-blue-700 underline decoration-blue-600/60 underline-offset-2 font-semibold"
                              phoneClassName="text-emerald-700 underline decoration-emerald-600/60 underline-offset-2 font-semibold"
                            />
                          </div>
                        )}

                        <div className="text-center border-t border-dashed border-black/40 mt-3 pt-2.5 text-[10.5px] break-words">
                          <p>
                            <LinkifiedText
                              text={businessProfile.receiptFooter || 'Thank you for your business!'}
                              linkClassName="text-blue-700 underline decoration-blue-600/60 underline-offset-2 font-semibold"
                              phoneClassName="text-emerald-700 underline decoration-emerald-600/60 underline-offset-2 font-semibold"
                            />
                          </p>
                        </div>
                      </div>
                    </section>
                  </div>
                </div>

                {/* Sticky Bottom Full-Page Action Bar */}
                <div
                  className={`shrink-0 border-t px-3 sm:px-5 lg:px-6 pt-3 pb-[calc(0.85rem+env(safe-area-inset-bottom,0px))] ${
                    isDark
                      ? 'bg-slate-950 border-slate-800/90'
                      : 'bg-white border-slate-200/90'
                  }`}
                >
                  <div
                    className={`w-full max-w-3xl lg:max-w-4xl mx-auto grid gap-2.5 ${
                      allowInvoiceDelete
                        ? 'grid-cols-2 sm:grid-cols-5'
                        : 'grid-cols-2 sm:grid-cols-4'
                    }`}
                  >
                    <button
                      type="button"
                      onClick={() =>
                        void handleShareInvoiceWhatsAppPdf(
                          activeInvoicePreview,
                          previewPaperWidth
                        )
                      }
                      className="min-h-[46px] py-2.5 px-3 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs sm:text-[13px] font-extrabold flex items-center justify-center gap-1.5 transition-colors cursor-pointer"
                    >
                      <MessageCircle className="w-4 h-4 shrink-0" />
                      <span>WhatsApp PDF</span>
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        printPosInvoice(activeInvoicePreview, businessProfile, previewPaperWidth)
                      }
                      className="min-h-[46px] py-2.5 px-3 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs sm:text-[13px] font-extrabold flex items-center justify-center gap-1.5 transition-colors cursor-pointer"
                    >
                      <Printer className="w-4 h-4 shrink-0" />
                      <span>Print ({previewPaperWidth.toUpperCase()})</span>
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        requestDownloadInvoicePdf(activeInvoicePreview, previewPaperWidth)
                      }
                      className={`min-h-[46px] py-2.5 px-3 rounded-xl text-xs sm:text-[13px] font-bold border flex items-center justify-center gap-1.5 transition-colors cursor-pointer ${
                        isDark
                          ? 'bg-slate-900 border-slate-700 text-white hover:bg-slate-800'
                          : 'bg-slate-100 border-slate-200 text-slate-800 hover:bg-slate-200'
                      }`}
                    >
                      <Download className="w-4 h-4 shrink-0" />
                      <span>PDF Receipt</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => void handleShareInvoice(activeInvoicePreview, previewPaperWidth)}
                      className={`min-h-[46px] py-2.5 px-3 rounded-xl text-xs sm:text-[13px] font-bold border flex items-center justify-center gap-1.5 transition-colors cursor-pointer ${
                        isDark
                          ? 'bg-slate-900 border-slate-700 text-white hover:bg-slate-800'
                          : 'bg-slate-100 border-slate-200 text-slate-800 hover:bg-slate-200'
                      }`}
                    >
                      <Share2 className="w-4 h-4 shrink-0" />
                      <span>Share</span>
                    </button>
                    {allowInvoiceDelete && (
                      <button
                        type="button"
                        onClick={() => void handleDeleteInvoice(activeInvoicePreview)}
                        className={`min-h-[46px] py-2.5 px-3 rounded-xl text-xs sm:text-[13px] font-bold border flex items-center justify-center gap-1.5 transition-colors cursor-pointer col-span-2 sm:col-span-1 ${
                          isDark
                            ? 'bg-rose-950/40 border-rose-500/30 text-rose-300 hover:bg-rose-900/50'
                            : 'bg-rose-50 border-rose-200 text-rose-600 hover:bg-rose-100'
                        }`}
                      >
                        <Trash2 className="w-4 h-4 shrink-0" />
                        <span>Delete</span>
                      </button>
                    )}
                  </div>
                </div>
              </motion.div>
            )}
          </AnimatePresence>,
          document.body
        )}

      {/* FULL-PAGE VIEW 4: STORE & THERMAL RECEIPT SETUP (Portaled Edge-to-Edge Full-Page Layout) */}
      {typeof document !== 'undefined' &&
        createPortal(
          <AnimatePresence>
            {isStoreSettingsOpen && (
              <motion.div
                key="store-thermal-setup-fullpage"
                initial={{ opacity: 0, y: 14 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: 14 }}
                transition={{ duration: 0.18, ease: [0.16, 1, 0.3, 1] }}
                style={{
                  top: viewportMetrics.offsetTop,
                  height: viewportMetrics.height ? `${viewportMetrics.height}px` : '100dvh',
                }}
                className={`fixed inset-x-0 z-[100028] flex flex-col overflow-hidden ${
                  isDark ? 'bg-slate-950 text-slate-100' : 'bg-slate-50 text-slate-900'
                }`}
              >
                {/* Dedicated Full-Page Top Header — stays compact when keyboard is active */}
                <header
                  className={`shrink-0 border-b pt-[calc(env(safe-area-inset-top,0px)+0.45rem)] transition-colors ${
                    viewportMetrics.keyboardOpen ? 'pb-2' : 'pb-2.5'
                  } ${
                    isDark
                      ? 'bg-slate-950 border-slate-800/90'
                      : 'bg-white border-slate-200/90'
                  }`}
                >
                  <div className="w-full max-w-3xl lg:max-w-4xl mx-auto px-3 sm:px-5 lg:px-6 flex items-center justify-between gap-2.5">
                    <div className="flex items-center gap-2 min-w-0">
                      <button
                        type="button"
                        data-glass="back-btn"
                        onClick={() => setIsStoreSettingsOpen(false)}
                        aria-label="Back"
                        title="Back"
                        className="min-w-[42px] min-h-[42px] sm:min-w-[44px] sm:min-h-[44px] flex items-center justify-center rounded-2xl text-slate-800 dark:text-slate-100 active:scale-95 transition-all cursor-pointer shrink-0"
                      >
                        <ArrowLeft className="w-[21px] h-[21px] sm:w-[22px] sm:h-[22px] stroke-[2.25]" />
                      </button>
                      <h2 className="text-[16px] sm:text-xl font-black text-slate-900 dark:text-white tracking-tight uppercase truncate leading-tight">
                        Store Setup
                      </h2>
                    </div>

                    <motion.button
                      type="button"
                      data-glass="profile-icon"
                      whileTap={{ scale: 0.92 }}
                      whileHover={{ scale: 1.04 }}
                      onClick={() => {
                        setIsStoreSettingsOpen(false);
                        onOpenProfile?.();
                      }}
                      className="w-[44px] h-[44px] min-w-[44px] min-h-[44px] flex items-center justify-center rounded-full text-slate-700 dark:text-slate-100 transition-all cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 shrink-0"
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
                        <span className="font-extrabold text-[15px] leading-none">
                          {(
                            (currentUser.user_metadata?.full_name || currentUser.email || 'U')[0] ||
                            'U'
                          ).toUpperCase()}
                        </span>
                      ) : (
                        <User className="w-5 h-5 stroke-[2.2]" />
                      )}
                    </motion.button>
                  </div>
                </header>

                {/* Full-Page Scrollable Setup Form (dynamically keeps focused field + label above soft keyboard) */}
                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    const parsedDefaultTax = Math.min(
                      100,
                      Math.max(
                        0,
                        parseFloat(
                          limitDecimalDigits(
                            profileDefaultTaxInput,
                            POS_FIELD_LIMITS.defaultTaxDigits
                          )
                        ) || 0
                      )
                    );
                    const nextProfile: PosBusinessProfile = {
                      ...profileForm,
                      storeName: limitChars(
                        profileForm.storeName.trim(),
                        POS_FIELD_LIMITS.storeNameChars
                      ),
                      phone: limitDigits(profileForm.phone, POS_FIELD_LIMITS.storePhoneDigits),
                      taxId: limitAlphanumeric(
                        profileForm.taxId,
                        POS_FIELD_LIMITS.taxIdChars
                      ).toUpperCase(),
                      upiId: limitChars(
                        (profileForm.upiId || '').trim(),
                        POS_FIELD_LIMITS.upiIdChars
                      ),
                      address: limitChars(
                        profileForm.address.trim(),
                        POS_FIELD_LIMITS.storeAddressChars
                      ),
                      currencySymbol:
                        limitChars(
                          profileForm.currencySymbol.trim(),
                          POS_FIELD_LIMITS.currencySymbolChars
                        ) || '₹',
                      defaultTaxRate: parsedDefaultTax,
                      receiptFooter: limitWords(
                        profileForm.receiptFooter.trim(),
                        POS_FIELD_LIMITS.receiptFooterWords
                      ),
                      updatedAt: new Date().toISOString(),
                    };
                    setBusinessProfile(nextProfile);
                    setProfileForm(nextProfile);
                    setProfileDefaultTaxInput(String(parsedDefaultTax));
                    setPreviewPaperWidth(nextProfile.preferredPrintWidth);
                    setIsStoreSettingsOpen(false);
                    void savePosBusinessProfileCloudFirst(nextProfile, userId).then((res) => {
                      setBusinessProfile(res.profile);
                      showToast(
                        res.synced
                          ? 'Store & thermal printer settings saved to cloud account'
                          : userId
                            ? 'Store settings saved locally & queued for cloud sync'
                            : 'Store & thermal printer settings saved'
                      );
                    });
                  }}
                  onFocusCapture={handleKeyboardFocusScroll}
                  onInputCapture={handleKeyboardInputScroll}
                  onBlurCapture={handleKeyboardBlur}
                  className="flex-1 min-h-0 flex flex-col overflow-hidden"
                >
                  <div
                    data-keyboard-scroll-container="true"
                    className="flex-1 min-h-0 overflow-y-auto overscroll-contain"
                  >
                    <div
                      className={`w-full max-w-3xl lg:max-w-4xl mx-auto px-3 sm:px-5 lg:px-6 py-3 sm:py-4 space-y-3 sm:space-y-4 ${
                        viewportMetrics.keyboardOpen ? 'pb-48 sm:pb-24' : 'pb-12'
                      }`}
                    >
                      {/* Section 1: Store & Business Identity */}
                      <section
                        className={`rounded-2xl border p-3.5 sm:p-5 space-y-3 sm:space-y-4 ${
                          isDark
                            ? 'bg-slate-900/90 border-slate-800'
                            : 'bg-white border-slate-200/90 shadow-xs'
                        }`}
                      >
                        <h3 className="text-[15px] sm:text-lg font-extrabold text-slate-900 dark:text-white">
                          Store Profile &amp; Contact Details
                        </h3>

                        <div>
                          <div className="flex items-center justify-between gap-2 mb-1.5 sm:mb-2">
                            <label
                              htmlFor="store-setup-name"
                              className="block text-[14px] sm:text-base font-bold text-slate-800 dark:text-slate-100"
                            >
                              Store / Business Name <span className="text-rose-500">*</span>
                            </label>
                            <span className="text-[11px] font-semibold tabular-nums text-slate-400 dark:text-slate-500">
                              {profileForm.storeName.length}/{POS_FIELD_LIMITS.storeNameChars}
                            </span>
                          </div>
                          <input
                            id="store-setup-name"
                            type="text"
                            required
                            maxLength={POS_FIELD_LIMITS.storeNameChars}
                            enterKeyHint="next"
                            value={profileForm.storeName}
                            onChange={(e) =>
                              setProfileForm({
                                ...profileForm,
                                storeName: limitChars(
                                  e.target.value,
                                  POS_FIELD_LIMITS.storeNameChars
                                ),
                              })
                            }
                            onPaste={(e) =>
                              handleClampedPaste(
                                e,
                                profileForm.storeName,
                                (raw) => limitChars(raw, POS_FIELD_LIMITS.storeNameChars),
                                (next) => setProfileForm((prev) => ({ ...prev, storeName: next }))
                              )
                            }
                            placeholder="Enter store or business name"
                            className={`w-full min-h-[46px] sm:min-h-[52px] px-3.5 sm:px-4 py-2.5 sm:py-3 rounded-2xl text-[15px] sm:text-base font-bold border outline-none transition-all focus:ring-2 focus:ring-blue-500/25 focus:border-blue-600 ${
                              isDark
                                ? 'bg-slate-950 border-slate-800 text-white placeholder:text-slate-500'
                                : 'bg-slate-50 border-slate-300/80 text-slate-950 placeholder:text-slate-400'
                            }`}
                          />
                        </div>

                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 sm:gap-4">
                          <div>
                            <div className="flex items-center justify-between gap-2 mb-1.5 sm:mb-2">
                              <label
                                htmlFor="store-setup-phone"
                                className="block text-[14px] sm:text-base font-bold text-slate-800 dark:text-slate-100"
                              >
                                Phone Number
                              </label>
                              <span className="text-[11px] font-semibold tabular-nums text-slate-400 dark:text-slate-500">
                                {profileForm.phone.length}/{POS_FIELD_LIMITS.storePhoneDigits}
                              </span>
                            </div>
                            <input
                              id="store-setup-phone"
                              type="tel"
                              inputMode="numeric"
                              maxLength={POS_FIELD_LIMITS.storePhoneDigits}
                              enterKeyHint="next"
                              value={profileForm.phone}
                              onChange={(e) =>
                                setProfileForm({
                                  ...profileForm,
                                  phone: limitDigits(
                                    e.target.value,
                                    POS_FIELD_LIMITS.storePhoneDigits
                                  ),
                                })
                              }
                              onPaste={(e) =>
                                handleClampedPaste(
                                  e,
                                  profileForm.phone,
                                  (raw) => limitDigits(raw, POS_FIELD_LIMITS.storePhoneDigits),
                                  (next) => setProfileForm((prev) => ({ ...prev, phone: next }))
                                )
                              }
                              placeholder="Enter 10-digit store phone"
                              className={`w-full min-h-[46px] sm:min-h-[52px] px-3.5 sm:px-4 py-2.5 sm:py-3 rounded-2xl text-[15px] sm:text-base font-semibold border outline-none transition-all focus:ring-2 focus:ring-blue-500/25 focus:border-blue-600 ${
                                isDark
                                  ? 'bg-slate-950 border-slate-800 text-white placeholder:text-slate-500'
                                  : 'bg-slate-50 border-slate-300/80 text-slate-950 placeholder:text-slate-400'
                              }`}
                            />
                          </div>

                          <div>
                            <div className="flex items-center justify-between gap-2 mb-1.5 sm:mb-2">
                              <label
                                htmlFor="store-setup-taxid"
                                className="block text-[14px] sm:text-base font-bold text-slate-800 dark:text-slate-100"
                              >
                                Tax ID / GSTIN
                              </label>
                              <span className="text-[11px] font-semibold tabular-nums text-slate-400 dark:text-slate-500">
                                {profileForm.taxId.length}/{POS_FIELD_LIMITS.taxIdChars}
                              </span>
                            </div>
                            <input
                              id="store-setup-taxid"
                              type="text"
                              maxLength={POS_FIELD_LIMITS.taxIdChars}
                              enterKeyHint="next"
                              value={profileForm.taxId}
                              onChange={(e) =>
                                setProfileForm({
                                  ...profileForm,
                                  taxId: limitAlphanumeric(
                                    e.target.value,
                                    POS_FIELD_LIMITS.taxIdChars
                                  ).toUpperCase(),
                                })
                              }
                              onPaste={(e) =>
                                handleClampedPaste(
                                  e,
                                  profileForm.taxId,
                                  (raw) =>
                                    limitAlphanumeric(raw, POS_FIELD_LIMITS.taxIdChars).toUpperCase(),
                                  (next) => setProfileForm((prev) => ({ ...prev, taxId: next }))
                                )
                              }
                              placeholder="Enter GSTIN or tax registration ID"
                              className={`w-full min-h-[46px] sm:min-h-[52px] px-3.5 sm:px-4 py-2.5 sm:py-3 rounded-2xl text-[15px] sm:text-base font-semibold border outline-none transition-all focus:ring-2 focus:ring-blue-500/25 focus:border-blue-600 ${
                                isDark
                                  ? 'bg-slate-950 border-slate-800 text-white placeholder:text-slate-500'
                                  : 'bg-slate-50 border-slate-300/80 text-slate-950 placeholder:text-slate-400'
                              }`}
                            />
                          </div>
                        </div>

                        <div>
                          <div className="flex items-center justify-between gap-2 mb-1.5 sm:mb-2">
                            <label
                              htmlFor="store-setup-upi-id"
                              className="block text-[14px] sm:text-base font-bold text-slate-800 dark:text-slate-100"
                            >
                              Add UPI ID
                            </label>
                            <span className="text-[11px] font-semibold tabular-nums text-slate-400 dark:text-slate-500">
                              {(profileForm.upiId || '').length}/{POS_FIELD_LIMITS.upiIdChars}
                            </span>
                          </div>
                          <input
                            id="store-setup-upi-id"
                            type="text"
                            inputMode="email"
                            maxLength={POS_FIELD_LIMITS.upiIdChars}
                            autoCapitalize="none"
                            autoCorrect="off"
                            spellCheck={false}
                            enterKeyHint="next"
                            value={profileForm.upiId || ''}
                            onChange={(e) =>
                              setProfileForm({
                                ...profileForm,
                                upiId: limitChars(
                                  e.target.value.trim(),
                                  POS_FIELD_LIMITS.upiIdChars
                                ),
                              })
                            }
                            onPaste={(e) =>
                              handleClampedPaste(
                                e,
                                profileForm.upiId || '',
                                (raw) => limitChars(raw.trim(), POS_FIELD_LIMITS.upiIdChars),
                                (next) => setProfileForm((prev) => ({ ...prev, upiId: next }))
                              )
                            }
                            placeholder="e.g. merchant@upi or 9876543210@ybl"
                            className={`w-full min-h-[46px] sm:min-h-[52px] px-3.5 sm:px-4 py-2.5 sm:py-3 rounded-2xl text-[15px] sm:text-base font-semibold border outline-none transition-all focus:ring-2 focus:ring-blue-500/25 focus:border-blue-600 ${
                              isDark
                                ? 'bg-slate-950 border-slate-800 text-white placeholder:text-slate-500'
                                : 'bg-slate-50 border-slate-300/80 text-slate-950 placeholder:text-slate-400'
                            }`}
                          />
                        </div>

                        <div>
                          <div className="flex items-center justify-between gap-2 mb-1.5 sm:mb-2">
                            <label
                              htmlFor="store-setup-address"
                              className="block text-[14px] sm:text-base font-bold text-slate-800 dark:text-slate-100"
                            >
                              Store Address
                            </label>
                            <span className="text-[11px] font-semibold tabular-nums text-slate-400 dark:text-slate-500">
                              {profileForm.address.length}/{POS_FIELD_LIMITS.storeAddressChars}
                            </span>
                          </div>
                          <input
                            id="store-setup-address"
                            type="text"
                            maxLength={POS_FIELD_LIMITS.storeAddressChars}
                            enterKeyHint="next"
                            value={profileForm.address}
                            onChange={(e) =>
                              setProfileForm({
                                ...profileForm,
                                address: limitChars(
                                  e.target.value,
                                  POS_FIELD_LIMITS.storeAddressChars
                                ),
                              })
                            }
                            onPaste={(e) =>
                              handleClampedPaste(
                                e,
                                profileForm.address,
                                (raw) => limitChars(raw, POS_FIELD_LIMITS.storeAddressChars),
                                (next) => setProfileForm((prev) => ({ ...prev, address: next }))
                              )
                            }
                            placeholder="Enter store street address & city"
                            className={`w-full min-h-[46px] sm:min-h-[52px] px-3.5 sm:px-4 py-2.5 sm:py-3 rounded-2xl text-[15px] sm:text-base font-semibold border outline-none transition-all focus:ring-2 focus:ring-blue-500/25 focus:border-blue-600 ${
                              isDark
                                ? 'bg-slate-950 border-slate-800 text-white placeholder:text-slate-500'
                                : 'bg-slate-50 border-slate-300/80 text-slate-950 placeholder:text-slate-400'
                            }`}
                          />
                        </div>
                      </section>

                      {/* Section 2: Thermal Printer, Currency & Tax Defaults */}
                      <section
                        className={`rounded-2xl border p-3.5 sm:p-5 space-y-3 sm:space-y-4 ${
                          isDark
                            ? 'bg-slate-900/90 border-slate-800'
                            : 'bg-white border-slate-200/90 shadow-xs'
                        }`}
                      >
                        <h3 className="text-[15px] sm:text-lg font-extrabold text-slate-900 dark:text-white">
                          Thermal Receipt &amp; Billing Defaults
                        </h3>

                        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 sm:gap-4">
                          <div>
                            <div className="flex items-center justify-between gap-2 mb-1.5 sm:mb-2">
                              <label
                                htmlFor="store-setup-currency"
                                className="block text-[14px] sm:text-base font-bold text-slate-800 dark:text-slate-100"
                              >
                                Currency Symbol
                              </label>
                              <span className="text-[11px] font-semibold tabular-nums text-slate-400 dark:text-slate-500">
                                {profileForm.currencySymbol.length}/{POS_FIELD_LIMITS.currencySymbolChars}
                              </span>
                            </div>
                            <input
                              id="store-setup-currency"
                              type="text"
                              maxLength={POS_FIELD_LIMITS.currencySymbolChars}
                              enterKeyHint="next"
                              value={profileForm.currencySymbol}
                              onChange={(e) =>
                                setProfileForm({
                                  ...profileForm,
                                  currencySymbol: limitChars(
                                    e.target.value,
                                    POS_FIELD_LIMITS.currencySymbolChars
                                  ),
                                })
                              }
                              onPaste={(e) =>
                                handleClampedPaste(
                                  e,
                                  profileForm.currencySymbol,
                                  (raw) => limitChars(raw, POS_FIELD_LIMITS.currencySymbolChars),
                                  (next) =>
                                    setProfileForm((prev) => ({ ...prev, currencySymbol: next }))
                                )
                              }
                              className={`w-full min-h-[46px] sm:min-h-[52px] px-3.5 sm:px-4 py-2.5 sm:py-3 rounded-2xl text-[15px] sm:text-base font-bold border outline-none transition-all focus:ring-2 focus:ring-blue-500/25 focus:border-blue-600 ${
                                isDark
                                  ? 'bg-slate-950 border-slate-800 text-white'
                                  : 'bg-slate-50 border-slate-300/80 text-slate-950'
                              }`}
                            />
                          </div>

                          <div>
                            <div className="flex items-center justify-between gap-2 mb-1.5 sm:mb-2">
                              <label
                                htmlFor="store-setup-taxrate"
                                className="block text-[14px] sm:text-base font-bold text-slate-800 dark:text-slate-100"
                              >
                                Default Tax (%)
                              </label>
                              <span className="text-[11px] font-semibold tabular-nums text-slate-400 dark:text-slate-500">
                                {profileDefaultTaxInput.replace(/\D/g, '').length}/{POS_FIELD_LIMITS.defaultTaxDigits}
                              </span>
                            </div>
                            <input
                              id="store-setup-taxrate"
                              type="text"
                              inputMode="decimal"
                              maxLength={POS_FIELD_LIMITS.defaultTaxDigits + 1}
                              enterKeyHint="next"
                              value={profileDefaultTaxInput}
                              onChange={(e) => {
                                const nextStr = limitDecimalDigits(
                                  e.target.value,
                                  POS_FIELD_LIMITS.defaultTaxDigits
                                );
                                setProfileDefaultTaxInput(nextStr);
                                setProfileForm({
                                  ...profileForm,
                                  defaultTaxRate: Math.min(100, Math.max(0, parseFloat(nextStr) || 0)),
                                });
                              }}
                              onPaste={(e) =>
                                handleClampedPaste(
                                  e,
                                  profileDefaultTaxInput,
                                  (raw) => limitDecimalDigits(raw, POS_FIELD_LIMITS.defaultTaxDigits),
                                  (nextStr) => {
                                    setProfileDefaultTaxInput(nextStr);
                                    setProfileForm((prev) => ({
                                      ...prev,
                                      defaultTaxRate: Math.min(
                                        100,
                                        Math.max(0, parseFloat(nextStr) || 0)
                                      ),
                                    }));
                                  }
                                )
                              }
                              placeholder="0"
                              className={`w-full min-h-[46px] sm:min-h-[52px] px-3.5 sm:px-4 py-2.5 sm:py-3 rounded-2xl text-[15px] sm:text-base font-bold tabular-nums border outline-none transition-all focus:ring-2 focus:ring-blue-500/25 focus:border-blue-600 ${
                                isDark
                                  ? 'bg-slate-950 border-slate-800 text-white'
                                  : 'bg-slate-50 border-slate-300/80 text-slate-950'
                              }`}
                            />
                          </div>

                          <div>
                            <label
                              htmlFor="store-setup-printer"
                              className="block text-[14px] sm:text-base font-bold text-slate-800 dark:text-slate-100 mb-1.5 sm:mb-2"
                            >
                              Default Printer Size
                            </label>
                            <div className="relative">
                              <select
                                id="store-setup-printer"
                                value={profileForm.preferredPrintWidth}
                                onChange={(e) =>
                                  setProfileForm({
                                    ...profileForm,
                                    preferredPrintWidth: e.target.value as ThermalPaperWidth,
                                  })
                                }
                                className={`w-full min-h-[46px] sm:min-h-[52px] pl-3.5 sm:pl-4 pr-10 sm:pr-11 py-2.5 sm:py-3 rounded-2xl text-[15px] sm:text-base font-bold border outline-none appearance-none transition-all cursor-pointer focus:ring-2 focus:ring-blue-500/25 focus:border-blue-600 ${
                                  isDark
                                    ? 'bg-slate-950 border-slate-800 text-white'
                                    : 'bg-slate-50 border-slate-300/80 text-slate-950'
                                }`}
                              >
                                <option value="58mm">58mm Thermal Roll</option>
                                <option value="80mm">80mm Thermal Roll</option>
                                <option value="a4">A4 Standard Page</option>
                              </select>
                              <ChevronDown className="w-5 h-5 text-slate-500 dark:text-slate-400 pointer-events-none absolute right-3.5 top-1/2 -translate-y-1/2" />
                            </div>
                          </div>
                        </div>

                        <div>
                          <div className="flex items-center justify-between gap-2 mb-1.5 sm:mb-2">
                            <label
                              htmlFor="store-setup-footer"
                              className="block text-[14px] sm:text-base font-bold text-slate-800 dark:text-slate-100"
                            >
                              Receipt Footer Message
                            </label>
                            <span className="text-[11px] font-semibold tabular-nums text-slate-400 dark:text-slate-500">
                              {countWords(profileForm.receiptFooter)}/{POS_FIELD_LIMITS.receiptFooterWords} words
                            </span>
                          </div>
                          <input
                            id="store-setup-footer"
                            type="text"
                            maxLength={POS_FIELD_LIMITS.receiptFooterChars}
                            enterKeyHint="done"
                            value={profileForm.receiptFooter}
                            onChange={(e) =>
                              setProfileForm({
                                ...profileForm,
                                receiptFooter: limitWords(
                                  e.target.value,
                                  POS_FIELD_LIMITS.receiptFooterWords,
                                  POS_FIELD_LIMITS.receiptFooterChars
                                ),
                              })
                            }
                            onPaste={(e) =>
                              handleClampedPaste(
                                e,
                                profileForm.receiptFooter,
                                (raw) =>
                                  limitWords(
                                    raw,
                                    POS_FIELD_LIMITS.receiptFooterWords,
                                    POS_FIELD_LIMITS.receiptFooterChars
                                  ),
                                (next) =>
                                  setProfileForm((prev) => ({ ...prev, receiptFooter: next }))
                              )
                            }
                            placeholder="Thank you for your business!"
                            className={`w-full min-h-[46px] sm:min-h-[52px] px-3.5 sm:px-4 py-2.5 sm:py-3 rounded-2xl text-[15px] sm:text-base font-semibold border outline-none transition-all focus:ring-2 focus:ring-blue-500/25 focus:border-blue-600 ${
                              isDark
                                ? 'bg-slate-950 border-slate-800 text-white placeholder:text-slate-500'
                                : 'bg-slate-50 border-slate-300/80 text-slate-950 placeholder:text-slate-400'
                            }`}
                          />
                        </div>
                      </section>
                    </div>
                  </div>

                  {/* Sticky Keyboard-Safe Bottom Full-Page Action Bar */}
                  <div
                    className={`shrink-0 border-t px-3 sm:px-5 lg:px-6 transition-all ${
                      viewportMetrics.keyboardOpen
                        ? 'py-2'
                        : 'pt-3 pb-[calc(0.85rem+env(safe-area-inset-bottom,0px))]'
                    } ${
                      isDark
                        ? 'bg-slate-950 border-slate-800/90'
                        : 'bg-white border-slate-200/90'
                    }`}
                  >
                    <div className="w-full max-w-3xl lg:max-w-4xl mx-auto flex items-center gap-2.5 sm:gap-3">
                      <button
                        type="button"
                        onClick={() => setIsStoreSettingsOpen(false)}
                        className={`${
                          viewportMetrics.keyboardOpen ? 'min-h-[44px]' : 'min-h-[52px]'
                        } px-4 sm:px-5 rounded-2xl text-[14.5px] sm:text-base font-bold border transition-colors cursor-pointer ${
                          isDark
                            ? 'bg-slate-900 border-slate-800 text-slate-200 hover:bg-slate-800'
                            : 'bg-slate-100 border-slate-200 text-slate-800 hover:bg-slate-200'
                        }`}
                      >
                        Cancel
                      </button>
                      <button
                        type="submit"
                        className={`flex-1 ${
                          viewportMetrics.keyboardOpen ? 'min-h-[44px]' : 'min-h-[52px]'
                        } px-5 sm:px-6 rounded-2xl text-[14.5px] sm:text-base font-extrabold bg-blue-600 hover:bg-blue-700 active:scale-[0.99] text-white shadow-lg shadow-blue-600/25 transition-all cursor-pointer`}
                      >
                        Save Settings
                      </button>
                    </div>
                  </div>
                </form>
              </motion.div>
            )}
          </AnimatePresence>,
          document.body
        )}

      {/* UPI QR CODE PAYMENT OVERLAY (Portaled above Cart Panel when 'Get Payment' is clicked in UPI/QR or Split mode) */}
      {typeof document !== 'undefined' &&
        createPortal(
          <AnimatePresence>
            {isUpiQrOpen && (
              <motion.div
                key="upi-qr-payment-overlay"
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                exit={{ opacity: 0 }}
                transition={{ duration: 0.16 }}
                onClick={() => setIsUpiQrOpen(false)}
                className="fixed inset-0 z-[100040] flex items-center justify-center p-4 bg-slate-950/65 backdrop-blur-md"
              >
                <motion.div
                  initial={{ opacity: 0, scale: 0.94, y: 12 }}
                  animate={{ opacity: 1, scale: 1, y: 0 }}
                  exit={{ opacity: 0, scale: 0.94, y: 12 }}
                  transition={{ duration: 0.18, ease: [0.16, 1, 0.3, 1] }}
                  onClick={(e) => e.stopPropagation()}
                  className={`w-full max-w-sm rounded-3xl border p-5 sm:p-6 shadow-2xl space-y-4 ${
                    isDark
                      ? 'bg-slate-900 border-slate-800 text-slate-100'
                      : 'bg-white border-slate-200 text-slate-900'
                  }`}
                >
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <span className="inline-flex items-center gap-1.5 text-xs font-extrabold uppercase tracking-wider text-emerald-600 dark:text-emerald-400">
                        <QrCode className="w-4 h-4 shrink-0" />
                        <span>{paymentMode === 'split' ? 'Split UPI Payment' : 'UPI / QR Payment'}</span>
                      </span>
                      <h3
                        className={`text-lg sm:text-xl font-black tracking-tight truncate mt-0.5 ${
                          isDark ? 'text-white' : 'text-slate-900'
                        }`}
                      >
                        {businessProfile.storeName || 'Store Payment'}
                      </h3>
                    </div>
                    <button
                      type="button"
                      onClick={() => setIsUpiQrOpen(false)}
                      aria-label="Close QR Payment Overlay"
                      className={`w-9 h-9 rounded-xl border flex items-center justify-center shrink-0 transition-colors cursor-pointer ${
                        isDark
                          ? 'bg-slate-800 border-slate-700 text-slate-300 hover:bg-slate-700'
                          : 'bg-slate-100 border-slate-200 text-slate-700 hover:bg-slate-200'
                      }`}
                    >
                      <X className="w-4 h-4 stroke-[2.25]" />
                    </button>
                  </div>

                  {/* Dynamic QR Code Box */}
                  <div
                    className={`rounded-2xl border p-4 flex flex-col items-center justify-center text-center space-y-3 ${
                      isDark
                        ? 'bg-slate-950/90 border-slate-800'
                        : 'bg-slate-50 border-slate-200/90'
                    }`}
                  >
                    <div className="bg-white p-3 rounded-2xl shadow-sm border border-slate-200/80 flex items-center justify-center">
                      {upiQrDataUrl ? (
                        <img
                          src={upiQrDataUrl}
                          alt={`UPI QR code for ${storedUpiId}`}
                          className="w-52 h-52 sm:w-56 sm:h-56 object-contain select-none"
                        />
                      ) : (
                        <div className="w-52 h-52 sm:w-56 sm:h-56 flex items-center justify-center text-xs font-bold text-slate-400">
                          Generating QR Code...
                        </div>
                      )}
                    </div>

                    <div className="space-y-1 min-w-0 max-w-full">
                      <p className="text-xs font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                        Amount to Pay
                      </p>
                      <p className="text-2xl sm:text-3xl font-black text-emerald-600 dark:text-emerald-400 tabular-nums">
                        {formatPosCurrency(upiPayableAmount, currencySymbol)}
                      </p>
                      <p className="text-xs font-mono font-bold text-slate-600 dark:text-slate-300 truncate px-2">
                        UPI ID: {storedUpiId}
                      </p>
                      {paymentMode === 'split' && (
                        <p className="text-[11px] font-semibold text-slate-500 dark:text-slate-400 tabular-nums">
                          Total Bill: {formatPosCurrency(billSummary.grandTotal, currencySymbol)} (Cash:{' '}
                          {formatPosCurrency(parseFloat(splitCashAmount) || 0, currencySymbol)})
                        </p>
                      )}
                    </div>
                  </div>

                  {/* Confirm Payment & Cancel Actions */}
                  <div className="space-y-2 pt-1">
                    <button
                      type="button"
                      onClick={() => {
                        setIsUpiQrOpen(false);
                        handleCheckout(false);
                      }}
                      className="w-full min-h-[48px] py-3 px-4 rounded-2xl text-sm sm:text-[15px] font-extrabold bg-emerald-600 hover:bg-emerald-700 text-white shadow-lg shadow-emerald-600/25 flex items-center justify-center gap-2 transition-all active:scale-[0.98] cursor-pointer"
                    >
                      <CheckCircle2 className="w-4 h-4 shrink-0" />
                      <span>Confirm Payment</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setIsUpiQrOpen(false)}
                      className={`w-full min-h-[44px] py-2.5 px-4 rounded-2xl text-xs sm:text-sm font-bold border transition-colors cursor-pointer ${
                        isDark
                          ? 'bg-slate-800 border-slate-700 text-slate-300 hover:bg-slate-700'
                          : 'bg-slate-100 border-slate-200 text-slate-700 hover:bg-slate-200'
                      }`}
                    >
                      Back to Bill Adjustments
                    </button>
                  </div>
                </motion.div>
              </motion.div>
            )}
          </AnimatePresence>,
          document.body
        )}

      {/* INVENTORY ITEM DELETE CONFIRMATION MODAL (Mirrors History Section Confirmation Modal & AnimatedDeleteButton UX) */}
      {typeof document !== 'undefined' &&
        createPortal(
          <AnimatePresence>
            {confirmDeleteProduct && (
              <motion.div
                key="inventory-delete-confirmation-backdrop"
                id="inventory-delete-confirmation-backdrop"
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                exit={{ opacity: 0 }}
                transition={{ duration: 0.28, ease: [0.22, 1, 0.36, 1] }}
                style={{ willChange: 'opacity' }}
                data-glass="backdrop"
                className="fixed inset-0 z-[100045] flex items-center justify-center p-4 bg-slate-950/40 backdrop-blur-xl"
                onClick={() => setConfirmDeleteProduct(null)}
              >
                <motion.div
                  data-delete-modal="true"
                  data-glass="modal"
                  initial={{ opacity: 0, scale: 0.94, y: 14 }}
                  animate={{ opacity: 1, scale: 1, y: 0 }}
                  exit={{ opacity: 0, scale: 0.95, y: 10 }}
                  transition={{ duration: 0.34, ease: [0.22, 1, 0.36, 1] }}
                  onClick={(e) => e.stopPropagation()}
                  className="bg-white/75 rounded-3xl shadow-2xl border border-white/85 max-w-md w-full p-6 relative overflow-hidden isolate"
                >
                  <div className="flex items-start gap-3.5">
                    <div className="w-11 h-11 rounded-2xl bg-rose-50 text-rose-600 border border-rose-200/80 flex items-center justify-center shrink-0 shadow-xs overflow-hidden">
                      <Trash2 className="w-5 h-5 text-rose-600" />
                    </div>

                    <div className="flex-1 min-w-0">
                      <h3 className="text-lg font-bold text-slate-900 leading-tight">
                        Delete Inventory Item?
                      </h3>
                      <p className="text-xs font-medium text-slate-500 mt-0.5">
                        Confirm deletion of this product SKU from your catalog
                      </p>
                    </div>

                    <button
                      type="button"
                      onClick={() => setConfirmDeleteProduct(null)}
                      className="text-slate-400 hover:text-slate-600 p-1.5 rounded-xl hover:bg-slate-100 transition-colors cursor-pointer shrink-0"
                      aria-label="Close dialog"
                    >
                      <X className="w-5 h-5" />
                    </button>
                  </div>

                  {/* Product preview & permanent removal warning */}
                  <div className="mt-4 space-y-3">
                    <div className="bg-slate-50 border border-slate-200/80 rounded-2xl p-3.5 space-y-1.5">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-[11px] font-bold uppercase tracking-wider font-mono text-slate-600 bg-white border border-slate-200 px-2 py-0.5 rounded-md">
                          {confirmDeleteProduct.sku}
                        </span>
                        <span className="text-[11px] text-slate-500 font-semibold truncate">
                          {confirmDeleteProduct.category}
                        </span>
                      </div>
                      <div className="text-sm font-bold text-slate-800 break-words">
                        {confirmDeleteProduct.name}
                      </div>
                      <div className="text-xs text-slate-500 font-medium tabular-nums">
                        Price: {formatPosCurrency(confirmDeleteProduct.price, currencySymbol)} · Stock:{' '}
                        {confirmDeleteProduct.stockQty} {confirmDeleteProduct.unit}
                      </div>
                    </div>

                    <p className="text-xs text-slate-600 leading-relaxed">
                      Are you sure you want to delete this inventory item? It will be permanently
                      removed from both your device and the <strong>cloud database</strong>.
                    </p>
                  </div>

                  {/* Action buttons */}
                  <div className="relative mt-6 flex items-center justify-end gap-3 pt-3 pb-1 -mb-1 border-t border-slate-100 overflow-hidden">
                    <button
                      type="button"
                      onClick={() => setConfirmDeleteProduct(null)}
                      className="px-4 py-2.5 rounded-xl border border-slate-200 text-slate-700 bg-white hover:bg-slate-50 font-bold text-xs shadow-xs transition-colors cursor-pointer"
                    >
                      Cancel
                    </button>
                    <AnimatedDeleteButton
                      label="Delete"
                      onConfirm={() => {
                        executeConfirmedDeleteProduct(confirmDeleteProduct);
                      }}
                    />
                  </div>
                </motion.div>
              </motion.div>
            )}
          </AnimatePresence>,
          document.body
        )}

      <DownloadConfirmModal
        config={pendingDownload}
        onClose={() => setPendingDownload(null)}
      />
    </div>
  );
}
