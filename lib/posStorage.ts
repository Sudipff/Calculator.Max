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
  upiId: string;
  currencySymbol: string;
  defaultTaxRate: number;
  enableItemTax: boolean;
  receiptFooter: string;
  preferredPrintWidth: ThermalPaperWidth;
  updatedAt?: string;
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

export interface PosCurrentBillDraft {
  cartItems: PosInvoiceItem[];
  customerName: string;
  customerPhone: string;
  discountType: 'percent' | 'flat';
  discountValue: string;
  billTaxRate: string;
  paymentMode: PaymentMode;
  cashTendered: string;
  splitCashAmount: string;
  splitDigitalAmount: string;
  invoiceNotes: string;
  updatedAt?: string;
}

const PRODUCTS_STORAGE_PREFIX = 'calc_pos_products_v1';
const INVOICES_STORAGE_PREFIX = 'calc_pos_invoices_v1';
const PROFILE_STORAGE_PREFIX = 'calc_pos_store_profile_v1';
const CUSTOMERS_STORAGE_PREFIX = 'calc_pos_customer_profiles_v1';
const SEEDED_FLAG_PREFIX = 'calc_pos_seeded_v1';
const OFFLINE_QUEUE_PREFIX = 'calc_pos_offline_queue_v1';
const CURRENT_BILL_DRAFT_PREFIX = 'calc_pos_current_bill_draft_v1';
const CURRENT_BILL_DRAFT_ACTIVE_KEY = 'calc_pos_current_bill_draft_active_v1';

export interface PosCustomerProfile {
  phoneKey: string;
  nameKey?: string;
  customerPhone: string;
  customerName: string;
  updatedAt: string;
}

export interface PosCustomerMatch {
  customerName: string;
  customerPhone: string;
  updatedAt: string;
}

export const MAX_POS_INVENTORY_ITEMS = 50;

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
  upiId: '',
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

function getScopeId(userId?: string | null): string {
  return userId && userId.trim() ? userId.trim() : 'guest';
}

// ============================================================================
// HIGH-SPEED L1 IN-MEMORY CACHE, TOMBSTONE REGISTRY, & REAL-TIME BROADCAST BUS
// ============================================================================
const l1ProductsCache = new Map<string, PosProduct[]>();
const l1InvoicesCache = new Map<string, PosInvoice[]>();
const l1ProfileCache = new Map<string, PosBusinessProfile>();
const l1CustomersDirectoryCache = new Map<string, PosCustomerProfile[]>();
const lastSyncTimestampMap = new Map<string, string>();
const deletedProductTombstones = new Map<string, Set<string>>();
const deletedInvoiceTombstones = new Map<string, Set<string>>();
const inFlightSyncPromises = new Map<
  string,
  Promise<{
    products: PosProduct[];
    invoices: PosInvoice[];
    profile: PosBusinessProfile;
    cloudConnected: boolean;
    cloudWarning?: string;
  }>
>();

const CLIENT_INSTANCE_ID = `pos_client_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
let activeRealtimeChannel: any = null;
let activeRealtimeChannelUserId: string | null = null;
let localBroadcastChannel: BroadcastChannel | null = null;

export type PosRealtimeMutationPayload =
  | {
      type: 'product_upsert';
      senderId: string;
      userId: string;
      product: PosProduct;
      timestamp: number;
    }
  | {
      type: 'product_stock';
      senderId: string;
      userId: string;
      productId: string;
      stockQty: number;
      updatedAt: string;
      timestamp: number;
    }
  | {
      type: 'product_delete';
      senderId: string;
      userId: string;
      productId: string;
      timestamp: number;
    }
  | {
      type: 'invoice_create';
      senderId: string;
      userId: string;
      invoice: PosInvoice;
      updatedProducts?: { id: string; stockQty: number; updatedAt: string }[];
      timestamp: number;
    }
  | {
      type: 'invoice_delete';
      senderId: string;
      userId: string;
      invoiceId: string;
      timestamp: number;
    }
  | {
      type: 'profile_upsert';
      senderId: string;
      userId: string;
      profile: PosBusinessProfile;
      timestamp: number;
    }
  | {
      type: 'customer_upsert';
      senderId: string;
      userId: string;
      customer: PosCustomerProfile;
      timestamp: number;
    };

function getTombstoneSet(
  map: Map<string, Set<string>>,
  userId?: string | null
): Set<string> {
  const scope = getScopeId(userId);
  let set = map.get(scope);
  if (!set) {
    set = new Set<string>();
    map.set(scope, set);
  }
  return set;
}

function ensureLocalBroadcastChannel(): BroadcastChannel | null {
  if (typeof window === 'undefined' || typeof BroadcastChannel === 'undefined') {
    return null;
  }
  if (!localBroadcastChannel) {
    try {
      localBroadcastChannel = new BroadcastChannel('calcmax_pos_realtime_bus_v2');
      localBroadcastChannel.onmessage = (event) => {
        const payload = event?.data as PosRealtimeMutationPayload | undefined;
        if (!payload || payload.senderId === CLIENT_INSTANCE_ID) return;
        applyRealtimePosMutation(payload, payload.userId);
      };
    } catch {
      localBroadcastChannel = null;
    }
  }
  return localBroadcastChannel;
}

export function registerPosRealtimeChannel(channel: any, userId?: string | null): void {
  activeRealtimeChannel = channel;
  activeRealtimeChannelUserId = userId ? userId.trim() : null;
  ensureLocalBroadcastChannel();
}

export function emitPosRealtimeMutation(
  mutation:
    | { type: 'product_upsert'; product: PosProduct }
    | { type: 'product_stock'; productId: string; stockQty: number; updatedAt: string }
    | { type: 'product_delete'; productId: string }
    | {
        type: 'invoice_create';
        invoice: PosInvoice;
        updatedProducts?: { id: string; stockQty: number; updatedAt: string }[];
      }
    | { type: 'invoice_delete'; invoiceId: string }
    | { type: 'profile_upsert'; profile: PosBusinessProfile }
    | { type: 'customer_upsert'; customer: PosCustomerProfile },
  userId?: string | null
): void {
  const scope = getScopeId(userId);
  const fullPayload: PosRealtimeMutationPayload = {
    ...mutation,
    senderId: CLIENT_INSTANCE_ID,
    userId: scope,
    timestamp: Date.now(),
  } as PosRealtimeMutationPayload;

  // 1. Instant 0ms same-device cross-tab synchronization via BroadcastChannel
  try {
    const bc = ensureLocalBroadcastChannel();
    bc?.postMessage(fullPayload);
  } catch {
    // ignore BroadcastChannel errors
  }

  // 2. Instant sub-50ms cross-device WebSocket broadcast via Supabase Realtime Channel
  if (
    activeRealtimeChannel &&
    userId &&
    activeRealtimeChannelUserId === userId.trim() &&
    typeof activeRealtimeChannel.send === 'function'
  ) {
    try {
      void activeRealtimeChannel.send({
        type: 'broadcast',
        event: 'pos_mutation',
        payload: fullPayload,
      });
    } catch {
      // ignore channel broadcast errors when offline
    }
  }
}

export function broadcastPosUpdate() {
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent('calcmax:pos-updated'));
  }
}

/**
 * Directly applies a real-time mutation (either from Supabase Broadcast, BroadcastChannel,
 * or Postgres WAL `postgres_changes` payload) into L1 cache and localStorage in 0ms
 * without requiring a full HTTP round-trip refetch.
 */
export function applyRealtimePosMutation(
  payload: PosRealtimeMutationPayload,
  userId?: string | null
): {
  products: PosProduct[];
  invoices: PosInvoice[];
  profile: PosBusinessProfile;
  changed: boolean;
} {
  const targetUserId = userId || payload.userId;
  let products = getLocalPosProducts(targetUserId);
  let invoices = getLocalPosInvoices(targetUserId);
  let profile = getPosBusinessProfile(targetUserId);
  let changed = false;

  if (payload.type === 'product_upsert' && payload.product) {
    const incoming = mapDbRowToProduct(payload.product);
    if (!LEGACY_SAMPLE_PRODUCT_IDS.has(incoming.id)) {
      getTombstoneSet(deletedProductTombstones, targetUserId).delete(incoming.id);
      const idx = products.findIndex((p) => p.id === incoming.id);
      if (idx >= 0) {
        const existingTime = Date.parse(products[idx].updatedAt) || 0;
        const incomingTime = Date.parse(incoming.updatedAt) || Date.now();
        if (incomingTime >= existingTime) {
          products = products
            .map((p, i) => (i === idx ? incoming : p))
            .sort((a, b) => a.name.localeCompare(b.name));
          saveLocalPosProducts(products, targetUserId);
          changed = true;
        }
      } else {
        products = [incoming, ...products].sort((a, b) => a.name.localeCompare(b.name));
        saveLocalPosProducts(products, targetUserId);
        changed = true;
      }
    }
  } else if (payload.type === 'product_stock' && payload.productId) {
    const idx = products.findIndex((p) => p.id === payload.productId);
    if (idx >= 0) {
      const current = products[idx];
      if (current.stockQty !== payload.stockQty) {
        products = products.map((p, i) =>
          i === idx
            ? {
                ...p,
                stockQty: Math.max(0, Number(payload.stockQty) || 0),
                updatedAt: payload.updatedAt || new Date().toISOString(),
              }
            : p
        );
        saveLocalPosProducts(products, targetUserId);
        changed = true;
      }
    }
  } else if (payload.type === 'product_delete' && payload.productId) {
    getTombstoneSet(deletedProductTombstones, targetUserId).add(payload.productId);
    if (products.some((p) => p.id === payload.productId)) {
      products = products.filter((p) => p.id !== payload.productId);
      saveLocalPosProducts(products, targetUserId);
      changed = true;
    }
  } else if (payload.type === 'invoice_create' && payload.invoice) {
    const incomingInv = mapDbRowToInvoice({ ...payload.invoice, syncedToCloud: true });
    getTombstoneSet(deletedInvoiceTombstones, targetUserId).delete(incomingInv.id);
    const exists = invoices.some((inv) => inv.id === incomingInv.id);
    invoices = [
      incomingInv,
      ...invoices.filter((inv) => inv.id !== incomingInv.id),
    ].sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
    saveLocalPosInvoices(invoices, targetUserId);
    if (incomingInv.customerPhone && incomingInv.customerName) {
      upsertLocalPosCustomerProfile(
        incomingInv.customerPhone,
        incomingInv.customerName,
        targetUserId,
        incomingInv.updatedAt || incomingInv.createdAt
      );
    }
    changed = true;

    if (Array.isArray(payload.updatedProducts) && payload.updatedProducts.length > 0) {
      const updatesById = new Map(payload.updatedProducts.map((u) => [u.id, u]));
      products = products.map((p) => {
        const upd = updatesById.get(p.id);
        return upd ? { ...p, stockQty: upd.stockQty, updatedAt: upd.updatedAt } : p;
      });
      saveLocalPosProducts(products, targetUserId);
    } else if (!exists && Array.isArray(incomingInv.items) && incomingInv.items.length > 0) {
      // If received via Postgres INSERT event without explicit updatedProducts array, deduct stock locally if not already deducted
      const soldMap = new Map<string, number>();
      for (const item of incomingInv.items) {
        if (item.productId) {
          soldMap.set(
            item.productId,
            (soldMap.get(item.productId) || 0) + (Number(item.quantity) || 0)
          );
        }
      }
      if (soldMap.size > 0) {
        products = products.map((p) => {
          const sold = soldMap.get(p.id);
          if (!sold) return p;
          const pTime = Date.parse(p.updatedAt) || 0;
          const invTime = Date.parse(incomingInv.createdAt) || 0;
          if (pTime >= invTime) return p;
          return {
            ...p,
            stockQty: Math.max(0, Number((p.stockQty - sold).toFixed(3))),
            updatedAt: incomingInv.updatedAt || new Date().toISOString(),
          };
        });
        saveLocalPosProducts(products, targetUserId);
      }
    }
  } else if (payload.type === 'invoice_delete' && payload.invoiceId) {
    getTombstoneSet(deletedInvoiceTombstones, targetUserId).add(payload.invoiceId);
    if (invoices.some((inv) => inv.id === payload.invoiceId)) {
      invoices = invoices.filter((inv) => inv.id !== payload.invoiceId);
      saveLocalPosInvoices(invoices, targetUserId);
      changed = true;
    }
  } else if (payload.type === 'profile_upsert' && payload.profile) {
    const incomingProf = normalizePosBusinessProfile(payload.profile);
    profile = savePosBusinessProfile(incomingProf, targetUserId, {
      preserveTimestamp: true,
    });
    changed = true;
  } else if (payload.type === 'customer_upsert' && payload.customer) {
    upsertLocalPosCustomerProfile(
      payload.customer.customerPhone,
      payload.customer.customerName,
      targetUserId,
      payload.customer.updatedAt
    );
    changed = true;
  }

  return { products, invoices, profile, changed };
}

/**
 * Translates a raw Supabase `postgres_changes` payload (`INSERT`, `UPDATE`, `DELETE`)
 * directly into an instantaneous L1 cache + state update with zero HTTP latency.
 */
export function applyPostgresChangePayload(
  table: 'pos_products' | 'pos_invoices' | 'pos_store_profiles' | 'pos_customers',
  payload: { eventType?: string; new?: any; old?: any },
  userId?: string | null
): {
  products: PosProduct[];
  invoices: PosInvoice[];
  profile: PosBusinessProfile;
  handledDirectly: boolean;
} {
  const eventType = String(payload?.eventType || '').toUpperCase();
  const scope = getScopeId(userId);

  if (table === 'pos_products') {
    if ((eventType === 'INSERT' || eventType === 'UPDATE') && payload?.new?.id) {
      const res = applyRealtimePosMutation(
        {
          type: 'product_upsert',
          senderId: 'postgres_wal',
          userId: scope,
          product: mapDbRowToProduct(payload.new),
          timestamp: Date.now(),
        },
        userId
      );
      return { ...res, handledDirectly: true };
    }
    if (eventType === 'DELETE' && payload?.old?.id) {
      const res = applyRealtimePosMutation(
        {
          type: 'product_delete',
          senderId: 'postgres_wal',
          userId: scope,
          productId: String(payload.old.id),
          timestamp: Date.now(),
        },
        userId
      );
      return { ...res, handledDirectly: true };
    }
  } else if (table === 'pos_invoices') {
    if ((eventType === 'INSERT' || eventType === 'UPDATE') && payload?.new?.id) {
      const res = applyRealtimePosMutation(
        {
          type: 'invoice_create',
          senderId: 'postgres_wal',
          userId: scope,
          invoice: mapDbRowToInvoice({ ...payload.new, syncedToCloud: true }),
          timestamp: Date.now(),
        },
        userId
      );
      return { ...res, handledDirectly: true };
    }
    if (eventType === 'DELETE' && payload?.old?.id) {
      const res = applyRealtimePosMutation(
        {
          type: 'invoice_delete',
          senderId: 'postgres_wal',
          userId: scope,
          invoiceId: String(payload.old.id),
          timestamp: Date.now(),
        },
        userId
      );
      return { ...res, handledDirectly: true };
    }
  } else if (table === 'pos_store_profiles') {
    if ((eventType === 'INSERT' || eventType === 'UPDATE') && payload?.new) {
      const res = applyRealtimePosMutation(
        {
          type: 'profile_upsert',
          senderId: 'postgres_wal',
          userId: scope,
          profile: normalizePosBusinessProfile(payload.new),
          timestamp: Date.now(),
        },
        userId
      );
      return { ...res, handledDirectly: true };
    }
  } else if (table === 'pos_customers') {
    if ((eventType === 'INSERT' || eventType === 'UPDATE') && payload?.new) {
      const rawPhone = String(payload.new.customer_phone ?? payload.new.customerPhone ?? '').trim();
      const rawName = String(payload.new.customer_name ?? payload.new.customerName ?? '').trim();
      const rawKey = String(payload.new.phone_key ?? payload.new.phoneKey ?? rawPhone.replace(/\D/g, '')).trim();
      if (rawPhone && rawName) {
        const res = applyRealtimePosMutation(
          {
            type: 'customer_upsert',
            senderId: 'postgres_wal',
            userId: scope,
            customer: {
              phoneKey: rawKey || rawPhone,
              customerPhone: rawPhone,
              customerName: rawName,
              updatedAt: String(payload.new.updated_at ?? payload.new.updatedAt ?? new Date().toISOString()),
            },
            timestamp: Date.now(),
          },
          userId
        );
        return { ...res, handledDirectly: true };
      }
    }
  }

  return {
    products: getLocalPosProducts(userId),
    invoices: getLocalPosInvoices(userId),
    profile: getPosBusinessProfile(userId),
    handledDirectly: false,
  };
}

export function normalizePosBusinessProfile(raw: any): PosBusinessProfile {
  if (!raw || typeof raw !== 'object') {
    return { ...DEFAULT_BUSINESS_PROFILE };
  }
  const printWidthRaw = String(
    raw.preferredPrintWidth ?? raw.preferred_print_width ?? DEFAULT_BUSINESS_PROFILE.preferredPrintWidth
  ).toLowerCase();
  const preferredPrintWidth: ThermalPaperWidth =
    printWidthRaw === '58mm' || printWidthRaw === '80mm' || printWidthRaw === 'a4'
      ? printWidthRaw
      : '80mm';

  const merged: PosBusinessProfile = {
    storeName: String(raw.storeName ?? raw.store_name ?? ''),
    tagline: String(raw.tagline ?? ''),
    address: String(raw.address ?? ''),
    phone: String(raw.phone ?? ''),
    taxId: String(raw.taxId ?? raw.tax_id ?? ''),
    upiId: String(raw.upiId ?? raw.upi_id ?? ''),
    currencySymbol: String(raw.currencySymbol ?? raw.currency_symbol ?? '₹') || '₹',
    defaultTaxRate: Math.min(100, Math.max(0, Number(raw.defaultTaxRate ?? raw.default_tax_rate ?? 0) || 0)),
    enableItemTax:
      raw.enableItemTax !== undefined
        ? Boolean(raw.enableItemTax)
        : raw.enable_item_tax !== undefined
          ? Boolean(raw.enable_item_tax)
          : true,
    receiptFooter: String(raw.receiptFooter ?? raw.receipt_footer ?? ''),
    preferredPrintWidth,
    updatedAt:
      typeof (raw.updatedAt ?? raw.updated_at) === 'string' && (raw.updatedAt ?? raw.updated_at)
        ? String(raw.updatedAt ?? raw.updated_at)
        : undefined,
  };

  // Clear legacy mock profile values if they were previously saved untouched
  if (merged.storeName === 'Calculator Max Retail POS') merged.storeName = '';
  if (merged.tagline === 'Cloud-Synchronized Billing & Inventory') merged.tagline = '';
  if (merged.address === '100 Commerce Plaza, Main Street') merged.address = '';
  if (merged.phone === '+1 (555) 234-5678') merged.phone = '';
  if (merged.taxId === 'GSTIN: 27AABCC1234D1Z5') merged.taxId = '';
  return merged;
}

export function hasCustomPosBusinessProfile(profile?: Partial<PosBusinessProfile> | null): boolean {
  if (!profile) return false;
  return Boolean(
    (profile.storeName && profile.storeName.trim()) ||
      (profile.tagline && profile.tagline.trim()) ||
      (profile.address && profile.address.trim()) ||
      (profile.phone && profile.phone.trim()) ||
      (profile.taxId && profile.taxId.trim()) ||
      (profile.upiId && profile.upiId.trim()) ||
      (profile.receiptFooter && profile.receiptFooter.trim()) ||
      (typeof profile.defaultTaxRate === 'number' && profile.defaultTaxRate > 0) ||
      (profile.currencySymbol && profile.currencySymbol !== '₹') ||
      (profile.preferredPrintWidth && profile.preferredPrintWidth !== '80mm') ||
      profile.enableItemTax === false
  );
}

export function getPosBusinessProfile(userId?: string | null): PosBusinessProfile {
  if (typeof window === 'undefined') return DEFAULT_BUSINESS_PROFILE;
  const scope = getScopeId(userId);
  const cached = l1ProfileCache.get(scope);
  if (cached) return cached;

  try {
    const raw = localStorage.getItem(getScopedKey(PROFILE_STORAGE_PREFIX, userId));
    if (!raw) return DEFAULT_BUSINESS_PROFILE;
    const parsed = JSON.parse(raw);
    const normalized = normalizePosBusinessProfile(parsed);
    l1ProfileCache.set(scope, normalized);
    return normalized;
  } catch {
    return DEFAULT_BUSINESS_PROFILE;
  }
}

export function savePosBusinessProfile(
  profile: PosBusinessProfile,
  userId?: string | null,
  options?: { preserveTimestamp?: boolean; silent?: boolean }
): PosBusinessProfile {
  const normalized = normalizePosBusinessProfile({
    ...profile,
    updatedAt:
      options?.preserveTimestamp && profile.updatedAt
        ? profile.updatedAt
        : new Date().toISOString(),
  });
  const scope = getScopeId(userId);
  l1ProfileCache.set(scope, normalized);

  if (typeof window === 'undefined') return normalized;
  try {
    localStorage.setItem(getScopedKey(PROFILE_STORAGE_PREFIX, userId), JSON.stringify(normalized));
    if (!options?.silent) {
      broadcastPosUpdate();
    }
  } catch {
    // ignore storage errors
  }
  return normalized;
}

export async function savePosBusinessProfileCloudFirst(
  profile: PosBusinessProfile,
  userId?: string | null
): Promise<{ profile: PosBusinessProfile; synced: boolean }> {
  const stamped = savePosBusinessProfile(profile, userId);
  emitPosRealtimeMutation({ type: 'profile_upsert', profile: stamped }, userId);

  if (!userId) {
    return { profile: stamped, synced: false };
  }

  let metadataSynced = false;
  let apiSynced = false;

  // Layer 1: Sync directly to Supabase Auth user_metadata so profile is immediately tied to the user's cloud account across devices
  try {
    const supabase = createClient();
    const { error: authErr } = await supabase.auth.updateUser({
      data: {
        pos_business_profile: stamped,
      },
    });
    if (!authErr) {
      metadataSynced = true;
    }
  } catch {
    // ignore client auth update error
  }

  // Layer 2: Sync to /api/pos (which writes to public.pos_store_profiles AND user_metadata server-side)
  try {
    const headers = await getAuthHeaders();
    if (!headers.Authorization) {
      enqueueOfflinePosAction('upsert_store_profile', { profile: stamped }, userId);
      return { profile: stamped, synced: metadataSynced };
    }

    const res = await fetch('/api/pos', {
      method: 'POST',
      headers,
      body: JSON.stringify({
        action: 'upsert_store_profile',
        profile: stamped,
      }),
    });

    if (res.ok) {
      apiSynced = true;
    } else {
      enqueueOfflinePosAction('upsert_store_profile', { profile: stamped }, userId);
    }
  } catch {
    enqueueOfflinePosAction('upsert_store_profile', { profile: stamped }, userId);
  }

  return { profile: stamped, synced: apiSynced || metadataSynced };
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
  const scope = getScopeId(userId);
  const cached = l1ProductsCache.get(scope);
  if (cached) return cached;

  try {
    const key = getScopedKey(PRODUCTS_STORAGE_PREFIX, userId);
    const raw = localStorage.getItem(key);
    if (!raw) {
      l1ProductsCache.set(scope, []);
      return [];
    }
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) {
      l1ProductsCache.set(scope, []);
      return [];
    }
    const mapped = parsed.map(mapDbRowToProduct);
    const cleaned = mapped.filter((p) => !LEGACY_SAMPLE_PRODUCT_IDS.has(p.id));
    if (cleaned.length !== mapped.length) {
      localStorage.setItem(key, JSON.stringify(cleaned));
    }
    l1ProductsCache.set(scope, cleaned);
    return cleaned;
  } catch {
    return [];
  }
}

export function saveLocalPosProducts(products: PosProduct[], userId?: string | null): void {
  const scope = getScopeId(userId);
  l1ProductsCache.set(scope, products);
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
  const scope = getScopeId(userId);
  const cached = l1InvoicesCache.get(scope);
  if (cached) return cached;

  try {
    const raw = localStorage.getItem(getScopedKey(INVOICES_STORAGE_PREFIX, userId));
    if (!raw) {
      l1InvoicesCache.set(scope, []);
      return [];
    }
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) {
      l1InvoicesCache.set(scope, []);
      return [];
    }
    const mapped = parsed.map(mapDbRowToInvoice);
    l1InvoicesCache.set(scope, mapped);
    return mapped;
  } catch {
    return [];
  }
}

export function saveLocalPosInvoices(invoices: PosInvoice[], userId?: string | null): void {
  const scope = getScopeId(userId);
  l1InvoicesCache.set(scope, invoices);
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
  action:
    | 'upsert_product'
    | 'update_stock'
    | 'delete_product'
    | 'create_invoice'
    | 'delete_invoice'
    | 'upsert_store_profile'
    | 'upsert_customer_profile';
  payload: any;
  timestamp: number;
}

function getPendingOfflineIds(userId?: string | null): {
  pendingProductIds: Set<string>;
  pendingInvoiceIds: Set<string>;
} {
  const pendingProductIds = new Set<string>();
  const pendingInvoiceIds = new Set<string>();
  if (typeof window === 'undefined' || !userId) {
    return { pendingProductIds, pendingInvoiceIds };
  }
  try {
    const key = getScopedKey(OFFLINE_QUEUE_PREFIX, userId);
    const queue: OfflinePosAction[] = JSON.parse(localStorage.getItem(key) || '[]');
    if (Array.isArray(queue)) {
      for (const item of queue) {
        if (item.action === 'upsert_product' && item.payload?.product?.id) {
          pendingProductIds.add(String(item.payload.product.id));
        } else if (item.action === 'update_stock' && item.payload?.id) {
          pendingProductIds.add(String(item.payload.id));
        } else if (item.action === 'create_invoice' && item.payload?.invoice?.id) {
          pendingInvoiceIds.add(String(item.payload.invoice.id));
        }
      }
    }
  } catch {
    // ignore
  }
  return { pendingProductIds, pendingInvoiceIds };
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
    // Coalesce duplicate store profile or stock/product updates
    if (action === 'upsert_store_profile') {
      const withoutPrevProfile = existing.filter((entry) => entry.action !== 'upsert_store_profile');
      withoutPrevProfile.push({
        id: `q_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
        action,
        payload,
        timestamp: Date.now(),
      });
      localStorage.setItem(key, JSON.stringify(withoutPrevProfile.slice(-200)));
      return;
    }

    const targetProductId =
      action === 'update_stock' || action === 'delete_product'
        ? payload?.id
        : action === 'upsert_product'
          ? payload?.product?.id
          : null;
    const filtered = targetProductId
      ? existing.filter((entry) => {
          if (action === 'delete_product') {
            const entryPid = entry.payload?.product?.id ?? entry.payload?.id;
            return entryPid !== targetProductId;
          }
          if (action === 'update_stock' && entry.action === 'update_stock') {
            return entry.payload?.id !== targetProductId;
          }
          if (
            action === 'upsert_product' &&
            (entry.action === 'upsert_product' || entry.action === 'update_stock')
          ) {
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
        if (item.action === 'upsert_store_profile' && item.payload?.profile) {
          try {
            const supabase = createClient();
            await supabase.auth.updateUser({
              data: { pos_business_profile: item.payload.profile },
            });
          } catch {
            // ignore client metadata error during queue flush
          }
        }
        const res = await fetch('/api/pos', {
          method: 'POST',
          headers,
          body: JSON.stringify({
            action: item.action,
            ...item.payload,
          }),
        });
        if (!res.ok) {
          // Do not retry permanently rejected quota/validation errors (e.g. 50-item limit)
          if (res.status !== 403 && res.status !== 400) {
            remaining.push(item);
          }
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

export async function syncPosDataWithCloud(
  userId?: string | null,
  options?: { delta?: boolean }
): Promise<{
  products: PosProduct[];
  invoices: PosInvoice[];
  profile: PosBusinessProfile;
  cloudConnected: boolean;
  cloudWarning?: string;
}> {
  const localProducts = getLocalPosProducts(userId);
  const localInvoices = getLocalPosInvoices(userId);
  const localProfile = getPosBusinessProfile(userId);

  if (!userId) {
    return {
      products: localProducts,
      invoices: localInvoices,
      profile: localProfile,
      cloudConnected: false,
    };
  }

  const scope = getScopeId(userId);
  const dedupeKey = `${scope}:${options?.delta ? 'delta' : 'full'}`;
  const existingInFlight = inFlightSyncPromises.get(dedupeKey);
  if (existingInFlight) {
    return existingInFlight;
  }

  const syncTask = (async () => {
    try {
      await flushPosOfflineQueue(userId);
      const headers = await getAuthHeaders();
      if (!headers.Authorization) {
        return {
          products: getLocalPosProducts(userId),
          invoices: getLocalPosInvoices(userId),
          profile: getPosBusinessProfile(userId),
          cloudConnected: false,
        };
      }

      const lastSince = options?.delta ? lastSyncTimestampMap.get(scope) : null;
      const endpoint = lastSince
        ? `/api/pos?since=${encodeURIComponent(lastSince)}`
        : '/api/pos';

      const res = await fetch(endpoint, {
        method: 'GET',
        headers,
        cache: 'no-store',
      });

      if (!res.ok) {
        return {
          products: getLocalPosProducts(userId),
          invoices: getLocalPosInvoices(userId),
          profile: getPosBusinessProfile(userId),
          cloudConnected: false,
        };
      }

      const data = await res.json();
      if (typeof data.serverTimestamp === 'string' && data.serverTimestamp) {
        lastSyncTimestampMap.set(scope, data.serverTimestamp);
      }

      const isDeltaResponse = Boolean(data.isDelta && lastSince);
      const currentLocalProducts = getLocalPosProducts(userId);
      const currentLocalInvoices = getLocalPosInvoices(userId);
      const currentLocalProfile = getPosBusinessProfile(userId);
      const prodTombstones = getTombstoneSet(deletedProductTombstones, userId);
      const invTombstones = getTombstoneSet(deletedInvoiceTombstones, userId);
      const { pendingProductIds, pendingInvoiceIds } = getPendingOfflineIds(userId);
      const nowMs = Date.now();

      const rawCloudProducts: PosProduct[] = Array.isArray(data.products)
        ? data.products.map(mapDbRowToProduct)
        : [];
      const cloudProducts = rawCloudProducts.filter(
        (p) => !LEGACY_SAMPLE_PRODUCT_IDS.has(p.id) && !prodTombstones.has(p.id)
      );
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
        ? data.invoices.map(mapDbRowToInvoice).filter((inv: PosInvoice) => !invTombstones.has(inv.id))
        : [];

      const wasSeeded =
        typeof window !== 'undefined' &&
        localStorage.getItem(getScopedKey(SEEDED_FLAG_PREFIX, userId)) === 'true';

      if (
        !isDeltaResponse &&
        cloudProducts.length === 0 &&
        currentLocalProducts.length > 0 &&
        !data.tableMissing &&
        !wasSeeded
      ) {
        try {
          await fetch('/api/pos', {
            method: 'POST',
            headers,
            body: JSON.stringify({
              action: 'batch_upsert_products',
              products: currentLocalProducts.slice(0, MAX_POS_INVENTORY_ITEMS),
            }),
          });
        } catch {
          // ignore seed failure
        }
      }

      const productMap = new Map<string, PosProduct>();
      if (isDeltaResponse || data.tableMissing) {
        for (const p of currentLocalProducts) {
          if (!prodTombstones.has(p.id)) {
            productMap.set(p.id, p);
          }
        }
      } else {
        // Full authoritative cloud sync: retain local products only if they are still in flight (<8s old) or in offline queue
        const cloudProductIds = new Set(cloudProducts.map((cp) => cp.id));
        for (const p of currentLocalProducts) {
          if (prodTombstones.has(p.id)) continue;
          const isInFlight = nowMs - (Date.parse(p.updatedAt) || 0) < 8_000;
          if (
            cloudProductIds.has(p.id) ||
            pendingProductIds.has(p.id) ||
            pendingStockSyncTimers.has(p.id) ||
            isInFlight
          ) {
            productMap.set(p.id, p);
          }
        }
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
      if (isDeltaResponse || data.tableMissing) {
        for (const inv of currentLocalInvoices) {
          if (!invTombstones.has(inv.id)) {
            invoiceMap.set(inv.id, inv);
          }
        }
      } else {
        // Full authoritative cloud sync: retain local invoices only if unsynced/in-flight or present in cloud
        const cloudInvoiceIds = new Set(cloudInvoices.map((cinv) => cinv.id));
        for (const inv of currentLocalInvoices) {
          if (invTombstones.has(inv.id)) continue;
          const isInFlight = nowMs - (Date.parse(inv.updatedAt) || 0) < 8_000;
          if (
            cloudInvoiceIds.has(inv.id) ||
            pendingInvoiceIds.has(inv.id) ||
            inv.syncedToCloud === false ||
            isInFlight
          ) {
            invoiceMap.set(inv.id, inv);
          }
        }
      }

      for (const cinv of cloudInvoices) {
        invoiceMap.set(cinv.id, { ...cinv, syncedToCloud: true });
      }
      const mergedInvoices = Array.from(invoiceMap.values()).sort(
        (a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()
      );

      // Resolve Store & Thermal Receipt Setup profile between local and cloud
      let cloudProfile = data.profile ? normalizePosBusinessProfile(data.profile) : null;
      if (!cloudProfile || !hasCustomPosBusinessProfile(cloudProfile)) {
        try {
          const supabase = createClient();
          const {
            data: { session },
          } = await supabase.auth.getSession();
          const metaProfile = session?.user?.user_metadata?.pos_business_profile;
          if (metaProfile && hasCustomPosBusinessProfile(metaProfile)) {
            cloudProfile = normalizePosBusinessProfile(metaProfile);
          }
        } catch {
          // ignore auth metadata read error
        }
      }

      let resolvedProfile = currentLocalProfile;
      const localHasCustom = hasCustomPosBusinessProfile(currentLocalProfile);
      const cloudHasCustom = Boolean(cloudProfile && hasCustomPosBusinessProfile(cloudProfile));

      if (cloudHasCustom && cloudProfile) {
        if (!localHasCustom) {
          resolvedProfile = savePosBusinessProfile(cloudProfile, userId, {
            preserveTimestamp: true,
            silent: true,
          });
        } else {
          const localTime = currentLocalProfile.updatedAt
            ? Date.parse(currentLocalProfile.updatedAt)
            : 0;
          const cloudTime = cloudProfile.updatedAt ? Date.parse(cloudProfile.updatedAt) : 0;
          if (cloudTime >= localTime) {
            resolvedProfile = savePosBusinessProfile(cloudProfile, userId, {
              preserveTimestamp: true,
              silent: true,
            });
          } else {
            // Local has newer unsynced profile changes -> push local to cloud
            void savePosBusinessProfileCloudFirst(currentLocalProfile, userId);
          }
        }
      } else if (localHasCustom) {
        // Local device has store profile configured, but cloud does not have it yet -> push to cloud automatically
        void savePosBusinessProfileCloudFirst(currentLocalProfile, userId);
      }

      saveLocalPosProducts(mergedProducts, userId);
      saveLocalPosInvoices(mergedInvoices, userId);

      // Merge & sync customer profiles (phone -> name) across local storage, cloud pos_customers, invoices, and auth user_metadata
      let metaCustomers: any[] = [];
      try {
        const supabase = createClient();
        const {
          data: { session },
        } = await supabase.auth.getSession();
        const rawDir = session?.user?.user_metadata?.pos_customer_directory;
        if (Array.isArray(rawDir)) {
          metaCustomers = rawDir;
        }
      } catch {
        // ignore metadata read errors
      }

      const preMergeCount = getLocalPosCustomerProfiles(userId).length;
      const mergedCustomerProfiles = mergePosCustomerProfiles(
        userId,
        Array.isArray(data.customers) ? data.customers : [],
        metaCustomers,
        mergedInvoices
      );

      const cloudCustomerCount = Array.isArray(data.customers) ? data.customers.length : 0;
      if (mergedCustomerProfiles.length > 0 && (cloudCustomerCount < mergedCustomerProfiles.length || mergedCustomerProfiles.length > preMergeCount || metaCustomers.length < mergedCustomerProfiles.length)) {
        void pushCustomerDirectoryToCloud(mergedCustomerProfiles, userId);
      }

      return {
        products: mergedProducts,
        invoices: mergedInvoices,
        profile: resolvedProfile,
        cloudConnected: !data.tableMissing,
        cloudWarning: data.warning,
      };
    } catch (err: any) {
      return {
        products: getLocalPosProducts(userId),
        invoices: getLocalPosInvoices(userId),
        profile: getPosBusinessProfile(userId),
        cloudConnected: false,
        cloudWarning: err?.message,
      };
    } finally {
      inFlightSyncPromises.delete(dedupeKey);
    }
  })();

  inFlightSyncPromises.set(dedupeKey, syncTask);
  return syncTask;
}

export async function upsertPosProductCloudFirst(
  product: PosProduct,
  userId?: string | null
): Promise<{ products: PosProduct[]; synced: boolean; limitReached?: boolean }> {
  const existing = getLocalPosProducts(userId);
  const res = upsertPosProductOptimistic(product, existing, userId);
  if (res.limitReached) {
    return { products: res.products, synced: false, limitReached: true };
  }
  const syncRes = await res.syncPromise;
  return {
    products: getLocalPosProducts(userId),
    synced: syncRes.ok,
    limitReached: syncRes.limitReached,
  };
}

export async function deletePosProductCloudFirst(
  productId: string,
  userId?: string | null
): Promise<{ products: PosProduct[]; synced: boolean }> {
  const existing = getLocalPosProducts(userId);
  const res = deletePosProductOptimistic(productId, existing, userId);
  const synced = await res.syncPromise;
  return { products: res.products, synced };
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
 * Optimistic, zero-lag SKU upsert: updates L1 in-memory cache & localStorage synchronously,
 * broadcasts immediately to all connected devices/tabs, and dispatches the lean single-trip
 * backend upsert asynchronously so editing/adding SKUs feels instantaneous.
 */
export function upsertPosProductOptimistic(
  product: PosProduct,
  currentProducts: PosProduct[],
  userId?: string | null
): {
  products: PosProduct[];
  product: PosProduct | null;
  limitReached?: boolean;
  syncPromise: Promise<{ ok: boolean; limitReached?: boolean }>;
} {
  const normalized = normalizePosProductForWrite(product);
  const existingTimer = pendingStockSyncTimers.get(normalized.id);
  if (existingTimer) {
    clearTimeout(existingTimer);
    pendingStockSyncTimers.delete(normalized.id);
  }

  const idx = currentProducts.findIndex((p) => p.id === normalized.id);
  if (idx < 0 && currentProducts.length >= MAX_POS_INVENTORY_ITEMS) {
    return {
      products: currentProducts,
      product: null,
      limitReached: true,
      syncPromise: Promise.resolve({ ok: false, limitReached: true }),
    };
  }

  getTombstoneSet(deletedProductTombstones, userId).delete(normalized.id);

  const next = (
    idx >= 0
      ? currentProducts.map((p, i) => (i === idx ? normalized : p))
      : [normalized, ...currentProducts]
  ).sort((a, b) => a.name.localeCompare(b.name));

  saveLocalPosProducts(next, userId);
  emitPosRealtimeMutation({ type: 'product_upsert', product: normalized }, userId);

  if (!userId) {
    return {
      products: next,
      product: normalized,
      syncPromise: Promise.resolve({ ok: false }),
    };
  }

  const syncPromise = (async (): Promise<{ ok: boolean; limitReached?: boolean }> => {
    try {
      const headers = await getAuthHeaders();
      if (!headers.Authorization) {
        enqueueOfflinePosAction('upsert_product', { product: normalized }, userId);
        return { ok: false };
      }
      const res = await fetch('/api/pos', {
        method: 'POST',
        headers,
        body: JSON.stringify({
          action: 'upsert_product',
          product: normalized,
        }),
      });
      if (res.status === 403) {
        if (idx < 0) {
          saveLocalPosProducts(currentProducts, userId);
        }
        return { ok: false, limitReached: true };
      }
      if (!res.ok) {
        enqueueOfflinePosAction('upsert_product', { product: normalized }, userId);
        return { ok: false };
      }
      return { ok: true };
    } catch {
      enqueueOfflinePosAction('upsert_product', { product: normalized }, userId);
      return { ok: false };
    }
  })();

  return { products: next, product: normalized, syncPromise };
}

/**
 * Optimistic, coalesced stock-level update: updates L1 state immediately (0ms lag),
 * broadcasts across devices immediately, and coalesces rapid +/- taps into a single lean DB update.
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
  emitPosRealtimeMutation(
    { type: 'product_stock', productId, stockQty: safeQty, updatedAt: now },
    userId
  );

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
    }, 180);
    pendingStockSyncTimers.set(productId, timer);
  }

  return { products: next, updatedProduct };
}

/**
 * Optimistic SKU removal: records tombstone, removes from L1 cache immediately,
 * broadcasts deletion to all connected devices, and deletes from cloud in background.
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

  getTombstoneSet(deletedProductTombstones, userId).add(productId);
  const next = currentProducts.filter((p) => p.id !== productId);
  saveLocalPosProducts(next, userId);
  emitPosRealtimeMutation({ type: 'product_delete', productId }, userId);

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
 * synchronously from L1 state, broadcasts to all connected devices immediately, and
 * dispatches the atomic backend checkout asynchronously.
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

  const updatedProductSnapshots: { id: string; stockQty: number; updatedAt: string }[] = [];

  const updatedProducts =
    soldByProductId.size > 0
      ? currentProducts.map((prod) => {
          const totalSold = soldByProductId.get(prod.id);
          if (!totalSold) return prod;
          const nextQty = Math.max(0, Number((prod.stockQty - totalSold).toFixed(3)));
          updatedProductSnapshots.push({ id: prod.id, stockQty: nextQty, updatedAt: now });
          return {
            ...prod,
            stockQty: nextQty,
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

  getTombstoneSet(deletedInvoiceTombstones, userId).delete(finalizedInvoice.id);

  const nextInvoices = [
    finalizedInvoice,
    ...currentInvoices.filter((inv) => inv.id !== finalizedInvoice.id),
  ];

  saveLocalPosProducts(updatedProducts, userId);
  saveLocalPosInvoices(nextInvoices, userId);

  const invPhoneTrimmed = String(finalizedInvoice.customerPhone || '').trim();
  const invNameTrimmed = String(finalizedInvoice.customerName || '').trim();
  if (invPhoneTrimmed && isMeaningfulCustomerName(invNameTrimmed)) {
    const entry = upsertLocalPosCustomerProfile(
      invPhoneTrimmed,
      invNameTrimmed,
      userId,
      finalizedInvoice.updatedAt
    );
    if (entry) {
      emitPosRealtimeMutation({ type: 'customer_upsert', customer: entry }, userId);
      if (userId) {
        void syncCustomerProfileCloud(entry, userId);
      }
    }
  }

  emitPosRealtimeMutation(
    {
      type: 'invoice_create',
      invoice: finalizedInvoice,
      updatedProducts: updatedProductSnapshots,
    },
    userId
  );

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
  const currentInvoices = getLocalPosInvoices(userId);
  const res = createPosInvoiceOptimistic(invoice, currentProducts, currentInvoices, userId);
  const synced = await res.syncPromise;
  return {
    invoice: synced ? { ...res.invoice, syncedToCloud: true } : res.invoice,
    products: res.products,
    invoices: getLocalPosInvoices(userId),
    synced,
  };
}

/**
 * Optimistic, zero-lag invoice deletion: records tombstone, updates L1 cache immediately,
 * broadcasts across all connected devices, and deletes from cloud in background.
 */
export function deletePosInvoiceOptimistic(
  invoiceId: string,
  currentInvoices: PosInvoice[],
  userId?: string | null
): { invoices: PosInvoice[]; syncPromise: Promise<boolean> } {
  getTombstoneSet(deletedInvoiceTombstones, userId).add(invoiceId);
  const next = currentInvoices.filter((inv) => inv.id !== invoiceId);
  saveLocalPosInvoices(next, userId);
  emitPosRealtimeMutation({ type: 'invoice_delete', invoiceId }, userId);

  if (!userId) {
    return { invoices: next, syncPromise: Promise.resolve(false) };
  }

  const syncPromise = (async () => {
    try {
      const headers = await getAuthHeaders();
      if (!headers.Authorization) {
        enqueueOfflinePosAction('delete_invoice', { id: invoiceId }, userId);
        return false;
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
        return false;
      }
      return true;
    } catch {
      enqueueOfflinePosAction('delete_invoice', { id: invoiceId }, userId);
      return false;
    }
  })();

  return { invoices: next, syncPromise };
}

export async function deletePosInvoiceCloudFirst(
  invoiceId: string,
  userId?: string | null
): Promise<{ invoices: PosInvoice[]; synced: boolean }> {
  const existing = getLocalPosInvoices(userId);
  const res = deletePosInvoiceOptimistic(invoiceId, existing, userId);
  const synced = await res.syncPromise;
  return { invoices: res.invoices, synced };
}

const l1CustomerPhoneMatchesCache = new Map<string, PosCustomerMatch[]>();

function isMeaningfulCustomerName(name: string): boolean {
  const trimmed = String(name || '').trim();
  if (!trimmed) return false;
  const lower = trimmed.toLowerCase();
  return lower !== 'walk-in' && lower !== 'walk-in customer';
}

function normalizeCustomerNameKey(name: string): string {
  return String(name || '')
    .trim()
    .toLowerCase()
    .replace(/\s+/g, ' ');
}

function normalizeCustomerPhoneKey(phone: string): {
  trimmedPhone: string;
  digits: string;
  phoneKey: string;
  tail10: string;
} {
  const trimmedPhone = String(phone || '').trim();
  const digits = trimmedPhone.replace(/\D/g, '');
  const tail10 = digits.length >= 10 ? digits.slice(-10) : digits;
  const phoneKey = digits.length >= 3 ? digits : trimmedPhone.toLowerCase();
  return { trimmedPhone, digits, phoneKey, tail10 };
}

function buildCustomerCompositeKey(phoneKey: string, customerName: string): string {
  return `${phoneKey}::${normalizeCustomerNameKey(customerName)}`;
}

function phoneMatchesTargetLocal(
  candidatePhone: string,
  candidatePhoneKey: string,
  trimmedPhone: string,
  digits: string,
  phoneKey: string,
  tail10: string
): boolean {
  if (candidatePhone === trimmedPhone) return true;
  if (digits.length >= 3 && candidatePhoneKey === phoneKey) return true;
  if (digits.length >= 6) {
    const entryDigits =
      candidatePhone.replace(/\D/g, '') || candidatePhoneKey.replace(/\D/g, '');
    if (!entryDigits) return false;
    if (entryDigits === digits) return true;
    if (digits.length >= 10 && entryDigits.length >= 10 && entryDigits.slice(-10) === tail10) {
      return true;
    }
  }
  return false;
}

function mergeMatchLists(lists: PosCustomerMatch[][]): PosCustomerMatch[] {
  const map = new Map<string, PosCustomerMatch>();
  for (const list of lists) {
    for (const item of list) {
      const cleanName = String(item?.customerName || '').trim();
      if (!isMeaningfulCustomerName(cleanName)) continue;
      const nameKey = normalizeCustomerNameKey(cleanName);
      const updatedAt =
        item?.updatedAt && !Number.isNaN(Date.parse(item.updatedAt))
          ? new Date(item.updatedAt).toISOString()
          : new Date(0).toISOString();
      const prev = map.get(nameKey);
      if (!prev || (Date.parse(updatedAt) || 0) >= (Date.parse(prev.updatedAt) || 0)) {
        map.set(nameKey, {
          customerName: cleanName,
          customerPhone: String(item?.customerPhone || '').trim(),
          updatedAt,
        });
      }
    }
  }
  return Array.from(map.values()).sort(
    (a, b) => (Date.parse(b.updatedAt) || 0) - (Date.parse(a.updatedAt) || 0)
  );
}

function rebuildCustomerPhoneL1Cache(profiles: PosCustomerProfile[], scope: string): void {
  // Clear prior entries for this scope so updated multi-profile lists stay authoritative
  for (const key of Array.from(l1CustomerPhoneMatchesCache.keys())) {
    if (key.startsWith(`${scope}:`)) {
      l1CustomerPhoneMatchesCache.delete(key);
    }
  }
  const bucketMap = new Map<string, PosCustomerMatch[]>();
  const addToBucket = (bucketKey: string, match: PosCustomerMatch) => {
    const existing = bucketMap.get(bucketKey);
    if (existing) {
      existing.push(match);
    } else {
      bucketMap.set(bucketKey, [match]);
    }
  };
  for (const prof of profiles) {
    const { trimmedPhone, digits, tail10 } = normalizeCustomerPhoneKey(prof.customerPhone);
    const match: PosCustomerMatch = {
      customerName: prof.customerName,
      customerPhone: prof.customerPhone,
      updatedAt: prof.updatedAt,
    };
    addToBucket(`${scope}:${trimmedPhone}`, match);
    if (digits.length >= 3) {
      addToBucket(`${scope}:${digits}`, match);
    }
    if (tail10.length >= 10) {
      addToBucket(`${scope}:${tail10}`, match);
    }
  }
  for (const [bucketKey, list] of Array.from(bucketMap.entries())) {
    l1CustomerPhoneMatchesCache.set(bucketKey, mergeMatchLists([list]));
  }
}

export function getLocalPosCustomerProfiles(userId?: string | null): PosCustomerProfile[] {
  if (typeof window === 'undefined') return [];
  const scope = getScopeId(userId);
  const cached = l1CustomersDirectoryCache.get(scope);
  if (cached) return cached;

  try {
    const raw = localStorage.getItem(getScopedKey(CUSTOMERS_STORAGE_PREFIX, userId));
    if (!raw) {
      l1CustomersDirectoryCache.set(scope, []);
      return [];
    }
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) {
      l1CustomersDirectoryCache.set(scope, []);
      return [];
    }
    const cleaned: PosCustomerProfile[] = [];
    for (const item of parsed) {
      if (!item || typeof item !== 'object') continue;
      const { trimmedPhone, phoneKey } = normalizeCustomerPhoneKey(
        item.customerPhone ?? item.customer_phone ?? item.phone ?? ''
      );
      const customerName = String(item.customerName ?? item.customer_name ?? item.name ?? '').trim();
      if (!trimmedPhone || !phoneKey || !isMeaningfulCustomerName(customerName)) continue;
      cleaned.push({
        phoneKey,
        nameKey: normalizeCustomerNameKey(customerName),
        customerPhone: trimmedPhone,
        customerName,
        updatedAt: String(item.updatedAt ?? item.updated_at ?? new Date().toISOString()),
      });
    }
    l1CustomersDirectoryCache.set(scope, cleaned);
    rebuildCustomerPhoneL1Cache(cleaned, scope);
    return cleaned;
  } catch {
    return [];
  }
}

export function saveLocalPosCustomerProfiles(
  profiles: PosCustomerProfile[],
  userId?: string | null
): void {
  const scope = getScopeId(userId);
  const limited = profiles.slice(0, 1500);
  l1CustomersDirectoryCache.set(scope, limited);
  rebuildCustomerPhoneL1Cache(limited, scope);
  if (typeof window === 'undefined') return;
  try {
    localStorage.setItem(
      getScopedKey(CUSTOMERS_STORAGE_PREFIX, userId),
      JSON.stringify(limited)
    );
  } catch {
    // ignore storage errors
  }
}

export function upsertLocalPosCustomerProfile(
  phone: string,
  name: string,
  userId?: string | null,
  updatedAt?: string
): PosCustomerProfile | null {
  const { trimmedPhone, phoneKey } = normalizeCustomerPhoneKey(phone);
  const trimmedName = String(name || '').trim();
  if (!trimmedPhone || !phoneKey || !isMeaningfulCustomerName(trimmedName)) {
    return null;
  }
  const nameKey = normalizeCustomerNameKey(trimmedName);
  const compositeKey = buildCustomerCompositeKey(phoneKey, trimmedName);
  const now = updatedAt && !Number.isNaN(Date.parse(updatedAt)) ? updatedAt : new Date().toISOString();
  const existing = getLocalPosCustomerProfiles(userId);
  const entry: PosCustomerProfile = {
    phoneKey,
    nameKey,
    customerPhone: trimmedPhone,
    customerName: trimmedName,
    updatedAt: now,
  };
  const next = [
    entry,
    ...existing.filter((e) => buildCustomerCompositeKey(e.phoneKey, e.customerName) !== compositeKey),
  ].sort((a, b) => (Date.parse(b.updatedAt) || 0) - (Date.parse(a.updatedAt) || 0));
  saveLocalPosCustomerProfiles(next, userId);
  return entry;
}

export function mergePosCustomerProfiles(
  userId?: string | null,
  cloudCustomers: any[] = [],
  metaCustomers: any[] = [],
  invoices: PosInvoice[] = []
): PosCustomerProfile[] {
  const local = getLocalPosCustomerProfiles(userId);
  const map = new Map<string, PosCustomerProfile>();

  const consider = (rawPhone: unknown, rawName: unknown, rawTime?: unknown) => {
    const { trimmedPhone, phoneKey } = normalizeCustomerPhoneKey(String(rawPhone ?? ''));
    const trimmedName = String(rawName ?? '').trim();
    if (!trimmedPhone || !phoneKey || !isMeaningfulCustomerName(trimmedName)) return;
    const nameKey = normalizeCustomerNameKey(trimmedName);
    const compositeKey = `${phoneKey}::${nameKey}`;
    const timeStr =
      typeof rawTime === 'string' && !Number.isNaN(Date.parse(rawTime))
        ? new Date(rawTime).toISOString()
        : new Date(0).toISOString();
    const prev = map.get(compositeKey);
    if (!prev || (Date.parse(timeStr) || 0) >= (Date.parse(prev.updatedAt) || 0)) {
      map.set(compositeKey, {
        phoneKey,
        nameKey,
        customerPhone: trimmedPhone,
        customerName: trimmedName,
        updatedAt: timeStr,
      });
    }
  };

  for (const inv of invoices) {
    consider(inv.customerPhone, inv.customerName, inv.updatedAt || inv.createdAt);
  }
  for (const item of metaCustomers) {
    if (!item || typeof item !== 'object') continue;
    consider(
      item.customerPhone ?? item.customer_phone ?? item.phone,
      item.customerName ?? item.customer_name ?? item.name,
      item.updatedAt ?? item.updated_at
    );
  }
  for (const item of local) {
    consider(item.customerPhone, item.customerName, item.updatedAt);
  }
  for (const item of cloudCustomers) {
    if (!item || typeof item !== 'object') continue;
    consider(
      item.customerPhone ?? item.customer_phone ?? item.phone,
      item.customerName ?? item.customer_name ?? item.name,
      item.updatedAt ?? item.updated_at
    );
  }

  const merged = Array.from(map.values()).sort(
    (a, b) => (Date.parse(b.updatedAt) || 0) - (Date.parse(a.updatedAt) || 0)
  );
  saveLocalPosCustomerProfiles(merged, userId);
  return merged;
}

export async function syncCustomerProfileCloud(
  entry: PosCustomerProfile,
  userId?: string | null
): Promise<boolean> {
  if (!userId) return false;
  const allProfiles = getLocalPosCustomerProfiles(userId).slice(0, 300);
  let metaSynced = false;
  let apiSynced = false;

  // Layer 1: Sync directly to Supabase Auth user_metadata.pos_customer_directory so secondary devices immediately receive it on sign-in
  try {
    const supabase = createClient();
    const { error } = await supabase.auth.updateUser({
      data: {
        pos_customer_directory: allProfiles,
      },
    });
    if (!error) metaSynced = true;
  } catch {
    // ignore client auth update error
  }

  // Layer 2: Upsert to /api/pos (public.pos_customers table)
  try {
    const headers = await getAuthHeaders();
    if (!headers.Authorization) {
      enqueueOfflinePosAction('upsert_customer_profile', { customer: entry }, userId);
      return metaSynced;
    }
    const res = await fetch('/api/pos', {
      method: 'POST',
      headers,
      body: JSON.stringify({
        action: 'upsert_customer_profile',
        customer: entry,
      }),
    });
    if (res.ok) {
      apiSynced = true;
    } else {
      enqueueOfflinePosAction('upsert_customer_profile', { customer: entry }, userId);
    }
  } catch {
    enqueueOfflinePosAction('upsert_customer_profile', { customer: entry }, userId);
  }

  return apiSynced || metaSynced;
}

async function pushCustomerDirectoryToCloud(
  profiles: PosCustomerProfile[],
  userId?: string | null
): Promise<void> {
  if (!userId || profiles.length === 0) return;
  const batch = profiles.slice(0, 300);
  try {
    const supabase = createClient();
    void supabase.auth
      .updateUser({
        data: {
          pos_customer_directory: batch,
        },
      })
      .catch(() => {});
  } catch {
    // ignore
  }
  try {
    const headers = await getAuthHeaders();
    if (!headers.Authorization) return;
    await fetch('/api/pos', {
      method: 'POST',
      headers,
      body: JSON.stringify({
        action: 'upsert_customer_profile',
        customers: batch,
      }),
    });
  } catch {
    // ignore
  }
}

/**
 * Searches local/in-memory customer directory and invoice records (ordered newest first)
 * for ALL distinct customer names associated with the given phone number.
 */
export function findCustomerMatchesByPhoneLocal(
  phone: string,
  invoices: PosInvoice[],
  userId?: string | null
): PosCustomerMatch[] {
  const { trimmedPhone, digits, phoneKey, tail10 } = normalizeCustomerPhoneKey(phone);
  if (!trimmedPhone || (digits.length < 3 && trimmedPhone.length < 3)) {
    return [];
  }

  const scope = getScopeId(userId);
  const collected: PosCustomerMatch[] = [];

  const cachedList =
    l1CustomerPhoneMatchesCache.get(`${scope}:${trimmedPhone}`) ||
    (digits.length >= 6 ? l1CustomerPhoneMatchesCache.get(`${scope}:${digits}`) : undefined) ||
    (tail10.length >= 10 ? l1CustomerPhoneMatchesCache.get(`${scope}:${tail10}`) : undefined);
  if (cachedList && cachedList.length > 0) {
    collected.push(...cachedList);
  }

  const customerProfiles = getLocalPosCustomerProfiles(userId);
  for (const prof of customerProfiles) {
    if (
      isMeaningfulCustomerName(prof.customerName) &&
      phoneMatchesTargetLocal(
        prof.customerPhone,
        prof.phoneKey,
        trimmedPhone,
        digits,
        phoneKey,
        tail10
      )
    ) {
      collected.push({
        customerName: prof.customerName,
        customerPhone: prof.customerPhone,
        updatedAt: prof.updatedAt,
      });
    }
  }

  for (const inv of invoices) {
    const invPhone = String(inv.customerPhone || '').trim();
    const invName = String(inv.customerName || '').trim();
    if (!invPhone || !isMeaningfulCustomerName(invName)) continue;
    const { phoneKey: invPhoneKey } = normalizeCustomerPhoneKey(invPhone);
    if (
      phoneMatchesTargetLocal(
        invPhone,
        invPhoneKey,
        trimmedPhone,
        digits,
        phoneKey,
        tail10
      )
    ) {
      collected.push({
        customerName: invName,
        customerPhone: invPhone,
        updatedAt: inv.updatedAt || inv.createdAt || new Date(0).toISOString(),
      });
    }
  }

  return mergeMatchLists([collected]);
}

/**
 * Backward-compatible single-name helper returning the most recent local customer name for a phone number.
 */
export function findCustomerNameByPhoneLocal(
  phone: string,
  invoices: PosInvoice[],
  userId?: string | null
): string | null {
  const matches = findCustomerMatchesByPhoneLocal(phone, invoices, userId);
  return matches.length > 0 ? matches[0].customerName : null;
}

/**
 * Queries the cloud database (public.pos_customers, public.pos_invoices, and Supabase Auth metadata)
 * for ALL distinct customer profiles associated with the given phone number and merges them with local records.
 */
export async function lookupCustomerMatchesByPhoneCloud(
  phone: string,
  userId?: string | null,
  signal?: AbortSignal
): Promise<PosCustomerMatch[]> {
  const { trimmedPhone, digits, tail10 } = normalizeCustomerPhoneKey(phone);
  if (!trimmedPhone || (digits.length < 3 && trimmedPhone.length < 3)) {
    return [];
  }

  const localMatches = findCustomerMatchesByPhoneLocal(
    trimmedPhone,
    getLocalPosInvoices(userId),
    userId
  );

  if (!userId) {
    return localMatches;
  }

  try {
    const headers = await getAuthHeaders();
    if (!headers.Authorization) return localMatches;

    const res = await fetch(
      `/api/pos?lookup_phone=${encodeURIComponent(trimmedPhone)}`,
      {
        method: 'GET',
        headers,
        cache: 'no-store',
        signal,
      }
    );
    if (!res.ok) return localMatches;
    const data = await res.json();

    const cloudMatches: PosCustomerMatch[] = [];
    if (Array.isArray(data?.matches)) {
      for (const item of data.matches) {
        const matchedName = String(item?.customerName ?? item?.customer_name ?? '').trim();
        const matchedPhone =
          String(item?.customerPhone ?? item?.customer_phone ?? '').trim() || trimmedPhone;
        const matchedUpdatedAt = String(
          item?.updatedAt ?? item?.updated_at ?? new Date().toISOString()
        );
        if (isMeaningfulCustomerName(matchedName)) {
          cloudMatches.push({
            customerName: matchedName,
            customerPhone: matchedPhone,
            updatedAt: matchedUpdatedAt,
          });
          upsertLocalPosCustomerProfile(matchedPhone, matchedName, userId, matchedUpdatedAt);
        }
      }
    } else if (data?.found && typeof data.customerName === 'string') {
      const matchedName = data.customerName.trim();
      const matchedPhone =
        typeof data.customerPhone === 'string' && data.customerPhone.trim()
          ? data.customerPhone.trim()
          : trimmedPhone;
      if (isMeaningfulCustomerName(matchedName)) {
        const now = new Date().toISOString();
        cloudMatches.push({
          customerName: matchedName,
          customerPhone: matchedPhone,
          updatedAt: now,
        });
        upsertLocalPosCustomerProfile(matchedPhone, matchedName, userId, now);
      }
    }

    const merged = mergeMatchLists([cloudMatches, localMatches]);
    if (merged.length > 0) {
      const scope = getScopeId(userId);
      const cacheKey = `${scope}:${digits.length >= 6 ? digits : trimmedPhone}`;
      l1CustomerPhoneMatchesCache.set(cacheKey, merged);
      if (tail10.length >= 10) {
        l1CustomerPhoneMatchesCache.set(`${scope}:${tail10}`, merged);
      }
    }
    return merged;
  } catch {
    // ignore abort or offline errors
    return localMatches;
  }
}

/**
 * Backward-compatible single-name cloud lookup returning the most recent customer name for a phone number.
 */
export async function lookupCustomerNameByPhoneCloud(
  phone: string,
  userId?: string | null,
  signal?: AbortSignal
): Promise<string | null> {
  const matches = await lookupCustomerMatchesByPhoneCloud(phone, userId, signal);
  return matches.length > 0 ? matches[0].customerName : null;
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
      upiId: '',
      currencySymbol: parsed.c || '₹',
      defaultTaxRate: 0,
      enableItemTax: false,
      receiptFooter: parsed.f || 'Thank you for your business!',
      preferredPrintWidth: parsed.w || '80mm',
    };

    const createdAtIso = parsed.d || new Date().toISOString();
    const discountAmt = Number(parsed.da) || 0;
    const taxAmt = Number(parsed.ta) || 0;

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
      discountType: 'flat',
      discountValue: discountAmt,
      discountAmount: discountAmt,
      taxRate: 0,
      taxAmount: taxAmt,
      grandTotal: Number(parsed.gt) || 0,
      paymentMode: parsed.pm || 'cash',
      amountPaid: Number(parsed.ap) || 0,
      changeDue: Number(parsed.cd) || 0,
      customerName: parsed.cn || '',
      customerPhone: parsed.cp || '',
      notes: parsed.no || '',
      status: 'paid',
      createdAt: createdAtIso,
      updatedAt: createdAtIso,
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
  contentUri: string | null;
  grantReadUriPermission: boolean;
}

const FLAG_GRANT_READ_URI_PERMISSION = 0x00000001;
const FLAG_ACTIVITY_NEW_TASK = 0x10000000;
const DEFAULT_FILE_PROVIDER_AUTHORITY = 'com.calculatormax.app.fileprovider';
const FILE_PROVIDER_INVOICE_SUBDIR = 'invoices';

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
 * package intent (com.whatsapp) / FileProvider content:// URI with FLAG_GRANT_READ_URI_PERMISSION,
 * bypassing intermediary file downloads and OS share sheets.
 */
export function sharePosInvoiceViaWhatsAppIntent(
  invoice: PosInvoice,
  profile: PosBusinessProfile,
  paperWidth: ThermalPaperWidth = '80mm'
): WhatsAppPdfIntentResult {
  const safeInvoiceNum = (invoice.invoiceNumber || 'Invoice').replace(/[^a-zA-Z0-9._-]/g, '_');
  const filename = `${safeInvoiceNum}.pdf`;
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

  if (typeof window === 'undefined' || typeof document === 'undefined') {
    return {
      method: 'direct-link',
      filename,
      normalizedDigits,
      intentUri: waWebUrl,
      contentUri: null,
      grantReadUriPermission: true,
    };
  }

  type AndroidHostBridge = {
    getFileProviderAuthority?: () => string;
    createPdfContentUri?: (filename: string, pdfBase64: string, subdir?: string) => string | null;
    getPdfContentUri?: (filename: string, pdfBase64: string, subdir?: string) => string | null;
    sharePdfToWhatsApp?: (
      phone: string,
      filename: string,
      pdfBase64: string,
      pdfUrl: string
    ) => boolean | void;
    sendWhatsAppPdfIntent?: (payloadJson: string) => boolean | void;
    shareWhatsAppPdf?: (payloadJson: string) => boolean | void;
  };

  const host = window as Window & {
    Android?: AndroidHostBridge;
    webkit?: {
      messageHandlers?: {
        shareWhatsAppPdf?: { postMessage?: (payload: unknown) => void };
      };
    };
  };

  let fileProviderAuthority = DEFAULT_FILE_PROVIDER_AUTHORITY;
  let resolvedContentUri: string | null = null;

  try {
    const hostAuthority = host.Android?.getFileProviderAuthority?.();
    if (typeof hostAuthority === 'string' && hostAuthority.trim()) {
      fileProviderAuthority = hostAuthority.trim();
    }

    const uriFromHost =
      host.Android?.createPdfContentUri?.(filename, pdfBase64, FILE_PROVIDER_INVOICE_SUBDIR) ??
      host.Android?.getPdfContentUri?.(filename, pdfBase64, FILE_PROVIDER_INVOICE_SUBDIR) ??
      null;

    if (typeof uriFromHost === 'string' && uriFromHost.startsWith('content://')) {
      resolvedContentUri = uriFromHost;
    }
  } catch {
    // Fall back gracefully if host bridge does not expose synchronous FileProvider URI lookup
  }

  // Explicit Android Intent URI targeting com.whatsapp directly.
  // When a FileProvider content:// URI is resolved, construct an ACTION_SEND intent with EXTRA_STREAM + FLAG_GRANT_READ_URI_PERMISSION.
  const androidIntentUrl = resolvedContentUri
    ? [
        'intent:#Intent',
        'action=android.intent.action.SEND',
        'type=application/pdf',
        'package=com.whatsapp',
        `launchFlags=${FLAG_GRANT_READ_URI_PERMISSION | FLAG_ACTIVITY_NEW_TASK}`,
        `S.android.intent.extra.STREAM=${encodeURIComponent(resolvedContentUri)}`,
        `S.clip_data_uri=${encodeURIComponent(resolvedContentUri)}`,
        `S.file_provider_authority=${encodeURIComponent(fileProviderAuthority)}`,
        'B.grant_read_uri_permission=true',
        jid ? `S.jid=${encodeURIComponent(jid)}` : '',
        `S.android.intent.extra.SUBJECT=${encodeURIComponent(`Invoice ${invoice.invoiceNumber}`)}`,
        `S.browser_fallback_url=${encodeURIComponent(waWebUrl)}`,
        'end',
      ]
        .filter(Boolean)
        .join(';')
    : [
        `intent://${androidIntentPath}#Intent`,
        'scheme=whatsapp',
        'action=android.intent.action.VIEW',
        'package=com.whatsapp',
        `launchFlags=${FLAG_GRANT_READ_URI_PERMISSION | FLAG_ACTIVITY_NEW_TASK}`,
        'B.grant_read_uri_permission=true',
        `S.file_provider_authority=${encodeURIComponent(fileProviderAuthority)}`,
        `S.file_provider_subdir=${encodeURIComponent(FILE_PROVIDER_INVOICE_SUBDIR)}`,
        jid ? `S.jid=${encodeURIComponent(jid)}` : '',
        `S.pdf_filename=${encodeURIComponent(filename)}`,
        `S.pdf_mime=${encodeURIComponent('application/pdf')}`,
        `S.pdf_url=${encodedPdfUrl}`,
        `S.browser_fallback_url=${encodeURIComponent(waWebUrl)}`,
        'end',
      ]
        .filter(Boolean)
        .join(';');

  // 1. Explicit Native Intent Bridge (Android WebView / TWA / Capacitor / iOS WKWebView)
  // Allows host container to save PDF inside cacheDir/invoices, resolve FileProvider content:// URI,
  // set ClipData + EXTRA_STREAM, and fire Intent(Intent.ACTION_SEND).setPackage("com.whatsapp")
  // with Intent.FLAG_GRANT_READ_URI_PERMISSION.
  const intentPayload = {
    action: 'android.intent.action.SEND',
    packageName: 'com.whatsapp',
    fallbackPackages: ['com.whatsapp.w4b'],
    mimeType: 'application/pdf',
    phone: normalizedDigits,
    jid,
    filename,
    cacheSubdir: FILE_PROVIDER_INVOICE_SUBDIR,
    fileProviderAuthority,
    fileProviderXmlResource: 'res/xml/file_paths.xml',
    contentUri: resolvedContentUri,
    clipDataUri: resolvedContentUri,
    extraStreamUri: resolvedContentUri,
    grantReadUriPermission: true,
    intentFlags: ['FLAG_GRANT_READ_URI_PERMISSION', 'FLAG_ACTIVITY_NEW_TASK'],
    flagGrantReadUriPermission: FLAG_GRANT_READ_URI_PERMISSION,
    flagActivityNewTask: FLAG_ACTIVITY_NEW_TASK,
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
        contentUri: resolvedContentUri,
        grantReadUriPermission: true,
      };
    }

    if (typeof host.Android?.sendWhatsAppPdfIntent === 'function') {
      const handled = host.Android.sendWhatsAppPdfIntent(JSON.stringify(intentPayload));
      if (handled !== false) {
        return {
          method: 'native-intent',
          filename,
          normalizedDigits,
          intentUri: androidIntentUrl,
          contentUri: resolvedContentUri,
          grantReadUriPermission: true,
        };
      }
    }
    if (typeof host.Android?.sharePdfToWhatsApp === 'function') {
      const handled = host.Android.sharePdfToWhatsApp(
        normalizedDigits,
        filename,
        pdfBase64,
        directPdfUrl
      );
      if (handled !== false) {
        return {
          method: 'native-intent',
          filename,
          normalizedDigits,
          intentUri: androidIntentUrl,
          contentUri: resolvedContentUri,
          grantReadUriPermission: true,
        };
      }
    }
    if (typeof host.Android?.shareWhatsAppPdf === 'function') {
      const handled = host.Android.shareWhatsAppPdf(JSON.stringify(intentPayload));
      if (handled !== false) {
        return {
          method: 'native-intent',
          filename,
          normalizedDigits,
          intentUri: androidIntentUrl,
          contentUri: resolvedContentUri,
          grantReadUriPermission: true,
        };
      }
    }
    if (typeof host.webkit?.messageHandlers?.shareWhatsAppPdf?.postMessage === 'function') {
      host.webkit.messageHandlers.shareWhatsAppPdf.postMessage(intentPayload);
      return {
        method: 'native-intent',
        filename,
        normalizedDigits,
        intentUri: whatsappSchemeUrl,
        contentUri: resolvedContentUri,
        grantReadUriPermission: true,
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
      contentUri: resolvedContentUri,
      grantReadUriPermission: true,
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
      contentUri: null,
      grantReadUriPermission: false,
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
    contentUri: null,
    grantReadUriPermission: false,
  };
}

export interface SharePosInvoicePdfResult {
  status: 'shared' | 'cancelled' | 'unsupported' | 'error';
  method: 'web-share-files' | 'native-intent' | 'none';
  filename: string;
  normalizedDigits: string;
  error?: string;
  errorName?: string;
}

/**
 * Generates the invoice PDF as a Blob and File object with explicit MIME type 'application/pdf',
 * supports native Android/iOS WebView FileProvider WhatsApp bridges when available,
 * and invokes the Web Share API (`navigator.share({ files: [pdfFile] })`) with full error handling.
 */
export async function sharePosInvoicePdf(
  invoice: PosInvoice,
  profile: PosBusinessProfile,
  paperWidth: ThermalPaperWidth = '80mm',
  options?: { preferDirectWhatsAppIntent?: boolean }
): Promise<SharePosInvoicePdfResult> {
  const safeInvoiceNum = (invoice.invoiceNumber || 'Invoice').replace(/[^a-zA-Z0-9._-]/g, '_');
  const filename = `${safeInvoiceNum}.pdf`;

  let digits = (invoice.customerPhone || '').replace(/[^\d]/g, '');
  if (digits.length === 11 && digits.startsWith('0')) {
    digits = digits.slice(1);
  }
  const normalizedDigits =
    digits.length === 10 && (!profile.currencySymbol || profile.currencySymbol === '₹')
      ? `91${digits}`
      : digits;
  const jid = normalizedDigits ? `${normalizedDigits}@s.whatsapp.net` : '';

  if (typeof window === 'undefined' || typeof navigator === 'undefined') {
    return {
      status: 'unsupported',
      method: 'none',
      filename,
      normalizedDigits,
      error: 'Sharing is only available in a browser environment.',
    };
  }

  let pdfBlob: Blob;
  let pdfFile: File;
  let pdfArrayBuffer: ArrayBuffer;

  try {
    const doc = buildPosInvoicePdfDoc(invoice, profile, paperWidth);
    pdfArrayBuffer = doc.output('arraybuffer');
    pdfBlob = new Blob([pdfArrayBuffer], { type: 'application/pdf' });
    pdfFile = new File([pdfBlob], filename, {
      type: 'application/pdf',
      lastModified: Date.now(),
    });
  } catch (genErr: unknown) {
    const errName = genErr instanceof Error ? genErr.name : 'PdfGenerationError';
    const errMsg =
      genErr instanceof Error ? genErr.message : 'Failed to generate the invoice PDF document.';
    return {
      status: 'error',
      method: 'none',
      filename,
      normalizedDigits,
      errorName: errName,
      error: `Failed to generate invoice PDF: ${errMsg}`,
    };
  }

  // 1. Check native Android/iOS WebView FileProvider bridge if preferDirectWhatsAppIntent is set
  if (options?.preferDirectWhatsAppIntent) {
    type AndroidHostBridge = {
      getFileProviderAuthority?: () => string;
      createPdfContentUri?: (filename: string, pdfBase64: string, subdir?: string) => string | null;
      getPdfContentUri?: (filename: string, pdfBase64: string, subdir?: string) => string | null;
      sharePdfToWhatsApp?: (
        phone: string,
        filename: string,
        pdfBase64: string,
        pdfUrl: string
      ) => boolean | void;
      sendWhatsAppPdfIntent?: (payloadJson: string) => boolean | void;
      shareWhatsAppPdf?: (payloadJson: string) => boolean | void;
    };

    const host = window as Window & {
      Android?: AndroidHostBridge;
      webkit?: {
        messageHandlers?: {
          shareWhatsAppPdf?: { postMessage?: (payload: unknown) => void };
        };
      };
    };

    const hasNativeBridge =
      typeof host.Android?.sendWhatsAppPdfIntent === 'function' ||
      typeof host.Android?.sharePdfToWhatsApp === 'function' ||
      typeof host.Android?.shareWhatsAppPdf === 'function' ||
      typeof host.webkit?.messageHandlers?.shareWhatsAppPdf?.postMessage === 'function';

    if (hasNativeBridge) {
      try {
        const directPdfUrl = buildPosInvoiceDirectPdfUrl(invoice, profile, paperWidth);
        const pdfBase64 = typeof btoa === 'function' ? arrayBufferToBase64(pdfArrayBuffer) : '';
        let fileProviderAuthority = DEFAULT_FILE_PROVIDER_AUTHORITY;
        const hostAuthority = host.Android?.getFileProviderAuthority?.();
        if (typeof hostAuthority === 'string' && hostAuthority.trim()) {
          fileProviderAuthority = hostAuthority.trim();
        }
        const resolvedContentUri =
          host.Android?.createPdfContentUri?.(filename, pdfBase64, FILE_PROVIDER_INVOICE_SUBDIR) ??
          host.Android?.getPdfContentUri?.(filename, pdfBase64, FILE_PROVIDER_INVOICE_SUBDIR) ??
          null;

        const intentPayload = {
          action: 'android.intent.action.SEND',
          packageName: 'com.whatsapp',
          fallbackPackages: ['com.whatsapp.w4b'],
          mimeType: 'application/pdf',
          phone: normalizedDigits,
          jid,
          filename,
          cacheSubdir: FILE_PROVIDER_INVOICE_SUBDIR,
          fileProviderAuthority,
          fileProviderXmlResource: 'res/xml/file_paths.xml',
          contentUri: resolvedContentUri,
          clipDataUri: resolvedContentUri,
          extraStreamUri: resolvedContentUri,
          grantReadUriPermission: true,
          intentFlags: ['FLAG_GRANT_READ_URI_PERMISSION', 'FLAG_ACTIVITY_NEW_TASK'],
          flagGrantReadUriPermission: FLAG_GRANT_READ_URI_PERMISSION,
          flagActivityNewTask: FLAG_ACTIVITY_NEW_TASK,
          pdfBase64,
          pdfUrl: directPdfUrl,
          invoiceNumber: invoice.invoiceNumber,
        };

        if (typeof host.Android?.sendWhatsAppPdfIntent === 'function') {
          const handled = host.Android.sendWhatsAppPdfIntent(JSON.stringify(intentPayload));
          if (handled !== false) {
            return {
              status: 'shared',
              method: 'native-intent',
              filename,
              normalizedDigits,
            };
          }
        }
        if (typeof host.Android?.sharePdfToWhatsApp === 'function') {
          const handled = host.Android.sharePdfToWhatsApp(
            normalizedDigits,
            filename,
            pdfBase64,
            directPdfUrl
          );
          if (handled !== false) {
            return {
              status: 'shared',
              method: 'native-intent',
              filename,
              normalizedDigits,
            };
          }
        }
        if (typeof host.Android?.shareWhatsAppPdf === 'function') {
          const handled = host.Android.shareWhatsAppPdf(JSON.stringify(intentPayload));
          if (handled !== false) {
            return {
              status: 'shared',
              method: 'native-intent',
              filename,
              normalizedDigits,
            };
          }
        }
        if (typeof host.webkit?.messageHandlers?.shareWhatsAppPdf?.postMessage === 'function') {
          host.webkit.messageHandlers.shareWhatsAppPdf.postMessage(intentPayload);
          return {
            status: 'shared',
            method: 'native-intent',
            filename,
            normalizedDigits,
          };
        }
      } catch {
        // Fall through to standard navigator.share({ files: [pdfFile] })
      }
    }
  }

  // 2. Standard Web Share API with File object (explicit MIME type 'application/pdf')
  if (typeof navigator.share !== 'function') {
    return {
      status: 'unsupported',
      method: 'none',
      filename,
      normalizedDigits,
      errorName: 'NotSupportedError',
      error:
        'Direct PDF file sharing is not supported by this browser. Use "PDF Receipt" to download the PDF and attach it in WhatsApp.',
    };
  }

  if (typeof navigator.canShare === 'function') {
    let canShareFiles = false;
    try {
      canShareFiles = navigator.canShare({ files: [pdfFile] });
    } catch {
      canShareFiles = false;
    }
    if (!canShareFiles) {
      return {
        status: 'unsupported',
        method: 'none',
        filename,
        normalizedDigits,
        errorName: 'CanShareFilesFalse',
        error:
          'This device or browser does not support sharing PDF files directly. Use "PDF Receipt" to download the invoice PDF first.',
      };
    }
  }

  try {
    // Pass only files + title so WhatsApp on Android/iOS attaches the application/pdf file without dropping it in favor of plain text
    await navigator.share({
      files: [pdfFile],
      title: `Invoice ${invoice.invoiceNumber}`,
    });
    return {
      status: 'shared',
      method: 'web-share-files',
      filename,
      normalizedDigits,
    };
  } catch (shareErr: unknown) {
    const errName = shareErr instanceof Error ? shareErr.name : 'ShareError';
    const errMsg = shareErr instanceof Error ? shareErr.message : String(shareErr || '');

    if (
      errName === 'AbortError' ||
      /abort|cancel|dismissed|user canceled/i.test(errMsg)
    ) {
      return {
        status: 'cancelled',
        method: 'web-share-files',
        filename,
        normalizedDigits,
      };
    }

    if (errName === 'NotAllowedError') {
      return {
        status: 'error',
        method: 'web-share-files',
        filename,
        normalizedDigits,
        errorName: errName,
        error:
          'PDF share permission was blocked by the browser. Please tap the button again or use "PDF Receipt" to download.',
      };
    }

    return {
      status: 'error',
      method: 'web-share-files',
      filename,
      normalizedDigits,
      errorName: errName,
      error:
        errMsg ||
        'Could not share the invoice PDF file. Please use "PDF Receipt" to download and share manually.',
    };
  }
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

function sanitizeExportSlug(raw: string): string {
  const cleaned = String(raw || '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 32);
  return cleaned || 'invoices';
}

function getExportDateStamp(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function formatPdfCurrencySafe(amount: number, currencySymbol?: string): string {
  const sym =
    !currencySymbol || currencySymbol === '₹'
      ? 'Rs. '
      : currencySymbol === '€'
        ? 'EUR '
        : currencySymbol === '£'
          ? 'GBP '
          : currencySymbol.length > 1
            ? `${currencySymbol} `
            : currencySymbol;
  const safeVal = Number.isFinite(amount) ? amount : 0;
  return `${sym}${safeVal.toFixed(2)}`;
}

function summarizeInvoicesBatch(invoices: PosInvoice[]) {
  let subtotal = 0;
  let discount = 0;
  let tax = 0;
  let grandTotal = 0;
  let amountPaid = 0;
  let totalLineItems = 0;

  const byMode: Record<PaymentMode, { count: number; total: number }> = {
    cash: { count: 0, total: 0 },
    upi: { count: 0, total: 0 },
    card: { count: 0, total: 0 },
    bank: { count: 0, total: 0 },
    split: { count: 0, total: 0 },
  };

  const byStatus: Record<PosInvoice['status'], number> = {
    paid: 0,
    partial: 0,
    refunded: 0,
    void: 0,
  };

  for (const inv of invoices) {
    subtotal += Number(inv.subtotal || 0);
    discount += Number(inv.discountAmount || 0);
    tax += Number(inv.taxAmount || 0);
    grandTotal += Number(inv.grandTotal || 0);
    amountPaid += Number(inv.amountPaid || 0);
    totalLineItems += Array.isArray(inv.items) ? inv.items.length : 0;

    if (byMode[inv.paymentMode]) {
      byMode[inv.paymentMode].count += 1;
      byMode[inv.paymentMode].total += Number(inv.grandTotal || 0);
    }
    if (byStatus[inv.status] !== undefined) {
      byStatus[inv.status] += 1;
    }
  }

  return {
    subtotal,
    discount,
    tax,
    grandTotal,
    amountPaid,
    totalLineItems,
    byMode,
    byStatus,
  };
}

/**
 * Comprehensive multi-sheet Excel (.xlsx) batch export of all POS invoices:
 * - Sheet 1: Summary & Payment Mode Breakdown
 * - Sheet 2: All Invoices Register (with Totals footer)
 * - Sheet 3: Itemized Line-Items Ledger
 */
export async function exportAllPosInvoicesToExcel(
  invoices: PosInvoice[],
  profile: PosBusinessProfile
): Promise<{ filename: string; count: number }> {
  const XLSX = await import('xlsx');
  const sorted = [...invoices].sort(
    (a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()
  );
  const totals = summarizeInvoicesBatch(sorted);
  const currency = profile.currencySymbol || '₹';
  const generatedAt = new Date().toLocaleString();

  const workbook = XLSX.utils.book_new();

  // Sheet 1: Executive Summary
  const summaryRows: (string | number)[][] = [
    ['INVOICES BATCH EXPORT — EXECUTIVE SUMMARY'],
    ['Store Name', profile.storeName || 'Calculator Max POS'],
    ['Tagline', profile.tagline || '—'],
    ['Address', profile.address || '—'],
    ['Phone', profile.phone || '—'],
    ['GST / Tax ID', profile.taxId || '—'],
    ['Currency', currency],
    ['Generated On', generatedAt],
    [],
    ['KEY TOTALS', 'VALUE'],
    ['Total Invoices', sorted.length],
    ['Total Line Items', totals.totalLineItems],
    ['Paid Invoices', totals.byStatus.paid],
    ['Partial Invoices', totals.byStatus.partial],
    ['Refunded Invoices', totals.byStatus.refunded],
    ['Void Invoices', totals.byStatus.void],
    ['Gross Subtotal', Number(totals.subtotal.toFixed(2))],
    ['Total Discounts', Number(totals.discount.toFixed(2))],
    ['Total Tax / GST', Number(totals.tax.toFixed(2))],
    ['Grand Total Revenue', Number(totals.grandTotal.toFixed(2))],
    ['Total Amount Paid', Number(totals.amountPaid.toFixed(2))],
    [],
    ['PAYMENT MODE BREAKDOWN', 'INVOICE COUNT', 'TOTAL AMOUNT'],
    ['CASH', totals.byMode.cash.count, Number(totals.byMode.cash.total.toFixed(2))],
    ['UPI', totals.byMode.upi.count, Number(totals.byMode.upi.total.toFixed(2))],
    ['CARD', totals.byMode.card.count, Number(totals.byMode.card.total.toFixed(2))],
    ['BANK', totals.byMode.bank.count, Number(totals.byMode.bank.total.toFixed(2))],
    ['SPLIT', totals.byMode.split.count, Number(totals.byMode.split.total.toFixed(2))],
  ];
  const summarySheet = XLSX.utils.aoa_to_sheet(summaryRows);
  summarySheet['!cols'] = [{ wch: 28 }, { wch: 26 }, { wch: 18 }];
  XLSX.utils.book_append_sheet(workbook, summarySheet, 'Summary');

  // Sheet 2: All Invoices Register
  const invoiceHeader: (string | number)[] = [
    'Invoice #',
    'Date',
    'Time',
    'Customer Name',
    'Customer Phone',
    'Items Count',
    'Items Summary',
    'Payment Mode',
    'Status',
    `Subtotal (${currency})`,
    'Discount Type',
    `Discount (${currency})`,
    'Tax Rate (%)',
    `Tax (${currency})`,
    `Grand Total (${currency})`,
    `Amount Paid (${currency})`,
    `Change Due (${currency})`,
    'Notes',
  ];

  const invoiceDataRows: (string | number)[][] = sorted.map((inv) => {
    const dt = new Date(inv.createdAt);
    const itemsSummary = (inv.items || [])
      .map((item) => `${item.name} x${item.quantity}${item.unit ? ` ${item.unit}` : ''}`)
      .join('; ');
    return [
      inv.invoiceNumber,
      dt.toLocaleDateString(),
      dt.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
      inv.customerName || 'Walk-in Customer',
      inv.customerPhone || '',
      inv.items?.length || 0,
      itemsSummary,
      inv.paymentMode.toUpperCase(),
      inv.status.toUpperCase(),
      Number((inv.subtotal || 0).toFixed(2)),
      inv.discountType === 'flat' ? 'Flat' : 'Percent',
      Number((inv.discountAmount || 0).toFixed(2)),
      Number((inv.taxRate || 0).toFixed(2)),
      Number((inv.taxAmount || 0).toFixed(2)),
      Number((inv.grandTotal || 0).toFixed(2)),
      Number((inv.amountPaid || 0).toFixed(2)),
      Number((inv.changeDue || 0).toFixed(2)),
      inv.notes || '',
    ];
  });

  const totalsFooterRow: (string | number)[] = [
    'TOTAL',
    '',
    '',
    `${sorted.length} Invoices`,
    '',
    totals.totalLineItems,
    '',
    '',
    '',
    Number(totals.subtotal.toFixed(2)),
    '',
    Number(totals.discount.toFixed(2)),
    '',
    Number(totals.tax.toFixed(2)),
    Number(totals.grandTotal.toFixed(2)),
    Number(totals.amountPaid.toFixed(2)),
    '',
    '',
  ];

  const invoicesSheet = XLSX.utils.aoa_to_sheet([
    invoiceHeader,
    ...invoiceDataRows,
    totalsFooterRow,
  ]);
  invoicesSheet['!cols'] = [
    { wch: 16 },
    { wch: 13 },
    { wch: 10 },
    { wch: 22 },
    { wch: 16 },
    { wch: 12 },
    { wch: 40 },
    { wch: 14 },
    { wch: 11 },
    { wch: 15 },
    { wch: 13 },
    { wch: 15 },
    { wch: 13 },
    { wch: 14 },
    { wch: 16 },
    { wch: 16 },
    { wch: 15 },
    { wch: 28 },
  ];
  XLSX.utils.book_append_sheet(workbook, invoicesSheet, 'All Invoices');

  // Sheet 3: Itemized Line-Items Ledger
  const ledgerHeader: (string | number)[] = [
    'Invoice #',
    'Date',
    'Customer Name',
    'SKU',
    'Item Name',
    'Unit',
    'Qty',
    `Unit Price (${currency})`,
    'Discount (%)',
    `Line Discount (${currency})`,
    'Tax Rate (%)',
    `Line Tax (${currency})`,
    `Line Total (${currency})`,
    'Payment Mode',
    'Status',
  ];

  const ledgerRows: (string | number)[][] = [];
  for (const inv of sorted) {
    const dt = new Date(inv.createdAt).toLocaleDateString();
    for (const item of inv.items || []) {
      ledgerRows.push([
        inv.invoiceNumber,
        dt,
        inv.customerName || 'Walk-in Customer',
        item.sku || 'CUSTOM',
        item.name,
        item.unit || 'pcs',
        Number(item.quantity || 0),
        Number((item.unitPrice || 0).toFixed(2)),
        Number((item.discountPercent || 0).toFixed(2)),
        Number((item.lineDiscount || 0).toFixed(2)),
        Number((item.taxRate || 0).toFixed(2)),
        Number((item.lineTax || 0).toFixed(2)),
        Number((item.lineTotal || 0).toFixed(2)),
        inv.paymentMode.toUpperCase(),
        inv.status.toUpperCase(),
      ]);
    }
  }

  const ledgerSheet = XLSX.utils.aoa_to_sheet([ledgerHeader, ...ledgerRows]);
  ledgerSheet['!cols'] = [
    { wch: 16 },
    { wch: 13 },
    { wch: 22 },
    { wch: 14 },
    { wch: 28 },
    { wch: 10 },
    { wch: 10 },
    { wch: 15 },
    { wch: 13 },
    { wch: 15 },
    { wch: 13 },
    { wch: 14 },
    { wch: 16 },
    { wch: 14 },
    { wch: 11 },
  ];
  XLSX.utils.book_append_sheet(workbook, ledgerSheet, 'Itemized Ledger');

  const filename = `${sanitizeExportSlug(profile.storeName || 'store')}-all-invoices-${getExportDateStamp()}.xlsx`;
  XLSX.writeFile(workbook, filename);
  return { filename, count: sorted.length };
}

/**
 * Comprehensive batch PDF export of all POS invoices (A4 Landscape):
 * Includes store branding, executive KPI summary, payment breakdown,
 * full invoices register table with totals footer, and itemized ledger appendix.
 */
export async function exportAllPosInvoicesToPdf(
  invoices: PosInvoice[],
  profile: PosBusinessProfile
): Promise<{ filename: string; count: number }> {
  const autoTableMod = await import('jspdf-autotable');
  const autoTable = autoTableMod.default;

  const sorted = [...invoices].sort(
    (a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()
  );
  const totals = summarizeInvoicesBatch(sorted);
  const doc = new jsPDF({ orientation: 'landscape', unit: 'mm', format: 'a4' });
  const pageWidth = doc.internal.pageSize.getWidth();
  const pageHeight = doc.internal.pageSize.getHeight();
  const marginX = 12;
  const fmt = (n: number) => formatPdfCurrencySafe(n, profile.currencySymbol);

  // Header Band
  doc.setFillColor(15, 23, 42);
  doc.rect(0, 0, pageWidth, 28, 'F');

  doc.setTextColor(248, 250, 252);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(15);
  doc.text((profile.storeName || 'Calculator Max POS').slice(0, 48), marginX, 11);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.5);
  const storeMetaParts = [
    profile.address,
    profile.phone ? `Ph: ${profile.phone}` : '',
    profile.taxId ? `Tax ID: ${profile.taxId}` : '',
  ].filter(Boolean);
  if (storeMetaParts.length > 0) {
    doc.setTextColor(203, 213, 225);
    doc.text(storeMetaParts.join('  |  ').slice(0, 110), marginX, 17);
  }
  doc.setTextColor(148, 163, 184);
  doc.text(
    `Generated: ${new Date().toLocaleString()}   |   Total Invoices: ${sorted.length}   |   Total Line Items: ${totals.totalLineItems}`,
    marginX,
    23
  );

  doc.setTextColor(96, 165, 250);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(11);
  doc.text('ALL INVOICES REPORT', pageWidth - marginX, 12, { align: 'right' });
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.5);
  doc.setTextColor(226, 232, 240);
  doc.text(`Grand Total: ${fmt(totals.grandTotal)}`, pageWidth - marginX, 18.5, {
    align: 'right',
  });

  // Executive KPI Summary Cards
  const kpiY = 33;
  const kpiGap = 4;
  const kpiW = (pageWidth - marginX * 2 - kpiGap * 4) / 5;
  const kpiCards = [
    { label: 'TOTAL INVOICES', value: String(sorted.length) },
    { label: 'GROSS SUBTOTAL', value: fmt(totals.subtotal) },
    { label: 'TOTAL DISCOUNTS', value: fmt(totals.discount) },
    { label: 'TOTAL TAX / GST', value: fmt(totals.tax) },
    { label: 'GRAND TOTAL', value: fmt(totals.grandTotal) },
  ];

  kpiCards.forEach((card, idx) => {
    const x = marginX + idx * (kpiW + kpiGap);
    doc.setFillColor(248, 250, 252);
    doc.setDrawColor(203, 213, 225);
    doc.roundedRect(x, kpiY, kpiW, 15, 2, 2, 'FD');

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(7);
    doc.setTextColor(100, 116, 139);
    doc.text(card.label, x + 3, kpiY + 5.2);

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(10.5);
    doc.setTextColor(15, 23, 42);
    doc.text(card.value, x + 3, kpiY + 11.8);
  });

  // Payment Breakdown Strip
  const modeStripY = 52.5;
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8);
  doc.setTextColor(51, 65, 85);
  const modeSummaryText = [
    `Cash (${totals.byMode.cash.count}): ${fmt(totals.byMode.cash.total)}`,
    `UPI (${totals.byMode.upi.count}): ${fmt(totals.byMode.upi.total)}`,
    `Card (${totals.byMode.card.count}): ${fmt(totals.byMode.card.total)}`,
    `Bank (${totals.byMode.bank.count}): ${fmt(totals.byMode.bank.total)}`,
    `Split (${totals.byMode.split.count}): ${fmt(totals.byMode.split.total)}`,
  ].join('   |   ');
  doc.text(`Payment Breakdown:  ${modeSummaryText}`, marginX, modeStripY);

  // Main Invoices Register Table
  const registerBody = sorted.map((inv) => {
    const dt = new Date(inv.createdAt);
    const dateStr = `${dt.toLocaleDateString()} ${dt.toLocaleTimeString([], {
      hour: '2-digit',
      minute: '2-digit',
    })}`;
    const customerLabel = inv.customerPhone
      ? `${inv.customerName || 'Walk-in'}\n${inv.customerPhone}`
      : inv.customerName || 'Walk-in Customer';
    const itemsPreview = (inv.items || [])
      .map((i) => `${i.name} (${i.quantity}${i.unit ? ` ${i.unit}` : ''})`)
      .join(', ');
    return [
      inv.invoiceNumber,
      dateStr,
      customerLabel,
      itemsPreview || '—',
      inv.paymentMode.toUpperCase(),
      inv.status.toUpperCase(),
      fmt(inv.subtotal || 0),
      fmt(inv.discountAmount || 0),
      fmt(inv.taxAmount || 0),
      fmt(inv.grandTotal || 0),
    ];
  });

  autoTable(doc, {
    startY: 56,
    margin: { left: marginX, right: marginX, bottom: 14 },
    head: [
      [
        'Invoice #',
        'Date & Time',
        'Customer',
        'Items',
        'Mode',
        'Status',
        'Subtotal',
        'Discount',
        'Tax',
        'Grand Total',
      ],
    ],
    body: registerBody,
    foot: [
      [
        'TOTAL',
        `${sorted.length} Invoices`,
        '',
        `${totals.totalLineItems} Line Items`,
        '',
        '',
        fmt(totals.subtotal),
        fmt(totals.discount),
        fmt(totals.tax),
        fmt(totals.grandTotal),
      ],
    ],
    theme: 'grid',
    styles: {
      fontSize: 8,
      cellPadding: 2.2,
      textColor: [15, 23, 42],
      lineColor: [203, 213, 225],
      lineWidth: 0.2,
      valign: 'middle',
    },
    headStyles: {
      fillColor: [30, 41, 59],
      textColor: [248, 250, 252],
      fontStyle: 'bold',
      fontSize: 8,
    },
    footStyles: {
      fillColor: [241, 245, 249],
      textColor: [15, 23, 42],
      fontStyle: 'bold',
      fontSize: 8.2,
    },
    alternateRowStyles: {
      fillColor: [248, 250, 252],
    },
    columnStyles: {
      0: { cellWidth: 26, fontStyle: 'bold' },
      1: { cellWidth: 28 },
      2: { cellWidth: 34 },
      3: { cellWidth: 'auto' },
      4: { cellWidth: 16, halign: 'center' },
      5: { cellWidth: 17, halign: 'center' },
      6: { cellWidth: 22, halign: 'right' },
      7: { cellWidth: 21, halign: 'right' },
      8: { cellWidth: 20, halign: 'right' },
      9: { cellWidth: 25, halign: 'right', fontStyle: 'bold' },
    },
  });

  // Appendix: Itemized Line-Items Ledger
  const ledgerRows: string[][] = [];
  for (const inv of sorted) {
    const dtStr = new Date(inv.createdAt).toLocaleDateString();
    for (const item of inv.items || []) {
      ledgerRows.push([
        inv.invoiceNumber,
        dtStr,
        item.sku || 'CUSTOM',
        item.name,
        `${item.quantity} ${item.unit || 'pcs'}`,
        fmt(item.unitPrice || 0),
        fmt(item.lineDiscount || 0),
        fmt(item.lineTax || 0),
        fmt(item.lineTotal || 0),
      ]);
    }
  }

  if (ledgerRows.length > 0) {
    doc.addPage('a4', 'landscape');
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(11);
    doc.setTextColor(15, 23, 42);
    doc.text('ITEMIZED LINE-ITEMS LEDGER', marginX, 14);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8.5);
    doc.setTextColor(100, 116, 139);
    doc.text(
      `${ledgerRows.length} total line items across ${sorted.length} invoices`,
      marginX,
      19.5
    );

    autoTable(doc, {
      startY: 23,
      margin: { left: marginX, right: marginX, bottom: 14 },
      head: [
        [
          'Invoice #',
          'Date',
          'SKU',
          'Item Description',
          'Qty',
          'Unit Price',
          'Discount',
          'Tax',
          'Line Total',
        ],
      ],
      body: ledgerRows,
      theme: 'striped',
      styles: {
        fontSize: 8,
        cellPadding: 2,
        textColor: [15, 23, 42],
        lineColor: [226, 232, 240],
        lineWidth: 0.15,
      },
      headStyles: {
        fillColor: [30, 41, 59],
        textColor: [248, 250, 252],
        fontStyle: 'bold',
      },
      columnStyles: {
        0: { cellWidth: 28, fontStyle: 'bold' },
        1: { cellWidth: 24 },
        2: { cellWidth: 26 },
        3: { cellWidth: 'auto' },
        4: { cellWidth: 22, halign: 'right' },
        5: { cellWidth: 25, halign: 'right' },
        6: { cellWidth: 23, halign: 'right' },
        7: { cellWidth: 22, halign: 'right' },
        8: { cellWidth: 27, halign: 'right', fontStyle: 'bold' },
      },
    });
  }

  // Page numbers footer on every page
  const totalPages = doc.getNumberOfPages();
  for (let p = 1; p <= totalPages; p++) {
    doc.setPage(p);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8);
    doc.setTextColor(100, 116, 139);
    doc.text(
      `${profile.storeName || 'Calculator Max POS'} — All Invoices Export`,
      marginX,
      pageHeight - 6
    );
    doc.text(`Page ${p} of ${totalPages}`, pageWidth - marginX, pageHeight - 6, {
      align: 'right',
    });
  }

  const filename = `${sanitizeExportSlug(profile.storeName || 'store')}-all-invoices-${getExportDateStamp()}.pdf`;
  doc.save(filename);
  return { filename, count: sorted.length };
}


