-- ============================================================================
-- CALCULATOR MAX — CLOUD-FIRST POS & INVENTORY SYSTEM (SUPABASE / POSTGRESQL)
-- ============================================================================
-- Run this script in your Supabase SQL Editor to provision real-time cloud
-- tables, indexes, Row Level Security (RLS), atomic checkout RPC, and Realtime
-- replication for multi-device POS billing and inventory management.
-- ============================================================================

CREATE TABLE IF NOT EXISTS public.pos_products (
  id TEXT PRIMARY KEY,
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  sku TEXT NOT NULL,
  name TEXT NOT NULL,
  category TEXT NOT NULL DEFAULT 'General',
  price NUMERIC(12, 2) NOT NULL DEFAULT 0 CHECK (price >= 0),
  cost_price NUMERIC(12, 2) NOT NULL DEFAULT 0 CHECK (cost_price >= 0),
  tax_rate NUMERIC(5, 2) NOT NULL DEFAULT 0 CHECK (tax_rate >= 0 AND tax_rate <= 100),
  unit TEXT NOT NULL DEFAULT 'pcs',
  stock_qty NUMERIC(12, 3) NOT NULL DEFAULT 0,
  low_stock_threshold NUMERIC(12, 3) NOT NULL DEFAULT 5 CHECK (low_stock_threshold >= 0),
  barcode TEXT DEFAULT '',
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_pos_products_user_id ON public.pos_products(user_id);
CREATE INDEX IF NOT EXISTS idx_pos_products_user_sku ON public.pos_products(user_id, sku);
CREATE INDEX IF NOT EXISTS idx_pos_products_user_updated ON public.pos_products(user_id, updated_at DESC);
CREATE INDEX IF NOT EXISTS idx_pos_products_user_active_name ON public.pos_products(user_id, is_active, name);

CREATE TABLE IF NOT EXISTS public.pos_invoices (
  id TEXT PRIMARY KEY,
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  invoice_number TEXT NOT NULL,
  customer_name TEXT NOT NULL DEFAULT '',
  customer_phone TEXT NOT NULL DEFAULT '',
  items JSONB NOT NULL DEFAULT '[]'::jsonb,
  subtotal NUMERIC(12, 2) NOT NULL DEFAULT 0,
  discount_type TEXT NOT NULL DEFAULT 'percent' CHECK (discount_type IN ('percent', 'flat')),
  discount_value NUMERIC(12, 2) NOT NULL DEFAULT 0,
  discount_amount NUMERIC(12, 2) NOT NULL DEFAULT 0,
  tax_rate NUMERIC(5, 2) NOT NULL DEFAULT 0,
  tax_amount NUMERIC(12, 2) NOT NULL DEFAULT 0,
  grand_total NUMERIC(12, 2) NOT NULL DEFAULT 0,
  payment_mode TEXT NOT NULL DEFAULT 'cash' CHECK (payment_mode IN ('cash', 'upi', 'card', 'bank', 'split')),
  payment_splits JSONB DEFAULT '[]'::jsonb,
  amount_paid NUMERIC(12, 2) NOT NULL DEFAULT 0,
  change_due NUMERIC(12, 2) NOT NULL DEFAULT 0,
  notes TEXT NOT NULL DEFAULT '',
  store_snapshot JSONB DEFAULT '{}'::jsonb,
  status TEXT NOT NULL DEFAULT 'paid' CHECK (status IN ('paid', 'partial', 'refunded', 'void')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_pos_invoices_user_id ON public.pos_invoices(user_id);
CREATE INDEX IF NOT EXISTS idx_pos_invoices_user_created ON public.pos_invoices(user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_pos_invoices_user_updated ON public.pos_invoices(user_id, updated_at DESC);
CREATE INDEX IF NOT EXISTS idx_pos_invoices_user_mode_created ON public.pos_invoices(user_id, payment_mode, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_pos_invoices_number ON public.pos_invoices(user_id, invoice_number);
CREATE INDEX IF NOT EXISTS idx_pos_invoices_user_phone_created ON public.pos_invoices(user_id, customer_phone, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_pos_invoices_user_phone_digits_created
  ON public.pos_invoices(user_id, (regexp_replace(customer_phone, '\D', '', 'g')), created_at DESC);

CREATE OR REPLACE FUNCTION public.lookup_pos_customer_by_phone(
  p_phone TEXT
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid UUID := auth.uid();
  v_trimmed TEXT := btrim(COALESCE(p_phone, ''));
  v_digits TEXT := regexp_replace(v_trimmed, '\D', '', 'g');
  v_tail10 TEXT := CASE WHEN length(v_digits) >= 10 THEN right(v_digits, 10) ELSE v_digits END;
  v_name TEXT;
  v_matched_phone TEXT;
BEGIN
  IF v_uid IS NULL OR v_trimmed = '' THEN
    RETURN jsonb_build_object('found', false, 'customer_name', '');
  END IF;

  -- 1. Fast exact match using idx_pos_invoices_user_phone_created
  SELECT customer_name, customer_phone
  INTO v_name, v_matched_phone
  FROM public.pos_invoices
  WHERE user_id = v_uid
    AND customer_phone = v_trimmed
    AND btrim(customer_name) <> ''
  ORDER BY created_at DESC
  LIMIT 1;

  -- 2. Normalized digits match (handles spaces, dashes, or country codes like +91)
  IF v_name IS NULL AND length(v_digits) >= 6 THEN
    SELECT customer_name, customer_phone
    INTO v_name, v_matched_phone
    FROM public.pos_invoices
    WHERE user_id = v_uid
      AND btrim(customer_name) <> ''
      AND (
        regexp_replace(customer_phone, '\D', '', 'g') = v_digits
        OR (
          length(v_digits) >= 10
          AND right(regexp_replace(customer_phone, '\D', '', 'g'), 10) = v_tail10
        )
      )
    ORDER BY created_at DESC
    LIMIT 1;
  END IF;

  IF v_name IS NOT NULL AND btrim(v_name) <> '' THEN
    RETURN jsonb_build_object(
      'found', true,
      'customer_name', btrim(v_name),
      'customer_phone', COALESCE(v_matched_phone, v_trimmed)
    );
  END IF;

  RETURN jsonb_build_object('found', false, 'customer_name', '');
END;
$$;

CREATE OR REPLACE FUNCTION public.set_pos_updated_at()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
BEGIN
  NEW.updated_at = NOW();
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_pos_products_updated_at ON public.pos_products;
CREATE TRIGGER trg_pos_products_updated_at
  BEFORE UPDATE ON public.pos_products
  FOR EACH ROW
  EXECUTE FUNCTION public.set_pos_updated_at();

DROP TRIGGER IF EXISTS trg_pos_invoices_updated_at ON public.pos_invoices;
CREATE TRIGGER trg_pos_invoices_updated_at
  BEFORE UPDATE ON public.pos_invoices
  FOR EACH ROW
  EXECUTE FUNCTION public.set_pos_updated_at();

CREATE OR REPLACE FUNCTION public.enforce_pos_inventory_item_limit()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_max_items CONSTANT INTEGER := 50;
  v_existing_count INTEGER;
BEGIN
  IF NEW.user_id IS NULL THEN
    RETURN NEW;
  END IF;

  PERFORM pg_advisory_xact_lock(hashtext('pos_products_limit:' || NEW.user_id::text));

  IF EXISTS (
    SELECT 1
    FROM public.pos_products
    WHERE id = NEW.id
      AND user_id = NEW.user_id
  ) THEN
    RETURN NEW;
  END IF;

  SELECT COUNT(*)
  INTO v_existing_count
  FROM public.pos_products
  WHERE user_id = NEW.user_id;

  IF v_existing_count >= v_max_items THEN
    RAISE EXCEPTION 'INVENTORY_LIMIT_REACHED: Maximum % inventory items allowed per user.', v_max_items
      USING ERRCODE = 'P0001',
            HINT = 'Delete an existing inventory item before adding a new one.';
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_pos_products_limit_50 ON public.pos_products;
CREATE TRIGGER trg_pos_products_limit_50
  BEFORE INSERT ON public.pos_products
  FOR EACH ROW
  EXECUTE FUNCTION public.enforce_pos_inventory_item_limit();

ALTER TABLE public.pos_products ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.pos_invoices ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Users can read own pos_products" ON public.pos_products;
CREATE POLICY "Users can read own pos_products"
  ON public.pos_products FOR SELECT
  USING (auth.uid() = user_id);

DROP POLICY IF EXISTS "Users can insert own pos_products" ON public.pos_products;
CREATE POLICY "Users can insert own pos_products"
  ON public.pos_products FOR INSERT
  WITH CHECK (auth.uid() = user_id);

DROP POLICY IF EXISTS "Users can update own pos_products" ON public.pos_products;
CREATE POLICY "Users can update own pos_products"
  ON public.pos_products FOR UPDATE
  USING (auth.uid() = user_id)
  WITH CHECK (auth.uid() = user_id);

DROP POLICY IF EXISTS "Users can delete own pos_products" ON public.pos_products;
CREATE POLICY "Users can delete own pos_products"
  ON public.pos_products FOR DELETE
  USING (auth.uid() = user_id);

DROP POLICY IF EXISTS "Users can read own pos_invoices" ON public.pos_invoices;
CREATE POLICY "Users can read own pos_invoices"
  ON public.pos_invoices FOR SELECT
  USING (auth.uid() = user_id);

DROP POLICY IF EXISTS "Users can insert own pos_invoices" ON public.pos_invoices;
CREATE POLICY "Users can insert own pos_invoices"
  ON public.pos_invoices FOR INSERT
  WITH CHECK (auth.uid() = user_id);

DROP POLICY IF EXISTS "Users can update own pos_invoices" ON public.pos_invoices;
CREATE POLICY "Users can update own pos_invoices"
  ON public.pos_invoices FOR UPDATE
  USING (auth.uid() = user_id)
  WITH CHECK (auth.uid() = user_id);

DROP POLICY IF EXISTS "Users can delete own pos_invoices" ON public.pos_invoices;
CREATE POLICY "Users can delete own pos_invoices"
  ON public.pos_invoices FOR DELETE
  USING (auth.uid() = user_id);

CREATE OR REPLACE FUNCTION public.process_pos_checkout(
  p_invoice JSONB
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid UUID := auth.uid();
  v_item JSONB;
  v_product_id TEXT;
  v_qty NUMERIC(12, 3);
  v_invoice_id TEXT;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Authentication required for POS checkout';
  END IF;

  v_invoice_id := COALESCE(p_invoice->>'id', 'inv_' || extract(epoch from now())::bigint::text);

  INSERT INTO public.pos_invoices (
    id, user_id, invoice_number, customer_name, customer_phone,
    items, subtotal, discount_type, discount_value, discount_amount,
    tax_rate, tax_amount, grand_total, payment_mode, payment_splits,
    amount_paid, change_due, notes, store_snapshot, status, created_at, updated_at
  ) VALUES (
    v_invoice_id,
    v_uid,
    COALESCE(p_invoice->>'invoice_number', 'INV-0001'),
    COALESCE(p_invoice->>'customer_name', ''),
    COALESCE(p_invoice->>'customer_phone', ''),
    COALESCE(p_invoice->'items', '[]'::jsonb),
    COALESCE((p_invoice->>'subtotal')::NUMERIC, 0),
    COALESCE(p_invoice->>'discount_type', 'percent'),
    COALESCE((p_invoice->>'discount_value')::NUMERIC, 0),
    COALESCE((p_invoice->>'discount_amount')::NUMERIC, 0),
    COALESCE((p_invoice->>'tax_rate')::NUMERIC, 0),
    COALESCE((p_invoice->>'tax_amount')::NUMERIC, 0),
    COALESCE((p_invoice->>'grand_total')::NUMERIC, 0),
    COALESCE(p_invoice->>'payment_mode', 'cash'),
    COALESCE(p_invoice->'payment_splits', '[]'::jsonb),
    COALESCE((p_invoice->>'amount_paid')::NUMERIC, 0),
    COALESCE((p_invoice->>'change_due')::NUMERIC, 0),
    COALESCE(p_invoice->>'notes', ''),
    COALESCE(p_invoice->'store_snapshot', '{}'::jsonb),
    COALESCE(p_invoice->>'status', 'paid'),
    COALESCE((p_invoice->>'created_at')::TIMESTAMPTZ, NOW()),
    NOW()
  )
  ON CONFLICT (id) DO UPDATE SET
    updated_at = NOW();

  FOR v_item IN SELECT * FROM jsonb_array_elements(COALESCE(p_invoice->'items', '[]'::jsonb))
  LOOP
    v_product_id := v_item->>'productId';
    v_qty := COALESCE((v_item->>'quantity')::NUMERIC, 0);

    IF v_product_id IS NOT NULL AND v_product_id <> '' AND v_qty > 0 THEN
      UPDATE public.pos_products
      SET
        stock_qty = GREATEST(0, stock_qty - v_qty),
        updated_at = NOW()
      WHERE id = v_product_id AND user_id = v_uid;
    END IF;
  END LOOP;

  RETURN jsonb_build_object('success', true, 'invoice_id', v_invoice_id);
END;
$$;

CREATE TABLE IF NOT EXISTS public.pos_store_profiles (
  user_id UUID PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  store_name TEXT NOT NULL DEFAULT '',
  tagline TEXT NOT NULL DEFAULT '',
  address TEXT NOT NULL DEFAULT '',
  phone TEXT NOT NULL DEFAULT '',
  tax_id TEXT NOT NULL DEFAULT '',
  upi_id TEXT NOT NULL DEFAULT '',
  currency_symbol TEXT NOT NULL DEFAULT '₹',
  default_tax_rate NUMERIC(6, 2) NOT NULL DEFAULT 0,
  enable_item_tax BOOLEAN NOT NULL DEFAULT TRUE,
  receipt_footer TEXT NOT NULL DEFAULT '',
  preferred_print_width TEXT NOT NULL DEFAULT '80mm',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

DROP TRIGGER IF EXISTS trg_pos_store_profiles_updated_at ON public.pos_store_profiles;
CREATE TRIGGER trg_pos_store_profiles_updated_at
  BEFORE UPDATE ON public.pos_store_profiles
  FOR EACH ROW
  EXECUTE FUNCTION public.set_pos_updated_at();

ALTER TABLE public.pos_store_profiles ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Users can read own pos_store_profiles" ON public.pos_store_profiles;
CREATE POLICY "Users can read own pos_store_profiles"
  ON public.pos_store_profiles FOR SELECT
  USING (auth.uid() = user_id);

DROP POLICY IF EXISTS "Users can insert own pos_store_profiles" ON public.pos_store_profiles;
CREATE POLICY "Users can insert own pos_store_profiles"
  ON public.pos_store_profiles FOR INSERT
  WITH CHECK (auth.uid() = user_id);

DROP POLICY IF EXISTS "Users can update own pos_store_profiles" ON public.pos_store_profiles;
CREATE POLICY "Users can update own pos_store_profiles"
  ON public.pos_store_profiles FOR UPDATE
  USING (auth.uid() = user_id)
  WITH CHECK (auth.uid() = user_id);

DROP POLICY IF EXISTS "Users can delete own pos_store_profiles" ON public.pos_store_profiles;
CREATE POLICY "Users can delete own pos_store_profiles"
  ON public.pos_store_profiles FOR DELETE
  USING (auth.uid() = user_id);

-- REPLICA IDENTITY FULL ensures DELETE and UPDATE WAL events include user_id and full row payloads
-- for instantaneous filtered Supabase Realtime synchronization across all connected devices.
ALTER TABLE public.pos_products REPLICA IDENTITY FULL;
ALTER TABLE public.pos_invoices REPLICA IDENTITY FULL;
ALTER TABLE public.pos_store_profiles REPLICA IDENTITY FULL;

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_publication WHERE pubname = 'supabase_realtime') THEN
    BEGIN
      ALTER PUBLICATION supabase_realtime ADD TABLE public.pos_products;
    EXCEPTION WHEN duplicate_object THEN NULL;
    END;
    BEGIN
      ALTER PUBLICATION supabase_realtime ADD TABLE public.pos_invoices;
    EXCEPTION WHEN duplicate_object THEN NULL;
    END;
    BEGIN
      ALTER PUBLICATION supabase_realtime ADD TABLE public.pos_store_profiles;
    EXCEPTION WHEN duplicate_object THEN NULL;
    END;
  END IF;
END $$;

