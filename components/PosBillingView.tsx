'use client';

import React, { useState, useEffect, useMemo, useRef, useCallback } from 'react';
import {
  ArrowLeft,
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
  AlertTriangle,
  CheckCircle2,
  Cloud,
  RefreshCw,
  MoreVertical,
  Edit3,
  Tag,
  User,
  Phone,
  CreditCard,
  Banknote,
  Smartphone,
  Building2,
  Split,
  X,
  Store,
  Sparkles,
  FileSpreadsheet,
  Check,
  ShoppingCart,
  Layers,
  TrendingUp,
  Box,
} from 'lucide-react';
import { createClient } from '@/utils/supabase/client';
import FrostedMenuPortal from '@/components/FrostedMenuPortal';
import {
  PosProduct,
  PosInvoice,
  PosInvoiceItem,
  PaymentMode,
  ThermalPaperWidth,
  PosBusinessProfile,
  SAMPLE_POS_PRODUCTS,
  getPosBusinessProfile,
  savePosBusinessProfile,
  getLocalPosProducts,
  saveLocalPosProducts,
  getLocalPosInvoices,
  syncPosDataWithCloud,
  upsertPosProductCloudFirst,
  deletePosProductCloudFirst,
  createPosInvoiceCloudFirst,
  deletePosInvoiceCloudFirst,
  generateNextInvoiceNumber,
  generateNextSku,
  formatPosCurrency,
  formatInvoiceTextForShare,
  printPosInvoice,
  downloadPosInvoicePdf,
  exportCsvFile,
} from '@/lib/posStorage';

type PosSubTab = 'pos' | 'inventory' | 'invoices' | 'reports';
type ReportRange = 'today' | '7days' | 'month' | 'all';

interface PosBillingViewProps {
  userId?: string | null;
  userEmail?: string | null;
  isDark?: boolean;
  onBack: () => void;
  refreshSignal?: number;
  onSubOverlayChange?: (isOpen: boolean) => void;
  closeSubViewSignal?: number;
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

export default function PosBillingView({
  userId,
  isDark = false,
  onBack,
  refreshSignal = 0,
  onSubOverlayChange,
  closeSubViewSignal = 0,
}: PosBillingViewProps) {
  const [subTab, setSubTab] = useState<PosSubTab>('pos');
  const [products, setProducts] = useState<PosProduct[]>(() => getLocalPosProducts(userId));
  const [invoices, setInvoices] = useState<PosInvoice[]>(() => getLocalPosInvoices(userId));
  const [businessProfile, setBusinessProfile] = useState<PosBusinessProfile>(() =>
    getPosBusinessProfile(userId)
  );

  // Cloud sync states
  const [isSyncing, setIsSyncing] = useState(false);
  const [cloudConnected, setCloudConnected] = useState(false);
  const [lastSyncedAt, setLastSyncedAt] = useState<string | null>(null);
  const [toastMessage, setToastMessage] = useState<string | null>(null);

  // Header 3-dot menu
  const [isHeaderMenuOpen, setIsHeaderMenuOpen] = useState(false);
  const headerMenuBtnRef = useRef<HTMLButtonElement | null>(null);

  // POS Billing Cart state
  const [posSearchQuery, setPosSearchQuery] = useState('');
  const [selectedCategory, setSelectedCategory] = useState<string>('All');
  const [cartItems, setCartItems] = useState<PosInvoiceItem[]>([]);
  const [customerName, setCustomerName] = useState('');
  const [customerPhone, setCustomerPhone] = useState('');
  const [discountType, setDiscountType] = useState<'percent' | 'flat'>('percent');
  const [discountValue, setDiscountValue] = useState<string>('');
  const [billTaxRate, setBillTaxRate] = useState<string>('');
  const [paymentMode, setPaymentMode] = useState<PaymentMode>('cash');
  const [cashTendered, setCashTendered] = useState<string>('');
  const [splitCashAmount, setSplitCashAmount] = useState<string>('');
  const [splitDigitalAmount, setSplitDigitalAmount] = useState<string>('');
  const [invoiceNotes, setInvoiceNotes] = useState('');
  const [isMobileCartOpen, setIsMobileCartOpen] = useState(false);

  // Quick Custom Item modal
  const [showCustomItemModal, setShowCustomItemModal] = useState(false);
  const [customItemName, setCustomItemName] = useState('');
  const [customItemPrice, setCustomItemPrice] = useState('');
  const [customItemQty, setCustomItemQty] = useState('1');
  const [customItemTax, setCustomItemTax] = useState('0');

  // Inventory filter & Product Modal state
  const [inventorySearch, setInventorySearch] = useState('');
  const [inventoryStockFilter, setInventoryStockFilter] = useState<'all' | 'low' | 'out'>('all');
  const [editingProduct, setEditingProduct] = useState<PosProduct | null>(null);
  const [isProductModalOpen, setIsProductModalOpen] = useState(false);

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

  // Store Settings Modal
  const [isStoreSettingsOpen, setIsStoreSettingsOpen] = useState(false);
  const [profileForm, setProfileForm] = useState<PosBusinessProfile>(businessProfile);

  // Reports Filter
  const [reportRange, setReportRange] = useState<ReportRange>('today');

  const showToast = useCallback((msg: string) => {
    setToastMessage(msg);
  }, []);

  useEffect(() => {
    if (!toastMessage) return;
    const timer = setTimeout(() => setToastMessage(null), 2800);
    return () => clearTimeout(timer);
  }, [toastMessage]);

  // Notify parent when any modal/overlay is open for hardware back navigation
  const hasAnyModalOpen =
    isProductModalOpen ||
    Boolean(activeInvoicePreview) ||
    isStoreSettingsOpen ||
    showCustomItemModal ||
    isMobileCartOpen;

  useEffect(() => {
    onSubOverlayChange?.(hasAnyModalOpen);
  }, [hasAnyModalOpen, onSubOverlayChange]);

  useEffect(() => {
    if (closeSubViewSignal > 0) {
      if (activeInvoicePreview) setActiveInvoicePreview(null);
      else if (isProductModalOpen) setIsProductModalOpen(false);
      else if (isStoreSettingsOpen) setIsStoreSettingsOpen(false);
      else if (showCustomItemModal) setShowCustomItemModal(false);
      else if (isMobileCartOpen) setIsMobileCartOpen(false);
    }
  }, [
    closeSubViewSignal,
    activeInvoicePreview,
    isProductModalOpen,
    isStoreSettingsOpen,
    showCustomItemModal,
    isMobileCartOpen,
  ]);

  const handleCloudSync = useCallback(
    async (silent = false) => {
      if (!silent) setIsSyncing(true);
      try {
        const res = await syncPosDataWithCloud(userId);
        setProducts(res.products);
        setInvoices(res.invoices);
        setCloudConnected(res.cloudConnected);
        if (res.cloudConnected) {
          setLastSyncedAt(new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }));
        }
        if (!silent) {
          showToast(
            res.cloudConnected
              ? 'Cloud POS & Inventory synchronized'
              : userId
                ? 'Saved locally (run POS SQL in Supabase for live cloud tables)'
                : 'Local mode active — sign in for real-time cloud sync'
          );
        }
      } finally {
        if (!silent) setIsSyncing(false);
      }
    },
    [userId, showToast]
  );

  // Initial load + pull-to-refresh signal
  useEffect(() => {
    setProducts(getLocalPosProducts(userId));
    setInvoices(getLocalPosInvoices(userId));
    const prof = getPosBusinessProfile(userId);
    setBusinessProfile(prof);
    setProfileForm(prof);
    setPreviewPaperWidth(prof.preferredPrintWidth || '80mm');
    void handleCloudSync(true);
  }, [userId, refreshSignal, handleCloudSync]);

  // Real-time Supabase Postgres Changes subscription for multi-device live updates
  useEffect(() => {
    if (!userId) return;
    let channel: any = null;
    try {
      const supabase = createClient();
      channel = supabase
        .channel(`pos_realtime_${userId}`)
        .on(
          'postgres_changes',
          {
            event: '*',
            schema: 'public',
            table: 'pos_products',
            filter: `user_id=eq.${userId}`,
          },
          () => {
            void handleCloudSync(true);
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
          () => {
            void handleCloudSync(true);
          }
        )
        .subscribe();
    } catch {
      // ignore realtime subscription errors when offline
    }

    return () => {
      if (channel) {
        try {
          const supabase = createClient();
          void supabase.removeChannel(channel);
        } catch {
          // ignore
        }
      }
    };
  }, [userId, handleCloudSync]);

  const currencySymbol = businessProfile.currencySymbol || '₹';

  // Low-stock & out-of-stock metrics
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

  // Recalculate a line item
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

  const addProductToCart = (product: PosProduct) => {
    setCartItems((prev) => {
      const existingIdx = prev.findIndex((item) => item.productId === product.id);
      if (existingIdx >= 0) {
        const current = prev[existingIdx];
        const updated = computeLineItem({
          ...current,
          quantity: Number((current.quantity + 1).toFixed(3)),
        });
        return prev.map((item, idx) => (idx === existingIdx ? updated : item));
      }
      const newItem = computeLineItem({
        id: `line_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
        productId: product.id,
        sku: product.sku,
        name: product.name,
        unit: product.unit || 'pcs',
        quantity: 1,
        unitPrice: product.price,
        taxRate: product.taxRate,
        discountPercent: 0,
      });
      return [...prev, newItem];
    });
  };

  const updateCartItemQuantity = (lineId: string, delta: number) => {
    setCartItems((prev) =>
      prev
        .map((item) => {
          if (item.id !== lineId) return item;
          const nextQty = Number((item.quantity + delta).toFixed(3));
          if (nextQty <= 0) return null;
          return computeLineItem({ ...item, quantity: nextQty });
        })
        .filter((x): x is PosInvoiceItem => x !== null)
    );
  };

  const setCartItemQuantityDirect = (lineId: string, rawQty: string) => {
    const parsed = parseFloat(rawQty);
    if (Number.isNaN(parsed) || parsed <= 0) return;
    setCartItems((prev) =>
      prev.map((item) =>
        item.id === lineId
          ? computeLineItem({ ...item, quantity: Number(parsed.toFixed(3)) })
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
      unit: 'pcs',
      quantity: Math.max(0.01, qty),
      unitPrice: price,
      taxRate: Math.min(100, Math.max(0, tax)),
      discountPercent: 0,
    });
    setCartItems((prev) => [...prev, line]);
    setCustomItemName('');
    setCustomItemPrice('');
    setCustomItemQty('1');
    setCustomItemTax('0');
    setShowCustomItemModal(false);
  };

  // Dynamic Cart Totals calculation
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

  const handleCheckout = async (shouldPrintAfter: boolean) => {
    if (cartItems.length === 0) {
      showToast('Add at least one item to generate a bill');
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
      customerName: customerName.trim(),
      customerPhone: customerPhone.trim(),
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
      notes: invoiceNotes.trim(),
      storeSnapshot: businessProfile,
      status: 'paid',
      createdAt: now,
      updatedAt: now,
    };

    const result = await createPosInvoiceCloudFirst(newInvoice, userId);
    setProducts(result.products);
    setInvoices(result.invoices);

    // Clear active cart
    setCartItems([]);
    setCustomerName('');
    setCustomerPhone('');
    setDiscountValue('');
    setCashTendered('');
    setSplitCashAmount('');
    setSplitDigitalAmount('');
    setInvoiceNotes('');
    setIsMobileCartOpen(false);

    setActiveInvoicePreview(result.invoice);
    showToast(
      result.synced
        ? `Invoice ${invoiceNumber} saved & synced to cloud`
        : `Invoice ${invoiceNumber} saved & stock updated`
    );

    if (shouldPrintAfter) {
      printPosInvoice(
        result.invoice,
        businessProfile,
        businessProfile.preferredPrintWidth || '80mm'
      );
    }
  };

  // Inventory Product CRUD handlers
  const openAddProductModal = () => {
    setEditingProduct(null);
    setFormSku(generateNextSku(products));
    setFormName('');
    setFormCategory('General');
    setFormPrice('');
    setFormCostPrice('');
    setFormTaxRate(String(businessProfile.defaultTaxRate ?? 5));
    setFormUnit('pcs');
    setFormStockQty('20');
    setFormLowStockThreshold('5');
    setIsProductModalOpen(true);
  };

  const openEditProductModal = (prod: PosProduct) => {
    setEditingProduct(prod);
    setFormSku(prod.sku);
    setFormName(prod.name);
    setFormCategory(prod.category);
    setFormPrice(String(prod.price));
    setFormCostPrice(String(prod.costPrice));
    setFormTaxRate(String(prod.taxRate));
    setFormUnit(prod.unit);
    setFormStockQty(String(prod.stockQty));
    setFormLowStockThreshold(String(prod.lowStockThreshold));
    setIsProductModalOpen(true);
  };

  const handleSaveProductForm = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!formName.trim() || !formSku.trim()) {
      showToast('Product Name and SKU are required');
      return;
    }

    const now = new Date().toISOString();
    const product: PosProduct = {
      id: editingProduct?.id || `prod_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      sku: formSku.trim().toUpperCase(),
      name: formName.trim(),
      category: formCategory.trim() || 'General',
      price: Math.max(0, parseFloat(formPrice) || 0),
      costPrice: Math.max(0, parseFloat(formCostPrice) || 0),
      taxRate: Math.min(100, Math.max(0, parseFloat(formTaxRate) || 0)),
      unit: formUnit || 'pcs',
      stockQty: parseFloat(formStockQty) || 0,
      lowStockThreshold: Math.max(0, parseFloat(formLowStockThreshold) || 0),
      isActive: true,
      createdAt: editingProduct?.createdAt || now,
      updatedAt: now,
    };

    const res = await upsertPosProductCloudFirst(product, userId);
    setProducts(res.products);
    setIsProductModalOpen(false);
    showToast(
      editingProduct
        ? `Updated ${product.sku} (${res.synced ? 'Cloud Synced' : 'Saved'})`
        : `Added ${product.sku} to catalog`
    );
  };

  const handleQuickAdjustStock = async (prod: PosProduct, delta: number) => {
    const updated: PosProduct = {
      ...prod,
      stockQty: Math.max(0, Number((prod.stockQty + delta).toFixed(3))),
      updatedAt: new Date().toISOString(),
    };
    const res = await upsertPosProductCloudFirst(updated, userId);
    setProducts(res.products);
  };

  const handleDeleteProduct = async (prod: PosProduct) => {
    const res = await deletePosProductCloudFirst(prod.id, userId);
    setProducts(res.products);
    showToast(`Removed ${prod.sku} from catalog`);
  };

  const handleLoadSampleCatalog = async () => {
    const now = new Date().toISOString();
    const existingSkus = new Set(products.map((p) => p.sku.toUpperCase()));
    const toAdd: PosProduct[] = SAMPLE_POS_PRODUCTS.filter(
      (s) => !existingSkus.has(s.sku.toUpperCase())
    ).map((s) => ({
      ...s,
      createdAt: now,
      updatedAt: now,
    }));

    if (toAdd.length === 0) {
      showToast('Sample SKU catalog is already loaded');
      return;
    }

    const next = [...products, ...toAdd];
    saveLocalPosProducts(next, userId);
    setProducts(next);
    for (const p of toAdd) {
      void upsertPosProductCloudFirst(p, userId);
    }
    showToast(`Loaded ${toAdd.length} sample SKUs into catalog`);
  };

  const handleShareInvoice = async (invoice: PosInvoice) => {
    const text = formatInvoiceTextForShare(invoice, businessProfile);
    if (typeof navigator !== 'undefined' && navigator.share) {
      try {
        await navigator.share({
          title: `Invoice ${invoice.invoiceNumber}`,
          text,
        });
        return;
      } catch {
        // fallback to clipboard
      }
    }
    if (typeof navigator !== 'undefined' && navigator.clipboard) {
      await navigator.clipboard.writeText(text);
      showToast(`Invoice ${invoice.invoiceNumber} copied to clipboard`);
    }
  };

  const handleDeleteInvoice = async (invoice: PosInvoice) => {
    const res = await deletePosInvoiceCloudFirst(invoice.id, userId);
    setInvoices(res.invoices);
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

  // Daily Sales & Inventory Analytics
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

    // Inventory valuation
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
    showToast('Sales report exported as CSV');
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
    showToast('Inventory catalog exported as CSV');
  };

  return (
    <div className="w-full flex flex-col min-h-[82vh] pb-28">
      {/* Toast Notification Banner */}
      {toastMessage && (
        <div className="fixed top-[calc(4.5rem+env(safe-area-inset-top,0px))] left-1/2 -translate-x-1/2 z-[120] px-4 py-2 rounded-2xl bg-slate-900/95 dark:bg-slate-800/95 text-white text-xs font-semibold shadow-xl border border-white/15 flex items-center gap-2 backdrop-blur-xl">
          <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
          <span>{toastMessage}</span>
        </div>
      )}

      {/* Sticky Frosted Glass Secondary Header */}
      <div
        data-sticky-secondary-header="bill"
        data-glass="header"
        data-frosted-glass="true"
        className={`sticky top-0 z-30 -mx-3 sm:-mx-5 px-3 sm:px-5 pt-[max(0.65rem,env(safe-area-inset-top,0px))] pb-2.5 mb-3 backdrop-blur-[19px] transition-colors ${
          isDark
            ? 'bg-slate-900/65 border-b border-slate-800/80'
            : 'bg-white/65 border-b border-slate-200/75'
        }`}
      >
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2.5 min-w-0">
            <button
              type="button"
              onClick={onBack}
              aria-label="Back to Home"
              className={`w-9 h-9 rounded-xl flex items-center justify-center border transition-all active:scale-95 shrink-0 ${
                isDark
                  ? 'bg-slate-800/80 border-slate-700/80 text-slate-200 hover:bg-slate-700'
                  : 'bg-white/80 border-slate-200/80 text-slate-700 hover:bg-slate-100'
              }`}
            >
              <ArrowLeft className="w-4 h-4" />
            </button>
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <h1
                  className={`text-base sm:text-lg font-extrabold tracking-tight truncate ${
                    isDark ? 'text-white' : 'text-slate-900'
                  }`}
                >
                  POS &amp; Inventory
                </h1>
                <button
                  type="button"
                  onClick={() => void handleCloudSync(false)}
                  title={
                    cloudConnected
                      ? `Live Cloud Sync Active${lastSyncedAt ? ` (${lastSyncedAt})` : ''}`
                      : 'Click to synchronize with cloud database'
                  }
                  className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-lg text-[10px] font-bold border transition-all ${
                    cloudConnected
                      ? isDark
                        ? 'bg-emerald-500/15 border-emerald-500/35 text-emerald-300'
                        : 'bg-emerald-50 border-emerald-200 text-emerald-700'
                      : isDark
                        ? 'bg-blue-500/15 border-blue-500/35 text-blue-300'
                        : 'bg-blue-50 border-blue-200 text-blue-700'
                  }`}
                >
                  {isSyncing ? (
                    <RefreshCw className="w-2.5 h-2.5 animate-spin" />
                  ) : (
                    <Cloud className="w-2.5 h-2.5" />
                  )}
                  <span>{cloudConnected ? 'Cloud Live' : 'Cloud Sync'}</span>
                </button>
              </div>
              <p
                className={`text-[11px] truncate ${
                  isDark ? 'text-slate-400' : 'text-slate-500'
                }`}
              >
                {businessProfile.storeName} • {products.length} SKUs • {invoices.length} Bills
              </p>
            </div>
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            {(lowStockProducts.length > 0 || outOfStockProducts.length > 0) && (
              <button
                type="button"
                onClick={() => {
                  setSubTab('inventory');
                  setInventoryStockFilter(outOfStockProducts.length > 0 ? 'out' : 'low');
                }}
                className={`inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl text-[11px] font-bold border transition-all ${
                  outOfStockProducts.length > 0
                    ? isDark
                      ? 'bg-rose-500/15 border-rose-500/35 text-rose-300'
                      : 'bg-rose-50 border-rose-200 text-rose-700'
                    : isDark
                      ? 'bg-amber-500/15 border-amber-500/35 text-amber-300'
                      : 'bg-amber-50 border-amber-200 text-amber-700'
                }`}
              >
                <AlertTriangle className="w-3.5 h-3.5" />
                <span className="hidden sm:inline">
                  {outOfStockProducts.length + lowStockProducts.length} Stock Alert
                </span>
                <span className="sm:hidden">
                  {outOfStockProducts.length + lowStockProducts.length}
                </span>
              </button>
            )}

            <button
              type="button"
              onClick={() => {
                setProfileForm(businessProfile);
                setIsStoreSettingsOpen(true);
              }}
              aria-label="Store & Thermal Printer Settings"
              className={`w-9 h-9 rounded-xl flex items-center justify-center border transition-all ${
                isDark
                  ? 'bg-slate-800/80 border-slate-700/80 text-slate-200 hover:bg-slate-700'
                  : 'bg-white/80 border-slate-200/80 text-slate-700 hover:bg-slate-100'
              }`}
            >
              <Store className="w-4 h-4" />
            </button>

            <button
              ref={headerMenuBtnRef}
              type="button"
              onClick={() => setIsHeaderMenuOpen((v) => !v)}
              aria-label="POS Actions Menu"
              className={`w-9 h-9 rounded-xl flex items-center justify-center border transition-all ${
                isDark
                  ? 'bg-slate-800/80 border-slate-700/80 text-slate-200 hover:bg-slate-700'
                  : 'bg-white/80 border-slate-200/80 text-slate-700 hover:bg-slate-100'
              }`}
            >
              <MoreVertical className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Sub-Navigation Tabs */}
        <div
          className={`grid grid-cols-4 gap-1 p-1 mt-2.5 rounded-2xl border ${
            isDark
              ? 'bg-slate-950/60 border-slate-800/80'
              : 'bg-slate-100/85 border-slate-200/70'
          }`}
        >
          {[
            { id: 'pos' as PosSubTab, label: 'Billing', Icon: ReceiptText, badge: cartItems.length },
            {
              id: 'inventory' as PosSubTab,
              label: 'Inventory',
              Icon: Package,
              badge: lowStockProducts.length + outOfStockProducts.length,
            },
            {
              id: 'invoices' as PosSubTab,
              label: 'Invoices',
              Icon: Printer,
              badge: invoices.length,
            },
            { id: 'reports' as PosSubTab, label: 'Reports', Icon: BarChart3, badge: 0 },
          ].map(({ id, label, Icon, badge }) => {
            const active = subTab === id;
            return (
              <button
                key={id}
                type="button"
                onClick={() => setSubTab(id)}
                className={`flex items-center justify-center gap-1.5 py-2 px-2 rounded-xl text-xs font-bold transition-all ${
                  active
                    ? isDark
                      ? 'bg-blue-600 text-white shadow-md shadow-blue-950/50'
                      : 'bg-white text-blue-600 shadow-sm border border-slate-200/60'
                    : isDark
                      ? 'text-slate-400 hover:text-slate-200'
                      : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                <Icon className="w-3.5 h-3.5 shrink-0" />
                <span className="truncate">{label}</span>
                {badge > 0 && (
                  <span
                    className={`px-1.5 py-0.2 rounded-md text-[10px] font-extrabold ${
                      active
                        ? isDark
                          ? 'bg-white/20 text-white'
                          : 'bg-blue-50 text-blue-700'
                        : id === 'inventory'
                          ? isDark
                            ? 'bg-amber-500/20 text-amber-300'
                            : 'bg-amber-100 text-amber-800'
                          : isDark
                            ? 'bg-slate-800 text-slate-300'
                            : 'bg-slate-200/80 text-slate-700'
                    }`}
                  >
                    {badge}
                  </span>
                )}
              </button>
            );
          })}
        </div>
      </div>

      {/* Frosted 3-Dot Action Menu */}
      <FrostedMenuPortal
        isOpen={isHeaderMenuOpen}
        onClose={() => setIsHeaderMenuOpen(false)}
        triggerRef={headerMenuBtnRef}
        isDark={isDark}
        widthClass="w-56"
      >
        <div className="py-1">
          <button
            type="button"
            onClick={() => {
              setIsHeaderMenuOpen(false);
              void handleCloudSync(false);
            }}
            className="w-full px-3.5 py-2.5 text-left text-xs font-semibold flex items-center gap-2.5 hover:bg-blue-500/10 transition-colors"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${isSyncing ? 'animate-spin' : ''}`} />
            <span>Sync Cloud Database Now</span>
          </button>
          <button
            type="button"
            onClick={() => {
              setIsHeaderMenuOpen(false);
              openAddProductModal();
            }}
            className="w-full px-3.5 py-2.5 text-left text-xs font-semibold flex items-center gap-2.5 hover:bg-blue-500/10 transition-colors"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>Add New Product SKU</span>
          </button>
          <button
            type="button"
            onClick={() => {
              setIsHeaderMenuOpen(false);
              void handleLoadSampleCatalog();
            }}
            className="w-full px-3.5 py-2.5 text-left text-xs font-semibold flex items-center gap-2.5 hover:bg-blue-500/10 transition-colors"
          >
            <Sparkles className="w-3.5 h-3.5" />
            <span>Load Sample Retail SKUs</span>
          </button>
          <button
            type="button"
            onClick={() => {
              setIsHeaderMenuOpen(false);
              handleExportSalesCsv();
            }}
            className="w-full px-3.5 py-2.5 text-left text-xs font-semibold flex items-center gap-2.5 hover:bg-blue-500/10 transition-colors"
          >
            <FileSpreadsheet className="w-3.5 h-3.5" />
            <span>Export Sales Report (CSV)</span>
          </button>
          <button
            type="button"
            onClick={() => {
              setIsHeaderMenuOpen(false);
              handleExportInventoryCsv();
            }}
            className="w-full px-3.5 py-2.5 text-left text-xs font-semibold flex items-center gap-2.5 hover:bg-blue-500/10 transition-colors"
          >
            <Download className="w-3.5 h-3.5" />
            <span>Export Inventory Catalog (CSV)</span>
          </button>
          <button
            type="button"
            onClick={() => {
              setIsHeaderMenuOpen(false);
              setProfileForm(businessProfile);
              setIsStoreSettingsOpen(true);
            }}
            className="w-full px-3.5 py-2.5 text-left text-xs font-semibold flex items-center gap-2.5 hover:bg-blue-500/10 transition-colors"
          >
            <Store className="w-3.5 h-3.5" />
            <span>Receipt &amp; Thermal Setup</span>
          </button>
        </div>
      </FrostedMenuPortal>

      {/* ===================================================================== */}
      {/* 1. POS BILLING SCREEN                                                 */}
      {/* ===================================================================== */}
      {subTab === 'pos' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
          {/* Left Column: Product Catalog & Quick SKU Search */}
          <div className="lg:col-span-7 space-y-3">
            {/* Search & Quick Add Custom Item Bar */}
            <div className="flex items-center gap-2">
              <div className="relative flex-1">
                <Search
                  className={`w-4 h-4 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none ${
                    isDark ? 'text-slate-400' : 'text-slate-400'
                  }`}
                />
                <input
                  type="text"
                  value={posSearchQuery}
                  onChange={(e) => setPosSearchQuery(e.target.value)}
                  placeholder="Scan barcode, search SKU or product name..."
                  className={`w-full pl-10 pr-8 py-2.5 rounded-2xl text-xs sm:text-sm font-medium border outline-none transition-all ${
                    isDark
                      ? 'bg-slate-900/90 border-slate-800 text-white placeholder:text-slate-500 focus:border-blue-500'
                      : 'bg-white border-slate-200/90 text-slate-900 placeholder:text-slate-400 focus:border-blue-500'
                  }`}
                />
                {posSearchQuery && (
                  <button
                    type="button"
                    onClick={() => setPosSearchQuery('')}
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 text-slate-400 hover:text-slate-600"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>
              <button
                type="button"
                onClick={() => setShowCustomItemModal(true)}
                className={`px-3 py-2.5 rounded-2xl text-xs font-bold border flex items-center gap-1.5 shrink-0 transition-all active:scale-95 ${
                  isDark
                    ? 'bg-slate-800 border-slate-700 text-slate-200 hover:bg-slate-700'
                    : 'bg-white border-slate-200 text-slate-700 hover:bg-slate-50'
                }`}
              >
                <Plus className="w-3.5 h-3.5 text-blue-500" />
                <span>Custom Item</span>
              </button>
            </div>

            {/* Category Filter Bar */}
            <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar pb-1">
              {categories.map((cat) => {
                const active = selectedCategory === cat;
                return (
                  <button
                    key={cat}
                    type="button"
                    onClick={() => setSelectedCategory(cat)}
                    className={`px-3 py-1.5 rounded-xl text-xs font-bold whitespace-nowrap border transition-all ${
                      active
                        ? 'bg-blue-600 border-blue-600 text-white shadow-sm'
                        : isDark
                          ? 'bg-slate-900/80 border-slate-800 text-slate-300 hover:bg-slate-800'
                          : 'bg-white border-slate-200/80 text-slate-600 hover:bg-slate-50'
                    }`}
                  >
                    {cat}
                  </button>
                );
              })}
            </div>

            {/* Product Grid */}
            {filteredPosProducts.length === 0 ? (
              <div
                className={`p-8 rounded-3xl border text-center ${
                  isDark
                    ? 'bg-slate-900/60 border-slate-800 text-slate-300'
                    : 'bg-white/90 border-slate-200/80 text-slate-600'
                }`}
              >
                <Package className="w-8 h-8 mx-auto mb-2 text-blue-500 opacity-80" />
                <p className="text-sm font-bold">No matching products found</p>
                <p className="text-xs opacity-75 mt-1">
                  Add a new SKU to your catalog or load starter products.
                </p>
                <div className="flex items-center justify-center gap-2 mt-4">
                  <button
                    type="button"
                    onClick={openAddProductModal}
                    className="px-3.5 py-2 rounded-xl bg-blue-600 text-white text-xs font-bold hover:bg-blue-700"
                  >
                    + Add Product SKU
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleLoadSampleCatalog()}
                    className={`px-3.5 py-2 rounded-xl text-xs font-bold border ${
                      isDark
                        ? 'border-slate-700 text-slate-200 hover:bg-slate-800'
                        : 'border-slate-200 text-slate-700 hover:bg-slate-50'
                    }`}
                  >
                    Load Sample Catalog
                  </button>
                </div>
              </div>
            ) : (
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5">
                {filteredPosProducts.map((product) => {
                  const inCartLine = cartItems.find((c) => c.productId === product.id);
                  const isOut = product.stockQty <= 0;
                  const isLow = !isOut && product.stockQty <= product.lowStockThreshold;
                  return (
                    <button
                      key={product.id}
                      type="button"
                      onClick={() => addProductToCart(product)}
                      className={`group text-left p-3 rounded-2xl border transition-all active:scale-[0.98] relative flex flex-col justify-between min-h-[118px] ${
                        inCartLine
                          ? isDark
                            ? 'bg-blue-950/35 border-blue-500/60 ring-1 ring-blue-500/40'
                            : 'bg-blue-50/70 border-blue-400 ring-1 ring-blue-300/60'
                          : isDark
                            ? 'bg-slate-900/85 border-slate-800 hover:border-slate-700'
                            : 'bg-white border-slate-200/85 hover:border-blue-300 shadow-xs'
                      }`}
                    >
                      <div>
                        <div className="flex items-center justify-between gap-1 mb-1">
                          <span
                            className={`text-[10px] font-mono font-bold px-1.5 py-0.5 rounded-md ${
                              isDark
                                ? 'bg-slate-800 text-slate-300'
                                : 'bg-slate-100 text-slate-600'
                            }`}
                          >
                            {product.sku}
                          </span>
                          <span
                            className={`text-[10px] font-bold px-1.5 py-0.5 rounded-md ${
                              isOut
                                ? isDark
                                  ? 'bg-rose-500/20 text-rose-300'
                                  : 'bg-rose-100 text-rose-700'
                                : isLow
                                  ? isDark
                                    ? 'bg-amber-500/20 text-amber-300'
                                    : 'bg-amber-100 text-amber-700'
                                  : isDark
                                    ? 'bg-emerald-500/15 text-emerald-300'
                                    : 'bg-emerald-50 text-emerald-700'
                            }`}
                          >
                            {isOut
                              ? 'Out of Stock'
                              : `${product.stockQty} ${product.unit}`}
                          </span>
                        </div>

                        <p
                          className={`text-xs sm:text-[13px] font-bold line-clamp-2 leading-snug ${
                            isDark ? 'text-slate-100' : 'text-slate-800'
                          }`}
                        >
                          {product.name}
                        </p>
                      </div>

                      <div className="flex items-end justify-between gap-1 mt-2.5 pt-2 border-t border-slate-500/10">
                        <div>
                          <p
                            className={`text-sm font-extrabold ${
                              isDark ? 'text-white' : 'text-slate-900'
                            }`}
                          >
                            {formatPosCurrency(product.price, currencySymbol)}
                          </p>
                          <p className="text-[10px] text-slate-400">
                            {product.taxRate > 0 ? `GST ${product.taxRate}%` : 'Tax Exempt'}
                          </p>
                        </div>

                        {inCartLine ? (
                          <span className="px-2 py-0.5 rounded-lg bg-blue-600 text-white text-[11px] font-extrabold">
                            ×{inCartLine.quantity}
                          </span>
                        ) : (
                          <span
                            className={`w-6 h-6 rounded-lg flex items-center justify-center ${
                              isDark
                                ? 'bg-slate-800 text-blue-400 group-hover:bg-blue-600 group-hover:text-white'
                                : 'bg-slate-100 text-blue-600 group-hover:bg-blue-600 group-hover:text-white'
                            } transition-colors`}
                          >
                            <Plus className="w-3.5 h-3.5" />
                          </span>
                        )}
                      </div>
                    </button>
                  );
                })}
              </div>
            )}
          </div>

          {/* Right Column: Live Billing Cart, Taxes, Discounts & Payment Modes */}
          <div
            className={`lg:col-span-5 rounded-3xl border p-4 space-y-3.5 ${
              isDark
                ? 'bg-slate-900/90 border-slate-800'
                : 'bg-white border-slate-200/90 shadow-sm'
            }`}
          >
            <div className="flex items-center justify-between border-b pb-2.5 border-slate-500/15">
              <div className="flex items-center gap-2">
                <div className="w-8 h-8 rounded-xl bg-blue-600/15 text-blue-500 flex items-center justify-center">
                  <ShoppingCart className="w-4 h-4" />
                </div>
                <div>
                  <h2
                    className={`text-sm font-extrabold ${
                      isDark ? 'text-white' : 'text-slate-900'
                    }`}
                  >
                    Current Bill
                  </h2>
                  <p className="text-[11px] text-slate-400">
                    {generateNextInvoiceNumber(invoices)} • {cartItems.length} line items
                  </p>
                </div>
              </div>

              {cartItems.length > 0 && (
                <button
                  type="button"
                  onClick={() => setCartItems([])}
                  className="text-xs font-bold text-rose-500 hover:text-rose-600 px-2 py-1 rounded-lg hover:bg-rose-500/10"
                >
                  Clear Cart
                </button>
              )}
            </div>

            {/* Customer Details */}
            <div className="grid grid-cols-2 gap-2">
              <div className="relative">
                <User className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={customerName}
                  onChange={(e) => setCustomerName(e.target.value)}
                  placeholder="Customer Name (opt)"
                  className={`w-full pl-8 pr-2.5 py-2 rounded-xl text-xs font-medium border outline-none ${
                    isDark
                      ? 'bg-slate-950/70 border-slate-800 text-white placeholder:text-slate-500'
                      : 'bg-slate-50 border-slate-200 text-slate-900 placeholder:text-slate-400'
                  }`}
                />
              </div>
              <div className="relative">
                <Phone className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="tel"
                  value={customerPhone}
                  onChange={(e) => setCustomerPhone(e.target.value)}
                  placeholder="Phone / Mobile"
                  className={`w-full pl-8 pr-2.5 py-2 rounded-xl text-xs font-medium border outline-none ${
                    isDark
                      ? 'bg-slate-950/70 border-slate-800 text-white placeholder:text-slate-500'
                      : 'bg-slate-50 border-slate-200 text-slate-900 placeholder:text-slate-400'
                  }`}
                />
              </div>
            </div>

            {/* Cart Items List */}
            {cartItems.length === 0 ? (
              <div
                className={`py-8 px-4 rounded-2xl border border-dashed text-center ${
                  isDark
                    ? 'border-slate-800 text-slate-400'
                    : 'border-slate-200 text-slate-500'
                }`}
              >
                <ReceiptText className="w-7 h-7 mx-auto mb-1.5 opacity-50" />
                <p className="text-xs font-bold">Bill cart is empty</p>
                <p className="text-[11px] opacity-75 mt-0.5">
                  Tap any product card on the left or add a custom item.
                </p>
              </div>
            ) : (
              <div className="max-h-64 overflow-y-auto space-y-2 pr-0.5">
                {cartItems.map((item) => (
                  <div
                    key={item.id}
                    className={`p-2.5 rounded-2xl border flex items-center justify-between gap-2 ${
                      isDark
                        ? 'bg-slate-950/60 border-slate-800/90'
                        : 'bg-slate-50/80 border-slate-200/75'
                    }`}
                  >
                    <div className="min-w-0 flex-1">
                      <p
                        className={`text-xs font-bold truncate ${
                          isDark ? 'text-slate-100' : 'text-slate-800'
                        }`}
                      >
                        {item.name}
                      </p>
                      <p className="text-[10px] text-slate-400">
                        {item.sku} • {formatPosCurrency(item.unitPrice, currencySymbol)}/{item.unit}
                        {item.taxRate > 0 ? ` (+${item.taxRate}% tax)` : ''}
                      </p>
                    </div>

                    <div className="flex items-center gap-1.5 shrink-0">
                      <button
                        type="button"
                        onClick={() => updateCartItemQuantity(item.id, -1)}
                        className={`w-6 h-6 rounded-lg flex items-center justify-center border ${
                          isDark
                            ? 'bg-slate-800 border-slate-700 text-slate-200'
                            : 'bg-white border-slate-200 text-slate-700'
                        }`}
                      >
                        <Minus className="w-3 h-3" />
                      </button>
                      <input
                        type="number"
                        step="any"
                        min="0.01"
                        value={item.quantity}
                        onChange={(e) => setCartItemQuantityDirect(item.id, e.target.value)}
                        className={`w-11 text-center text-xs font-bold py-1 rounded-lg border outline-none ${
                          isDark
                            ? 'bg-slate-900 border-slate-700 text-white'
                            : 'bg-white border-slate-200 text-slate-900'
                        }`}
                      />
                      <button
                        type="button"
                        onClick={() => updateCartItemQuantity(item.id, 1)}
                        className={`w-6 h-6 rounded-lg flex items-center justify-center border ${
                          isDark
                            ? 'bg-slate-800 border-slate-700 text-slate-200'
                            : 'bg-white border-slate-200 text-slate-700'
                        }`}
                      >
                        <Plus className="w-3 h-3" />
                      </button>
                    </div>

                    <div className="text-right shrink-0 min-w-[64px]">
                      <p
                        className={`text-xs font-extrabold ${
                          isDark ? 'text-white' : 'text-slate-900'
                        }`}
                      >
                        {formatPosCurrency(item.lineTotal, currencySymbol)}
                      </p>
                      <button
                        type="button"
                        onClick={() => removeCartItem(item.id)}
                        className="text-[10px] text-rose-500 hover:underline"
                      >
                        Remove
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}

            {/* Discount & Additional Bill Tax Controls */}
            <div className="grid grid-cols-2 gap-2 pt-1">
              <div>
                <div className="flex items-center justify-between mb-1">
                  <label className="text-[11px] font-bold text-slate-400">Discount</label>
                  <div className="inline-flex rounded-lg overflow-hidden border border-slate-500/20 text-[10px] font-bold">
                    <button
                      type="button"
                      onClick={() => setDiscountType('percent')}
                      className={`px-1.5 py-0.5 ${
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
                      className={`px-1.5 py-0.5 ${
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
                  min="0"
                  step="any"
                  value={discountValue}
                  onChange={(e) => setDiscountValue(e.target.value)}
                  placeholder={discountType === 'percent' ? '0 %' : `0.00`}
                  className={`w-full px-3 py-2 rounded-xl text-xs font-bold border outline-none ${
                    isDark
                      ? 'bg-slate-950/70 border-slate-800 text-white'
                      : 'bg-slate-50 border-slate-200 text-slate-900'
                  }`}
                />
              </div>

              <div>
                <label className="block text-[11px] font-bold text-slate-400 mb-1">
                  Extra Bill Tax (%)
                </label>
                <input
                  type="number"
                  min="0"
                  max="100"
                  step="any"
                  value={billTaxRate}
                  onChange={(e) => setBillTaxRate(e.target.value)}
                  placeholder={
                    businessProfile.enableItemTax ? 'Per-item tax active' : 'e.g. 5 or 18'
                  }
                  className={`w-full px-3 py-2 rounded-xl text-xs font-bold border outline-none ${
                    isDark
                      ? 'bg-slate-950/70 border-slate-800 text-white'
                      : 'bg-slate-50 border-slate-200 text-slate-900'
                  }`}
                />
              </div>
            </div>

            {/* Payment Mode Selector */}
            <div>
              <label className="block text-[11px] font-bold text-slate-400 mb-1.5">
                Payment Mode
              </label>
              <div className="grid grid-cols-5 gap-1.5">
                {PAYMENT_MODES.map(({ id, label, Icon }) => {
                  const active = paymentMode === id;
                  return (
                    <button
                      key={id}
                      type="button"
                      onClick={() => setPaymentMode(id)}
                      className={`py-2 px-1 rounded-xl border text-[11px] font-bold flex flex-col items-center gap-1 transition-all ${
                        active
                          ? 'bg-blue-600 border-blue-600 text-white shadow-xs'
                          : isDark
                            ? 'bg-slate-950/60 border-slate-800 text-slate-300 hover:bg-slate-800'
                            : 'bg-slate-50 border-slate-200 text-slate-700 hover:bg-slate-100'
                      }`}
                    >
                      <Icon className="w-3.5 h-3.5" />
                      <span className="truncate max-w-full">{label}</span>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Conditional Cash Tendered / Change Due Calculator */}
            {paymentMode === 'cash' && cartItems.length > 0 && (
              <div className="grid grid-cols-2 gap-2 items-center">
                <div>
                  <label className="block text-[10px] font-bold text-slate-400 mb-1">
                    Cash Received ({currencySymbol})
                  </label>
                  <input
                    type="number"
                    min="0"
                    step="any"
                    value={cashTendered}
                    onChange={(e) => setCashTendered(e.target.value)}
                    placeholder={billSummary.grandTotal.toFixed(2)}
                    className={`w-full px-2.5 py-1.5 rounded-xl text-xs font-bold border outline-none ${
                      isDark
                        ? 'bg-slate-950/70 border-slate-800 text-white'
                        : 'bg-slate-50 border-slate-200 text-slate-900'
                    }`}
                  />
                </div>
                <div
                  className={`p-2 rounded-xl border ${
                    isDark
                      ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-300'
                      : 'bg-emerald-50 border-emerald-200 text-emerald-800'
                  }`}
                >
                  <p className="text-[10px] font-bold uppercase">Change to Return</p>
                  <p className="text-sm font-extrabold">
                    {formatPosCurrency(billSummary.changeDue, currencySymbol)}
                  </p>
                </div>
              </div>
            )}

            {/* Conditional Split Payment Inputs */}
            {paymentMode === 'split' && cartItems.length > 0 && (
              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="block text-[10px] font-bold text-slate-400 mb-1">
                    Cash Portion ({currencySymbol})
                  </label>
                  <input
                    type="number"
                    min="0"
                    step="any"
                    value={splitCashAmount}
                    onChange={(e) => {
                      setSplitCashAmount(e.target.value);
                      const cashVal = parseFloat(e.target.value) || 0;
                      setSplitDigitalAmount(
                        Math.max(0, billSummary.grandTotal - cashVal).toFixed(2)
                      );
                    }}
                    placeholder="0.00"
                    className={`w-full px-2.5 py-1.5 rounded-xl text-xs font-bold border outline-none ${
                      isDark
                        ? 'bg-slate-950/70 border-slate-800 text-white'
                        : 'bg-slate-50 border-slate-200 text-slate-900'
                    }`}
                  />
                </div>
                <div>
                  <label className="block text-[10px] font-bold text-slate-400 mb-1">
                    UPI / Card Portion ({currencySymbol})
                  </label>
                  <input
                    type="number"
                    min="0"
                    step="any"
                    value={splitDigitalAmount}
                    onChange={(e) => setSplitDigitalAmount(e.target.value)}
                    placeholder={billSummary.grandTotal.toFixed(2)}
                    className={`w-full px-2.5 py-1.5 rounded-xl text-xs font-bold border outline-none ${
                      isDark
                        ? 'bg-slate-950/70 border-slate-800 text-white'
                        : 'bg-slate-50 border-slate-200 text-slate-900'
                    }`}
                  />
                </div>
              </div>
            )}

            {/* Totals Breakdown Box */}
            <div
              className={`p-3.5 rounded-2xl border space-y-1.5 ${
                isDark
                  ? 'bg-slate-950/80 border-slate-800'
                  : 'bg-slate-50/90 border-slate-200/80'
              }`}
            >
              <div className="flex justify-between text-xs text-slate-400">
                <span>Subtotal</span>
                <span className={isDark ? 'text-slate-200 font-semibold' : 'text-slate-700 font-semibold'}>
                  {formatPosCurrency(billSummary.subtotal, currencySymbol)}
                </span>
              </div>
              <div className="flex justify-between text-xs text-slate-400">
                <span>Discount</span>
                <span className="text-emerald-500 font-semibold">
                  -{formatPosCurrency(billSummary.discountAmount, currencySymbol)}
                </span>
              </div>
              <div className="flex justify-between text-xs text-slate-400">
                <span>Tax / GST</span>
                <span className={isDark ? 'text-slate-200 font-semibold' : 'text-slate-700 font-semibold'}>
                  +{formatPosCurrency(billSummary.taxAmount, currencySymbol)}
                </span>
              </div>
              <div className="flex justify-between items-baseline pt-2 border-t border-slate-500/15">
                <span
                  className={`text-xs font-extrabold uppercase tracking-wider ${
                    isDark ? 'text-slate-300' : 'text-slate-700'
                  }`}
                >
                  Grand Total
                </span>
                <span className="text-xl font-black text-blue-600 dark:text-blue-400">
                  {formatPosCurrency(billSummary.grandTotal, currencySymbol)}
                </span>
              </div>
            </div>

            {/* Checkout Action Buttons */}
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                disabled={cartItems.length === 0}
                onClick={() => void handleCheckout(false)}
                className={`py-3 px-3 rounded-2xl text-xs font-extrabold border flex items-center justify-center gap-1.5 transition-all active:scale-95 disabled:opacity-45 ${
                  isDark
                    ? 'bg-slate-800 border-slate-700 text-white hover:bg-slate-700'
                    : 'bg-slate-100 border-slate-200 text-slate-800 hover:bg-slate-200'
                }`}
              >
                <Check className="w-4 h-4 text-emerald-500" />
                <span>Save Bill</span>
              </button>
              <button
                type="button"
                disabled={cartItems.length === 0}
                onClick={() => void handleCheckout(true)}
                className="py-3 px-3 rounded-2xl text-xs font-extrabold bg-blue-600 hover:bg-blue-700 text-white shadow-md shadow-blue-600/25 flex items-center justify-center gap-1.5 transition-all active:scale-95 disabled:opacity-45"
              >
                <Printer className="w-4 h-4" />
                <span>Save &amp; Print</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ===================================================================== */}
      {/* 2. PRODUCT CATALOG & SKU INVENTORY MANAGEMENT                         */}
      {/* ===================================================================== */}
      {subTab === 'inventory' && (
        <div className="space-y-3.5">
          {/* Low Stock Alert Banner */}
          {(lowStockProducts.length > 0 || outOfStockProducts.length > 0) && (
            <div
              className={`p-3.5 rounded-2xl border flex flex-wrap items-center justify-between gap-2 ${
                outOfStockProducts.length > 0
                  ? isDark
                    ? 'bg-rose-950/35 border-rose-500/40 text-rose-200'
                    : 'bg-rose-50 border-rose-200 text-rose-800'
                  : isDark
                    ? 'bg-amber-950/35 border-amber-500/40 text-amber-200'
                    : 'bg-amber-50 border-amber-200 text-amber-800'
              }`}
            >
              <div className="flex items-center gap-2.5">
                <AlertTriangle className="w-4 h-4 shrink-0" />
                <div className="text-xs">
                  <span className="font-extrabold">Inventory Alert: </span>
                  <span>
                    {outOfStockProducts.length} SKU(s) out of stock, {lowStockProducts.length}{' '}
                    SKU(s) below low-stock threshold.
                  </span>
                </div>
              </div>
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => setInventoryStockFilter('low')}
                  className="px-2.5 py-1 rounded-lg text-[11px] font-bold bg-black/10 hover:bg-black/20"
                >
                  View Low Stock
                </button>
                <button
                  type="button"
                  onClick={() => setInventoryStockFilter('all')}
                  className="px-2.5 py-1 rounded-lg text-[11px] font-bold bg-black/10 hover:bg-black/20"
                >
                  Show All
                </button>
              </div>
            </div>
          )}

          {/* Inventory Search, Filter & Add SKU Controls */}
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="relative flex-1 min-w-[210px]">
              <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={inventorySearch}
                onChange={(e) => setInventorySearch(e.target.value)}
                placeholder="Filter catalog by SKU, product name, category..."
                className={`w-full pl-10 pr-4 py-2.5 rounded-2xl text-xs sm:text-sm font-medium border outline-none ${
                  isDark
                    ? 'bg-slate-900 border-slate-800 text-white placeholder:text-slate-500'
                    : 'bg-white border-slate-200 text-slate-900 placeholder:text-slate-400'
                }`}
              />
            </div>

            <div className="flex items-center gap-1.5">
              {(
                [
                  { id: 'all', label: `All (${products.length})` },
                  { id: 'low', label: `Low (${lowStockProducts.length})` },
                  { id: 'out', label: `Out (${outOfStockProducts.length})` },
                ] as const
              ).map((f) => (
                <button
                  key={f.id}
                  type="button"
                  onClick={() => setInventoryStockFilter(f.id)}
                  className={`px-3 py-2 rounded-xl text-xs font-bold border transition-all ${
                    inventoryStockFilter === f.id
                      ? 'bg-blue-600 border-blue-600 text-white'
                      : isDark
                        ? 'bg-slate-900 border-slate-800 text-slate-300'
                        : 'bg-white border-slate-200 text-slate-600'
                  }`}
                >
                  {f.label}
                </button>
              ))}

              <button
                type="button"
                onClick={openAddProductModal}
                className="px-3.5 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-extrabold flex items-center gap-1.5 shadow-sm"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>Add SKU</span>
              </button>
            </div>
          </div>

          {/* SKU Product List */}
          <div className="space-y-2">
            {filteredInventoryProducts.map((prod) => {
              const isOut = prod.stockQty <= 0;
              const isLow = !isOut && prod.stockQty <= prod.lowStockThreshold;
              return (
                <div
                  key={prod.id}
                  className={`p-3.5 rounded-2xl border flex flex-wrap sm:flex-nowrap items-center justify-between gap-3 transition-all ${
                    isDark
                      ? 'bg-slate-900/85 border-slate-800'
                      : 'bg-white border-slate-200/85 shadow-2xs'
                  }`}
                >
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center flex-wrap gap-1.5 mb-1">
                      <span
                        className={`text-[10px] font-mono font-extrabold px-2 py-0.5 rounded-md ${
                          isDark
                            ? 'bg-slate-800 text-blue-300'
                            : 'bg-blue-50 text-blue-700'
                        }`}
                      >
                        {prod.sku}
                      </span>
                      <span
                        className={`text-[10px] font-bold px-2 py-0.5 rounded-md ${
                          isDark
                            ? 'bg-slate-800 text-slate-300'
                            : 'bg-slate-100 text-slate-600'
                        }`}
                      >
                        {prod.category}
                      </span>
                      <span
                        className={`text-[10px] font-extrabold px-2 py-0.5 rounded-md ${
                          isOut
                            ? isDark
                              ? 'bg-rose-500/20 text-rose-300'
                              : 'bg-rose-100 text-rose-700'
                            : isLow
                              ? isDark
                                ? 'bg-amber-500/20 text-amber-300'
                                : 'bg-amber-100 text-amber-700'
                              : isDark
                                ? 'bg-emerald-500/15 text-emerald-300'
                                : 'bg-emerald-50 text-emerald-700'
                        }`}
                      >
                        {isOut
                          ? 'OUT OF STOCK'
                          : isLow
                            ? `LOW STOCK (Alert ≤ ${prod.lowStockThreshold})`
                            : 'IN STOCK'}
                      </span>
                    </div>

                    <p
                      className={`text-sm font-extrabold truncate ${
                        isDark ? 'text-white' : 'text-slate-900'
                      }`}
                    >
                      {prod.name}
                    </p>
                    <p className="text-xs text-slate-400 mt-0.5">
                      Selling:{' '}
                      <strong className={isDark ? 'text-slate-200' : 'text-slate-700'}>
                        {formatPosCurrency(prod.price, currencySymbol)}
                      </strong>{' '}
                      • Cost: {formatPosCurrency(prod.costPrice, currencySymbol)} • Tax:{' '}
                      {prod.taxRate}%
                    </p>
                  </div>

                  {/* Quick Stock Stepper & Actions */}
                  <div className="flex items-center gap-2 shrink-0">
                    <div
                      className={`flex items-center gap-1 p-1 rounded-xl border ${
                        isDark
                          ? 'bg-slate-950/70 border-slate-800'
                          : 'bg-slate-50 border-slate-200'
                      }`}
                    >
                      <button
                        type="button"
                        onClick={() => void handleQuickAdjustStock(prod, -1)}
                        title="Decrease stock by 1"
                        className={`w-7 h-7 rounded-lg flex items-center justify-center ${
                          isDark
                            ? 'hover:bg-slate-800 text-slate-300'
                            : 'hover:bg-white text-slate-700'
                        }`}
                      >
                        <Minus className="w-3.5 h-3.5" />
                      </button>
                      <div className="px-2 text-center min-w-[54px]">
                        <p
                          className={`text-xs font-extrabold ${
                            isOut
                              ? 'text-rose-500'
                              : isLow
                                ? 'text-amber-500'
                                : isDark
                                  ? 'text-white'
                                  : 'text-slate-900'
                          }`}
                        >
                          {prod.stockQty}
                        </p>
                        <p className="text-[9px] text-slate-400 uppercase">{prod.unit}</p>
                      </div>
                      <button
                        type="button"
                        onClick={() => void handleQuickAdjustStock(prod, 1)}
                        title="Increase stock by 1"
                        className={`w-7 h-7 rounded-lg flex items-center justify-center ${
                          isDark
                            ? 'hover:bg-slate-800 text-slate-300'
                            : 'hover:bg-white text-slate-700'
                        }`}
                      >
                        <Plus className="w-3.5 h-3.5" />
                      </button>
                    </div>

                    <button
                      type="button"
                      onClick={() => openEditProductModal(prod)}
                      aria-label={`Edit ${prod.name}`}
                      className={`p-2 rounded-xl border ${
                        isDark
                          ? 'bg-slate-800 border-slate-700 text-slate-200 hover:bg-slate-700'
                          : 'bg-slate-100 border-slate-200 text-slate-700 hover:bg-slate-200'
                      }`}
                    >
                      <Edit3 className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => void handleDeleteProduct(prod)}
                      aria-label={`Delete ${prod.name}`}
                      className={`p-2 rounded-xl border ${
                        isDark
                          ? 'bg-rose-950/30 border-rose-500/30 text-rose-300 hover:bg-rose-900/40'
                          : 'bg-rose-50 border-rose-200 text-rose-600 hover:bg-rose-100'
                      }`}
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* ===================================================================== */}
      {/* 3. SAVED INVOICES & THERMAL PRINTER RECEIPTS                          */}
      {/* ===================================================================== */}
      {subTab === 'invoices' && (
        <div className="space-y-3.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="relative flex-1 min-w-[220px]">
              <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={invoiceSearch}
                onChange={(e) => setInvoiceSearch(e.target.value)}
                placeholder="Search by invoice #, customer name, phone, or SKU..."
                className={`w-full pl-10 pr-4 py-2.5 rounded-2xl text-xs sm:text-sm font-medium border outline-none ${
                  isDark
                    ? 'bg-slate-900 border-slate-800 text-white placeholder:text-slate-500'
                    : 'bg-white border-slate-200 text-slate-900 placeholder:text-slate-400'
                }`}
              />
            </div>

            <div className="flex items-center gap-1 overflow-x-auto no-scrollbar">
              {(['all', 'cash', 'upi', 'card', 'bank', 'split'] as const).map((m) => (
                <button
                  key={m}
                  type="button"
                  onClick={() => setInvoiceModeFilter(m)}
                  className={`px-3 py-2 rounded-xl text-xs font-bold uppercase border transition-all ${
                    invoiceModeFilter === m
                      ? 'bg-blue-600 border-blue-600 text-white'
                      : isDark
                        ? 'bg-slate-900 border-slate-800 text-slate-300'
                        : 'bg-white border-slate-200 text-slate-600'
                  }`}
                >
                  {m}
                </button>
              ))}
            </div>
          </div>

          {filteredInvoices.length === 0 ? (
            <div
              className={`p-10 rounded-3xl border text-center ${
                isDark
                  ? 'bg-slate-900/60 border-slate-800 text-slate-300'
                  : 'bg-white border-slate-200 text-slate-600'
              }`}
            >
              <Printer className="w-8 h-8 mx-auto mb-2 text-blue-500 opacity-80" />
              <p className="text-sm font-bold">No invoices recorded yet</p>
              <p className="text-xs opacity-75 mt-1">
                Complete a sale on the Billing screen to generate thermal &amp; A4 invoices.
              </p>
            </div>
          ) : (
            <div className="space-y-2">
              {filteredInvoices.map((inv) => (
                <div
                  key={inv.id}
                  onClick={() => setActiveInvoicePreview(inv)}
                  role="button"
                  tabIndex={0}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') setActiveInvoicePreview(inv);
                  }}
                  className={`p-3.5 rounded-2xl border flex flex-wrap items-center justify-between gap-3 cursor-pointer transition-all ${
                    isDark
                      ? 'bg-slate-900/85 border-slate-800 hover:border-blue-500/50'
                      : 'bg-white border-slate-200/85 hover:border-blue-300 shadow-2xs'
                  }`}
                >
                  <div className="min-w-0">
                    <div className="flex items-center gap-2 mb-1">
                      <span
                        className={`text-xs font-mono font-extrabold ${
                          isDark ? 'text-blue-400' : 'text-blue-600'
                        }`}
                      >
                        {inv.invoiceNumber}
                      </span>
                      <span
                        className={`text-[10px] font-bold uppercase px-2 py-0.5 rounded-md ${
                          isDark
                            ? 'bg-slate-800 text-slate-300'
                            : 'bg-slate-100 text-slate-700'
                        }`}
                      >
                        {inv.paymentMode}
                      </span>
                      <span className="text-[10px] text-emerald-500 font-bold">
                        ● {inv.status.toUpperCase()}
                      </span>
                    </div>
                    <p
                      className={`text-xs font-bold ${
                        isDark ? 'text-slate-200' : 'text-slate-800'
                      }`}
                    >
                      {inv.customerName || 'Walk-in Customer'}
                      {inv.customerPhone ? ` (${inv.customerPhone})` : ''} • {inv.items.length} item(s)
                    </p>
                    <p className="text-[11px] text-slate-400">
                      {new Date(inv.createdAt).toLocaleString()}
                    </p>
                  </div>

                  <div
                    className="flex items-center gap-2"
                    onClick={(e) => e.stopPropagation()}
                  >
                    <div className="text-right mr-1">
                      <p
                        className={`text-sm font-black ${
                          isDark ? 'text-white' : 'text-slate-900'
                        }`}
                      >
                        {formatPosCurrency(inv.grandTotal, currencySymbol)}
                      </p>
                      {inv.taxAmount > 0 && (
                        <p className="text-[10px] text-slate-400">
                          incl. {formatPosCurrency(inv.taxAmount, currencySymbol)} tax
                        </p>
                      )}
                    </div>

                    <button
                      type="button"
                      onClick={() =>
                        printPosInvoice(
                          inv,
                          businessProfile,
                          businessProfile.preferredPrintWidth || '80mm'
                        )
                      }
                      title="Print Thermal Receipt"
                      className="p-2 rounded-xl bg-blue-600 text-white hover:bg-blue-700"
                    >
                      <Printer className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        downloadPosInvoicePdf(
                          inv,
                          businessProfile,
                          businessProfile.preferredPrintWidth || '80mm'
                        )
                      }
                      title="Download PDF"
                      className={`p-2 rounded-xl border ${
                        isDark
                          ? 'bg-slate-800 border-slate-700 text-slate-200'
                          : 'bg-slate-100 border-slate-200 text-slate-700'
                      }`}
                    >
                      <Download className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => void handleShareInvoice(inv)}
                      title="Share Invoice"
                      className={`p-2 rounded-xl border ${
                        isDark
                          ? 'bg-slate-800 border-slate-700 text-slate-200'
                          : 'bg-slate-100 border-slate-200 text-slate-700'
                      }`}
                    >
                      <Share2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* ===================================================================== */}
      {/* 4. DAILY SALES & INVENTORY REPORTS                                    */}
      {/* ===================================================================== */}
      {subTab === 'reports' && (
        <div className="space-y-4">
          {/* Date Period Filter & Export Buttons */}
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="inline-flex p-1 rounded-2xl border bg-slate-500/10 border-slate-500/15">
              {(
                [
                  { id: 'today', label: 'Today' },
                  { id: '7days', label: 'Last 7 Days' },
                  { id: 'month', label: 'This Month' },
                  { id: 'all', label: 'All Time' },
                ] as const
              ).map((r) => (
                <button
                  key={r.id}
                  type="button"
                  onClick={() => setReportRange(r.id)}
                  className={`px-3 py-1.5 rounded-xl text-xs font-bold transition-all ${
                    reportRange === r.id
                      ? 'bg-blue-600 text-white shadow-xs'
                      : isDark
                        ? 'text-slate-300 hover:text-white'
                        : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {r.label}
                </button>
              ))}
            </div>

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={handleExportSalesCsv}
                className={`px-3 py-2 rounded-xl text-xs font-bold border flex items-center gap-1.5 ${
                  isDark
                    ? 'bg-slate-900 border-slate-800 text-slate-200 hover:bg-slate-800'
                    : 'bg-white border-slate-200 text-slate-700 hover:bg-slate-50'
                }`}
              >
                <FileSpreadsheet className="w-3.5 h-3.5 text-emerald-500" />
                <span>Sales CSV</span>
              </button>
              <button
                type="button"
                onClick={handleExportInventoryCsv}
                className={`px-3 py-2 rounded-xl text-xs font-bold border flex items-center gap-1.5 ${
                  isDark
                    ? 'bg-slate-900 border-slate-800 text-slate-200 hover:bg-slate-800'
                    : 'bg-white border-slate-200 text-slate-700 hover:bg-slate-50'
                }`}
              >
                <Download className="w-3.5 h-3.5 text-blue-500" />
                <span>Inventory CSV</span>
              </button>
            </div>
          </div>

          {/* KPI Metric Cards */}
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
            {[
              {
                label: 'Total Revenue',
                value: formatPosCurrency(reportsData.totalRevenue, currencySymbol),
                sub: `${reportsData.scopedInvoices.length} paid bills`,
                accent: 'text-blue-500',
              },
              {
                label: 'Tax Collected',
                value: formatPosCurrency(reportsData.totalTax, currencySymbol),
                sub: `Discounts: ${formatPosCurrency(reportsData.totalDiscount, currencySymbol)}`,
                accent: 'text-emerald-500',
              },
              {
                label: 'Items Sold',
                value: `${reportsData.totalItemsSold}`,
                sub: `Avg Bill: ${formatPosCurrency(reportsData.avgOrderValue, currencySymbol)}`,
                accent: 'text-purple-500',
              },
              {
                label: 'Stock Valuation',
                value: formatPosCurrency(reportsData.totalRetailValue, currencySymbol),
                sub: `Est. Margin: ${formatPosCurrency(reportsData.estimatedMargin, currencySymbol)}`,
                accent: 'text-amber-500',
              },
            ].map((card) => (
              <div
                key={card.label}
                className={`p-3.5 rounded-2xl border ${
                  isDark
                    ? 'bg-slate-900/85 border-slate-800'
                    : 'bg-white border-slate-200/85 shadow-2xs'
                }`}
              >
                <p className="text-[11px] font-bold text-slate-400">{card.label}</p>
                <p className={`text-base sm:text-lg font-black mt-1 ${card.accent}`}>
                  {card.value}
                </p>
                <p className="text-[10px] text-slate-400 mt-0.5">{card.sub}</p>
              </div>
            ))}
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            {/* Payment Mode Breakdown */}
            <div
              className={`p-4 rounded-3xl border space-y-3 ${
                isDark
                  ? 'bg-slate-900/85 border-slate-800'
                  : 'bg-white border-slate-200/85'
              }`}
            >
              <div className="flex items-center justify-between">
                <h3
                  className={`text-sm font-extrabold flex items-center gap-2 ${
                    isDark ? 'text-white' : 'text-slate-900'
                  }`}
                >
                  <TrendingUp className="w-4 h-4 text-blue-500" />
                  <span>Sales by Payment Mode</span>
                </h3>
                <span className="text-[11px] text-slate-400">
                  {reportsData.scopedInvoices.length} Transactions
                </span>
              </div>

              <div className="space-y-2.5">
                {PAYMENT_MODES.map(({ id, label, Icon }) => {
                  const stat = reportsData.byPaymentMode[id];
                  const pct =
                    reportsData.totalRevenue > 0
                      ? Math.min(100, (stat.total / reportsData.totalRevenue) * 100)
                      : 0;
                  return (
                    <div key={id} className="space-y-1">
                      <div className="flex items-center justify-between text-xs">
                        <span className="font-bold flex items-center gap-1.5">
                          <Icon className="w-3.5 h-3.5 text-blue-500" />
                          <span>{label}</span>
                          <span className="text-[10px] text-slate-400">({stat.count})</span>
                        </span>
                        <span className="font-extrabold">
                          {formatPosCurrency(stat.total, currencySymbol)} ({pct.toFixed(0)}%)
                        </span>
                      </div>
                      <div
                        className={`w-full h-2 rounded-full overflow-hidden ${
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

            {/* Top Selling SKUs */}
            <div
              className={`p-4 rounded-3xl border space-y-3 ${
                isDark
                  ? 'bg-slate-900/85 border-slate-800'
                  : 'bg-white border-slate-200/85'
              }`}
            >
              <div className="flex items-center justify-between">
                <h3
                  className={`text-sm font-extrabold flex items-center gap-2 ${
                    isDark ? 'text-white' : 'text-slate-900'
                  }`}
                >
                  <Layers className="w-4 h-4 text-emerald-500" />
                  <span>Top-Selling Products (SKUs)</span>
                </h3>
              </div>

              {reportsData.topProducts.length === 0 ? (
                <p className="text-xs text-slate-400 py-6 text-center">
                  No sales recorded in the selected period.
                </p>
              ) : (
                <div className="space-y-2">
                  {reportsData.topProducts.map((tp, index) => (
                    <div
                      key={tp.sku + tp.name}
                      className={`p-2.5 rounded-xl border flex items-center justify-between text-xs ${
                        isDark
                          ? 'bg-slate-950/60 border-slate-800'
                          : 'bg-slate-50 border-slate-200/70'
                      }`}
                    >
                      <div className="min-w-0 pr-2">
                        <p className="font-bold truncate">
                          #{index + 1} {tp.name}
                        </p>
                        <p className="text-[10px] text-slate-400">
                          {tp.sku} • Qty Sold: {tp.qtySold}
                        </p>
                      </div>
                      <span className="font-extrabold text-blue-500 shrink-0">
                        {formatPosCurrency(tp.revenue, currencySymbol)}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>

          {/* Inventory Health & Valuation Summary */}
          <div
            className={`p-4 rounded-3xl border space-y-3 ${
              isDark
                ? 'bg-slate-900/85 border-slate-800'
                : 'bg-white border-slate-200/85'
            }`}
          >
            <div className="flex items-center justify-between">
              <h3
                className={`text-sm font-extrabold flex items-center gap-2 ${
                  isDark ? 'text-white' : 'text-slate-900'
                }`}
              >
                <Box className="w-4 h-4 text-amber-500" />
                <span>Inventory Stock Health &amp; Replenishment Report</span>
              </h3>
              <span className="text-xs font-bold text-slate-400">
                {reportsData.totalStockUnits} total units across {products.length} SKUs
              </span>
            </div>

            {lowStockProducts.length === 0 && outOfStockProducts.length === 0 ? (
              <div className="p-4 rounded-2xl bg-emerald-500/10 border border-emerald-500/25 text-xs text-emerald-500 font-bold flex items-center gap-2">
                <CheckCircle2 className="w-4 h-4" />
                <span>All catalog SKUs are well-stocked above their alert thresholds.</span>
              </div>
            ) : (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                {[...outOfStockProducts, ...lowStockProducts].map((p) => (
                  <div
                    key={p.id}
                    className={`p-2.5 rounded-xl border flex items-center justify-between gap-2 ${
                      p.stockQty <= 0
                        ? isDark
                          ? 'bg-rose-950/30 border-rose-500/35'
                          : 'bg-rose-50 border-rose-200'
                        : isDark
                          ? 'bg-amber-950/30 border-amber-500/35'
                          : 'bg-amber-50 border-amber-200'
                    }`}
                  >
                    <div className="min-w-0">
                      <p className="text-xs font-bold truncate">{p.name}</p>
                      <p className="text-[10px] opacity-75">
                        {p.sku} • Remaining: <strong>{p.stockQty}</strong> / Alert at{' '}
                        {p.lowStockThreshold} {p.unit}
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => void handleQuickAdjustStock(p, 10)}
                      className="px-2.5 py-1 rounded-lg bg-blue-600 text-white text-[11px] font-bold shrink-0 hover:bg-blue-700"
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

      {/* ===================================================================== */}
      {/* MODAL 1: ADD / EDIT PRODUCT SKU                                       */}
      {/* ===================================================================== */}
      {isProductModalOpen && (
        <div
          className="fixed inset-0 z-[100] flex items-center justify-center p-4 bg-slate-950/60 backdrop-blur-md"
          onClick={() => setIsProductModalOpen(false)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className={`w-full max-w-md rounded-3xl border p-5 space-y-4 max-h-[90vh] overflow-y-auto ${
              isDark
                ? 'bg-slate-900 border-slate-800 text-white'
                : 'bg-white border-slate-200 text-slate-900 shadow-2xl'
            }`}
          >
            <div className="flex items-center justify-between">
              <h3 className="text-base font-extrabold">
                {editingProduct ? `Edit SKU (${editingProduct.sku})` : 'Add New Product SKU'}
              </h3>
              <button
                type="button"
                onClick={() => setIsProductModalOpen(false)}
                className="p-1.5 rounded-xl hover:bg-slate-500/10"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={(e) => void handleSaveProductForm(e)} className="space-y-3">
              <div className="grid grid-cols-2 gap-2.5">
                <div>
                  <label className="block text-[11px] font-bold text-slate-400 mb-1">
                    SKU Code *
                  </label>
                  <input
                    type="text"
                    required
                    value={formSku}
                    onChange={(e) => setFormSku(e.target.value.toUpperCase())}
                    placeholder="SKU-1009"
                    className={`w-full px-3 py-2 rounded-xl text-xs font-mono font-bold border outline-none ${
                      isDark
                        ? 'bg-slate-950 border-slate-800 text-white'
                        : 'bg-slate-50 border-slate-200 text-slate-900'
                    }`}
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-bold text-slate-400 mb-1">
                    Category
                  </label>
                  <input
                    type="text"
                    value={formCategory}
                    onChange={(e) => setFormCategory(e.target.value)}
                    placeholder="Grocery, Electronics..."
                    className={`w-full px-3 py-2 rounded-xl text-xs font-medium border outline-none ${
                      isDark
                        ? 'bg-slate-950 border-slate-800 text-white'
                        : 'bg-slate-50 border-slate-200 text-slate-900'
                    }`}
                  />
                </div>
              </div>

              <div>
                <label className="block text-[11px] font-bold text-slate-400 mb-1">
                  Product Name *
                </label>
                <input
                  type="text"
                  required
                  value={formName}
                  onChange={(e) => setFormName(e.target.value)}
                  placeholder="Enter product name"
                  className={`w-full px-3 py-2 rounded-xl text-xs font-medium border outline-none ${
                    isDark
                      ? 'bg-slate-950 border-slate-800 text-white'
                      : 'bg-slate-50 border-slate-200 text-slate-900'
                  }`}
                />
              </div>

              <div className="grid grid-cols-3 gap-2">
                <div>
                  <label className="block text-[11px] font-bold text-slate-400 mb-1">
                    Selling Price ({currencySymbol}) *
                  </label>
                  <input
                    type="number"
                    step="any"
                    min="0"
                    required
                    value={formPrice}
                    onChange={(e) => setFormPrice(e.target.value)}
                    placeholder="0.00"
                    className={`w-full px-3 py-2 rounded-xl text-xs font-bold border outline-none ${
                      isDark
                        ? 'bg-slate-950 border-slate-800 text-white'
                        : 'bg-slate-50 border-slate-200 text-slate-900'
                    }`}
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-bold text-slate-400 mb-1">
                    Cost Price ({currencySymbol})
                  </label>
                  <input
                    type="number"
                    step="any"
                    min="0"
                    value={formCostPrice}
                    onChange={(e) => setFormCostPrice(e.target.value)}
                    placeholder="0.00"
                    className={`w-full px-3 py-2 rounded-xl text-xs font-bold border outline-none ${
                      isDark
                        ? 'bg-slate-950 border-slate-800 text-white'
                        : 'bg-slate-50 border-slate-200 text-slate-900'
                    }`}
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-bold text-slate-400 mb-1">
                    Tax / GST (%)
                  </label>
                  <input
                    type="number"
                    step="any"
                    min="0"
                    max="100"
                    value={formTaxRate}
                    onChange={(e) => setFormTaxRate(e.target.value)}
                    placeholder="5"
                    className={`w-full px-3 py-2 rounded-xl text-xs font-bold border outline-none ${
                      isDark
                        ? 'bg-slate-950 border-slate-800 text-white'
                        : 'bg-slate-50 border-slate-200 text-slate-900'
                    }`}
                  />
                </div>
              </div>

              <div className="grid grid-cols-3 gap-2">
                <div>
                  <label className="block text-[11px] font-bold text-slate-400 mb-1">
                    Current Stock
                  </label>
                  <input
                    type="number"
                    step="any"
                    value={formStockQty}
                    onChange={(e) => setFormStockQty(e.target.value)}
                    className={`w-full px-3 py-2 rounded-xl text-xs font-bold border outline-none ${
                      isDark
                        ? 'bg-slate-950 border-slate-800 text-white'
                        : 'bg-slate-50 border-slate-200 text-slate-900'
                    }`}
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-bold text-slate-400 mb-1">
                    Low-Stock Alert
                  </label>
                  <input
                    type="number"
                    step="any"
                    min="0"
                    value={formLowStockThreshold}
                    onChange={(e) => setFormLowStockThreshold(e.target.value)}
                    className={`w-full px-3 py-2 rounded-xl text-xs font-bold border outline-none ${
                      isDark
                        ? 'bg-slate-950 border-slate-800 text-white'
                        : 'bg-slate-50 border-slate-200 text-slate-900'
                    }`}
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-bold text-slate-400 mb-1">
                    Unit
                  </label>
                  <select
                    value={formUnit}
                    onChange={(e) => setFormUnit(e.target.value)}
                    className={`w-full px-2.5 py-2 rounded-xl text-xs font-bold border outline-none ${
                      isDark
                        ? 'bg-slate-950 border-slate-800 text-white'
                        : 'bg-slate-50 border-slate-200 text-slate-900'
                    }`}
                  >
                    {UNIT_OPTIONS.map((u) => (
                      <option key={u} value={u}>
                        {u}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="flex items-center justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setIsProductModalOpen(false)}
                  className="px-4 py-2.5 rounded-xl text-xs font-bold border border-slate-500/20"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="px-5 py-2.5 rounded-xl text-xs font-extrabold bg-blue-600 hover:bg-blue-700 text-white"
                >
                  {editingProduct ? 'Update SKU' : 'Save SKU to Cloud'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* ===================================================================== */}
      {/* MODAL 2: QUICK CUSTOM LINE ITEM                                       */}
      {/* ===================================================================== */}
      {showCustomItemModal && (
        <div
          className="fixed inset-0 z-[100] flex items-center justify-center p-4 bg-slate-950/60 backdrop-blur-md"
          onClick={() => setShowCustomItemModal(false)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className={`w-full max-w-sm rounded-3xl border p-5 space-y-3.5 ${
              isDark
                ? 'bg-slate-900 border-slate-800 text-white'
                : 'bg-white border-slate-200 text-slate-900 shadow-2xl'
            }`}
          >
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-extrabold">Add Custom Bill Item</h3>
              <button
                type="button"
                onClick={() => setShowCustomItemModal(false)}
                className="p-1 rounded-lg hover:bg-slate-500/10"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <form onSubmit={handleAddCustomLineItem} className="space-y-3">
              <div>
                <label className="block text-[11px] font-bold text-slate-400 mb-1">
                  Item Description *
                </label>
                <input
                  type="text"
                  required
                  value={customItemName}
                  onChange={(e) => setCustomItemName(e.target.value)}
                  placeholder="e.g. Delivery Charge / Custom Service"
                  className={`w-full px-3 py-2 rounded-xl text-xs font-medium border outline-none ${
                    isDark
                      ? 'bg-slate-950 border-slate-800 text-white'
                      : 'bg-slate-50 border-slate-200 text-slate-900'
                  }`}
                />
              </div>
              <div className="grid grid-cols-3 gap-2">
                <div>
                  <label className="block text-[11px] font-bold text-slate-400 mb-1">
                    Price ({currencySymbol}) *
                  </label>
                  <input
                    type="number"
                    step="any"
                    min="0"
                    required
                    value={customItemPrice}
                    onChange={(e) => setCustomItemPrice(e.target.value)}
                    placeholder="100"
                    className={`w-full px-2.5 py-2 rounded-xl text-xs font-bold border outline-none ${
                      isDark
                        ? 'bg-slate-950 border-slate-800 text-white'
                        : 'bg-slate-50 border-slate-200 text-slate-900'
                    }`}
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-bold text-slate-400 mb-1">
                    Qty
                  </label>
                  <input
                    type="number"
                    step="any"
                    min="0.01"
                    value={customItemQty}
                    onChange={(e) => setCustomItemQty(e.target.value)}
                    className={`w-full px-2.5 py-2 rounded-xl text-xs font-bold border outline-none ${
                      isDark
                        ? 'bg-slate-950 border-slate-800 text-white'
                        : 'bg-slate-50 border-slate-200 text-slate-900'
                    }`}
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-bold text-slate-400 mb-1">
                    Tax (%)
                  </label>
                  <input
                    type="number"
                    step="any"
                    min="0"
                    max="100"
                    value={customItemTax}
                    onChange={(e) => setCustomItemTax(e.target.value)}
                    className={`w-full px-2.5 py-2 rounded-xl text-xs font-bold border outline-none ${
                      isDark
                        ? 'bg-slate-950 border-slate-800 text-white'
                        : 'bg-slate-50 border-slate-200 text-slate-900'
                    }`}
                  />
                </div>
              </div>
              <button
                type="submit"
                className="w-full py-2.5 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-extrabold"
              >
                Add to Current Bill
              </button>
            </form>
          </div>
        </div>
      )}

      {/* ===================================================================== */}
      {/* MODAL 3: INVOICE PREVIEW & THERMAL PRINTER (58mm / 80mm / A4)         */}
      {/* ===================================================================== */}
      {activeInvoicePreview && (
        <div
          className="fixed inset-0 z-[110] flex items-center justify-center p-3 sm:p-4 bg-slate-950/65 backdrop-blur-md"
          onClick={() => setActiveInvoicePreview(null)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className={`w-full max-w-lg rounded-3xl border p-4 sm:p-5 space-y-4 max-h-[92vh] overflow-y-auto ${
              isDark
                ? 'bg-slate-900 border-slate-800 text-white'
                : 'bg-white border-slate-200 text-slate-900 shadow-2xl'
            }`}
          >
            <div className="flex items-center justify-between gap-2">
              <div>
                <h3 className="text-sm sm:text-base font-extrabold">
                  Invoice {activeInvoicePreview.invoiceNumber}
                </h3>
                <p className="text-[11px] text-slate-400">
                  Thermal Printer &amp; Standard A4 Ready
                </p>
              </div>

              {/* Paper Width Switcher */}
              <div className="flex items-center gap-1">
                {(['58mm', '80mm', 'a4'] as ThermalPaperWidth[]).map((w) => (
                  <button
                    key={w}
                    type="button"
                    onClick={() => setPreviewPaperWidth(w)}
                    className={`px-2.5 py-1 rounded-lg text-[11px] font-extrabold uppercase border ${
                      previewPaperWidth === w
                        ? 'bg-blue-600 border-blue-600 text-white'
                        : isDark
                          ? 'bg-slate-800 border-slate-700 text-slate-300'
                          : 'bg-slate-100 border-slate-200 text-slate-700'
                    }`}
                  >
                    {w === 'a4' ? 'A4 Page' : `${w} Roll`}
                  </button>
                ))}
                <button
                  type="button"
                  onClick={() => setActiveInvoicePreview(null)}
                  className="p-1.5 rounded-xl hover:bg-slate-500/10 ml-1"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>

            {/* Live Thermal / A4 Receipt Paper Simulation */}
            <div className="flex justify-center bg-slate-950/30 p-3 rounded-2xl overflow-x-auto">
              <div
                className={`bg-white text-black rounded-lg shadow-md p-4 font-mono text-xs transition-all ${
                  previewPaperWidth === '58mm'
                    ? 'w-[240px] text-[10.5px]'
                    : previewPaperWidth === '80mm'
                      ? 'w-[310px] text-[11.5px]'
                      : 'w-full max-w-[440px] font-sans text-xs'
                }`}
              >
                <div className="text-center border-b border-dashed border-black/40 pb-2 mb-2">
                  <p className="font-extrabold text-sm uppercase">
                    {businessProfile.storeName}
                  </p>
                  {businessProfile.address && (
                    <p className="text-[10px] opacity-80">{businessProfile.address}</p>
                  )}
                  {businessProfile.phone && (
                    <p className="text-[10px] opacity-80">Tel: {businessProfile.phone}</p>
                  )}
                  {businessProfile.taxId && (
                    <p className="text-[10px] font-bold">{businessProfile.taxId}</p>
                  )}
                </div>

                <div className="border-b border-dashed border-black/40 pb-2 mb-2 space-y-0.5 text-[11px]">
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
                  <div className="flex justify-between">
                    <span>Payment:</span>
                    <span className="font-bold uppercase">
                      {activeInvoicePreview.paymentMode}
                    </span>
                  </div>
                </div>

                <div className="space-y-1.5 border-b border-dashed border-black/40 pb-2 mb-2">
                  {activeInvoicePreview.items.map((item) => (
                    <div key={item.id} className="flex justify-between gap-2">
                      <div className="min-w-0">
                        <p className="font-bold leading-tight">{item.name}</p>
                        <p className="text-[10px] opacity-75">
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

                <div className="space-y-1 text-[11px]">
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
                  <div className="flex justify-between font-extrabold text-sm border-y border-black py-1 my-1">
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

                <div className="text-center border-t border-dashed border-black/40 mt-3 pt-2 text-[10px]">
                  <p>{businessProfile.receiptFooter}</p>
                </div>
              </div>
            </div>

            {/* Print, Download PDF, Share & Delete Buttons */}
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
              <button
                type="button"
                onClick={() =>
                  printPosInvoice(activeInvoicePreview, businessProfile, previewPaperWidth)
                }
                className="py-2.5 px-3 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-extrabold flex items-center justify-center gap-1.5"
              >
                <Printer className="w-3.5 h-3.5" />
                <span>Print ({previewPaperWidth.toUpperCase()})</span>
              </button>
              <button
                type="button"
                onClick={() =>
                  downloadPosInvoicePdf(
                    activeInvoicePreview,
                    businessProfile,
                    previewPaperWidth
                  )
                }
                className={`py-2.5 px-3 rounded-xl text-xs font-bold border flex items-center justify-center gap-1.5 ${
                  isDark
                    ? 'bg-slate-800 border-slate-700 text-white'
                    : 'bg-slate-100 border-slate-200 text-slate-800'
                }`}
              >
                <Download className="w-3.5 h-3.5" />
                <span>PDF Receipt</span>
              </button>
              <button
                type="button"
                onClick={() => void handleShareInvoice(activeInvoicePreview)}
                className={`py-2.5 px-3 rounded-xl text-xs font-bold border flex items-center justify-center gap-1.5 ${
                  isDark
                    ? 'bg-slate-800 border-slate-700 text-white'
                    : 'bg-slate-100 border-slate-200 text-slate-800'
                }`}
              >
                <Share2 className="w-3.5 h-3.5" />
                <span>Share</span>
              </button>
              <button
                type="button"
                onClick={() => void handleDeleteInvoice(activeInvoicePreview)}
                className={`py-2.5 px-3 rounded-xl text-xs font-bold border flex items-center justify-center gap-1.5 ${
                  isDark
                    ? 'bg-rose-950/40 border-rose-500/30 text-rose-300'
                    : 'bg-rose-50 border-rose-200 text-rose-600'
                }`}
              >
                <Trash2 className="w-3.5 h-3.5" />
                <span>Delete</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ===================================================================== */}
      {/* MODAL 4: STORE & THERMAL PRINTER SETTINGS                             */}
      {/* ===================================================================== */}
      {isStoreSettingsOpen && (
        <div
          className="fixed inset-0 z-[110] flex items-center justify-center p-4 bg-slate-950/60 backdrop-blur-md"
          onClick={() => setIsStoreSettingsOpen(false)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className={`w-full max-w-md rounded-3xl border p-5 space-y-4 max-h-[90vh] overflow-y-auto ${
              isDark
                ? 'bg-slate-900 border-slate-800 text-white'
                : 'bg-white border-slate-200 text-slate-900 shadow-2xl'
            }`}
          >
            <div className="flex items-center justify-between">
              <h3 className="text-base font-extrabold">Store &amp; Thermal Receipt Setup</h3>
              <button
                type="button"
                onClick={() => setIsStoreSettingsOpen(false)}
                className="p-1.5 rounded-xl hover:bg-slate-500/10"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form
              onSubmit={(e) => {
                e.preventDefault();
                savePosBusinessProfile(profileForm, userId);
                setBusinessProfile(profileForm);
                setPreviewPaperWidth(profileForm.preferredPrintWidth);
                setIsStoreSettingsOpen(false);
                showToast('Store & thermal printer settings saved');
              }}
              className="space-y-3"
            >
              <div>
                <label className="block text-[11px] font-bold text-slate-400 mb-1">
                  Store / Business Name
                </label>
                <input
                  type="text"
                  required
                  value={profileForm.storeName}
                  onChange={(e) =>
                    setProfileForm({ ...profileForm, storeName: e.target.value })
                  }
                  className={`w-full px-3 py-2 rounded-xl text-xs font-bold border outline-none ${
                    isDark
                      ? 'bg-slate-950 border-slate-800 text-white'
                      : 'bg-slate-50 border-slate-200 text-slate-900'
                  }`}
                />
              </div>

              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="block text-[11px] font-bold text-slate-400 mb-1">
                    Phone Number
                  </label>
                  <input
                    type="text"
                    value={profileForm.phone}
                    onChange={(e) =>
                      setProfileForm({ ...profileForm, phone: e.target.value })
                    }
                    className={`w-full px-3 py-2 rounded-xl text-xs font-medium border outline-none ${
                      isDark
                        ? 'bg-slate-950 border-slate-800 text-white'
                        : 'bg-slate-50 border-slate-200 text-slate-900'
                    }`}
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-bold text-slate-400 mb-1">
                    Tax ID / GSTIN
                  </label>
                  <input
                    type="text"
                    value={profileForm.taxId}
                    onChange={(e) =>
                      setProfileForm({ ...profileForm, taxId: e.target.value })
                    }
                    className={`w-full px-3 py-2 rounded-xl text-xs font-medium border outline-none ${
                      isDark
                        ? 'bg-slate-950 border-slate-800 text-white'
                        : 'bg-slate-50 border-slate-200 text-slate-900'
                    }`}
                  />
                </div>
              </div>

              <div>
                <label className="block text-[11px] font-bold text-slate-400 mb-1">
                  Store Address
                </label>
                <input
                  type="text"
                  value={profileForm.address}
                  onChange={(e) =>
                    setProfileForm({ ...profileForm, address: e.target.value })
                  }
                  className={`w-full px-3 py-2 rounded-xl text-xs font-medium border outline-none ${
                    isDark
                      ? 'bg-slate-950 border-slate-800 text-white'
                      : 'bg-slate-50 border-slate-200 text-slate-900'
                  }`}
                />
              </div>

              <div className="grid grid-cols-3 gap-2">
                <div>
                  <label className="block text-[11px] font-bold text-slate-400 mb-1">
                    Currency
                  </label>
                  <input
                    type="text"
                    value={profileForm.currencySymbol}
                    onChange={(e) =>
                      setProfileForm({
                        ...profileForm,
                        currencySymbol: e.target.value || '₹',
                      })
                    }
                    className={`w-full px-3 py-2 rounded-xl text-xs font-bold border outline-none ${
                      isDark
                        ? 'bg-slate-950 border-slate-800 text-white'
                        : 'bg-slate-50 border-slate-200 text-slate-900'
                    }`}
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-bold text-slate-400 mb-1">
                    Default Tax %
                  </label>
                  <input
                    type="number"
                    step="any"
                    min="0"
                    max="100"
                    value={profileForm.defaultTaxRate}
                    onChange={(e) =>
                      setProfileForm({
                        ...profileForm,
                        defaultTaxRate: parseFloat(e.target.value) || 0,
                      })
                    }
                    className={`w-full px-3 py-2 rounded-xl text-xs font-bold border outline-none ${
                      isDark
                        ? 'bg-slate-950 border-slate-800 text-white'
                        : 'bg-slate-50 border-slate-200 text-slate-900'
                    }`}
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-bold text-slate-400 mb-1">
                    Default Printer
                  </label>
                  <select
                    value={profileForm.preferredPrintWidth}
                    onChange={(e) =>
                      setProfileForm({
                        ...profileForm,
                        preferredPrintWidth: e.target.value as ThermalPaperWidth,
                      })
                    }
                    className={`w-full px-2 py-2 rounded-xl text-xs font-bold border outline-none ${
                      isDark
                        ? 'bg-slate-950 border-slate-800 text-white'
                        : 'bg-slate-50 border-slate-200 text-slate-900'
                    }`}
                  >
                    <option value="58mm">58mm Thermal</option>
                    <option value="80mm">80mm Thermal</option>
                    <option value="a4">A4 Standard</option>
                  </select>
                </div>
              </div>

              <div>
                <label className="block text-[11px] font-bold text-slate-400 mb-1">
                  Receipt Footer Message
                </label>
                <input
                  type="text"
                  value={profileForm.receiptFooter}
                  onChange={(e) =>
                    setProfileForm({ ...profileForm, receiptFooter: e.target.value })
                  }
                  className={`w-full px-3 py-2 rounded-xl text-xs font-medium border outline-none ${
                    isDark
                      ? 'bg-slate-950 border-slate-800 text-white'
                      : 'bg-slate-50 border-slate-200 text-slate-900'
                  }`}
                />
              </div>

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setIsStoreSettingsOpen(false)}
                  className="px-4 py-2 rounded-xl text-xs font-bold border border-slate-500/20"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="px-5 py-2 rounded-xl text-xs font-extrabold bg-blue-600 hover:bg-blue-700 text-white"
                >
                  Save Settings
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
