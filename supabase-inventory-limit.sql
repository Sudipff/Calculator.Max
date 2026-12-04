-- ============================================================================
-- CALCULATOR MAX — PER-USER POS INVENTORY STORAGE LIMIT (MAX 50 ITEMS)
-- ============================================================================
-- Run this script in your Supabase SQL Editor (SQL Editor -> New Query -> Run).
-- Enforces a strict database-level cap of 50 inventory items per user on
-- public.pos_products while safely allowing updates/upserts to existing items.
-- Uses a per-user transaction advisory lock to prevent concurrent insert races.
-- ============================================================================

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

  -- Serialize concurrent inserts for the same user within this transaction
  PERFORM pg_advisory_xact_lock(hashtext('pos_products_limit:' || NEW.user_id::text));

  -- Allow INSERT ... ON CONFLICT (id) DO UPDATE for an item already owned by this user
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
