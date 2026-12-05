-- ============================================================================
-- POS FIELD LIMITS & NUMERIC PRECISION MIGRATION (SUPABASE / POSTGRESQL)
-- ============================================================================
-- Safe, idempotent migration:
-- 1. Widens numeric columns so 15-digit Selling/Cost Prices and 10-digit
--    Stock/Low-Stock values never trigger PostgreSQL numeric overflow errors.
-- 2. Adds CHECK (...) NOT VALID constraints for Customer Details, Inventory
--    (Add/Edit SKU), and Store Setup limits. Using NOT VALID guarantees that
--    existing historical rows never fail migration while all new inserts and
--    updates are strictly validated by PostgreSQL.
-- ============================================================================

DO $$
BEGIN
  -- --------------------------------------------------------------------------
  -- 1. INVENTORY (pos_products)
  --    - Product Name: max 25 chars
  --    - SKU Code: max 10 chars
  --    - Selling Price & Cost Price: up to 15 digits (NUMERIC(18, 2))
  --    - Tax / GST (%): up to 5 digits, 0..100 (NUMERIC(5, 2))
  --    - Current Stock & Low-Stock Alert: up to 10 digits (NUMERIC(15, 3))
  --    - Unit: max 10 chars
  -- --------------------------------------------------------------------------
  IF to_regclass('public.pos_products') IS NOT NULL THEN
    ALTER TABLE public.pos_products
      ALTER COLUMN price TYPE NUMERIC(18, 2),
      ALTER COLUMN cost_price TYPE NUMERIC(18, 2),
      ALTER COLUMN stock_qty TYPE NUMERIC(15, 3),
      ALTER COLUMN low_stock_threshold TYPE NUMERIC(15, 3);

    ALTER TABLE public.pos_products DROP CONSTRAINT IF EXISTS chk_pos_products_name_len;
    ALTER TABLE public.pos_products
      ADD CONSTRAINT chk_pos_products_name_len
      CHECK (char_length(name) <= 25) NOT VALID;

    ALTER TABLE public.pos_products DROP CONSTRAINT IF EXISTS chk_pos_products_sku_len;
    ALTER TABLE public.pos_products
      ADD CONSTRAINT chk_pos_products_sku_len
      CHECK (char_length(sku) <= 10) NOT VALID;

    ALTER TABLE public.pos_products DROP CONSTRAINT IF EXISTS chk_pos_products_unit_len;
    ALTER TABLE public.pos_products
      ADD CONSTRAINT chk_pos_products_unit_len
      CHECK (char_length(unit) <= 10) NOT VALID;

    ALTER TABLE public.pos_products DROP CONSTRAINT IF EXISTS chk_pos_products_price_range;
    ALTER TABLE public.pos_products
      ADD CONSTRAINT chk_pos_products_price_range
      CHECK (price >= 0 AND price <= 999999999999999) NOT VALID;

    ALTER TABLE public.pos_products DROP CONSTRAINT IF EXISTS chk_pos_products_cost_price_range;
    ALTER TABLE public.pos_products
      ADD CONSTRAINT chk_pos_products_cost_price_range
      CHECK (cost_price >= 0 AND cost_price <= 999999999999999) NOT VALID;

    ALTER TABLE public.pos_products DROP CONSTRAINT IF EXISTS chk_pos_products_tax_rate_range;
    ALTER TABLE public.pos_products
      ADD CONSTRAINT chk_pos_products_tax_rate_range
      CHECK (tax_rate >= 0 AND tax_rate <= 100) NOT VALID;

    ALTER TABLE public.pos_products DROP CONSTRAINT IF EXISTS chk_pos_products_stock_range;
    ALTER TABLE public.pos_products
      ADD CONSTRAINT chk_pos_products_stock_range
      CHECK (abs(stock_qty) <= 9999999999) NOT VALID;

    ALTER TABLE public.pos_products DROP CONSTRAINT IF EXISTS chk_pos_products_low_stock_range;
    ALTER TABLE public.pos_products
      ADD CONSTRAINT chk_pos_products_low_stock_range
      CHECK (low_stock_threshold >= 0 AND low_stock_threshold <= 9999999999) NOT VALID;
  END IF;

  -- --------------------------------------------------------------------------
  -- 2. CUSTOMER DETAILS IN INVOICES (pos_invoices)
  --    - Customer Name: max 25 chars
  --    - Phone / Mobile: max 10 digits (digits only)
  --    - Invoice Note: max 30 words
  --    - Widens monetary totals to NUMERIC(24, 2) to support 15-digit prices
  -- --------------------------------------------------------------------------
  IF to_regclass('public.pos_invoices') IS NOT NULL THEN
    ALTER TABLE public.pos_invoices
      ALTER COLUMN subtotal TYPE NUMERIC(24, 2),
      ALTER COLUMN discount_value TYPE NUMERIC(24, 2),
      ALTER COLUMN discount_amount TYPE NUMERIC(24, 2),
      ALTER COLUMN tax_amount TYPE NUMERIC(24, 2),
      ALTER COLUMN grand_total TYPE NUMERIC(24, 2),
      ALTER COLUMN amount_paid TYPE NUMERIC(24, 2),
      ALTER COLUMN change_due TYPE NUMERIC(24, 2);

    ALTER TABLE public.pos_invoices DROP CONSTRAINT IF EXISTS chk_pos_invoices_customer_name_len;
    ALTER TABLE public.pos_invoices
      ADD CONSTRAINT chk_pos_invoices_customer_name_len
      CHECK (char_length(customer_name) <= 25) NOT VALID;

    ALTER TABLE public.pos_invoices DROP CONSTRAINT IF EXISTS chk_pos_invoices_customer_phone_digits;
    ALTER TABLE public.pos_invoices
      ADD CONSTRAINT chk_pos_invoices_customer_phone_digits
      CHECK (char_length(customer_phone) <= 10 AND customer_phone ~ '^[0-9]*$') NOT VALID;

    ALTER TABLE public.pos_invoices DROP CONSTRAINT IF EXISTS chk_pos_invoices_notes_words;
    ALTER TABLE public.pos_invoices
      ADD CONSTRAINT chk_pos_invoices_notes_words
      CHECK (
        COALESCE(
          array_length(regexp_split_to_array(NULLIF(btrim(notes), ''), '\s+'), 1),
          0
        ) <= 30
      ) NOT VALID;
  END IF;

  -- --------------------------------------------------------------------------
  -- 3. CUSTOMER DIRECTORY (pos_customers)
  --    - Customer Name: max 25 chars
  --    - Phone / Mobile: max 10 digits (digits only)
  -- --------------------------------------------------------------------------
  IF to_regclass('public.pos_customers') IS NOT NULL THEN
    ALTER TABLE public.pos_customers DROP CONSTRAINT IF EXISTS chk_pos_customers_name_len;
    ALTER TABLE public.pos_customers
      ADD CONSTRAINT chk_pos_customers_name_len
      CHECK (char_length(customer_name) <= 25) NOT VALID;

    ALTER TABLE public.pos_customers DROP CONSTRAINT IF EXISTS chk_pos_customers_phone_digits;
    ALTER TABLE public.pos_customers
      ADD CONSTRAINT chk_pos_customers_phone_digits
      CHECK (char_length(customer_phone) <= 10 AND customer_phone ~ '^[0-9]*$') NOT VALID;
  END IF;

  -- --------------------------------------------------------------------------
  -- 4. STORE SETUP (pos_store_profiles)
  --    - Store Business Name: max 25 chars
  --    - Phone Number: max 10 digits (digits only)
  --    - Tax ID / GSTIN: max 15 alphanumeric chars
  --    - Add UPI ID: max 30 chars
  --    - Store Address: max 50 chars
  --    - Currency Symbol: max 5 chars
  --    - Default Tax (%): up to 5 digits, 0..100
  --    - Receipt Footer Message: max 30 words
  -- --------------------------------------------------------------------------
  IF to_regclass('public.pos_store_profiles') IS NOT NULL THEN
    ALTER TABLE public.pos_store_profiles DROP CONSTRAINT IF EXISTS chk_pos_store_name_len;
    ALTER TABLE public.pos_store_profiles
      ADD CONSTRAINT chk_pos_store_name_len
      CHECK (char_length(store_name) <= 25) NOT VALID;

    ALTER TABLE public.pos_store_profiles DROP CONSTRAINT IF EXISTS chk_pos_store_phone_digits;
    ALTER TABLE public.pos_store_profiles
      ADD CONSTRAINT chk_pos_store_phone_digits
      CHECK (char_length(phone) <= 10 AND phone ~ '^[0-9]*$') NOT VALID;

    ALTER TABLE public.pos_store_profiles DROP CONSTRAINT IF EXISTS chk_pos_store_tax_id_len;
    ALTER TABLE public.pos_store_profiles
      ADD CONSTRAINT chk_pos_store_tax_id_len
      CHECK (char_length(tax_id) <= 15) NOT VALID;

    ALTER TABLE public.pos_store_profiles DROP CONSTRAINT IF EXISTS chk_pos_store_upi_id_len;
    ALTER TABLE public.pos_store_profiles
      ADD CONSTRAINT chk_pos_store_upi_id_len
      CHECK (char_length(upi_id) <= 30) NOT VALID;

    ALTER TABLE public.pos_store_profiles DROP CONSTRAINT IF EXISTS chk_pos_store_address_len;
    ALTER TABLE public.pos_store_profiles
      ADD CONSTRAINT chk_pos_store_address_len
      CHECK (char_length(address) <= 50) NOT VALID;

    ALTER TABLE public.pos_store_profiles DROP CONSTRAINT IF EXISTS chk_pos_store_currency_len;
    ALTER TABLE public.pos_store_profiles
      ADD CONSTRAINT chk_pos_store_currency_len
      CHECK (char_length(currency_symbol) <= 5) NOT VALID;

    ALTER TABLE public.pos_store_profiles DROP CONSTRAINT IF EXISTS chk_pos_store_default_tax_range;
    ALTER TABLE public.pos_store_profiles
      ADD CONSTRAINT chk_pos_store_default_tax_range
      CHECK (default_tax_rate >= 0 AND default_tax_rate <= 100) NOT VALID;

    ALTER TABLE public.pos_store_profiles DROP CONSTRAINT IF EXISTS chk_pos_store_footer_words;
    ALTER TABLE public.pos_store_profiles
      ADD CONSTRAINT chk_pos_store_footer_words
      CHECK (
        COALESCE(
          array_length(regexp_split_to_array(NULLIF(btrim(receipt_footer), ''), '\s+'), 1),
          0
        ) <= 30
      ) NOT VALID;
  END IF;
END $$;

-- Update atomic checkout RPC so v_qty supports 10-digit quantities without overflow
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
  v_qty NUMERIC(15, 3);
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
