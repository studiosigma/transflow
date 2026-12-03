-- Migration 000009: Business Rules Hardening, Extended Immutability, Warehouse RLS Isolation & Bootstrap Check

-- ============================================================================
-- 1. TENANT-SAFE ATOMIC DOCUMENT NUMBERING GUARD
-- ============================================================================

CREATE OR REPLACE FUNCTION generate_document_number(
  p_company_id UUID,
  p_sequence_type number_sequence_type,
  p_doc_date DATE DEFAULT CURRENT_DATE
)
RETURNS TEXT
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_caller_uid UUID := auth.uid();
  v_caller_company UUID;
  v_effective_date DATE := COALESCE(p_doc_date, CURRENT_DATE);
  v_year INTEGER := EXTRACT(YEAR FROM v_effective_date)::INTEGER;
  v_month INTEGER := EXTRACT(MONTH FROM v_effective_date)::INTEGER;
  v_prefix TEXT;
  v_format TEXT;
  v_padding INTEGER;
  v_reset_yearly BOOLEAN;
  v_target_year INTEGER;
  v_next_val INTEGER;
  v_result TEXT;
BEGIN
  IF v_caller_uid IS NOT NULL THEN
    v_caller_company := current_user_company_id();
    IF v_caller_company IS NULL OR v_caller_company <> p_company_id THEN
      RAISE EXCEPTION 'Tenant mismatch: authenticated user cannot generate document numbers for company %', p_company_id;
    END IF;
  END IF;

  SELECT prefix, format_template, padding_length, reset_yearly
  INTO v_prefix, v_format, v_padding, v_reset_yearly
  FROM document_sequences
  WHERE company_id = p_company_id
    AND sequence_type = p_sequence_type
  ORDER BY (fiscal_year = v_year) DESC, fiscal_year DESC
  LIMIT 1;

  v_prefix := COALESCE(v_prefix, p_sequence_type::TEXT);
  v_format := COALESCE(v_format, '{PREFIX}-{YYYY}-{SEQ:5}');
  v_padding := COALESCE(v_padding, 5);
  v_reset_yearly := COALESCE(v_reset_yearly, true);
  v_target_year := CASE WHEN v_reset_yearly THEN v_year ELSE 0 END;

  INSERT INTO document_sequences (
    company_id,
    sequence_type,
    fiscal_year,
    prefix,
    format_template,
    padding_length,
    reset_yearly,
    last_value
  )
  VALUES (
    p_company_id,
    p_sequence_type,
    v_target_year,
    v_prefix,
    v_format,
    v_padding,
    v_reset_yearly,
    1
  )
  ON CONFLICT (company_id, sequence_type, fiscal_year)
  DO UPDATE SET
    last_value = document_sequences.last_value + 1,
    updated_at = now()
  RETURNING last_value, prefix, format_template, padding_length
  INTO v_next_val, v_prefix, v_format, v_padding;

  v_result := replace(v_format, '{PREFIX}', v_prefix);
  v_result := replace(v_result, '{YYYY}', lpad(v_year::TEXT, 4, '0'));
  v_result := replace(v_result, '{YY}', right(v_year::TEXT, 2));
  v_result := replace(v_result, '{MM}', lpad(v_month::TEXT, 2, '0'));
  v_result := regexp_replace(v_result, '\{SEQ(?::\d+)?\}', lpad(v_next_val::TEXT, v_padding, '0'), 'g');

  RETURN v_result;
END;
$$;

-- ============================================================================
-- 2. EXTENDED FINAL DOCUMENT IMMUTABILITY TRIGGERS (PO, PROFORMA, LINE ITEMS)
-- ============================================================================

CREATE OR REPLACE FUNCTION enforce_po_immutability()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
BEGIN
  IF OLD.status <> 'received' THEN
    IF NEW.po_number IS DISTINCT FROM OLD.po_number
       OR NEW.company_id IS DISTINCT FROM OLD.company_id
       OR NEW.customer_id IS DISTINCT FROM OLD.customer_id
       OR NEW.quotation_id IS DISTINCT FROM OLD.quotation_id
       OR NEW.currency IS DISTINCT FROM OLD.currency
       OR NEW.subtotal IS DISTINCT FROM OLD.subtotal
       OR NEW.discount_type IS DISTINCT FROM OLD.discount_type
       OR NEW.discount_value IS DISTINCT FROM OLD.discount_value
       OR NEW.discount_total IS DISTINCT FROM OLD.discount_total
       OR NEW.tax_base IS DISTINCT FROM OLD.tax_base
       OR NEW.tax_total IS DISTINCT FROM OLD.tax_total
       OR NEW.grand_total IS DISTINCT FROM OLD.grand_total THEN
      RAISE EXCEPTION 'Verified/processed Customer PO % (status: %) cannot have identity or financial totals mutated directly.', OLD.po_number, OLD.status;
    END IF;
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER trg_po_immutable
  BEFORE UPDATE ON purchase_orders
  FOR EACH ROW EXECUTE FUNCTION enforce_po_immutability();

CREATE OR REPLACE FUNCTION enforce_po_items_immutability()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
DECLARE
  v_status po_status;
BEGIN
  SELECT status INTO v_status
  FROM purchase_orders
  WHERE id = COALESCE(NEW.purchase_order_id, OLD.purchase_order_id);

  IF v_status IS NOT NULL AND v_status <> 'received' THEN
    RAISE EXCEPTION 'Cannot % line items on verified/processed Customer PO (status: %)', TG_OP, v_status;
  END IF;
  RETURN COALESCE(NEW, OLD);
END;
$$;

CREATE TRIGGER trg_po_items_immutable
  BEFORE INSERT OR UPDATE OR DELETE ON purchase_order_items
  FOR EACH ROW EXECUTE FUNCTION enforce_po_items_immutability();

CREATE OR REPLACE FUNCTION enforce_quotation_items_immutability()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
DECLARE
  v_status quotation_status;
BEGIN
  SELECT status INTO v_status
  FROM quotations
  WHERE id = COALESCE(NEW.quotation_id, OLD.quotation_id);

  IF v_status IN ('approved', 'rejected', 'expired') THEN
    RAISE EXCEPTION 'Cannot % line items on finalized quotation (status: %)', TG_OP, v_status;
  END IF;
  RETURN COALESCE(NEW, OLD);
END;
$$;

CREATE TRIGGER trg_quotation_items_immutable
  BEFORE INSERT OR UPDATE OR DELETE ON quotation_items
  FOR EACH ROW EXECUTE FUNCTION enforce_quotation_items_immutability();

CREATE OR REPLACE FUNCTION enforce_so_items_immutability()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
DECLARE
  v_status sales_order_status;
BEGIN
  SELECT status INTO v_status
  FROM sales_orders
  WHERE id = COALESCE(NEW.sales_order_id, OLD.sales_order_id);

  IF v_status IN ('confirmed', 'processing', 'completed', 'cancelled') THEN
    RAISE EXCEPTION 'Cannot % line items on confirmed/finalized Sales Order (status: %)', TG_OP, v_status;
  END IF;
  RETURN COALESCE(NEW, OLD);
END;
$$;

CREATE TRIGGER trg_so_items_immutable
  BEFORE INSERT OR UPDATE OR DELETE ON sales_order_items
  FOR EACH ROW EXECUTE FUNCTION enforce_so_items_immutability();

CREATE OR REPLACE FUNCTION enforce_proforma_immutability()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
BEGIN
  IF OLD.status <> 'draft' THEN
    IF NEW.proforma_number IS DISTINCT FROM OLD.proforma_number
       OR NEW.company_id IS DISTINCT FROM OLD.company_id
       OR NEW.purchase_order_id IS DISTINCT FROM OLD.purchase_order_id
       OR NEW.customer_id IS DISTINCT FROM OLD.customer_id
       OR NEW.subtotal IS DISTINCT FROM OLD.subtotal
       OR NEW.discount_total IS DISTINCT FROM OLD.discount_total
       OR NEW.tax_base IS DISTINCT FROM OLD.tax_base
       OR NEW.tax_total IS DISTINCT FROM OLD.tax_total
       OR NEW.grand_total IS DISTINCT FROM OLD.grand_total THEN
      RAISE EXCEPTION 'Finalized Proforma Invoice % (status: %) cannot be mutated directly.', OLD.proforma_number, OLD.status;
    END IF;
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER trg_proforma_immutable
  BEFORE UPDATE ON proforma_invoices
  FOR EACH ROW EXECUTE FUNCTION enforce_proforma_immutability();

CREATE OR REPLACE FUNCTION enforce_proforma_items_immutability()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
DECLARE
  v_status proforma_status;
BEGIN
  SELECT status INTO v_status
  FROM proforma_invoices
  WHERE id = COALESCE(NEW.proforma_invoice_id, OLD.proforma_invoice_id);

  IF v_status IS NOT NULL AND v_status <> 'draft' THEN
    RAISE EXCEPTION 'Cannot % line items on finalized Proforma Invoice (status: %)', TG_OP, v_status;
  END IF;
  RETURN COALESCE(NEW, OLD);
END;
$$;

CREATE TRIGGER trg_proforma_items_immutable
  BEFORE INSERT OR UPDATE OR DELETE ON proforma_invoice_items
  FOR EACH ROW EXECUTE FUNCTION enforce_proforma_items_immutability();

CREATE OR REPLACE FUNCTION enforce_adjustment_items_immutability()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
DECLARE
  v_status adjustment_note_status;
BEGIN
  IF TG_TABLE_NAME = 'credit_note_items' THEN
    SELECT status INTO v_status FROM credit_notes WHERE id = COALESCE(NEW.credit_note_id, OLD.credit_note_id);
  ELSE
    SELECT status INTO v_status FROM debit_notes WHERE id = COALESCE(NEW.debit_note_id, OLD.debit_note_id);
  END IF;

  IF v_status IN ('issued', 'applied', 'cancelled') THEN
    RAISE EXCEPTION 'Cannot % line items on finalized adjustment note (status: %)', TG_OP, v_status;
  END IF;
  RETURN COALESCE(NEW, OLD);
END;
$$;

CREATE TRIGGER trg_credit_note_items_immutable
  BEFORE INSERT OR UPDATE OR DELETE ON credit_note_items
  FOR EACH ROW EXECUTE FUNCTION enforce_adjustment_items_immutability();

CREATE TRIGGER trg_debit_note_items_immutable
  BEFORE INSERT OR UPDATE OR DELETE ON debit_note_items
  FOR EACH ROW EXECUTE FUNCTION enforce_adjustment_items_immutability();

-- ============================================================================
-- 3. WAREHOUSE FINANCIAL & PRICING RLS ISOLATION + SAFE FULFILLMENT VIEW
-- ============================================================================

DROP POLICY IF EXISTS product_prices_select ON product_prices;
CREATE POLICY product_prices_select ON product_prices
  FOR SELECT USING (
    company_id = current_user_company_id()
    AND current_user_role() IN ('admin', 'sales', 'finance')
  );

DROP POLICY IF EXISTS price_histories_select ON price_histories;
CREATE POLICY price_histories_select ON price_histories
  FOR SELECT USING (
    company_id = current_user_company_id()
    AND current_user_role() IN ('admin', 'sales', 'finance')
  );

DROP POLICY IF EXISTS quotations_select ON quotations;
CREATE POLICY quotations_select ON quotations
  FOR SELECT USING (
    company_id = current_user_company_id()
    AND current_user_role() IN ('admin', 'sales', 'finance')
  );

DROP POLICY IF EXISTS quotation_items_select ON quotation_items;
CREATE POLICY quotation_items_select ON quotation_items
  FOR SELECT USING (
    company_id = current_user_company_id()
    AND current_user_role() IN ('admin', 'sales', 'finance')
  );

DROP POLICY IF EXISTS pi_select ON proforma_invoices;
CREATE POLICY pi_select ON proforma_invoices
  FOR SELECT USING (
    company_id = current_user_company_id()
    AND current_user_role() IN ('admin', 'sales', 'finance')
  );

DROP POLICY IF EXISTS pi_items_select ON proforma_invoice_items;
CREATE POLICY pi_items_select ON proforma_invoice_items
  FOR SELECT USING (
    company_id = current_user_company_id()
    AND current_user_role() IN ('admin', 'sales', 'finance')
  );

DROP POLICY IF EXISTS invoices_select ON invoices;
CREATE POLICY invoices_select ON invoices
  FOR SELECT USING (
    company_id = current_user_company_id()
    AND current_user_role() IN ('admin', 'sales', 'finance')
  );

DROP POLICY IF EXISTS invoice_items_select ON invoice_items;
CREATE POLICY invoice_items_select ON invoice_items
  FOR SELECT USING (
    company_id = current_user_company_id()
    AND current_user_role() IN ('admin', 'sales', 'finance')
  );

DROP POLICY IF EXISTS tax_invoices_select ON tax_invoices;
CREATE POLICY tax_invoices_select ON tax_invoices
  FOR SELECT USING (
    company_id = current_user_company_id()
    AND current_user_role() IN ('admin', 'sales', 'finance')
  );

DROP POLICY IF EXISTS cn_select ON credit_notes;
CREATE POLICY cn_select ON credit_notes
  FOR SELECT USING (
    company_id = current_user_company_id()
    AND current_user_role() IN ('admin', 'sales', 'finance')
  );

DROP POLICY IF EXISTS cn_items_select ON credit_note_items;
CREATE POLICY cn_items_select ON credit_note_items
  FOR SELECT USING (
    company_id = current_user_company_id()
    AND current_user_role() IN ('admin', 'sales', 'finance')
  );

DROP POLICY IF EXISTS dn_select ON debit_notes;
CREATE POLICY dn_select ON debit_notes
  FOR SELECT USING (
    company_id = current_user_company_id()
    AND current_user_role() IN ('admin', 'sales', 'finance')
  );

DROP POLICY IF EXISTS dn_items_select ON debit_note_items;
CREATE POLICY dn_items_select ON debit_note_items
  FOR SELECT USING (
    company_id = current_user_company_id()
    AND current_user_role() IN ('admin', 'sales', 'finance')
  );

DROP POLICY IF EXISTS payments_select ON payments;
CREATE POLICY payments_select ON payments
  FOR SELECT USING (
    company_id = current_user_company_id()
    AND current_user_role() IN ('admin', 'sales', 'finance')
  );

DROP POLICY IF EXISTS receipts_select ON receipts;
CREATE POLICY receipts_select ON receipts
  FOR SELECT USING (
    company_id = current_user_company_id()
    AND current_user_role() IN ('admin', 'sales', 'finance')
  );

-- Safe price-free Warehouse Fulfillment View (never references invoices or money columns)
CREATE OR REPLACE VIEW v_warehouse_po_items
WITH (security_invoker = true) AS
SELECT
  po.company_id,
  po.id AS purchase_order_id,
  po.po_number,
  po.external_po_number,
  po.status AS po_status,
  po.customer_id,
  po.shipping_address,
  po.expected_delivery_date,
  poi.id AS purchase_order_item_id,
  poi.line_no,
  poi.product_id,
  poi.sku_snapshot,
  poi.product_name_snapshot,
  poi.description_snapshot,
  poi.unit_snapshot,
  poi.item_type_snapshot,
  poi.quantity AS ordered_qty,
  COALESCE(del.allocated_qty, 0)::NUMERIC(18,4) AS allocated_delivery_qty,
  COALESCE(del.delivered_qty, 0)::NUMERIC(18,4) AS delivered_qty,
  GREATEST(0::NUMERIC(18,4), poi.quantity - COALESCE(del.allocated_qty, 0))::NUMERIC(18,4) AS remaining_delivery_qty,
  COALESCE(bst.bast_qty, 0)::NUMERIC(18,4) AS bast_qty
FROM purchase_order_items poi
JOIN purchase_orders po ON po.id = poi.purchase_order_id AND po.company_id = poi.company_id
LEFT JOIN (
  SELECT
    doi.purchase_order_item_id,
    SUM(CASE WHEN d.status IN ('prepared', 'delivered', 'partial', 'completed') THEN doi.quantity ELSE 0 END) AS allocated_qty,
    SUM(CASE WHEN d.status IN ('delivered', 'partial', 'completed') THEN doi.quantity ELSE 0 END) AS delivered_qty
  FROM delivery_order_items doi
  JOIN delivery_orders d ON d.id = doi.delivery_order_id AND d.company_id = doi.company_id
  GROUP BY doi.purchase_order_item_id
) del ON del.purchase_order_item_id = poi.id
LEFT JOIN (
  SELECT
    bi.purchase_order_item_id,
    SUM(CASE WHEN b.status IN ('issued', 'signed', 'completed') THEN bi.quantity ELSE 0 END) AS bast_qty
  FROM bast_items bi
  JOIN bast b ON b.id = bi.bast_id AND b.company_id = bi.company_id
  GROUP BY bi.purchase_order_item_id
) bst ON bst.purchase_order_item_id = poi.id;

-- ============================================================================
-- 4. ADDITIONAL DEFAULT PERMISSIONS & FIRST-RUN BOOTSTRAP STATUS CHECK
-- ============================================================================

INSERT INTO role_permissions (company_id, role, permission_key, is_allowed)
VALUES
  (NULL, 'admin', 'invoice.override_price', true),
  (NULL, 'finance', 'invoice.override_price', true)
ON CONFLICT (role, permission_key) WHERE company_id IS NULL DO NOTHING;

CREATE OR REPLACE FUNCTION is_workspace_initialized()
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (SELECT 1 FROM users LIMIT 1);
$$;
