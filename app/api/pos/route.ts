import { NextRequest, NextResponse } from 'next/server';
import { getSupabaseConfig } from '@/utils/supabase/config';
import { createClient } from '@supabase/supabase-js';
import { checkRateLimit, requireAuth } from '@/lib/security';
import { sanitizePlainText, validateResourceId } from '@/lib/validation';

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
  const sku = sanitizePlainText(raw.sku, 64).toUpperCase();
  const name = sanitizePlainText(raw.name, 160);
  if (!id || !sku || !name) return null;

  return {
    id,
    user_id: userId,
    sku,
    name,
    category: sanitizePlainText(raw.category || 'General', 80) || 'General',
    price: clampNumber(raw.price, 0, 100_000_000, 0),
    cost_price: clampNumber(raw.costPrice ?? raw.cost_price, 0, 100_000_000, 0),
    tax_rate: clampNumber(raw.taxRate ?? raw.tax_rate, 0, 100, 0),
    unit: sanitizePlainText(raw.unit || 'pcs', 24) || 'pcs',
    stock_qty: clampNumber(raw.stockQty ?? raw.stock_qty, -1_000_000, 100_000_000, 0),
    low_stock_threshold: clampNumber(
      raw.lowStockThreshold ?? raw.low_stock_threshold,
      0,
      1_000_000,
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
    quantity: clampNumber(item?.quantity, 0.001, 1_000_000, 1),
    unitPrice: clampNumber(item?.unitPrice, 0, 100_000_000, 0),
    taxRate: clampNumber(item?.taxRate, 0, 100, 0),
    discountPercent: clampNumber(item?.discountPercent, 0, 100, 0),
    lineSubtotal: clampNumber(item?.lineSubtotal, 0, 1_000_000_000, 0),
    lineDiscount: clampNumber(item?.lineDiscount, 0, 1_000_000_000, 0),
    lineTax: clampNumber(item?.lineTax, 0, 1_000_000_000, 0),
    lineTotal: clampNumber(item?.lineTotal, 0, 1_000_000_000, 0),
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
    customer_name: sanitizePlainText(raw.customerName ?? raw.customer_name ?? '', 120),
    customer_phone: sanitizePlainText(raw.customerPhone ?? raw.customer_phone ?? '', 40),
    items,
    subtotal: clampNumber(raw.subtotal, 0, 1_000_000_000, 0),
    discount_type:
      raw.discountType === 'flat' || raw.discount_type === 'flat' ? 'flat' : 'percent',
    discount_value: clampNumber(raw.discountValue ?? raw.discount_value, 0, 1_000_000_000, 0),
    discount_amount: clampNumber(raw.discountAmount ?? raw.discount_amount, 0, 1_000_000_000, 0),
    tax_rate: clampNumber(raw.taxRate ?? raw.tax_rate, 0, 100, 0),
    tax_amount: clampNumber(raw.taxAmount ?? raw.tax_amount, 0, 1_000_000_000, 0),
    grand_total: clampNumber(raw.grandTotal ?? raw.grand_total, 0, 1_000_000_000, 0),
    payment_mode: paymentMode,
    payment_splits: Array.isArray(raw.paymentSplits ?? raw.payment_splits)
      ? (raw.paymentSplits ?? raw.payment_splits).slice(0, 10)
      : [],
    amount_paid: clampNumber(raw.amountPaid ?? raw.amount_paid, 0, 1_000_000_000, 0),
    change_due: clampNumber(raw.changeDue ?? raw.change_due, 0, 1_000_000_000, 0),
    notes: sanitizePlainText(raw.notes || '', 500),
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
    store_name: sanitizePlainText(raw.storeName ?? raw.store_name ?? '', 160),
    tagline: sanitizePlainText(raw.tagline ?? '', 200),
    address: sanitizePlainText(raw.address ?? '', 400),
    phone: sanitizePlainText(raw.phone ?? '', 60),
    tax_id: sanitizePlainText(raw.taxId ?? raw.tax_id ?? '', 100),
    upi_id: sanitizePlainText(raw.upiId ?? raw.upi_id ?? '', 120),
    currency_symbol: sanitizePlainText(raw.currencySymbol ?? raw.currency_symbol ?? '₹', 12) || '₹',
    default_tax_rate: clampNumber(raw.defaultTaxRate ?? raw.default_tax_rate, 0, 100, 0),
    enable_item_tax:
      raw.enableItemTax !== undefined
        ? Boolean(raw.enableItemTax)
        : raw.enable_item_tax !== undefined
          ? Boolean(raw.enable_item_tax)
          : true,
    receipt_footer: sanitizePlainText(raw.receiptFooter ?? raw.receipt_footer ?? '', 300),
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

export async function GET(req: NextRequest) {
  try {
    const auth = await requireAuth(req, 'api/pos');
    if (!auth.ok) return auth.response;

    const rate = checkRateLimit(`pos:get:${auth.actor.uid}`, 120, 60_000);
    if (!rate.allowed) {
      return NextResponse.json({ error: 'Rate limit exceeded.' }, { status: 429 });
    }

    const { url, key } = getSupabaseConfig();
    const supabase = createClient(url, key, {
      global: auth.actor.token
        ? { headers: { Authorization: `Bearer ${auth.actor.token}` } }
        : undefined,
    });

    const [productsRes, invoicesRes, profileRes, authUserRes] = await Promise.all([
      supabase
        .from('pos_products')
        .select('*')
        .eq('user_id', auth.actor.uid)
        .order('name', { ascending: true }),
      supabase
        .from('pos_invoices')
        .select('*')
        .eq('user_id', auth.actor.uid)
        .order('created_at', { ascending: false })
        .limit(500),
      supabase
        .from('pos_store_profiles')
        .select('*')
        .eq('user_id', auth.actor.uid)
        .maybeSingle(),
      supabase.auth.getUser(),
    ]);

    const tableMissing =
      productsRes.error?.code === '42P01' ||
      invoicesRes.error?.code === '42P01' ||
      String(productsRes.error?.message || '').includes('does not exist') ||
      String(invoicesRes.error?.message || '').includes('does not exist');

    const tableProfile = profileRes.data ? mapStoreProfileRowToCamel(profileRes.data) : null;
    const metaRaw = authUserRes.data?.user?.user_metadata?.pos_business_profile;
    const metaProfile = metaRaw ? mapStoreProfileRowToCamel(metaRaw) : null;

    let resolvedProfile = tableProfile;
    if (metaProfile && hasMeaningfulStoreProfile(metaProfile)) {
      if (!resolvedProfile || !hasMeaningfulStoreProfile(resolvedProfile)) {
        resolvedProfile = metaProfile;
      } else {
        const tableTime = resolvedProfile.updatedAt ? Date.parse(resolvedProfile.updatedAt) : 0;
        const metaTime = metaProfile.updatedAt ? Date.parse(metaProfile.updatedAt) : 0;
        if (metaTime > tableTime) {
          resolvedProfile = metaProfile;
        }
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

    return NextResponse.json({
      products: productsRes.data || [],
      invoices: invoicesRes.data || [],
      profile: resolvedProfile,
      tableMissing,
      warning: productsRes.error?.message || invoicesRes.error?.message || undefined,
    });
  } catch (err: any) {
    return NextResponse.json(
      { products: [], invoices: [], profile: null, error: err?.message },
      { status: 500 }
    );
  }
}

export async function POST(req: NextRequest) {
  try {
    const auth = await requireAuth(req, 'api/pos');
    if (!auth.ok) return auth.response;

    const rate = checkRateLimit(`pos:post:${auth.actor.uid}`, 300, 60_000);
    if (!rate.allowed) {
      return NextResponse.json({ error: 'Rate limit exceeded.' }, { status: 429 });
    }

    const body = await req.json().catch(() => null);
    if (!body || typeof body !== 'object') {
      return NextResponse.json({ error: 'Invalid JSON request body.' }, { status: 400 });
    }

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
      const stockQty = clampNumber(body.stockQty ?? body.stock_qty, -1_000_000, 100_000_000, 0);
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

      const { data: existingRow } = await supabase
        .from('pos_products')
        .select('id')
        .eq('id', row.id)
        .eq('user_id', auth.actor.uid)
        .maybeSingle();

      if (!existingRow) {
        const { count, error: countError } = await supabase
          .from('pos_products')
          .select('id', { count: 'exact', head: true })
          .eq('user_id', auth.actor.uid);

        if (!countError && typeof count === 'number' && count >= MAX_INVENTORY_ITEMS_PER_USER) {
          return NextResponse.json(
            {
              success: false,
              code: 'INVENTORY_LIMIT_REACHED',
              limit: MAX_INVENTORY_ITEMS_PER_USER,
              currentCount: count,
              error: `Inventory limit reached: maximum ${MAX_INVENTORY_ITEMS_PER_USER} items allowed per user.`,
            },
            { status: 403 }
          );
        }
      }

      const { error } = await supabase.from('pos_products').upsert(row);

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
      const list = Array.isArray(body.products) ? body.products.slice(0, 100) : [];
      const rows = list
        .map((p: any) => sanitizeProductRow(p, auth.actor.uid))
        .filter((r: any): r is NonNullable<typeof r> => r !== null);

      if (rows.length === 0) {
        return NextResponse.json({ success: true, count: 0 });
      }

      const { data: existingRows, error: existingError } = await supabase
        .from('pos_products')
        .select('id')
        .eq('user_id', auth.actor.uid);

      if (!existingError && Array.isArray(existingRows)) {
        const existingIds = new Set(existingRows.map((r: { id: string }) => r.id));
        const uniqueNewIds = new Set<string>();
        for (const r of rows) {
          if (!existingIds.has(r.id)) {
            uniqueNewIds.add(r.id);
          }
        }
        if (existingIds.size + uniqueNewIds.size > MAX_INVENTORY_ITEMS_PER_USER) {
          return NextResponse.json(
            {
              success: false,
              code: 'INVENTORY_LIMIT_REACHED',
              limit: MAX_INVENTORY_ITEMS_PER_USER,
              currentCount: existingIds.size,
              remainingSlots: Math.max(0, MAX_INVENTORY_ITEMS_PER_USER - existingIds.size),
              error: `Inventory limit exceeded: maximum ${MAX_INVENTORY_ITEMS_PER_USER} items allowed per user.`,
            },
            { status: 403 }
          );
        }
      }

      const { error } = await supabase.from('pos_products').upsert(rows);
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

      const { error: invError } = await supabase
        .from('pos_invoices')
        .upsert(invoiceRow);

      if (invError) {
        return NextResponse.json({ success: false, error: invError.message }, { status: 400 });
      }

      const productDeductions = new Map<string, number>();
      for (const item of invoiceRow.items) {
        if (item.productId && item.quantity > 0) {
          productDeductions.set(
            item.productId,
            (productDeductions.get(item.productId) || 0) + item.quantity
          );
        }
      }

      if (productDeductions.size > 0) {
        const productIds = Array.from(productDeductions.keys());
        const { data: prodRows } = await supabase
          .from('pos_products')
          .select('id, stock_qty')
          .in('id', productIds)
          .eq('user_id', auth.actor.uid);

        if (Array.isArray(prodRows) && prodRows.length > 0) {
          const updatedAt = new Date().toISOString();
          await Promise.all(
            prodRows.map((row: any) => {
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
