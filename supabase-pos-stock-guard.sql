-- ============================================================================
-- ATOMIC ZERO-STOCK BILLING GUARD & ACTIVE SESSIONS INDEX (SUPABASE / POSTGRES)
-- ============================================================================
-- 1. Upgrades process_pos_checkout() to lock each linked inventory row (FOR UPDATE)
--    and block checkout atomically if stock_qty <= 0 or stock_qty < requested qty.
-- 2. Adds a partial index on user_active_sessions for fast Active Devices queries.
-- ============================================================================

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
  v_available NUMERIC(15, 3);
  v_prod_name TEXT;
  v_invoice_id TEXT;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Authentication required for POS checkout';
  END IF;

  v_invoice_id := COALESCE(p_invoice->>'id', 'inv_' || extract(epoch from now())::bigint::text);

  -- Validate & lock every inventory-linked item BEFORE creating the invoice
  FOR v_item IN SELECT * FROM jsonb_array_elements(COALESCE(p_invoice->'items', '[]'::jsonb))
  LOOP
    v_product_id := v_item->>'productId';
    v_qty := COALESCE((v_item->>'quantity')::NUMERIC, 0);

    IF v_product_id IS NOT NULL AND v_product_id <> '' AND v_qty > 0 THEN
      SELECT stock_qty, name
      INTO v_available, v_prod_name
      FROM public.pos_products
      WHERE id = v_product_id AND user_id = v_uid
      FOR UPDATE;

      IF FOUND THEN
        IF COALESCE(v_available, 0) <= 0 THEN
          RAISE EXCEPTION 'OUT_OF_STOCK: % is out of stock. Update stock in Inventory before billing.', COALESCE(v_prod_name, 'Item')
            USING ERRCODE = 'P0002';
        END IF;

        IF v_qty > v_available THEN
          RAISE EXCEPTION 'OUT_OF_STOCK: Only % left in stock for %.', v_available, COALESCE(v_prod_name, 'Item')
            USING ERRCODE = 'P0002';
        END IF;
      END IF;
    END IF;
  END LOOP;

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

-- Optional performance index for Active Devices read queries
DO $$
BEGIN
  IF to_regclass('public.user_active_sessions') IS NOT NULL THEN
    CREATE INDEX IF NOT EXISTS idx_user_active_sessions_active_lookup
      ON public.user_active_sessions (user_id, last_active_at DESC)
      WHERE revoked_at IS NULL;
  END IF;
END $$;
