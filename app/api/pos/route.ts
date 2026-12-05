import { NextRequest, NextResponse } from 'next/server';
import { getSupabaseConfig } from '@/utils/supabase/config';
import { createClient } from '@supabase/supabase-js';
import { assertOwnerMatch, checkRateLimit, getClientIp, requireAuth } from '@/lib/security';
import { sanitizePlainText, validateResourceId } from '@/lib/validation';
import { verifyRowOwnership } from '@/lib/supabaseServer';
import { logSecurityEvent } from '@/lib/auditLog';
import {
  POS_FIELD_LIMITS,
  limitAlphanumeric,
  limitChars,
  limitDigits,
  limitWords,
} from '@/lib/posInputLimits';

export const dynamic = 'force-dynamic';

const MAX_INVENTORY_ITEMS_PER_USER = 50;

function isInventoryLimitDbError(error: { code?: string; message?: string } | null | undefined): boolean {
  if (!error) return false;
  return (
    error.code === 'P0001' ||
    String(error.message || '').includes('INVENTORY_LIMIT_REACHED')
  );
}

function clampNumber(value: unknown, min: number, max: number, fallback = 0): number {
  const num = Number(value);
  if (!Number.isFinite(num)) return fallback;
  return Math.min(max, Math.max(min, num));
}

function sanitizeProductRow(raw: any, userId: string) {
  if (!raw || typeof raw !== 'object') return null;
  const id = validateResourceId(raw.id, 100);
  const sku = limitChars(
    sanitizePlainText(raw.sku, POS_FIELD_LIMITS.skuCodeChars).toUpperCase(),
    POS_FIELD_LIMITS.skuCodeChars
  );
  const name = limitChars(
    sanitizePlainText(raw.name, POS_FIELD_LIMITS.productNameChars),
    POS_FIELD_LIMITS.productNameChars
  );
  if (!id || !sku || !name) return null;

  return {
    id,
    user_id: userId,
    sku,
    name,
    category: sanitizePlainText(raw.category || 'General', 80) || 'General',
    price: clampNumber(raw.price, 0, 999_999_999_999_999, 0),
    cost_price: clampNumber(raw.costPrice ?? raw.cost_price, 0, 999_999_999_999_999, 0),
    tax_rate: clampNumber(raw.taxRate ?? raw.tax_rate, 0, 100, 0),
    unit:
      limitChars(
        sanitizePlainText(raw.unit || 'pcs', POS_FIELD_LIMITS.unitChars),
        POS_FIELD_LIMITS.unitChars
      ) || 'pcs',
    stock_qty: clampNumber(raw.stockQty ?? raw.stock_qty, -9_999_999_999, 9_999_999_999, 0),
    low_stock_threshold: clampNumber(
      raw.lowStockThreshold ?? raw.low_stock_threshold,
      0,
      9_999_999_999,
      5
    ),
    barcode: sanitizePlainText(raw.barcode || '', 80),
    is_active: raw.isActive !== undefined ? Boolean(raw.isActive) : true,
    updated_at: new Date().toISOString(),
  };
}

function sanitizeInvoiceRow(raw: any, userId: string) {
  if (!raw || typeof raw !== 'object') return null;
  const id = validateResourceId(raw.id, 100);
  const invoiceNumber = sanitizePlainText(raw.invoiceNumber ?? raw.invoice_number, 64);
  if (!id || !invoiceNumber) return null;

  const rawItems = Array.isArray(raw.items) ? raw.items.slice(0, 250) : [];
  const items = rawItems.map((item: any, idx: number) => ({
    id: validateResourceId(item?.id, 100) || `line_${idx}`,
    productId: item?.productId ? validateResourceId(item.productId, 100) : null,
    sku: sanitizePlainText(item?.sku || 'CUSTOM', 64) || 'CUSTOM',
    name: sanitizePlainText(item?.name || 'Item', 160) || 'Item',
    unit: sanitizePlainText(item?.unit || 'pcs', 24) || 'pcs',
    quantity: clampNumber(item?.quantity, 0.001, 9_999_999_999, 1),
    unitPrice: clampNumber(item?.unitPrice, 0, 999_999_999_999_999, 0),
    taxRate: clampNumber(item?.taxRate, 0, 100, 0),
    discountPercent: clampNumber(item?.discountPercent, 0, 100, 0),
    lineSubtotal: clampNumber(item?.lineSubtotal, 0, Number.MAX_SAFE_INTEGER, 0),
    lineDiscount: clampNumber(item?.lineDiscount, 0, Number.MAX_SAFE_INTEGER, 0),
    lineTax: clampNumber(item?.lineTax, 0, Number.MAX_SAFE_INTEGER, 0),
    lineTotal: clampNumber(item?.lineTotal, 0, Number.MAX_SAFE_INTEGER, 0),
  }));

  const paymentModeRaw = String(raw.paymentMode ?? raw.payment_mode ?? 'cash').toLowerCase();
  const paymentMode = ['cash', 'upi', 'card', 'bank', 'split'].includes(paymentModeRaw)
    ? paymentModeRaw
    : 'cash';

  const statusRaw = String(raw.status || 'paid').toLowerCase();
  const status = ['paid', 'partial', 'refunded', 'void'].includes(statusRaw)
    ? statusRaw
    : 'paid';

  return {
    id,
    user_id: userId,
    invoice_number: invoiceNumber,
    customer_name: limitChars(
      sanitizePlainText(
        raw.customerName ?? raw.customer_name ?? '',
        POS_FIELD_LIMITS.customerNameChars
      ),
      POS_FIELD_LIMITS.customerNameChars
    ),
    customer_phone: limitDigits(
      sanitizePlainText(raw.customerPhone ?? raw.customer_phone ?? '', 40),
      POS_FIELD_LIMITS.customerPhoneDigits
    ),
    items,
    subtotal: clampNumber(raw.subtotal, 0, Number.MAX_SAFE_INTEGER, 0),
    discount_type:
      raw.discountType === 'flat' || raw.discount_type === 'flat' ? 'flat' : 'percent',
    discount_value: clampNumber(
      raw.discountValue ?? raw.discount_value,
      0,
      Number.MAX_SAFE_INTEGER,
      0
    ),
    discount_amount: clampNumber(
      raw.discountAmount ?? raw.discount_amount,
      0,
      Number.MAX_SAFE_INTEGER,
      0
    ),
    tax_rate: clampNumber(raw.taxRate ?? raw.tax_rate, 0, 100, 0),
    tax_amount: clampNumber(raw.taxAmount ?? raw.tax_amount, 0, Number.MAX_SAFE_INTEGER, 0),
    grand_total: clampNumber(raw.grandTotal ?? raw.grand_total, 0, Number.MAX_SAFE_INTEGER, 0),
    payment_mode: paymentMode,
    payment_splits: Array.isArray(raw.paymentSplits ?? raw.payment_splits)
      ? (raw.paymentSplits ?? raw.payment_splits).slice(0, 10)
      : [],
    amount_paid: clampNumber(raw.amountPaid ?? raw.amount_paid, 0, Number.MAX_SAFE_INTEGER, 0),
    change_due: clampNumber(raw.changeDue ?? raw.change_due, 0, Number.MAX_SAFE_INTEGER, 0),
    notes: limitWords(sanitizePlainText(raw.notes || '', 500), POS_FIELD_LIMITS.invoiceNoteWords),
    store_snapshot:
      typeof (raw.storeSnapshot ?? raw.store_snapshot) === 'object' &&
      (raw.storeSnapshot ?? raw.store_snapshot) !== null
        ? raw.storeSnapshot ?? raw.store_snapshot
        : {},
    status,
    created_at: raw.createdAt || raw.created_at || new Date().toISOString(),
    updated_at: new Date().toISOString(),
  };
}

function sanitizeStoreProfileRow(raw: any, userId: string) {
  if (!raw || typeof raw !== 'object') return null;
  const printWidthRaw = String(
    raw.preferredPrintWidth ?? raw.preferred_print_width ?? '80mm'
  ).toLowerCase();
  const preferredPrintWidth = ['58mm', '80mm', 'a4'].includes(printWidthRaw)
    ? (printWidthRaw as '58mm' | '80mm' | 'a4')
    : '80mm';

  const updatedAtRaw = raw.updatedAt ?? raw.updated_at;
  const updatedAt =
    typeof updatedAtRaw === 'string' && !Number.isNaN(Date.parse(updatedAtRaw))
      ? new Date(updatedAtRaw).toISOString()
      : new Date().toISOString();

  return {
    user_id: userId,
    store_name: limitChars(
      sanitizePlainText(raw.storeName ?? raw.store_name ?? '', POS_FIELD_LIMITS.storeNameChars),
      POS_FIELD_LIMITS.storeNameChars
    ),
    tagline: sanitizePlainText(raw.tagline ?? '', 200),
    address: limitChars(
      sanitizePlainText(raw.address ?? '', POS_FIELD_LIMITS.storeAddressChars),
      POS_FIELD_LIMITS.storeAddressChars
    ),
    phone: limitDigits(sanitizePlainText(raw.phone ?? '', 40), POS_FIELD_LIMITS.storePhoneDigits),
    tax_id: limitAlphanumeric(
      sanitizePlainText(raw.taxId ?? raw.tax_id ?? '', POS_FIELD_LIMITS.taxIdChars),
      POS_FIELD_LIMITS.taxIdChars
    ).toUpperCase(),
    upi_id: limitChars(
      sanitizePlainText(raw.upiId ?? raw.upi_id ?? '', POS_FIELD_LIMITS.upiIdChars),
      POS_FIELD_LIMITS.upiIdChars
    ),
    currency_symbol:
      limitChars(
        sanitizePlainText(
          raw.currencySymbol ?? raw.currency_symbol ?? '₹',
          POS_FIELD_LIMITS.currencySymbolChars
        ),
        POS_FIELD_LIMITS.currencySymbolChars
      ) || '₹',
    default_tax_rate: clampNumber(raw.defaultTaxRate ?? raw.default_tax_rate, 0, 100, 0),
    enable_item_tax:
      raw.enableItemTax !== undefined
        ? Boolean(raw.enableItemTax)
        : raw.enable_item_tax !== undefined
          ? Boolean(raw.enable_item_tax)
          : true,
    receipt_footer: limitWords(
      sanitizePlainText(raw.receiptFooter ?? raw.receipt_footer ?? '', 500),
      POS_FIELD_LIMITS.receiptFooterWords
    ),
    preferred_print_width: preferredPrintWidth,
    updated_at: updatedAt,
  };
}

function mapStoreProfileRowToCamel(row: any) {
  if (!row || typeof row !== 'object') return null;
  const printWidthRaw = String(
    row.preferred_print_width ?? row.preferredPrintWidth ?? '80mm'
  ).toLowerCase();
  const preferredPrintWidth = ['58mm', '80mm', 'a4'].includes(printWidthRaw)
    ? printWidthRaw
    : '80mm';

  return {
    storeName: String(row.store_name ?? row.storeName ?? ''),
    tagline: String(row.tagline ?? ''),
    address: String(row.address ?? ''),
    phone: String(row.phone ?? ''),
    taxId: String(row.tax_id ?? row.taxId ?? ''),
    upiId: String(row.upi_id ?? row.upiId ?? ''),
    currencySymbol: String(row.currency_symbol ?? row.currencySymbol ?? '₹') || '₹',
    defaultTaxRate: clampNumber(row.default_tax_rate ?? row.defaultTaxRate, 0, 100, 0),
    enableItemTax:
      row.enable_item_tax !== undefined
        ? Boolean(row.enable_item_tax)
        : row.enableItemTax !== undefined
          ? Boolean(row.enableItemTax)
          : true,
    receiptFooter: String(row.receipt_footer ?? row.receiptFooter ?? ''),
    preferredPrintWidth,
    updatedAt: String(row.updated_at ?? row.updatedAt ?? ''),
  };
}

function hasMeaningfulStoreProfile(profile: any): boolean {
  if (!profile || typeof profile !== 'object') return false;
  return Boolean(
    String(profile.storeName ?? profile.store_name ?? '').trim() ||
      String(profile.tagline ?? '').trim() ||
      String(profile.address ?? '').trim() ||
      String(profile.phone ?? '').trim() ||
      String(profile.taxId ?? profile.tax_id ?? '').trim() ||
      String(profile.upiId ?? profile.upi_id ?? '').trim() ||
      String(profile.receiptFooter ?? profile.receipt_footer ?? '').trim() ||
      Number(profile.defaultTaxRate ?? profile.default_tax_rate ?? 0) > 0
  );
}

const PRODUCT_SELECT_COLUMNS =
  'id,sku,name,category,price,cost_price,tax_rate,unit,stock_qty,low_stock_threshold,barcode,is_active,created_at,updated_at';

const INVOICE_SELECT_COLUMNS =
  'id,invoice_number,customer_name,customer_phone,items,subtotal,discount_type,discount_value,discount_amount,tax_rate,tax_amount,grand_total,payment_mode,payment_splits,amount_paid,change_due,notes,store_snapshot,status,created_at,updated_at';

const PROFILE_SELECT_COLUMNS =
  'user_id,store_name,tagline,address,phone,tax_id,upi_id,currency_symbol,default_tax_rate,enable_item_tax,receipt_footer,preferred_print_width,updated_at';

const CUSTOMER_SELECT_COLUMNS =
  'phone_key,customer_phone,customer_name,updated_at';

function normalizePhoneKey(phoneRaw: unknown): {
  trimmedPhone: string;
  digits: string;
  phoneKey: string;
  tail10: string;
} {
  const trimmedPhone = sanitizePlainText(phoneRaw ?? '', 40).trim();
  const digits = trimmedPhone.replace(/\D/g, '');
  const tail10 = digits.length >= 10 ? digits.slice(-10) : digits;
  const phoneKey = digits.length >= 3 ? digits : trimmedPhone.toLowerCase();
  return { trimmedPhone, digits, phoneKey, tail10 };
}

function normalizeCustomerNameKeyServer(nameRaw: unknown): string {
  return sanitizePlainText(nameRaw ?? '', 120)
    .trim()
    .toLowerCase()
    .replace(/\s+/g, ' ');
}

function isMeaningfulCustomerNameServer(nameRaw: unknown): boolean {
  const trimmed = sanitizePlainText(nameRaw ?? '', 120).trim();
  if (!trimmed) return false;
  const lower = trimmed.toLowerCase();
  return lower !== 'walk-in' && lower !== 'walk-in customer';
}

function sanitizeCustomerProfileEntry(raw: any): {
  phone_key: string;
  name_key: string;
  customer_phone: string;
  customer_name: string;
  updated_at: string;
} | null {
  if (!raw || typeof raw !== 'object') return null;
  const rawPhone = raw.customerPhone ?? raw.customer_phone ?? raw.phone;
  const cappedPhone = limitDigits(
    sanitizePlainText(rawPhone ?? '', 40),
    POS_FIELD_LIMITS.customerPhoneDigits
  );
  const { trimmedPhone, phoneKey } = normalizePhoneKey(cappedPhone);
  const customerName = limitChars(
    sanitizePlainText(
      raw.customerName ?? raw.customer_name ?? raw.name ?? '',
      POS_FIELD_LIMITS.customerNameChars
    ).trim(),
    POS_FIELD_LIMITS.customerNameChars
  );
  if (!trimmedPhone || !phoneKey || !isMeaningfulCustomerNameServer(customerName)) {
    return null;
  }
  const nameKey = normalizeCustomerNameKeyServer(customerName);
  const updatedAtRaw = raw.updatedAt ?? raw.updated_at;
  const updatedAt =
    typeof updatedAtRaw === 'string' && !Number.isNaN(Date.parse(updatedAtRaw))
      ? new Date(updatedAtRaw).toISOString()
      : new Date().toISOString();
  return {
    phone_key: phoneKey,
    name_key: nameKey,
    customer_phone: trimmedPhone,
    customer_name: customerName,
    updated_at: updatedAt,
  };
}

function phoneMatchesTargetServer(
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

function collectMatchingCustomersInList(
  list: any[],
  trimmedPhone: string,
  digits: string,
  phoneKey: string,
  tail10: string,
  collector: Map<string, { customerName: string; customerPhone: string; updatedAt: string }>
): void {
  if (!Array.isArray(list) || list.length === 0) return;
  for (const item of list) {
    const entry = sanitizeCustomerProfileEntry(item);
    if (!entry) continue;
    if (
      !phoneMatchesTargetServer(
        entry.customer_phone,
        entry.phone_key,
        trimmedPhone,
        digits,
        phoneKey,
        tail10
      )
    ) {
      continue;
    }
    const prev = collector.get(entry.name_key);
    if (
      !prev ||
      (Date.parse(entry.updated_at) || 0) >= (Date.parse(prev.updatedAt) || 0)
    ) {
      collector.set(entry.name_key, {
        customerName: entry.customer_name,
        customerPhone: entry.customer_phone,
        updatedAt: entry.updated_at,
      });
    }
  }
}

async function upsertPosCustomersWithFallback(
  supabase: any,
  userId: string,
  entries: Array<{
    phone_key: string;
    name_key: string;
    customer_phone: string;
    customer_name: string;
    updated_at: string;
  }>
): Promise<{ error: any }> {
  if (entries.length === 0) return { error: null };
  // Deduplicate by composite (phone_key, name_key) to avoid ON CONFLICT duplicate-row error in a single statement
  const dedupedComposite = new Map<string, typeof entries[number]>();
  for (const entry of entries) {
    const key = `${entry.phone_key}::${entry.name_key}`;
    const prev = dedupedComposite.get(key);
    if (!prev || (Date.parse(entry.updated_at) || 0) >= (Date.parse(prev.updated_at) || 0)) {
      dedupedComposite.set(key, entry);
    }
  }

  const rowsWithNameKey = Array.from(dedupedComposite.values()).map((entry) => ({
    user_id: userId,
    ...entry,
  }));

  const primaryRes = await supabase
    .from('pos_customers')
    .upsert(rowsWithNameKey, { onConflict: 'user_id,phone_key,name_key' });

  if (!primaryRes.error) {
    return primaryRes;
  }

  // Fallback for databases still on the legacy (user_id, phone_key) schema before running the multi-profile SQL migration
  const errCode = primaryRes.error?.code;
  const errMsg = String(primaryRes.error?.message || '').toLowerCase();
  if (
    errCode === '42P10' ||
    errCode === '42703' ||
    errCode === 'PGRST204' ||
    errMsg.includes('name_key') ||
    errMsg.includes('on conflict')
  ) {
    const dedupedLegacy = new Map<string, Omit<typeof entries[number], 'name_key'>>();
    for (const entry of Array.from(dedupedComposite.values())) {
      const prev = dedupedLegacy.get(entry.phone_key);
      if (!prev || (Date.parse(entry.updated_at) || 0) >= (Date.parse(prev.updated_at) || 0)) {
        dedupedLegacy.set(entry.phone_key, {
          phone_key: entry.phone_key,
          customer_phone: entry.customer_phone,
          customer_name: entry.customer_name,
          updated_at: entry.updated_at,
        });
      }
    }
    const legacyRows = Array.from(dedupedLegacy.values()).map((entry) => ({
      user_id: userId,
      ...entry,
    }));
    return supabase
      .from('pos_customers')
      .upsert(legacyRows, { onConflict: 'user_id,phone_key' });
  }

  return primaryRes;
}

export async function GET(req: NextRequest) {
  try {
    const auth = await requireAuth(req, 'api/pos');
    if (!auth.ok) return auth.response;

    const ownerErr = await assertOwnerMatch(
      req,
      auth.actor,
      req.nextUrl.searchParams.get('userId') ?? req.nextUrl.searchParams.get('user_id'),
      'api/pos'
    );
    if (ownerErr) return ownerErr;

    const rate = checkRateLimit(`pos:get:${auth.actor.uid}`, 180, 60_000);
    if (!rate.allowed) {
      return NextResponse.json({ error: 'Rate limit exceeded.' }, { status: 429 });
    }

    const sinceParam = req.nextUrl.searchParams.get('since');
    const sinceTimestamp =
      sinceParam && !Number.isNaN(Date.parse(sinceParam))
        ? new Date(sinceParam).toISOString()
        : null;

    const { url, key } = getSupabaseConfig();
    const supabase = createClient(url, key, {
      global: auth.actor.token
        ? { headers: { Authorization: `Bearer ${auth.actor.token}` } }
        : undefined,
    });

    const lookupPhoneRaw = req.nextUrl.searchParams.get('lookup_phone');
    if (lookupPhoneRaw !== null) {
      const { trimmedPhone, digits, phoneKey, tail10 } = normalizePhoneKey(lookupPhoneRaw);
      if (!trimmedPhone || (digits.length < 3 && trimmedPhone.length < 3)) {
        return NextResponse.json({ found: false, customerName: '', matches: [] });
      }

      const matchesMap = new Map<
        string,
        { customerName: string; customerPhone: string; updatedAt: string }
      >();

      const addMatch = (nameRaw: unknown, phoneRaw: unknown, timeRaw?: unknown) => {
        const cleanName = sanitizePlainText(nameRaw ?? '', 120).trim();
        if (!isMeaningfulCustomerNameServer(cleanName)) return;
        const nameKey = normalizeCustomerNameKeyServer(cleanName);
        const cleanPhone = sanitizePlainText(phoneRaw ?? trimmedPhone, 40).trim() || trimmedPhone;
        const updatedAt =
          typeof timeRaw === 'string' && !Number.isNaN(Date.parse(timeRaw))
            ? new Date(timeRaw).toISOString()
            : new Date(0).toISOString();
        const prev = matchesMap.get(nameKey);
        if (!prev || (Date.parse(updatedAt) || 0) >= (Date.parse(prev.updatedAt) || 0)) {
          matchesMap.set(nameKey, {
            customerName: cleanName,
            customerPhone: cleanPhone,
            updatedAt,
          });
        }
      };

      // 1. Query multi-profile RPC, pos_customers, pos_invoices, and auth metadata concurrently to collect ALL distinct profiles for this phone
      const [multiRpcRes, customerRowsRes, invoiceRowsRes, authUserRes] = await Promise.all([
        supabase
          .rpc('lookup_pos_customers_by_phone', { p_phone: trimmedPhone })
          .then((res) => res, () => ({ data: null, error: { message: 'rpc unavailable' } })),
        supabase
          .from('pos_customers')
          .select(CUSTOMER_SELECT_COLUMNS)
          .eq('user_id', auth.actor.uid)
          .order('updated_at', { ascending: false })
          .limit(500)
          .then((res) => res, () => ({ data: null, error: { message: 'query error' } })),
        supabase
          .from('pos_invoices')
          .select('customer_name, customer_phone, updated_at, created_at')
          .eq('user_id', auth.actor.uid)
          .neq('customer_name', '')
          .order('created_at', { ascending: false })
          .limit(500)
          .then((res) => res, () => ({ data: null, error: { message: 'query error' } })),
        supabase.auth.getUser().catch(() => null),
      ]);

      // Collect from multi-profile RPC if provisioned
      if (!multiRpcRes.error && Array.isArray(multiRpcRes.data)) {
        for (const row of multiRpcRes.data) {
          addMatch(
            row?.customer_name ?? row?.customerName,
            row?.customer_phone ?? row?.customerPhone,
            row?.updated_at ?? row?.updatedAt
          );
        }
      } else if (
        !multiRpcRes.error &&
        multiRpcRes.data &&
        typeof multiRpcRes.data === 'object' &&
        Array.isArray((multiRpcRes.data as any).matches)
      ) {
        for (const row of (multiRpcRes.data as any).matches) {
          addMatch(
            row?.customer_name ?? row?.customerName,
            row?.customer_phone ?? row?.customerPhone,
            row?.updated_at ?? row?.updatedAt
          );
        }
      }

      // Collect from pos_customers table
      if (!customerRowsRes.error && Array.isArray(customerRowsRes.data)) {
        collectMatchingCustomersInList(
          customerRowsRes.data,
          trimmedPhone,
          digits,
          phoneKey,
          tail10,
          matchesMap
        );
      }

      // Collect from pos_invoices history (automatically discovers multiple historical customer names per phone)
      if (!invoiceRowsRes.error && Array.isArray(invoiceRowsRes.data)) {
        for (const row of invoiceRowsRes.data) {
          const rowPhone = String(row?.customer_phone || '').trim();
          const { phoneKey: rowPhoneKey } = normalizePhoneKey(rowPhone);
          if (
            phoneMatchesTargetServer(
              rowPhone,
              rowPhoneKey,
              trimmedPhone,
              digits,
              phoneKey,
              tail10
            )
          ) {
            addMatch(row?.customer_name, rowPhone, row?.updated_at || row?.created_at);
          }
        }
      }

      // Collect from Supabase Auth user_metadata.pos_customer_directory
      const metaCustomerList = authUserRes?.data?.user?.user_metadata?.pos_customer_directory;
      if (Array.isArray(metaCustomerList)) {
        collectMatchingCustomersInList(
          metaCustomerList,
          trimmedPhone,
          digits,
          phoneKey,
          tail10,
          matchesMap
        );
      }

      const matches = Array.from(matchesMap.values()).sort(
        (a, b) => (Date.parse(b.updatedAt) || 0) - (Date.parse(a.updatedAt) || 0)
      );

      if (matches.length > 0) {
        return NextResponse.json({
          found: true,
          customerName: matches[0].customerName,
          customerPhone: matches[0].customerPhone,
          matches,
        });
      }

      return NextResponse.json({ found: false, customerName: '', matches: [] });
    }

    const serverTimestamp = new Date().toISOString();

    let productsQuery = supabase
      .from('pos_products')
      .select(PRODUCT_SELECT_COLUMNS)
      .eq('user_id', auth.actor.uid)
      .order('name', { ascending: true })
      .limit(MAX_INVENTORY_ITEMS_PER_USER);

    let invoicesQuery = supabase
      .from('pos_invoices')
      .select(INVOICE_SELECT_COLUMNS)
      .eq('user_id', auth.actor.uid)
      .order('created_at', { ascending: false })
      .limit(500);

    let customersQuery = supabase
      .from('pos_customers')
      .select(CUSTOMER_SELECT_COLUMNS)
      .eq('user_id', auth.actor.uid)
      .order('updated_at', { ascending: false })
      .limit(1000);

    if (sinceTimestamp) {
      productsQuery = productsQuery.gt('updated_at', sinceTimestamp);
      invoicesQuery = invoicesQuery.gt('updated_at', sinceTimestamp);
      customersQuery = customersQuery.gt('updated_at', sinceTimestamp);
    }

    const [productsRes, invoicesRes, profileRes, customersRes] = await Promise.all([
      productsQuery,
      invoicesQuery,
      supabase
        .from('pos_store_profiles')
        .select(PROFILE_SELECT_COLUMNS)
        .eq('user_id', auth.actor.uid)
        .maybeSingle(),
      customersQuery,
    ]);

    const tableMissing =
      productsRes.error?.code === '42P01' ||
      invoicesRes.error?.code === '42P01' ||
      String(productsRes.error?.message || '').includes('does not exist') ||
      String(invoicesRes.error?.message || '').includes('does not exist');

    const customersTableMissing =
      customersRes.error?.code === '42P01' ||
      String(customersRes.error?.message || '').includes('does not exist');

    const tableProfile = profileRes.data ? mapStoreProfileRowToCamel(profileRes.data) : null;
    let resolvedProfile = tableProfile;

    let authUserCached: any = null;
    const ensureAuthUser = async () => {
      if (authUserCached !== null) return authUserCached;
      const res = await supabase.auth.getUser().catch(() => null);
      authUserCached = res?.data?.user || undefined;
      return authUserCached;
    };

    // Only call GoTrue auth.getUser() when pos_store_profiles does not already have a configured profile or when pos_customers is missing/empty
    if (!resolvedProfile || !hasMeaningfulStoreProfile(resolvedProfile)) {
      const userObj = await ensureAuthUser();
      const metaRaw = userObj?.user_metadata?.pos_business_profile;
      const metaProfile = metaRaw ? mapStoreProfileRowToCamel(metaRaw) : null;
      if (metaProfile && hasMeaningfulStoreProfile(metaProfile)) {
        resolvedProfile = metaProfile;
      }
    }

    // Fallback to latest invoice store_snapshot if no explicit store profile was found yet
    if (!resolvedProfile || !hasMeaningfulStoreProfile(resolvedProfile)) {
      const latestInvoiceWithSnapshot = (invoicesRes.data || []).find(
        (inv: any) => inv?.store_snapshot && hasMeaningfulStoreProfile(inv.store_snapshot)
      );
      if (latestInvoiceWithSnapshot?.store_snapshot) {
        resolvedProfile = mapStoreProfileRowToCamel({
          ...latestInvoiceWithSnapshot.store_snapshot,
          updated_at:
            latestInvoiceWithSnapshot.store_snapshot.updatedAt ||
            latestInvoiceWithSnapshot.updated_at ||
            latestInvoiceWithSnapshot.created_at,
        });
      }
    }

    // Build merged customer profiles directory (supports multiple customer names per phone number)
    const customerDirectoryMap = new Map<
      string,
      { phone_key: string; name_key: string; customer_phone: string; customer_name: string; updated_at: string }
    >();

    const upsertDirEntry = (rawEntry: any) => {
      const clean = sanitizeCustomerProfileEntry(rawEntry);
      if (!clean) return;
      const compositeKey = `${clean.phone_key}::${clean.name_key}`;
      const existing = customerDirectoryMap.get(compositeKey);
      if (
        !existing ||
        (Date.parse(clean.updated_at) || 0) >= (Date.parse(existing.updated_at) || 0)
      ) {
        customerDirectoryMap.set(compositeKey, clean);
      }
    };

    if (Array.isArray(invoicesRes.data)) {
      for (const inv of invoicesRes.data) {
        upsertDirEntry({
          customer_phone: inv.customer_phone,
          customer_name: inv.customer_name,
          updated_at: inv.updated_at || inv.created_at,
        });
      }
    }

    if (Array.isArray(customersRes.data)) {
      for (const cust of customersRes.data) {
        upsertDirEntry(cust);
      }
    }

    if (customersTableMissing || customerDirectoryMap.size === 0) {
      const userObj = await ensureAuthUser();
      const metaDir = userObj?.user_metadata?.pos_customer_directory;
      if (Array.isArray(metaDir)) {
        for (const item of metaDir) {
          upsertDirEntry(item);
        }
      }
    }

    return NextResponse.json({
      products: productsRes.data || [],
      invoices: invoicesRes.data || [],
      customers: Array.from(customerDirectoryMap.values()),
      profile: resolvedProfile,
      isDelta: Boolean(sinceTimestamp),
      serverTimestamp,
      tableMissing,
      warning: productsRes.error?.message || invoicesRes.error?.message || undefined,
    });
  } catch (err: any) {
    return NextResponse.json(
      { products: [], invoices: [], customers: [], profile: null, error: err?.message },
      { status: 500 }
    );
  }
}

export async function POST(req: NextRequest) {
  try {
    const auth = await requireAuth(req, 'api/pos');
    if (!auth.ok) return auth.response;

    const rate = checkRateLimit(`pos:post:${auth.actor.uid}`, 360, 60_000);
    if (!rate.allowed) {
      return NextResponse.json({ error: 'Rate limit exceeded.' }, { status: 429 });
    }

    const body = await req.json().catch(() => null);
    if (!body || typeof body !== 'object') {
      return NextResponse.json({ error: 'Invalid JSON request body.' }, { status: 400 });
    }

    const bodyRecord = body as Record<string, any>;
    const claimedOwner =
      bodyRecord.userId ??
      bodyRecord.user_id ??
      bodyRecord.product?.userId ??
      bodyRecord.product?.user_id ??
      bodyRecord.invoice?.userId ??
      bodyRecord.invoice?.user_id ??
      bodyRecord.profile?.userId ??
      bodyRecord.profile?.user_id;
    const ownerErr = await assertOwnerMatch(req, auth.actor, claimedOwner, 'api/pos');
    if (ownerErr) return ownerErr;

    const action = String(body.action || '');
    const { url, key } = getSupabaseConfig();
    const supabase = createClient(url, key, {
      global: auth.actor.token
        ? { headers: { Authorization: `Bearer ${auth.actor.token}` } }
        : undefined,
    });

    if (action === 'update_stock') {
      const id = validateResourceId(body.id, 100);
      if (!id) {
        return NextResponse.json({ error: 'Invalid product ID.' }, { status: 400 });
      }
      const stockQty = clampNumber(
        body.stockQty ?? body.stock_qty,
        -9_999_999_999,
        9_999_999_999,
        0
      );
      const updatedAt = new Date().toISOString();
      const { error } = await supabase
        .from('pos_products')
        .update({ stock_qty: stockQty, updated_at: updatedAt })
        .eq('id', id)
        .eq('user_id', auth.actor.uid);

      if (error) {
        return NextResponse.json({ success: false, error: error.message }, { status: 400 });
      }
      return NextResponse.json({ success: true, id, stock_qty: stockQty, updated_at: updatedAt });
    }

    if (action === 'upsert_product') {
      const row = sanitizeProductRow(body.product, auth.actor.uid);
      if (!row) {
        return NextResponse.json({ error: 'Invalid product payload.' }, { status: 400 });
      }

      const ownership = await verifyRowOwnership(supabase, 'pos_products', row.id, auth.actor.uid);
      if (ownership.exists && !ownership.owned) {
        await logSecurityEvent({
          userUid: auth.actor.uid,
          actorRole: auth.actor.role,
          action: 'ownership_violation_blocked',
          resource: 'api/pos',
          status: 'denied',
          ipAddress: getClientIp(req),
          details: `Attempted to modify POS product owned by another user (${row.id})`,
        });
        return NextResponse.json(
          { error: 'Forbidden: You do not own this inventory item.' },
          { status: 403 }
        );
      }

      const { id: _prodId, user_id: _prodUid, ...updateFields } = row;
      void _prodId;
      void _prodUid;
      const { error } = ownership.exists
        ? await supabase
            .from('pos_products')
            .update(updateFields)
            .eq('id', row.id)
            .eq('user_id', auth.actor.uid)
        : await supabase.from('pos_products').insert(row);

      if (error) {
        if (isInventoryLimitDbError(error)) {
          return NextResponse.json(
            {
              success: false,
              code: 'INVENTORY_LIMIT_REACHED',
              limit: MAX_INVENTORY_ITEMS_PER_USER,
              error: `Inventory limit reached: maximum ${MAX_INVENTORY_ITEMS_PER_USER} items allowed per user.`,
            },
            { status: 403 }
          );
        }
        return NextResponse.json({ success: false, error: error.message }, { status: 400 });
      }
      return NextResponse.json({ success: true, product: row });
    }

    if (action === 'batch_upsert_products') {
      const list = Array.isArray(body.products)
        ? body.products.slice(0, MAX_INVENTORY_ITEMS_PER_USER)
        : [];
      const rows = list
        .map((p: any) => sanitizeProductRow(p, auth.actor.uid))
        .filter((r: any): r is NonNullable<typeof r> => r !== null);

      if (rows.length === 0) {
        return NextResponse.json({ success: true, count: 0 });
      }

      // Verify none of the target product IDs belong to another user
      const targetIds = rows.map((r) => r.id);
      const { data: existingRows } = await supabase
        .from('pos_products')
        .select('id, user_id')
        .in('id', targetIds);
      if (
        Array.isArray(existingRows) &&
        existingRows.some((r: any) => String(r.user_id || '') !== auth.actor.uid)
      ) {
        await logSecurityEvent({
          userUid: auth.actor.uid,
          actorRole: auth.actor.role,
          action: 'ownership_violation_blocked',
          resource: 'api/pos',
          status: 'denied',
          ipAddress: getClientIp(req),
          details: 'Blocked batch upsert containing product IDs owned by another user',
        });
        return NextResponse.json(
          { error: 'Forbidden: One or more products belong to another account.' },
          { status: 403 }
        );
      }

      const { error } = await supabase.from('pos_products').upsert(rows, { onConflict: 'id' });
      if (error) {
        if (isInventoryLimitDbError(error)) {
          return NextResponse.json(
            {
              success: false,
              code: 'INVENTORY_LIMIT_REACHED',
              limit: MAX_INVENTORY_ITEMS_PER_USER,
              error: `Inventory limit reached: maximum ${MAX_INVENTORY_ITEMS_PER_USER} items allowed per user.`,
            },
            { status: 403 }
          );
        }
        return NextResponse.json({ success: false, error: error.message }, { status: 400 });
      }
      return NextResponse.json({ success: true, count: rows.length });
    }

    if (action === 'delete_product') {
      const id = validateResourceId(body.id, 100);
      if (!id) {
        return NextResponse.json({ error: 'Invalid product ID.' }, { status: 400 });
      }
      const { error } = await supabase
        .from('pos_products')
        .delete()
        .eq('id', id)
        .eq('user_id', auth.actor.uid);

      if (error) {
        return NextResponse.json({ success: false, error: error.message }, { status: 400 });
      }
      return NextResponse.json({ success: true });
    }

    if (action === 'create_invoice') {
      const invoiceRow = sanitizeInvoiceRow(body.invoice, auth.actor.uid);
      if (!invoiceRow) {
        return NextResponse.json({ error: 'Invalid invoice payload.' }, { status: 400 });
      }

      const invoiceOwnership = await verifyRowOwnership(
        supabase,
        'pos_invoices',
        invoiceRow.id,
        auth.actor.uid
      );
      if (invoiceOwnership.exists && !invoiceOwnership.owned) {
        await logSecurityEvent({
          userUid: auth.actor.uid,
          actorRole: auth.actor.role,
          action: 'ownership_violation_blocked',
          resource: 'api/pos',
          status: 'denied',
          ipAddress: getClientIp(req),
          details: `Attempted to modify POS invoice owned by another user (${invoiceRow.id})`,
        });
        return NextResponse.json(
          { error: 'Forbidden: You do not own this invoice.' },
          { status: 403 }
        );
      }

      const productDeductions = new Map<string, number>();
      for (const item of invoiceRow.items) {
        if (item.productId && item.quantity > 0) {
          productDeductions.set(
            item.productId,
            Number(((productDeductions.get(item.productId) || 0) + item.quantity).toFixed(3))
          );
        }
      }

      // Server-side zero-stock & sufficient-stock validation for linked inventory items
      let fetchedProdRows: Array<{ id: string; name?: string; unit?: string; stock_qty: number }> = [];
      if (!invoiceOwnership.exists && productDeductions.size > 0) {
        const productIds = Array.from(productDeductions.keys());
        const { data: prodRows, error: stockLookupErr } = await supabase
          .from('pos_products')
          .select('id, name, unit, stock_qty')
          .in('id', productIds)
          .eq('user_id', auth.actor.uid);

        if (!stockLookupErr && Array.isArray(prodRows)) {
          fetchedProdRows = prodRows as Array<{
            id: string;
            name?: string;
            unit?: string;
            stock_qty: number;
          }>;
          for (const row of fetchedProdRows) {
            const requested = productDeductions.get(row.id) || 0;
            const available = Number(row.stock_qty) || 0;
            if (available <= 0) {
              return NextResponse.json(
                {
                  success: false,
                  code: 'OUT_OF_STOCK',
                  productId: row.id,
                  error: `${row.name || 'Item'} is out of stock. Update stock in Inventory before billing.`,
                },
                { status: 409 }
              );
            }
            if (requested > available) {
              return NextResponse.json(
                {
                  success: false,
                  code: 'OUT_OF_STOCK',
                  productId: row.id,
                  error: `Only ${available} ${row.unit || 'pcs'} of ${row.name || 'item'} available in stock.`,
                },
                { status: 409 }
              );
            }
          }
        }
      }

      // Also persist customer profile (phone -> name) in pos_customers table so it syncs reliably across devices
      const customerEntry = sanitizeCustomerProfileEntry({
        customer_phone: invoiceRow.customer_phone,
        customer_name: invoiceRow.customer_name,
        updated_at: invoiceRow.updated_at,
      });

      if (customerEntry) {
        void upsertPosCustomersWithFallback(supabase, auth.actor.uid, [customerEntry]).catch(
          () => {}
        );
      }

      const rpcRes = await supabase.rpc('process_pos_checkout', {
        p_invoice: invoiceRow,
      });

      if (!rpcRes.error) {
        return NextResponse.json({
          success: true,
          rpc: true,
          result: rpcRes.data,
        });
      }

      if (
        rpcRes.error?.code === 'P0002' ||
        String(rpcRes.error?.message || '').includes('OUT_OF_STOCK')
      ) {
        return NextResponse.json(
          {
            success: false,
            code: 'OUT_OF_STOCK',
            error: rpcRes.error.message || 'One or more items are out of stock.',
          },
          { status: 409 }
        );
      }

      const { id: _invId, user_id: _invUid, ...invUpdateFields } = invoiceRow;
      void _invId;
      void _invUid;
      const { error: invError } = invoiceOwnership.exists
        ? await supabase
            .from('pos_invoices')
            .update(invUpdateFields)
            .eq('id', invoiceRow.id)
            .eq('user_id', auth.actor.uid)
        : await supabase.from('pos_invoices').insert(invoiceRow);

      if (invError) {
        return NextResponse.json({ success: false, error: invError.message }, { status: 400 });
      }

      if (productDeductions.size > 0) {
        const prodRowsToDeduct =
          fetchedProdRows.length > 0
            ? fetchedProdRows
            : (
                await supabase
                  .from('pos_products')
                  .select('id, stock_qty')
                  .in('id', Array.from(productDeductions.keys()))
                  .eq('user_id', auth.actor.uid)
              ).data || [];

        if (Array.isArray(prodRowsToDeduct) && prodRowsToDeduct.length > 0) {
          const updatedAt = new Date().toISOString();
          await Promise.all(
            prodRowsToDeduct.map((row: any) => {
              const deducted = productDeductions.get(row.id) || 0;
              if (deducted <= 0 || typeof row.stock_qty !== 'number') return Promise.resolve();
              const nextQty = Math.max(0, Number((row.stock_qty - deducted).toFixed(3)));
              return supabase
                .from('pos_products')
                .update({ stock_qty: nextQty, updated_at: updatedAt })
                .eq('id', row.id)
                .eq('user_id', auth.actor.uid);
            })
          );
        }
      }

      return NextResponse.json({ success: true, invoice: invoiceRow });
    }

    if (action === 'upsert_customer_profile') {
      const rawList = Array.isArray(body.customers)
        ? body.customers.slice(0, 300)
        : body.customer
          ? [body.customer]
          : [body];
      const validEntries = rawList
        .map((c: any) => sanitizeCustomerProfileEntry(c))
        .filter((e: any): e is NonNullable<typeof e> => e !== null);

      if (validEntries.length === 0) {
        return NextResponse.json({ success: true, count: 0 });
      }

      const { error: custErr } = await upsertPosCustomersWithFallback(
        supabase,
        auth.actor.uid,
        validEntries
      );

      return NextResponse.json({
        success: true,
        count: validEntries.length,
        storedInTable: !custErr,
      });
    }

    if (action === 'delete_invoice') {
      const id = validateResourceId(body.id, 100);
      if (!id) {
        return NextResponse.json({ error: 'Invalid invoice ID.' }, { status: 400 });
      }
      const { error } = await supabase
        .from('pos_invoices')
        .delete()
        .eq('id', id)
        .eq('user_id', auth.actor.uid);

      if (error) {
        return NextResponse.json({ success: false, error: error.message }, { status: 400 });
      }
      return NextResponse.json({ success: true });
    }

    if (action === 'upsert_store_profile') {
      const profileRow = sanitizeStoreProfileRow(body.profile, auth.actor.uid);
      if (!profileRow) {
        return NextResponse.json({ error: 'Invalid store profile payload.' }, { status: 400 });
      }

      const camelProfile = mapStoreProfileRowToCamel(profileRow);

      const [tableRes, authUpdateRes] = await Promise.all([
        supabase.from('pos_store_profiles').upsert(profileRow, { onConflict: 'user_id' }),
        supabase.auth.updateUser({
          data: {
            pos_business_profile: camelProfile,
          },
        }),
      ]);

      const tableError = tableRes.error;
      const isTableMissing =
        tableError?.code === '42P01' ||
        String(tableError?.message || '').includes('does not exist');

      if (tableError && !isTableMissing && authUpdateRes.error) {
        return NextResponse.json(
          { success: false, error: tableError.message || authUpdateRes.error.message },
          { status: 400 }
        );
      }

      return NextResponse.json({
        success: true,
        profile: camelProfile,
        storedInTable: !tableError,
        storedInMetadata: !authUpdateRes.error,
      });
    }

    return NextResponse.json({ error: 'Unsupported POS action.' }, { status: 400 });
  } catch (err: any) {
    return NextResponse.json({ error: err?.message }, { status: 500 });
  }
}
