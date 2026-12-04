import { createClient } from '@/utils/supabase/client';
import { jsPDF } from 'jspdf';

export type PaymentMode = 'cash' | 'upi' | 'card' | 'bank' | 'split';
export type ThermalPaperWidth = '58mm' | '80mm' | 'a4';

export interface PosProduct {
  id: string;
  sku: string;
  name: string;
  category: string;
  price: number;
  costPrice: number;
  taxRate: number;
  unit: string;
  stockQty: number;
  lowStockThreshold: number;
  barcode?: string;
  isActive: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface PosInvoiceItem {
  id: string;
  productId: string | null;
  sku: string;
  name: string;
  unit: string;
  quantity: number;
  unitPrice: number;
  taxRate: number;
  discountPercent: number;
  lineSubtotal: number;
  lineDiscount: number;
  lineTax: number;
  lineTotal: number;
}

export interface PaymentSplitEntry {
  mode: Exclude<PaymentMode, 'split'>;
  amount: number;
}

export interface PosBusinessProfile {
  storeName: string;
  tagline: string;
  address: string;
  phone: string;
  taxId: string;
  currencySymbol: string;
  defaultTaxRate: number;
  enableItemTax: boolean;
  receiptFooter: string;
  preferredPrintWidth: ThermalPaperWidth;
}

export interface PosInvoice {
  id: string;
  invoiceNumber: string;
  customerName: string;
  customerPhone: string;
  items: PosInvoiceItem[];
  subtotal: number;
  discountType: 'percent' | 'flat';
  discountValue: number;
  discountAmount: number;
  taxRate: number;
  taxAmount: number;
  grandTotal: number;
  paymentMode: PaymentMode;
  paymentSplits?: PaymentSplitEntry[];
  amountPaid: number;
  changeDue: number;
  notes: string;
  storeSnapshot?: Partial<PosBusinessProfile>;
  status: 'paid' | 'partial' | 'refunded' | 'void';
  createdAt: string;
  updatedAt: string;
  syncedToCloud?: boolean;
}

const PRODUCTS_STORAGE_PREFIX = 'calc_pos_products_v1';
const INVOICES_STORAGE_PREFIX = 'calc_pos_invoices_v1';
const PROFILE_STORAGE_PREFIX = 'calc_pos_store_profile_v1';
const SEEDED_FLAG_PREFIX = 'calc_pos_seeded_v1';
const OFFLINE_QUEUE_PREFIX = 'calc_pos_offline_queue_v1';

const LEGACY_SAMPLE_PRODUCT_IDS = new Set([
  'prod_sku_1001',
  'prod_sku_1002',
  'prod_sku_1003',
  'prod_sku_1004',
  'prod_sku_1005',
  'prod_sku_1006',
  'prod_sku_1007',
  'prod_sku_1008',
]);

export const DEFAULT_BUSINESS_PROFILE: PosBusinessProfile = {
  storeName: '',
  tagline: '',
  address: '',
  phone: '',
  taxId: '',
  currencySymbol: '₹',
  defaultTaxRate: 0,
  enableItemTax: true,
  receiptFooter: '',
  preferredPrintWidth: '80mm',
};

function getScopedKey(prefix: string, userId?: string | null): string {
  const scope = userId && userId.trim() ? userId.trim() : 'guest';
  return `${prefix}:${scope}`;
}

export function broadcastPosUpdate() {
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent('calcmax:pos-updated'));
  }
}

export function getPosBusinessProfile(userId?: string | null): PosBusinessProfile {
  if (typeof window === 'undefined') return DEFAULT_BUSINESS_PROFILE;
  try {
    const raw = localStorage.getItem(getScopedKey(PROFILE_STORAGE_PREFIX, userId));
    if (!raw) return DEFAULT_BUSINESS_PROFILE;
    const parsed = JSON.parse(raw);
    const merged: PosBusinessProfile = {
      ...DEFAULT_BUSINESS_PROFILE,
      ...parsed,
    };
    // Clear legacy mock profile values if they were previously saved untouched
    if (merged.storeName === 'Calculator Max Retail POS') merged.storeName = '';
    if (merged.tagline === 'Cloud-Synchronized Billing & Inventory') merged.tagline = '';
    if (merged.address === '100 Commerce Plaza, Main Street') merged.address = '';
    if (merged.phone === '+1 (555) 234-5678') merged.phone = '';
    if (merged.taxId === 'GSTIN: 27AABCC1234D1Z5') merged.taxId = '';
    return merged;
  } catch {
    return DEFAULT_BUSINESS_PROFILE;
  }
}

export function savePosBusinessProfile(profile: PosBusinessProfile, userId?: string | null): void {
  if (typeof window === 'undefined') return;
  try {
    localStorage.setItem(getScopedKey(PROFILE_STORAGE_PREFIX, userId), JSON.stringify(profile));
    broadcastPosUpdate();
  } catch {
    // ignore storage errors
  }
}

export function mapDbRowToProduct(row: any): PosProduct {
  const now = new Date().toISOString();
  return {
    id: String(row.id || ''),
    sku: String(row.sku || '').toUpperCase(),
    name: String(row.name || 'Unnamed Product'),
    category: String(row.category || 'General'),
    price: Number(row.price ?? 0) || 0,
    costPrice: Number(row.cost_price ?? row.costPrice ?? 0) || 0,
    taxRate: Number(row.tax_rate ?? row.taxRate ?? 0) || 0,
    unit: String(row.unit || 'pcs'),
    stockQty: Number(row.stock_qty ?? row.stockQty ?? 0) || 0,
    lowStockThreshold: Number(row.low_stock_threshold ?? row.lowStockThreshold ?? 5) || 0,
    barcode: String(row.barcode || ''),
    isActive: row.is_active !== undefined ? Boolean(row.is_active) : row.isActive !== false,
    createdAt: String(row.created_at || row.createdAt || now),
    updatedAt: String(row.updated_at || row.updatedAt || now),
  };
}

export function mapDbRowToInvoice(row: any): PosInvoice {
  const now = new Date().toISOString();
  const rawItems = Array.isArray(row.items)
    ? row.items
    : typeof row.items === 'string'
      ? (() => {
          try {
            return JSON.parse(row.items);
          } catch {
            return [];
          }
        })()
      : [];

  return {
    id: String(row.id || ''),
    invoiceNumber: String(row.invoice_number ?? row.invoiceNumber ?? 'INV-0001'),
    customerName: String(row.customer_name ?? row.customerName ?? ''),
    customerPhone: String(row.customer_phone ?? row.customerPhone ?? ''),
    items: rawItems.map((item: any, idx: number) => ({
      id: String(item.id || `line_${idx}`),
      productId: item.productId ?? null,
      sku: String(item.sku || 'CUSTOM'),
      name: String(item.name || 'Item'),
      unit: String(item.unit || 'pcs'),
      quantity: Number(item.quantity ?? 1) || 1,
      unitPrice: Number(item.unitPrice ?? 0) || 0,
      taxRate: Number(item.taxRate ?? 0) || 0,
      discountPercent: Number(item.discountPercent ?? 0) || 0,
      lineSubtotal: Number(item.lineSubtotal ?? 0) || 0,
      lineDiscount: Number(item.lineDiscount ?? 0) || 0,
      lineTax: Number(item.lineTax ?? 0) || 0,
      lineTotal: Number(item.lineTotal ?? 0) || 0,
    })),
    subtotal: Number(row.subtotal ?? 0) || 0,
    discountType: row.discount_type === 'flat' || row.discountType === 'flat' ? 'flat' : 'percent',
    discountValue: Number(row.discount_value ?? row.discountValue ?? 0) || 0,
    discountAmount: Number(row.discount_amount ?? row.discountAmount ?? 0) || 0,
    taxRate: Number(row.tax_rate ?? row.taxRate ?? 0) || 0,
    taxAmount: Number(row.tax_amount ?? row.taxAmount ?? 0) || 0,
    grandTotal: Number(row.grand_total ?? row.grandTotal ?? 0) || 0,
    paymentMode: (['cash', 'upi', 'card', 'bank', 'split'].includes(
      String(row.payment_mode ?? row.paymentMode ?? 'cash')
    )
      ? String(row.payment_mode ?? row.paymentMode)
      : 'cash') as PaymentMode,
    paymentSplits: Array.isArray(row.payment_splits ?? row.paymentSplits)
      ? row.payment_splits ?? row.paymentSplits
      : [],
    amountPaid: Number(row.amount_paid ?? row.amountPaid ?? 0) || 0,
    changeDue: Number(row.change_due ?? row.changeDue ?? 0) || 0,
    notes: String(row.notes || ''),
    storeSnapshot:
      typeof (row.store_snapshot ?? row.storeSnapshot) === 'object' &&
      (row.store_snapshot ?? row.storeSnapshot) !== null
        ? row.store_snapshot ?? row.storeSnapshot
        : undefined,
    status: (['paid', 'partial', 'refunded', 'void'].includes(String(row.status || 'paid'))
      ? String(row.status)
      : 'paid') as PosInvoice['status'],
    createdAt: String(row.created_at || row.createdAt || now),
    updatedAt: String(row.updated_at || row.updatedAt || now),
    syncedToCloud: row.syncedToCloud !== false,
  };
}

export function getLocalPosProducts(userId?: string | null): PosProduct[] {
  if (typeof window === 'undefined') return [];
  try {
    const key = getScopedKey(PRODUCTS_STORAGE_PREFIX, userId);
    const raw = localStorage.getItem(key);
    if (!raw) {
      return [];
    }
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    const mapped = parsed.map(mapDbRowToProduct);
    const cleaned = mapped.filter((p) => !LEGACY_SAMPLE_PRODUCT_IDS.has(p.id));
    if (cleaned.length !== mapped.length) {
      localStorage.setItem(key, JSON.stringify(cleaned));
    }
    return cleaned;
  } catch {
    return [];
  }
}

export function saveLocalPosProducts(products: PosProduct[], userId?: string | null): void {
  if (typeof window === 'undefined') return;
  try {
    localStorage.setItem(
      getScopedKey(PRODUCTS_STORAGE_PREFIX, userId),
      JSON.stringify(products)
    );
    localStorage.setItem(getScopedKey(SEEDED_FLAG_PREFIX, userId), 'true');
    broadcastPosUpdate();
  } catch {
    // ignore
  }
}

export function getLocalPosInvoices(userId?: string | null): PosInvoice[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = localStorage.getItem(getScopedKey(INVOICES_STORAGE_PREFIX, userId));
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.map(mapDbRowToInvoice);
  } catch {
    return [];
  }
}

export function saveLocalPosInvoices(invoices: PosInvoice[], userId?: string | null): void {
  if (typeof window === 'undefined') return;
  try {
    localStorage.setItem(
      getScopedKey(INVOICES_STORAGE_PREFIX, userId),
      JSON.stringify(invoices)
    );
    broadcastPosUpdate();
  } catch {
    // ignore
  }
}

interface OfflinePosAction {
  id: string;
  action: 'upsert_product' | 'update_stock' | 'delete_product' | 'create_invoice' | 'delete_invoice';
  payload: any;
  timestamp: number;
}

function enqueueOfflinePosAction(
  action: OfflinePosAction['action'],
  payload: any,
  userId?: string | null
) {
  if (typeof window === 'undefined' || !userId) return;
  try {
    const key = getScopedKey(OFFLINE_QUEUE_PREFIX, userId);
    const existing: OfflinePosAction[] = JSON.parse(localStorage.getItem(key) || '[]');
    // Coalesce duplicate stock or product updates for the same product ID
    const targetProductId =
      action === 'update_stock'
        ? payload?.id
        : action === 'upsert_product'
          ? payload?.product?.id
          : null;
    const filtered = targetProductId
      ? existing.filter((entry) => {
          if (action === 'update_stock' && entry.action === 'update_stock') {
            return entry.payload?.id !== targetProductId;
          }
          if (action === 'upsert_product' && (entry.action === 'upsert_product' || entry.action === 'update_stock')) {
            const entryPid = entry.payload?.product?.id ?? entry.payload?.id;
            return entryPid !== targetProductId;
          }
          return true;
        })
      : existing;

    filtered.push({
      id: `q_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
      action,
      payload,
      timestamp: Date.now(),
    });
    localStorage.setItem(key, JSON.stringify(filtered.slice(-200)));
  } catch {
    // ignore
  }
}

let cachedAuthToken: string | null = null;
let cachedAuthTokenExpiry = 0;

async function getAuthHeaders(forceRefresh = false): Promise<Record<string, string>> {
  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  const now = Date.now();
  if (!forceRefresh && cachedAuthToken && now < cachedAuthTokenExpiry) {
    headers.Authorization = `Bearer ${cachedAuthToken}`;
    return headers;
  }
  try {
    const supabase = createClient();
    const {
      data: { session },
    } = await supabase.auth.getSession();
    if (session?.access_token) {
      cachedAuthToken = session.access_token;
      cachedAuthTokenExpiry = now + 45_000;
      headers.Authorization = `Bearer ${session.access_token}`;
    } else {
      cachedAuthToken = null;
      cachedAuthTokenExpiry = 0;
    }
  } catch {
    // ignore
  }
  return headers;
}

export async function flushPosOfflineQueue(userId?: string | null): Promise<void> {
  if (typeof window === 'undefined' || !userId) return;
  const key = getScopedKey(OFFLINE_QUEUE_PREFIX, userId);
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return;
    const queue: OfflinePosAction[] = JSON.parse(raw);
    if (!Array.isArray(queue) || queue.length === 0) return;

    const headers = await getAuthHeaders();
    if (!headers.Authorization) return;

    const remaining: OfflinePosAction[] = [];
    for (const item of queue) {
      try {
        const res = await fetch('/api/pos', {
          method: 'POST',
          headers,
          body: JSON.stringify({
            action: item.action,
            ...item.payload,
          }),
        });
        if (!res.ok) {
          remaining.push(item);
        }
      } catch {
        remaining.push(item);
      }
    }

    if (remaining.length === 0) {
      localStorage.removeItem(key);
    } else {
      localStorage.setItem(key, JSON.stringify(remaining));
    }
  } catch {
    // ignore
  }
}

export async function syncPosDataWithCloud(userId?: string | null): Promise<{
  products: PosProduct[];
  invoices: PosInvoice[];
  cloudConnected: boolean;
  cloudWarning?: string;
}> {
  const localProducts = getLocalPosProducts(userId);
  const localInvoices = getLocalPosInvoices(userId);

  if (!userId) {
    return {
      products: localProducts,
      invoices: localInvoices,
      cloudConnected: false,
    };
  }

  try {
    await flushPosOfflineQueue(userId);
    const headers = await getAuthHeaders();
    if (!headers.Authorization) {
      return {
        products: localProducts,
        invoices: localInvoices,
        cloudConnected: false,
      };
    }

    const res = await fetch('/api/pos', {
      method: 'GET',
      headers,
      cache: 'no-store',
    });

    if (!res.ok) {
      return {
        products: localProducts,
        invoices: localInvoices,
        cloudConnected: false,
      };
    }

    const data = await res.json();
    const rawCloudProducts: PosProduct[] = Array.isArray(data.products)
      ? data.products.map(mapDbRowToProduct)
      : [];
    const cloudProducts = rawCloudProducts.filter((p) => !LEGACY_SAMPLE_PRODUCT_IDS.has(p.id));
    const legacyInCloud = rawCloudProducts.filter((p) => LEGACY_SAMPLE_PRODUCT_IDS.has(p.id));
    if (legacyInCloud.length > 0 && !data.tableMissing) {
      for (const sampleProd of legacyInCloud) {
        void fetch('/api/pos', {
          method: 'POST',
          headers,
          body: JSON.stringify({ action: 'delete_product', id: sampleProd.id }),
        }).catch(() => {});
      }
    }
    const cloudInvoices: PosInvoice[] = Array.isArray(data.invoices)
      ? data.invoices.map(mapDbRowToInvoice)
      : [];

    if (cloudProducts.length === 0 && localProducts.length > 0 && !data.tableMissing) {
      try {
        await fetch('/api/pos', {
          method: 'POST',
          headers,
          body: JSON.stringify({
            action: 'batch_upsert_products',
            products: localProducts,
          }),
        });
      } catch {
        // ignore seed failure
      }
    }

    const productMap = new Map<string, PosProduct>();
    for (const p of localProducts) {
      productMap.set(p.id, p);
    }
    for (const cp of cloudProducts) {
      const existing = productMap.get(cp.id);
      if (
        !existing ||
        new Date(cp.updatedAt).getTime() >= new Date(existing.updatedAt).getTime()
      ) {
        productMap.set(cp.id, cp);
      }
    }
    const mergedProducts = Array.from(productMap.values()).sort((a, b) =>
      a.name.localeCompare(b.name)
    );

    const invoiceMap = new Map<string, PosInvoice>();
    for (const inv of localInvoices) {
      invoiceMap.set(inv.id, inv);
    }
    for (const cinv of cloudInvoices) {
      invoiceMap.set(cinv.id, { ...cinv, syncedToCloud: true });
    }
    const mergedInvoices = Array.from(invoiceMap.values()).sort(
      (a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()
    );

    saveLocalPosProducts(mergedProducts, userId);
    saveLocalPosInvoices(mergedInvoices, userId);

    return {
      products: mergedProducts,
      invoices: mergedInvoices,
      cloudConnected: !data.tableMissing,
      cloudWarning: data.warning,
    };
  } catch (err: any) {
    return {
      products: localProducts,
      invoices: localInvoices,
      cloudConnected: false,
      cloudWarning: err?.message,
    };
  }
}

export async function upsertPosProductCloudFirst(
  product: PosProduct,
  userId?: string | null
): Promise<{ products: PosProduct[]; synced: boolean }> {
  const existing = getLocalPosProducts(userId);
  const now = new Date().toISOString();
  const normalized: PosProduct = {
    ...product,
    sku: product.sku.trim().toUpperCase(),
    name: product.name.trim(),
    category: (product.category || 'General').trim(),
    price: Math.max(0, Number(product.price) || 0),
    costPrice: Math.max(0, Number(product.costPrice) || 0),
    taxRate: Math.min(100, Math.max(0, Number(product.taxRate) || 0)),
    stockQty: Number(product.stockQty) || 0,
    lowStockThreshold: Math.max(0, Number(product.lowStockThreshold) || 0),
    updatedAt: now,
  };

  const idx = existing.findIndex((p) => p.id === normalized.id);
  const next =
    idx >= 0
      ? existing.map((p, i) => (i === idx ? normalized : p))
      : [normalized, ...existing];
  saveLocalPosProducts(next, userId);

  if (!userId) {
    return { products: next, synced: false };
  }

  try {
    const headers = await getAuthHeaders();
    if (!headers.Authorization) {
      enqueueOfflinePosAction('upsert_product', { product: normalized }, userId);
      return { products: next, synced: false };
    }
    const res = await fetch('/api/pos', {
      method: 'POST',
      headers,
      body: JSON.stringify({
        action: 'upsert_product',
        product: normalized,
      }),
    });
    if (!res.ok) {
      enqueueOfflinePosAction('upsert_product', { product: normalized }, userId);
      return { products: next, synced: false };
    }
    return { products: next, synced: true };
  } catch {
    enqueueOfflinePosAction('upsert_product', { product: normalized }, userId);
    return { products: next, synced: false };
  }
}

export async function deletePosProductCloudFirst(
  productId: string,
  userId?: string | null
): Promise<{ products: PosProduct[]; synced: boolean }> {
  const existing = getLocalPosProducts(userId);
  const next = existing.filter((p) => p.id !== productId);
  saveLocalPosProducts(next, userId);

  if (!userId) {
    return { products: next, synced: false };
  }

  try {
    const headers = await getAuthHeaders();
    if (!headers.Authorization) {
      enqueueOfflinePosAction('delete_product', { id: productId }, userId);
      return { products: next, synced: false };
    }
    const res = await fetch('/api/pos', {
      method: 'POST',
      headers,
      body: JSON.stringify({
        action: 'delete_product',
        id: productId,
      }),
    });
    if (!res.ok) {
      enqueueOfflinePosAction('delete_product', { id: productId }, userId);
      return { products: next, synced: false };
    }
    return { products: next, synced: true };
  } catch {
    enqueueOfflinePosAction('delete_product', { id: productId }, userId);
    return { products: next, synced: false };
  }
}

const pendingStockSyncTimers = new Map<string, ReturnType<typeof setTimeout>>();

function normalizePosProductForWrite(product: PosProduct): PosProduct {
  const now = new Date().toISOString();
  return {
    ...product,
    sku: product.sku.trim().toUpperCase(),
    name: product.name.trim(),
    category: (product.category || 'General').trim(),
    price: Math.max(0, Number(product.price) || 0),
    costPrice: Math.max(0, Number(product.costPrice) || 0),
    taxRate: Math.min(100, Math.max(0, Number(product.taxRate) || 0)),
    stockQty: Number(product.stockQty) || 0,
    lowStockThreshold: Math.max(0, Number(product.lowStockThreshold) || 0),
    updatedAt: now,
  };
}

/**
 * Optimistic, zero-lag SKU upsert: updates in-memory array & local storage synchronously
 * and dispatches the backend upsert asynchronously so editing/adding SKUs feels instantaneous.
 */
export function upsertPosProductOptimistic(
  product: PosProduct,
  currentProducts: PosProduct[],
  userId?: string | null
): { products: PosProduct[]; product: PosProduct; syncPromise: Promise<boolean> } {
  const normalized = normalizePosProductForWrite(product);
  const existingTimer = pendingStockSyncTimers.get(normalized.id);
  if (existingTimer) {
    clearTimeout(existingTimer);
    pendingStockSyncTimers.delete(normalized.id);
  }

  const idx = currentProducts.findIndex((p) => p.id === normalized.id);
  const next =
    idx >= 0
      ? currentProducts.map((p, i) => (i === idx ? normalized : p))
      : [normalized, ...currentProducts];

  saveLocalPosProducts(next, userId);

  if (!userId) {
    return { products: next, product: normalized, syncPromise: Promise.resolve(false) };
  }

  const syncPromise = (async () => {
    try {
      const headers = await getAuthHeaders();
      if (!headers.Authorization) {
        enqueueOfflinePosAction('upsert_product', { product: normalized }, userId);
        return false;
      }
      const res = await fetch('/api/pos', {
        method: 'POST',
        headers,
        body: JSON.stringify({
          action: 'upsert_product',
          product: normalized,
        }),
      });
      if (!res.ok) {
        enqueueOfflinePosAction('upsert_product', { product: normalized }, userId);
        return false;
      }
      return true;
    } catch {
      enqueueOfflinePosAction('upsert_product', { product: normalized }, userId);
      return false;
    }
  })();

  return { products: next, product: normalized, syncPromise };
}

/**
 * Optimistic, coalesced stock-level update: updates local state immediately (0ms lag)
 * and debounces rapid +/- taps per SKU into a single lightweight `update_stock` API call.
 */
export function adjustPosProductStockOptimistic(
  productId: string,
  nextStockQty: number,
  currentProducts: PosProduct[],
  userId?: string | null
): { products: PosProduct[]; updatedProduct: PosProduct | null } {
  const now = new Date().toISOString();
  const safeQty = Math.max(0, Number(nextStockQty.toFixed(3)));
  let updatedProduct: PosProduct | null = null;

  const next = currentProducts.map((p) => {
    if (p.id !== productId) return p;
    updatedProduct = {
      ...p,
      stockQty: safeQty,
      updatedAt: now,
    };
    return updatedProduct;
  });

  if (!updatedProduct) {
    return { products: currentProducts, updatedProduct: null };
  }

  saveLocalPosProducts(next, userId);

  if (userId) {
    const existingTimer = pendingStockSyncTimers.get(productId);
    if (existingTimer) {
      clearTimeout(existingTimer);
    }
    const timer = setTimeout(() => {
      pendingStockSyncTimers.delete(productId);
      void (async () => {
        try {
          const headers = await getAuthHeaders();
          if (!headers.Authorization) {
            enqueueOfflinePosAction('update_stock', { id: productId, stockQty: safeQty }, userId);
            return;
          }
          const res = await fetch('/api/pos', {
            method: 'POST',
            headers,
            body: JSON.stringify({
              action: 'update_stock',
              id: productId,
              stockQty: safeQty,
            }),
          });
          if (!res.ok) {
            enqueueOfflinePosAction('update_stock', { id: productId, stockQty: safeQty }, userId);
          }
        } catch {
          enqueueOfflinePosAction('update_stock', { id: productId, stockQty: safeQty }, userId);
        }
      })();
    }, 260);
    pendingStockSyncTimers.set(productId, timer);
  }

  return { products: next, updatedProduct };
}

/**
 * Optimistic SKU removal: removes from local state immediately and deletes in background.
 */
export function deletePosProductOptimistic(
  productId: string,
  currentProducts: PosProduct[],
  userId?: string | null
): { products: PosProduct[]; syncPromise: Promise<boolean> } {
  const existingTimer = pendingStockSyncTimers.get(productId);
  if (existingTimer) {
    clearTimeout(existingTimer);
    pendingStockSyncTimers.delete(productId);
  }

  const next = currentProducts.filter((p) => p.id !== productId);
  saveLocalPosProducts(next, userId);

  if (!userId) {
    return { products: next, syncPromise: Promise.resolve(false) };
  }

  const syncPromise = (async () => {
    try {
      const headers = await getAuthHeaders();
      if (!headers.Authorization) {
        enqueueOfflinePosAction('delete_product', { id: productId }, userId);
        return false;
      }
      const res = await fetch('/api/pos', {
        method: 'POST',
        headers,
        body: JSON.stringify({
          action: 'delete_product',
          id: productId,
        }),
      });
      if (!res.ok) {
        enqueueOfflinePosAction('delete_product', { id: productId }, userId);
        return false;
      }
      return true;
    } catch {
      enqueueOfflinePosAction('delete_product', { id: productId }, userId);
      return false;
    }
  })();

  return { products: next, syncPromise };
}

/**
 * Optimistic, zero-lag bill save: computes stock deductions and appends the invoice
 * synchronously from in-memory state, persists locally immediately, and dispatches
 * the backend cloud sync asynchronously so Save Bill / Save & Print respond instantly.
 */
export function createPosInvoiceOptimistic(
  invoice: PosInvoice,
  currentProducts: PosProduct[],
  currentInvoices: PosInvoice[],
  userId?: string | null
): {
  invoice: PosInvoice;
  products: PosProduct[];
  invoices: PosInvoice[];
  syncPromise: Promise<boolean>;
} {
  const now = new Date().toISOString();
  const soldByProductId = new Map<string, number>();
  for (const item of invoice.items) {
    if (item.productId) {
      soldByProductId.set(
        item.productId,
        (soldByProductId.get(item.productId) || 0) + (Number(item.quantity) || 0)
      );
    }
  }

  const updatedProducts =
    soldByProductId.size > 0
      ? currentProducts.map((prod) => {
          const totalSold = soldByProductId.get(prod.id);
          if (!totalSold) return prod;
          return {
            ...prod,
            stockQty: Math.max(0, Number((prod.stockQty - totalSold).toFixed(3))),
            updatedAt: now,
          };
        })
      : currentProducts;

  const finalizedInvoice: PosInvoice = {
    ...invoice,
    createdAt: invoice.createdAt || now,
    updatedAt: now,
    syncedToCloud: false,
  };

  const nextInvoices = [
    finalizedInvoice,
    ...currentInvoices.filter((inv) => inv.id !== finalizedInvoice.id),
  ];

  saveLocalPosProducts(updatedProducts, userId);
  saveLocalPosInvoices(nextInvoices, userId);

  if (!userId) {
    return {
      invoice: finalizedInvoice,
      products: updatedProducts,
      invoices: nextInvoices,
      syncPromise: Promise.resolve(false),
    };
  }

  const syncPromise = (async () => {
    try {
      const headers = await getAuthHeaders();
      if (!headers.Authorization) {
        enqueueOfflinePosAction('create_invoice', { invoice: finalizedInvoice }, userId);
        return false;
      }
      const res = await fetch('/api/pos', {
        method: 'POST',
        headers,
        body: JSON.stringify({
          action: 'create_invoice',
          invoice: finalizedInvoice,
        }),
      });
      if (!res.ok) {
        enqueueOfflinePosAction('create_invoice', { invoice: finalizedInvoice }, userId);
        return false;
      }
      const latestInvoices = getLocalPosInvoices(userId).map((inv) =>
        inv.id === finalizedInvoice.id ? { ...inv, syncedToCloud: true } : inv
      );
      saveLocalPosInvoices(latestInvoices, userId);
      return true;
    } catch {
      enqueueOfflinePosAction('create_invoice', { invoice: finalizedInvoice }, userId);
      return false;
    }
  })();

  return {
    invoice: finalizedInvoice,
    products: updatedProducts,
    invoices: nextInvoices,
    syncPromise,
  };
}

export async function createPosInvoiceCloudFirst(
  invoice: PosInvoice,
  userId?: string | null
): Promise<{
  invoice: PosInvoice;
  products: PosProduct[];
  invoices: PosInvoice[];
  synced: boolean;
}> {
  const currentProducts = getLocalPosProducts(userId);
  const now = new Date().toISOString();
  const updatedProducts = currentProducts.map((prod) => {
    const matchingLines = invoice.items.filter((item) => item.productId === prod.id);
    if (matchingLines.length === 0) return prod;
    const totalSold = matchingLines.reduce((sum, item) => sum + (Number(item.quantity) || 0), 0);
    return {
      ...prod,
      stockQty: Math.max(0, Number((prod.stockQty - totalSold).toFixed(3))),
      updatedAt: now,
    };
  });
  saveLocalPosProducts(updatedProducts, userId);

  const currentInvoices = getLocalPosInvoices(userId);
  const finalizedInvoice: PosInvoice = {
    ...invoice,
    createdAt: invoice.createdAt || now,
    updatedAt: now,
    syncedToCloud: false,
  };
  const nextInvoices = [
    finalizedInvoice,
    ...currentInvoices.filter((inv) => inv.id !== finalizedInvoice.id),
  ];
  saveLocalPosInvoices(nextInvoices, userId);

  if (!userId) {
    return {
      invoice: finalizedInvoice,
      products: updatedProducts,
      invoices: nextInvoices,
      synced: false,
    };
  }

  try {
    const headers = await getAuthHeaders();
    if (!headers.Authorization) {
      enqueueOfflinePosAction('create_invoice', { invoice: finalizedInvoice }, userId);
      return {
        invoice: finalizedInvoice,
        products: updatedProducts,
        invoices: nextInvoices,
        synced: false,
      };
    }

    const res = await fetch('/api/pos', {
      method: 'POST',
      headers,
      body: JSON.stringify({
        action: 'create_invoice',
        invoice: finalizedInvoice,
      }),
    });

    if (!res.ok) {
      enqueueOfflinePosAction('create_invoice', { invoice: finalizedInvoice }, userId);
      return {
        invoice: finalizedInvoice,
        products: updatedProducts,
        invoices: nextInvoices,
        synced: false,
      };
    }

    const syncedInvoice: PosInvoice = { ...finalizedInvoice, syncedToCloud: true };
    const updatedInvoices = nextInvoices.map((inv) =>
      inv.id === syncedInvoice.id ? syncedInvoice : inv
    );
    saveLocalPosInvoices(updatedInvoices, userId);

    return {
      invoice: syncedInvoice,
      products: updatedProducts,
      invoices: updatedInvoices,
      synced: true,
    };
  } catch {
    enqueueOfflinePosAction('create_invoice', { invoice: finalizedInvoice }, userId);
    return {
      invoice: finalizedInvoice,
      products: updatedProducts,
      invoices: nextInvoices,
      synced: false,
    };
  }
}

export async function deletePosInvoiceCloudFirst(
  invoiceId: string,
  userId?: string | null
): Promise<{ invoices: PosInvoice[]; synced: boolean }> {
  const existing = getLocalPosInvoices(userId);
  const next = existing.filter((inv) => inv.id !== invoiceId);
  saveLocalPosInvoices(next, userId);

  if (!userId) {
    return { invoices: next, synced: false };
  }

  try {
    const headers = await getAuthHeaders();
    if (!headers.Authorization) {
      enqueueOfflinePosAction('delete_invoice', { id: invoiceId }, userId);
      return { invoices: next, synced: false };
    }
    const res = await fetch('/api/pos', {
      method: 'POST',
      headers,
      body: JSON.stringify({
        action: 'delete_invoice',
        id: invoiceId,
      }),
    });
    if (!res.ok) {
      enqueueOfflinePosAction('delete_invoice', { id: invoiceId }, userId);
      return { invoices: next, synced: false };
    }
    return { invoices: next, synced: true };
  } catch {
    enqueueOfflinePosAction('delete_invoice', { id: invoiceId }, userId);
    return { invoices: next, synced: false };
  }
}

export function generateNextInvoiceNumber(existingInvoices: PosInvoice[]): string {
  const today = new Date();
  const datePart = `${today.getFullYear().toString().slice(-2)}${String(
    today.getMonth() + 1
  ).padStart(2, '0')}${String(today.getDate()).padStart(2, '0')}`;
  const prefix = `INV-${datePart}-`;
  let maxSeq = 0;
  for (const inv of existingInvoices) {
    if (inv.invoiceNumber.startsWith(prefix)) {
      const tail = parseInt(inv.invoiceNumber.slice(prefix.length), 10);
      if (!Number.isNaN(tail) && tail > maxSeq) {
        maxSeq = tail;
      }
    }
  }
  return `${prefix}${String(maxSeq + 1).padStart(3, '0')}`;
}

export function generateNextSku(existingProducts: PosProduct[]): string {
  let maxNum = 1000;
  for (const p of existingProducts) {
    const match = p.sku.match(/(\d+)/);
    if (match) {
      const val = parseInt(match[1], 10);
      if (!Number.isNaN(val) && val > maxNum) {
        maxNum = val;
      }
    }
  }
  return `SKU-${maxNum + 1}`;
}

export function formatPosCurrency(amount: number, symbol = '₹'): string {
  const safe = Number.isFinite(amount) ? amount : 0;
  return `${symbol}${safe.toLocaleString('en-IN', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;
}

export function formatInvoiceTextForShare(
  invoice: PosInvoice,
  profile: PosBusinessProfile
): string {
  const sym = profile.currencySymbol || '₹';
  const lines: string[] = [
    `================================`,
    `${profile.storeName.toUpperCase()}`,
    profile.address ? `${profile.address}` : '',
    profile.phone ? `Tel: ${profile.phone}` : '',
    profile.taxId ? `${profile.taxId}` : '',
    `================================`,
    `INVOICE: ${invoice.invoiceNumber}`,
    `Date: ${new Date(invoice.createdAt).toLocaleString()}`,
    invoice.customerName ? `Customer: ${invoice.customerName}` : '',
    invoice.customerPhone ? `Phone: ${invoice.customerPhone}` : '',
    `Payment: ${invoice.paymentMode.toUpperCase()}`,
    `--------------------------------`,
  ].filter(Boolean);

  for (const item of invoice.items) {
    lines.push(
      `${item.name} (${item.sku})`,
      `  ${item.quantity} ${item.unit} x ${formatPosCurrency(item.unitPrice, sym)} = ${formatPosCurrency(
        item.lineTotal,
        sym
      )}`
    );
  }

  lines.push(
    `--------------------------------`,
    `Subtotal: ${formatPosCurrency(invoice.subtotal, sym)}`
  );
  if (invoice.discountAmount > 0) {
    lines.push(`Discount: -${formatPosCurrency(invoice.discountAmount, sym)}`);
  }
  if (invoice.taxAmount > 0) {
    lines.push(`Tax: +${formatPosCurrency(invoice.taxAmount, sym)}`);
  }
  lines.push(
    `GRAND TOTAL: ${formatPosCurrency(invoice.grandTotal, sym)}`,
    `Paid: ${formatPosCurrency(invoice.amountPaid, sym)}`
  );
  if (invoice.changeDue > 0) {
    lines.push(`Change Due: ${formatPosCurrency(invoice.changeDue, sym)}`);
  }
  if (invoice.notes) {
    lines.push(`Note: ${invoice.notes}`);
  }
  lines.push(`================================`, profile.receiptFooter || 'Thank you!');
  return lines.join('\n');
}

function escapeHtml(value: string): string {
  return String(value || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function printPosInvoice(
  invoice: PosInvoice,
  profile: PosBusinessProfile,
  paperWidth: ThermalPaperWidth = '80mm'
): void {
  if (typeof document === 'undefined') return;
  const sym = profile.currencySymbol || '₹';
  const isThermal = paperWidth === '58mm' || paperWidth === '80mm';
  const widthCss = paperWidth === '58mm' ? '58mm' : paperWidth === '80mm' ? '80mm' : '210mm';

  const itemRowsHtml = invoice.items
    .map(
      (item) => `
      <tr>
        <td class="item-name">
          <div><strong>${escapeHtml(item.name)}</strong></div>
          <div class="sku-sub">${escapeHtml(item.sku)}${
            item.taxRate > 0 ? ` • GST ${item.taxRate}%` : ''
          }</div>
        </td>
        <td class="num">${item.quantity} ${escapeHtml(item.unit)}</td>
        <td class="num">${escapeHtml(formatPosCurrency(item.unitPrice, sym))}</td>
        <td class="num"><strong>${escapeHtml(formatPosCurrency(item.lineTotal, sym))}</strong></td>
      </tr>`
    )
    .join('');

  const html = `<!DOCTYPE html>
<html>
<head>
  <meta charset="utf-8" />
  <title>Invoice ${escapeHtml(invoice.invoiceNumber)}</title>
  <style>
    @page {
      size: ${isThermal ? `${widthCss} auto` : 'A4'};
      margin: ${isThermal ? '2mm' : '12mm'};
    }
    * {
      box-sizing: border-box;
      -webkit-print-color-adjust: exact;
      print-color-adjust: exact;
    }
    body {
      margin: 0;
      padding: ${isThermal ? '2mm' : '16px'};
      width: ${isThermal ? widthCss : '100%'};
      max-width: ${isThermal ? widthCss : '780px'};
      font-family: ${
        isThermal
          ? "'Courier New', Courier, monospace"
          : "-apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif"
      };
      font-size: ${paperWidth === '58mm' ? '10px' : isThermal ? '11.5px' : '13px'};
      color: #000;
      background: #fff;
      line-height: 1.38;
    }
    .header {
      text-align: center;
      border-bottom: 1px dashed #000;
      padding-bottom: 8px;
      margin-bottom: 8px;
    }
    .store-name {
      font-size: ${paperWidth === '58mm' ? '13px' : isThermal ? '15px' : '22px'};
      font-weight: 800;
      letter-spacing: 0.02em;
      margin: 0 0 2px 0;
    }
    .meta {
      font-size: ${paperWidth === '58mm' ? '9.5px' : '11px'};
      margin-bottom: 8px;
      border-bottom: 1px dashed #000;
      padding-bottom: 8px;
    }
    .meta-row {
      display: flex;
      justify-content: space-between;
      gap: 6px;
      margin: 2px 0;
    }
    table {
      width: 100%;
      border-collapse: collapse;
      margin-bottom: 8px;
    }
    th {
      text-align: left;
      border-bottom: 1px solid #000;
      padding: 4px 2px;
      font-size: ${paperWidth === '58mm' ? '9px' : '10.5px'};
      text-transform: uppercase;
    }
    td {
      padding: 4px 2px;
      vertical-align: top;
      border-bottom: 1px dotted #ccc;
    }
    .num {
      text-align: right;
      white-space: nowrap;
    }
    .sku-sub {
      font-size: 9px;
      color: #333;
    }
    .totals {
      border-top: 1px dashed #000;
      padding-top: 6px;
      margin-top: 4px;
    }
    .tot-row {
      display: flex;
      justify-content: space-between;
      margin: 3px 0;
    }
    .grand-total {
      font-size: ${paperWidth === '58mm' ? '12.5px' : isThermal ? '14px' : '18px'};
      font-weight: 800;
      border-top: 1px solid #000;
      border-bottom: 1px solid #000;
      padding: 5px 0;
      margin: 6px 0;
    }
    .footer {
      text-align: center;
      margin-top: 10px;
      font-size: 10px;
      border-top: 1px dashed #000;
      padding-top: 8px;
    }
  </style>
</head>
<body>
  <div class="header">
    <div class="store-name">${escapeHtml(profile.storeName)}</div>
    ${profile.tagline ? `<div>${escapeHtml(profile.tagline)}</div>` : ''}
    ${profile.address ? `<div>${escapeHtml(profile.address)}</div>` : ''}
    ${profile.phone ? `<div>Tel: ${escapeHtml(profile.phone)}</div>` : ''}
    ${profile.taxId ? `<div><strong>${escapeHtml(profile.taxId)}</strong></div>` : ''}
  </div>

  <div class="meta">
    <div class="meta-row"><span><strong>Invoice:</strong></span><span><strong>${escapeHtml(
      invoice.invoiceNumber
    )}</strong></span></div>
    <div class="meta-row"><span>Date:</span><span>${escapeHtml(
      new Date(invoice.createdAt).toLocaleString()
    )}</span></div>
    ${
      invoice.customerName
        ? `<div class="meta-row"><span>Customer:</span><span>${escapeHtml(
            invoice.customerName
          )}</span></div>`
        : ''
    }
    ${
      invoice.customerPhone
        ? `<div class="meta-row"><span>Phone:</span><span>${escapeHtml(
            invoice.customerPhone
          )}</span></div>`
        : ''
    }
    <div class="meta-row"><span>Payment Mode:</span><span><strong>${escapeHtml(
      invoice.paymentMode.toUpperCase()
    )}</strong></span></div>
  </div>

  <table>
    <thead>
      <tr>
        <th>Item</th>
        <th class="num">Qty</th>
        <th class="num">Rate</th>
        <th class="num">Total</th>
      </tr>
    </thead>
    <tbody>
      ${itemRowsHtml}
    </tbody>
  </table>

  <div class="totals">
    <div class="tot-row"><span>Subtotal (${invoice.items.length} items)</span><span>${escapeHtml(
      formatPosCurrency(invoice.subtotal, sym)
    )}</span></div>
    ${
      invoice.discountAmount > 0
        ? `<div class="tot-row"><span>Discount</span><span>-${escapeHtml(
            formatPosCurrency(invoice.discountAmount, sym)
          )}</span></div>`
        : ''
    }
    ${
      invoice.taxAmount > 0
        ? `<div class="tot-row"><span>Tax / GST</span><span>+${escapeHtml(
            formatPosCurrency(invoice.taxAmount, sym)
          )}</span></div>`
        : ''
    }
    <div class="tot-row grand-total"><span>GRAND TOTAL</span><span>${escapeHtml(
      formatPosCurrency(invoice.grandTotal, sym)
    )}</span></div>
    <div class="tot-row"><span>Amount Paid</span><span>${escapeHtml(
      formatPosCurrency(invoice.amountPaid, sym)
    )}</span></div>
    ${
      invoice.changeDue > 0
        ? `<div class="tot-row"><span>Change Returned</span><span>${escapeHtml(
            formatPosCurrency(invoice.changeDue, sym)
          )}</span></div>`
        : ''
    }
  </div>

  ${
    invoice.notes
      ? `<div style="margin-top:6px;font-size:10px;"><strong>Note:</strong> ${escapeHtml(
          invoice.notes
        )}</div>`
      : ''
  }

  <div class="footer">
    <div>${escapeHtml(profile.receiptFooter || 'Thank you for your business!')}</div>
    <div style="margin-top:3px;font-size:8.5px;">Powered by Calculator Max Cloud POS</div>
  </div>
</body>
</html>`;

  const existingFrame = document.getElementById('calcmax-pos-print-frame');
  if (existingFrame) {
    existingFrame.remove();
  }

  const iframe = document.createElement('iframe');
  iframe.id = 'calcmax-pos-print-frame';
  iframe.style.position = 'fixed';
  iframe.style.right = '0';
  iframe.style.bottom = '0';
  iframe.style.width = '0';
  iframe.style.height = '0';
  iframe.style.border = '0';
  iframe.setAttribute('aria-hidden', 'true');
  document.body.appendChild(iframe);

  const doc = iframe.contentWindow?.document;
  if (!doc) return;
  doc.open();
  doc.write(html);
  doc.close();

  const triggerPrint = () => {
    try {
      iframe.contentWindow?.focus();
      iframe.contentWindow?.print();
    } catch {
      // ignore print errors in headless environments
    }
  };

  if (typeof window !== 'undefined' && typeof window.requestAnimationFrame === 'function') {
    window.requestAnimationFrame(triggerPrint);
  } else {
    triggerPrint();
  }
}

const ADVANCE_INVOICE_DELETE_KEY = 'calc_pos_advance_invoice_delete_v1';

export function getPosAdvanceInvoiceDeleteEnabled(userId?: string | null): boolean {
  if (typeof window === 'undefined') return false;
  try {
    const scoped = localStorage.getItem(getScopedKey(ADVANCE_INVOICE_DELETE_KEY, userId));
    if (scoped !== null) return scoped === 'true';
    return localStorage.getItem(ADVANCE_INVOICE_DELETE_KEY) === 'true';
  } catch {
    return false;
  }
}

export function setPosAdvanceInvoiceDeleteEnabled(
  enabled: boolean,
  userId?: string | null
): void {
  if (typeof window === 'undefined') return;
  try {
    localStorage.setItem(getScopedKey(ADVANCE_INVOICE_DELETE_KEY, userId), String(enabled));
    localStorage.setItem(ADVANCE_INVOICE_DELETE_KEY, String(enabled));
    window.dispatchEvent(
      new CustomEvent('calcmax:pos-advance-delete-changed', {
        detail: { enabled },
      })
    );
  } catch {
    // ignore storage restrictions
  }
}

export function buildPosInvoicePdfDoc(
  invoice: PosInvoice,
  profile: PosBusinessProfile,
  paperWidth: ThermalPaperWidth = '80mm'
): jsPDF {
  const sym = profile.currencySymbol === '₹' ? 'Rs. ' : profile.currencySymbol || '$';
  const isThermal = paperWidth === '58mm' || paperWidth === '80mm';
  const pageWidthMm = paperWidth === '58mm' ? 58 : paperWidth === '80mm' ? 80 : 210;
  const estimatedHeight = Math.max(150, 95 + invoice.items.length * 14);

  const doc = new jsPDF({
    orientation: 'portrait',
    unit: 'mm',
    format: isThermal ? [pageWidthMm, estimatedHeight] : 'a4',
  });

  const margin = isThermal ? 4 : 15;
  let y = isThermal ? 8 : 18;
  const centerX = pageWidthMm / 2;

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(isThermal ? 11 : 18);
  doc.text(profile.storeName || 'Calculator Max POS', centerX, y, { align: 'center' });
  y += isThermal ? 4.5 : 6;

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(isThermal ? 7.5 : 10);
  if (profile.address) {
    doc.text(profile.address, centerX, y, { align: 'center' });
    y += isThermal ? 3.8 : 5;
  }
  if (profile.phone || profile.taxId) {
    doc.text(
      [profile.phone ? `Tel: ${profile.phone}` : '', profile.taxId || '']
        .filter(Boolean)
        .join(' | '),
      centerX,
      y,
      { align: 'center' }
    );
    y += isThermal ? 4.5 : 6;
  }

  doc.setDrawColor(120);
  doc.line(margin, y, pageWidthMm - margin, y);
  y += isThermal ? 4 : 6;

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(isThermal ? 8 : 11);
  doc.text(`Invoice: ${invoice.invoiceNumber}`, margin, y);
  y += isThermal ? 3.8 : 5;

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(isThermal ? 7.5 : 10);
  doc.text(`Date: ${new Date(invoice.createdAt).toLocaleString()}`, margin, y);
  y += isThermal ? 3.8 : 5;

  if (invoice.customerName || invoice.customerPhone) {
    doc.text(
      `Customer: ${[invoice.customerName, invoice.customerPhone].filter(Boolean).join(' ')}`,
      margin,
      y
    );
    y += isThermal ? 3.8 : 5;
  }
  doc.text(`Payment Mode: ${invoice.paymentMode.toUpperCase()}`, margin, y);
  y += isThermal ? 4 : 6;

  doc.line(margin, y, pageWidthMm - margin, y);
  y += isThermal ? 4 : 6;

  doc.setFont('helvetica', 'bold');
  doc.text('Item', margin, y);
  doc.text('Total', pageWidthMm - margin, y, { align: 'right' });
  y += isThermal ? 3.5 : 5;
  doc.line(margin, y, pageWidthMm - margin, y);
  y += isThermal ? 4 : 6;

  doc.setFont('helvetica', 'normal');
  for (const item of invoice.items) {
    const label = `${item.name} (${item.sku})`;
    const truncated = isThermal && label.length > 26 ? `${label.slice(0, 25)}…` : label;
    doc.setFont('helvetica', 'bold');
    doc.text(truncated, margin, y);
    doc.text(`${sym}${item.lineTotal.toFixed(2)}`, pageWidthMm - margin, y, { align: 'right' });
    y += isThermal ? 3.6 : 4.8;

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(isThermal ? 6.8 : 9);
    doc.text(
      `${item.quantity} ${item.unit} x ${sym}${item.unitPrice.toFixed(2)}${
        item.taxRate > 0 ? ` (+${item.taxRate}% tax)` : ''
      }`,
      margin,
      y
    );
    doc.setFontSize(isThermal ? 7.5 : 10);
    y += isThermal ? 4.2 : 5.8;
  }

  doc.line(margin, y, pageWidthMm - margin, y);
  y += isThermal ? 4 : 6;

  const drawRightRow = (label: string, val: string, bold = false) => {
    doc.setFont('helvetica', bold ? 'bold' : 'normal');
    doc.setFontSize(bold ? (isThermal ? 9.5 : 13) : isThermal ? 7.5 : 10);
    doc.text(label, margin, y);
    doc.text(val, pageWidthMm - margin, y, { align: 'right' });
    y += bold ? (isThermal ? 5 : 7) : isThermal ? 3.8 : 5;
  };

  drawRightRow('Subtotal:', `${sym}${invoice.subtotal.toFixed(2)}`);
  if (invoice.discountAmount > 0) {
    drawRightRow('Discount:', `-${sym}${invoice.discountAmount.toFixed(2)}`);
  }
  if (invoice.taxAmount > 0) {
    drawRightRow('Tax / GST:', `+${sym}${invoice.taxAmount.toFixed(2)}`);
  }
  drawRightRow('GRAND TOTAL:', `${sym}${invoice.grandTotal.toFixed(2)}`, true);
  drawRightRow('Amount Paid:', `${sym}${invoice.amountPaid.toFixed(2)}`);
  if (invoice.changeDue > 0) {
    drawRightRow('Change Due:', `${sym}${invoice.changeDue.toFixed(2)}`);
  }

  y += isThermal ? 3 : 6;
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(isThermal ? 7 : 9.5);
  doc.text(profile.receiptFooter || 'Thank you for your business!', centerX, y, {
    align: 'center',
  });

  return doc;
}

export function generatePosInvoicePdfFile(
  invoice: PosInvoice,
  profile: PosBusinessProfile,
  paperWidth: ThermalPaperWidth = '80mm'
): { file: File; blob: Blob; filename: string } {
  const doc = buildPosInvoicePdfDoc(invoice, profile, paperWidth);
  const filename = `${invoice.invoiceNumber}.pdf`;
  const arrayBuffer = doc.output('arraybuffer');
  const blob = new Blob([arrayBuffer], { type: 'application/pdf' });
  const file = new File([blob], filename, {
    type: 'application/pdf',
    lastModified: Date.now(),
  });
  return { file, blob, filename };
}

export function downloadPosInvoicePdf(
  invoice: PosInvoice,
  profile: PosBusinessProfile,
  paperWidth: ThermalPaperWidth = '80mm'
): void {
  const doc = buildPosInvoicePdfDoc(invoice, profile, paperWidth);
  doc.save(`${invoice.invoiceNumber}.pdf`);
}

interface CompactInvoicePdfPayload {
  s: string;
  a: string;
  p: string;
  t: string;
  c: string;
  f: string;
  w: ThermalPaperWidth;
  n: string;
  d: string;
  cn?: string;
  cp?: string;
  pm: PaymentMode;
  st: number;
  da: number;
  ta: number;
  gt: number;
  ap: number;
  cd: number;
  no?: string;
  i: Array<[string, string, number, string, number, number, number]>;
}

export function encodePosInvoicePdfPayload(
  invoice: PosInvoice,
  profile: PosBusinessProfile,
  paperWidth: ThermalPaperWidth = '80mm'
): string {
  const compact: CompactInvoicePdfPayload = {
    s: profile.storeName || 'Calculator Max POS',
    a: profile.address || '',
    p: profile.phone || '',
    t: profile.taxId || '',
    c: profile.currencySymbol || '₹',
    f: profile.receiptFooter || 'Thank you for your business!',
    w: paperWidth,
    n: invoice.invoiceNumber,
    d: invoice.createdAt,
    cn: invoice.customerName || undefined,
    cp: invoice.customerPhone || undefined,
    pm: invoice.paymentMode,
    st: invoice.subtotal,
    da: invoice.discountAmount,
    ta: invoice.taxAmount,
    gt: invoice.grandTotal,
    ap: invoice.amountPaid,
    cd: invoice.changeDue,
    no: invoice.notes || undefined,
    i: invoice.items.map((item) => [
      item.name,
      item.sku,
      item.quantity,
      item.unit,
      item.unitPrice,
      item.taxRate,
      item.lineTotal,
    ]),
  };
  const json = JSON.stringify(compact);
  if (typeof Buffer !== 'undefined') {
    return Buffer.from(json, 'utf-8').toString('base64url');
  }
  const bytes = new TextEncoder().encode(json);
  let binary = '';
  for (let idx = 0; idx < bytes.length; idx++) {
    binary += String.fromCharCode(bytes[idx]);
  }
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

export function decodePosInvoicePdfPayload(token: string): {
  invoice: PosInvoice;
  profile: PosBusinessProfile;
  paperWidth: ThermalPaperWidth;
} | null {
  try {
    let json = '';
    if (typeof Buffer !== 'undefined') {
      json = Buffer.from(token, 'base64url').toString('utf-8');
    } else {
      const base64 = token.replace(/-/g, '+').replace(/_/g, '/');
      const padded = base64 + '==='.slice((base64.length + 3) % 4);
      const binary = atob(padded);
      const bytes = new Uint8Array(binary.length);
      for (let idx = 0; idx < binary.length; idx++) {
        bytes[idx] = binary.charCodeAt(idx);
      }
      json = new TextDecoder().decode(bytes);
    }
    const parsed = JSON.parse(json) as CompactInvoicePdfPayload;
    if (!parsed || !parsed.n || !Array.isArray(parsed.i)) return null;

    const profile: PosBusinessProfile = {
      storeName: parsed.s || 'Calculator Max POS',
      tagline: '',
      address: parsed.a || '',
      phone: parsed.p || '',
      taxId: parsed.t || '',
      currencySymbol: parsed.c || '₹',
      defaultTaxRate: 0,
      receiptFooter: parsed.f || 'Thank you for your business!',
      preferredPrintWidth: parsed.w || '80mm',
    };

    const invoice: PosInvoice = {
      id: parsed.n,
      invoiceNumber: parsed.n,
      items: parsed.i.map((tuple, idx) => ({
        id: `item_${idx}`,
        productId: null,
        sku: tuple[1] || 'SKU',
        name: tuple[0] || 'Item',
        quantity: Number(tuple[2]) || 1,
        unit: tuple[3] || 'pcs',
        unitPrice: Number(tuple[4]) || 0,
        discountPercent: 0,
        taxRate: Number(tuple[5]) || 0,
        lineSubtotal: (Number(tuple[2]) || 1) * (Number(tuple[4]) || 0),
        lineDiscount: 0,
        lineTax: 0,
        lineTotal: Number(tuple[6]) || 0,
      })),
      subtotal: Number(parsed.st) || 0,
      discountAmount: Number(parsed.da) || 0,
      extraDiscountPercent: 0,
      taxAmount: Number(parsed.ta) || 0,
      grandTotal: Number(parsed.gt) || 0,
      paymentMode: parsed.pm || 'cash',
      amountPaid: Number(parsed.ap) || 0,
      changeDue: Number(parsed.cd) || 0,
      customerName: parsed.cn,
      customerPhone: parsed.cp,
      notes: parsed.no,
      createdAt: parsed.d || new Date().toISOString(),
    };

    return {
      invoice,
      profile,
      paperWidth: parsed.w || '80mm',
    };
  } catch {
    return null;
  }
}

export function buildPosInvoiceDirectPdfUrl(
  invoice: PosInvoice,
  profile: PosBusinessProfile,
  paperWidth: ThermalPaperWidth = '80mm'
): string {
  const filename = `${invoice.invoiceNumber}.pdf`;
  const token = encodePosInvoicePdfPayload(invoice, profile, paperWidth);
  const origin =
    typeof window !== 'undefined' && window.location?.origin
      ? window.location.origin
      : '';
  return `${origin}/api/pos/invoice-pdf/${encodeURIComponent(filename)}?d=${encodeURIComponent(token)}`;
}

export interface WhatsAppPdfIntentResult {
  method: 'native-intent' | 'android-intent' | 'ios-scheme' | 'direct-link';
  filename: string;
  normalizedDigits: string;
  intentUri: string;
}

function arrayBufferToBase64(buffer: ArrayBuffer): string {
  const bytes = new Uint8Array(buffer);
  const chunkSize = 0x8000;
  let binary = '';
  for (let offset = 0; offset < bytes.length; offset += chunkSize) {
    const slice = bytes.subarray(offset, offset + chunkSize);
    binary += String.fromCharCode.apply(null, Array.from(slice));
  }
  return btoa(binary);
}

/**
 * Generates the invoice PDF in memory and invokes WhatsApp directly using an explicit
 * package intent (com.whatsapp) / native intent bridge, bypassing intermediary file
 * downloads and OS share sheets.
 */
export function sharePosInvoiceViaWhatsAppIntent(
  invoice: PosInvoice,
  profile: PosBusinessProfile,
  paperWidth: ThermalPaperWidth = '80mm'
): WhatsAppPdfIntentResult {
  const filename = `${invoice.invoiceNumber}.pdf`;
  const directPdfUrl = buildPosInvoiceDirectPdfUrl(invoice, profile, paperWidth);

  // Normalize stored customer mobile number for direct WhatsApp JID & intent routing
  let digits = (invoice.customerPhone || '').replace(/[^\d]/g, '');
  if (digits.length === 11 && digits.startsWith('0')) {
    digits = digits.slice(1);
  }
  const normalizedDigits =
    digits.length === 10 && (!profile.currencySymbol || profile.currencySymbol === '₹')
      ? `91${digits}`
      : digits;
  const jid = normalizedDigits ? `${normalizedDigits}@s.whatsapp.net` : '';

  // Generate actual PDF binary in memory for explicit ACTION_SEND application/pdf intent attachment
  const doc = buildPosInvoicePdfDoc(invoice, profile, paperWidth);
  const pdfArrayBuffer = doc.output('arraybuffer');
  const pdfBlob = new Blob([pdfArrayBuffer], { type: 'application/pdf' });
  const pdfFile = new File([pdfBlob], filename, {
    type: 'application/pdf',
    lastModified: Date.now(),
  });
  const pdfBase64 = typeof btoa === 'function' ? arrayBufferToBase64(pdfArrayBuffer) : '';

  const encodedPdfUrl = encodeURIComponent(directPdfUrl);
  const waWebUrl = normalizedDigits
    ? `https://wa.me/${normalizedDigits}?text=${encodedPdfUrl}`
    : `https://wa.me/?text=${encodedPdfUrl}`;

  const whatsappSchemeUrl = normalizedDigits
    ? `whatsapp://send?phone=${normalizedDigits}&text=${encodedPdfUrl}`
    : `whatsapp://send?text=${encodedPdfUrl}`;

  const androidIntentPath = normalizedDigits
    ? `send?phone=${normalizedDigits}&text=${encodedPdfUrl}`
    : `send?text=${encodedPdfUrl}`;

  // Explicit Android Intent URI targeting com.whatsapp directly with PDF metadata and clean fallback
  const androidIntentUrl = [
    `intent://${androidIntentPath}#Intent`,
    'scheme=whatsapp',
    'action=android.intent.action.VIEW',
    'package=com.whatsapp',
    jid ? `S.jid=${encodeURIComponent(jid)}` : '',
    `S.pdf_filename=${encodeURIComponent(filename)}`,
    `S.pdf_mime=${encodeURIComponent('application/pdf')}`,
    `S.pdf_url=${encodedPdfUrl}`,
    `S.browser_fallback_url=${encodeURIComponent(waWebUrl)}`,
    'end',
  ]
    .filter(Boolean)
    .join(';');

  if (typeof window === 'undefined' || typeof document === 'undefined') {
    return {
      method: 'direct-link',
      filename,
      normalizedDigits,
      intentUri: waWebUrl,
    };
  }

  // 1. Explicit Native Intent Bridge (Android WebView / TWA / Capacitor / iOS WKWebView)
  // Allows host container to fire Intent(Intent.ACTION_SEND).setPackage("com.whatsapp") with PDF FileProvider URI
  const intentPayload = {
    action: 'android.intent.action.SEND',
    packageName: 'com.whatsapp',
    mimeType: 'application/pdf',
    phone: normalizedDigits,
    jid,
    filename,
    pdfBase64,
    pdfUrl: directPdfUrl,
    invoiceNumber: invoice.invoiceNumber,
  };

  try {
    const customIntentEvent = new CustomEvent('calcmax:whatsapp-pdf-intent', {
      cancelable: true,
      detail: { ...intentPayload, file: pdfFile, blob: pdfBlob },
    });
    const notHandledByEvent = window.dispatchEvent(customIntentEvent);
    if (!notHandledByEvent) {
      return {
        method: 'native-intent',
        filename,
        normalizedDigits,
        intentUri: androidIntentUrl,
      };
    }

    const host = window as Window & {
      Android?: {
        sharePdfToWhatsApp?: (
          phone: string,
          filename: string,
          pdfBase64: string,
          pdfUrl: string
        ) => boolean | void;
        sendWhatsAppPdfIntent?: (payloadJson: string) => boolean | void;
        shareWhatsAppPdf?: (payloadJson: string) => boolean | void;
      };
      webkit?: {
        messageHandlers?: {
          shareWhatsAppPdf?: { postMessage?: (payload: unknown) => void };
        };
      };
    };

    if (typeof host.Android?.sendWhatsAppPdfIntent === 'function') {
      host.Android.sendWhatsAppPdfIntent(JSON.stringify(intentPayload));
      return {
        method: 'native-intent',
        filename,
        normalizedDigits,
        intentUri: androidIntentUrl,
      };
    }
    if (typeof host.Android?.sharePdfToWhatsApp === 'function') {
      host.Android.sharePdfToWhatsApp(normalizedDigits, filename, pdfBase64, directPdfUrl);
      return {
        method: 'native-intent',
        filename,
        normalizedDigits,
        intentUri: androidIntentUrl,
      };
    }
    if (typeof host.Android?.shareWhatsAppPdf === 'function') {
      host.Android.shareWhatsAppPdf(JSON.stringify(intentPayload));
      return {
        method: 'native-intent',
        filename,
        normalizedDigits,
        intentUri: androidIntentUrl,
      };
    }
    if (typeof host.webkit?.messageHandlers?.shareWhatsAppPdf?.postMessage === 'function') {
      host.webkit.messageHandlers.shareWhatsAppPdf.postMessage(intentPayload);
      return {
        method: 'native-intent',
        filename,
        normalizedDigits,
        intentUri: whatsappSchemeUrl,
      };
    }
  } catch {
    // Fall through to explicit OS intent URI dispatch
  }

  const ua = (navigator.userAgent || '').toLowerCase();
  const isAndroid = /android/.test(ua);
  const isIOS = /iphone|ipad|ipod/.test(ua);
  const isEmbeddedIframe = (() => {
    try {
      return window.self !== window.top;
    } catch {
      return true;
    }
  })();

  // 2. Android Browser / PWA: fire explicit intent:// targeting com.whatsapp directly
  if (isAndroid) {
    const link = document.createElement('a');
    link.href = androidIntentUrl;
    if (isEmbeddedIframe) {
      link.target = '_top';
    }
    link.rel = 'noopener noreferrer';
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    return {
      method: 'android-intent',
      filename,
      normalizedDigits,
      intentUri: androidIntentUrl,
    };
  }

  // 3. iOS: invoke explicit whatsapp:// app scheme directly (bypasses web interstitial & share sheet)
  if (isIOS) {
    const link = document.createElement('a');
    link.href = whatsappSchemeUrl;
    if (isEmbeddedIframe) {
      link.target = '_top';
    }
    link.rel = 'noopener noreferrer';
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    return {
      method: 'ios-scheme',
      filename,
      normalizedDigits,
      intentUri: whatsappSchemeUrl,
    };
  }

  // 4. Desktop / Other platforms: open direct WhatsApp chat link without downloads or share sheet
  const link = document.createElement('a');
  link.href = waWebUrl;
  link.target = '_blank';
  link.rel = 'noopener noreferrer';
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  return {
    method: 'direct-link',
    filename,
    normalizedDigits,
    intentUri: waWebUrl,
  };
}

export function exportCsvFile(filename: string, rows: string[][]): void {
  if (typeof document === 'undefined') return;
  const csvContent = rows
    .map((row) =>
      row
        .map((cell) => {
          const str = String(cell ?? '');
          return /[",\n]/.test(str) ? `"${str.replace(/"/g, '""')}"` : str;
        })
        .join(',')
    )
    .join('\n');

  const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}
