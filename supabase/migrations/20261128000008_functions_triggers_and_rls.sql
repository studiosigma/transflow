-- Migration 000008: Trigger Functions, Atomic Numbering, Immutability Guards & Row Level Security

-- ============================================================================
-- 1. GENERIC TIMESTAMPS & APPEND-ONLY / SOFT-DELETE GUARDS
-- ============================================================================

CREATE OR REPLACE FUNCTION set_updated_at()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
BEGIN
  NEW.updated_at := now();
  RETURN NEW;
END;
$$;

CREATE OR REPLACE FUNCTION prevent_row_mutation()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
BEGIN
  RAISE EXCEPTION 'Table % is immutable and append-only (% operation is forbidden)', TG_TABLE_NAME, TG_OP;
END;
$$;

CREATE OR REPLACE FUNCTION prevent_hard_delete()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
BEGIN
  RAISE EXCEPTION 'Hard delete is forbidden on transaction table %. Use status cancellation instead.', TG_TABLE_NAME;
END;
$$;

-- Apply updated_at triggers
CREATE TRIGGER trg_companies_updated_at BEFORE UPDATE ON companies FOR EACH ROW EXECUTE FUNCTION set_updated_at();
CREATE TRIGGER trg_users_updated_at BEFORE UPDATE ON users FOR EACH ROW EXECUTE FUNCTION set_updated_at();
CREATE TRIGGER trg_tax_rates_updated_at BEFORE UPDATE ON tax_rates FOR EACH ROW EXECUTE FUNCTION set_updated_at();
CREATE TRIGGER trg_settings_updated_at BEFORE UPDATE ON settings FOR EACH ROW EXECUTE FUNCTION set_updated_at();
CREATE TRIGGER trg_customers_updated_at BEFORE UPDATE ON customers FOR EACH ROW EXECUTE FUNCTION set_updated_at();
CREATE TRIGGER trg_customer_contacts_updated_at BEFORE UPDATE ON customer_contacts FOR EACH ROW EXECUTE FUNCTION set_updated_at();
CREATE TRIGGER trg_product_categories_updated_at BEFORE UPDATE ON product_categories FOR EACH ROW EXECUTE FUNCTION set_updated_at();
CREATE TRIGGER trg_products_updated_at BEFORE UPDATE ON products FOR EACH ROW EXECUTE FUNCTION set_updated_at();
CREATE TRIGGER trg_product_prices_updated_at BEFORE UPDATE ON product_prices FOR EACH ROW EXECUTE FUNCTION set_updated_at();
CREATE TRIGGER trg_quotations_updated_at BEFORE UPDATE ON quotations FOR EACH ROW EXECUTE FUNCTION set_updated_at();
CREATE TRIGGER trg_quotation_items_updated_at BEFORE UPDATE ON quotation_items FOR EACH ROW EXECUTE FUNCTION set_updated_at();
CREATE TRIGGER trg_po_updated_at BEFORE UPDATE ON purchase_orders FOR EACH ROW EXECUTE FUNCTION set_updated_at();
CREATE TRIGGER trg_po_items_updated_at BEFORE UPDATE ON purchase_order_items FOR EACH ROW EXECUTE FUNCTION set_updated_at();
CREATE TRIGGER trg_so_updated_at BEFORE UPDATE ON sales_orders FOR EACH ROW EXECUTE FUNCTION set_updated_at();
CREATE TRIGGER trg_so_items_updated_at BEFORE UPDATE ON sales_order_items FOR EACH ROW EXECUTE FUNCTION set_updated_at();
CREATE TRIGGER trg_pr_updated_at BEFORE UPDATE ON purchase_requests FOR EACH ROW EXECUTE FUNCTION set_updated_at();
CREATE TRIGGER trg_pr_items_updated_at BEFORE UPDATE ON purchase_request_items FOR EACH ROW EXECUTE FUNCTION set_updated_at();
CREATE TRIGGER trg_do_updated_at BEFORE UPDATE ON delivery_orders FOR EACH ROW EXECUTE FUNCTION set_updated_at();
CREATE TRIGGER trg_do_items_updated_at BEFORE UPDATE ON delivery_order_items FOR EACH ROW EXECUTE FUNCTION set_updated_at();
CREATE TRIGGER trg_bast_updated_at BEFORE UPDATE ON bast FOR EACH ROW EXECUTE FUNCTION set_updated_at();
CREATE TRIGGER trg_bast_items_updated_at BEFORE UPDATE ON bast_items FOR EACH ROW EXECUTE FUNCTION set_updated_at();
CREATE TRIGGER trg_delivery_receipts_updated_at BEFORE UPDATE ON delivery_receipts FOR EACH ROW EXECUTE FUNCTION set_updated_at();
CREATE TRIGGER trg_proforma_updated_at BEFORE UPDATE ON proforma_invoices FOR EACH ROW EXECUTE FUNCTION set_updated_at();
CREATE TRIGGER trg_proforma_items_updated_at BEFORE UPDATE ON proforma_invoice_items FOR EACH ROW EXECUTE FUNCTION set_updated_at();
CREATE TRIGGER trg_invoices_updated_at BEFORE UPDATE ON invoices FOR EACH ROW EXECUTE FUNCTION set_updated_at();
CREATE TRIGGER trg_invoice_items_updated_at BEFORE UPDATE ON invoice_items FOR EACH ROW EXECUTE FUNCTION set_updated_at();
CREATE TRIGGER trg_tax_invoices_updated_at BEFORE UPDATE ON tax_invoices FOR EACH ROW EXECUTE FUNCTION set_updated_at();
CREATE TRIGGER trg_credit_notes_updated_at BEFORE UPDATE ON credit_notes FOR EACH ROW EXECUTE FUNCTION set_updated_at();
CREATE TRIGGER trg_credit_note_items_updated_at BEFORE UPDATE ON credit_note_items FOR EACH ROW EXECUTE FUNCTION set_updated_at();
CREATE TRIGGER trg_debit_notes_updated_at BEFORE UPDATE ON debit_notes FOR EACH ROW EXECUTE FUNCTION set_updated_at();
CREATE TRIGGER trg_debit_note_items_updated_at BEFORE UPDATE ON debit_note_items FOR EACH ROW EXECUTE FUNCTION set_updated_at();
CREATE TRIGGER trg_payments_updated_at BEFORE UPDATE ON payments FOR EACH ROW EXECUTE FUNCTION set_updated_at();
CREATE TRIGGER trg_receipts_updated_at BEFORE UPDATE ON receipts FOR EACH ROW EXECUTE FUNCTION set_updated_at();
CREATE TRIGGER trg_ocr_import_jobs_updated_at BEFORE UPDATE ON ocr_import_jobs FOR EACH ROW EXECUTE FUNCTION set_updated_at();

-- Append-only protection on audit_logs & price_histories
CREATE TRIGGER trg_audit_logs_immutable
  BEFORE UPDATE OR DELETE ON audit_logs
  FOR EACH ROW EXECUTE FUNCTION prevent_row_mutation();

CREATE TRIGGER trg_price_histories_immutable
  BEFORE UPDATE OR DELETE ON price_histories
  FOR EACH ROW EXECUTE FUNCTION prevent_row_mutation();

-- No hard delete on transaction document headers
CREATE TRIGGER trg_quotations_no_delete BEFORE DELETE ON quotations FOR EACH ROW EXECUTE FUNCTION prevent_hard_delete();
CREATE TRIGGER trg_po_no_delete BEFORE DELETE ON purchase_orders FOR EACH ROW EXECUTE FUNCTION prevent_hard_delete();
CREATE TRIGGER trg_so_no_delete BEFORE DELETE ON sales_orders FOR EACH ROW EXECUTE FUNCTION prevent_hard_delete();
CREATE TRIGGER trg_pr_no_delete BEFORE DELETE ON purchase_requests FOR EACH ROW EXECUTE FUNCTION prevent_hard_delete();
CREATE TRIGGER trg_do_no_delete BEFORE DELETE ON delivery_orders FOR EACH ROW EXECUTE FUNCTION prevent_hard_delete();
CREATE TRIGGER trg_bast_no_delete BEFORE DELETE ON bast FOR EACH ROW EXECUTE FUNCTION prevent_hard_delete();
CREATE TRIGGER trg_dr_no_delete BEFORE DELETE ON delivery_receipts FOR EACH ROW EXECUTE FUNCTION prevent_hard_delete();
CREATE TRIGGER trg_pi_no_delete BEFORE DELETE ON proforma_invoices FOR EACH ROW EXECUTE FUNCTION prevent_hard_delete();
CREATE TRIGGER trg_invoices_no_delete BEFORE DELETE ON invoices FOR EACH ROW EXECUTE FUNCTION prevent_hard_delete();
CREATE TRIGGER trg_tax_invoices_no_delete BEFORE DELETE ON tax_invoices FOR EACH ROW EXECUTE FUNCTION prevent_hard_delete();
CREATE TRIGGER trg_cn_no_delete BEFORE DELETE ON credit_notes FOR EACH ROW EXECUTE FUNCTION prevent_hard_delete();
CREATE TRIGGER trg_dn_no_delete BEFORE DELETE ON debit_notes FOR EACH ROW EXECUTE FUNCTION prevent_hard_delete();
CREATE TRIGGER trg_payments_no_delete BEFORE DELETE ON payments FOR EACH ROW EXECUTE FUNCTION prevent_hard_delete();
CREATE TRIGGER trg_receipts_no_delete BEFORE DELETE ON receipts FOR EACH ROW EXECUTE FUNCTION prevent_hard_delete();

-- ============================================================================
-- 2. FINAL DOCUMENT IMMUTABILITY TRIGGERS (SECTION 22)
-- ============================================================================

CREATE OR REPLACE FUNCTION enforce_invoice_immutability()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
BEGIN
  IF OLD.status <> 'draft' THEN
    IF NEW.invoice_number IS DISTINCT FROM OLD.invoice_number
       OR NEW.company_id IS DISTINCT FROM OLD.company_id
       OR NEW.purchase_order_id IS DISTINCT FROM OLD.purchase_order_id
       OR NEW.customer_id IS DISTINCT FROM OLD.customer_id
       OR NEW.invoice_date IS DISTINCT FROM OLD.invoice_date
       OR NEW.due_date IS DISTINCT FROM OLD.due_date
       OR NEW.currency IS DISTINCT FROM OLD.currency
       OR NEW.subtotal IS DISTINCT FROM OLD.subtotal
       OR NEW.discount_type IS DISTINCT FROM OLD.discount_type
       OR NEW.discount_value IS DISTINCT FROM OLD.discount_value
       OR NEW.discount_total IS DISTINCT FROM OLD.discount_total
       OR NEW.tax_base IS DISTINCT FROM OLD.tax_base
       OR NEW.tax_total IS DISTINCT FROM OLD.tax_total
       OR NEW.grand_total IS DISTINCT FROM OLD.grand_total THEN
      RAISE EXCEPTION 'Finalized invoice % (status: %) cannot have identity or financial fields mutated directly. Use Credit Note, Debit Note, or Cancel/Reissue.', OLD.invoice_number, OLD.status;
    END IF;
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER trg_invoices_immutable
  BEFORE UPDATE ON invoices
  FOR EACH ROW EXECUTE FUNCTION enforce_invoice_immutability();

CREATE OR REPLACE FUNCTION enforce_invoice_items_immutability()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
DECLARE
  v_status invoice_status;
  v_invoice_id UUID;
BEGIN
  v_invoice_id := COALESCE(NEW.invoice_id, OLD.invoice_id);
  SELECT status INTO v_status FROM invoices WHERE id = v_invoice_id;
  IF v_status IS NOT NULL AND v_status <> 'draft' THEN
    RAISE EXCEPTION 'Cannot % line items on finalized invoice (status: %)', TG_OP, v_status;
  END IF;
  RETURN COALESCE(NEW, OLD);
END;
$$;

CREATE TRIGGER trg_invoice_items_immutable
  BEFORE INSERT OR UPDATE OR DELETE ON invoice_items
  FOR EACH ROW EXECUTE FUNCTION enforce_invoice_items_immutability();

CREATE OR REPLACE FUNCTION enforce_delivery_immutability()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
BEGIN
  IF OLD.status <> 'draft' AND NEW.sj_number IS DISTINCT FROM OLD.sj_number THEN
    RAISE EXCEPTION 'Surat Jalan number % cannot be changed once finalized', OLD.sj_number;
  END IF;
  IF OLD.status IN ('delivered', 'partial', 'completed', 'cancelled') THEN
    IF NEW.company_id IS DISTINCT FROM OLD.company_id
       OR NEW.purchase_order_id IS DISTINCT FROM OLD.purchase_order_id
       OR NEW.customer_id IS DISTINCT FROM OLD.customer_id
       OR NEW.delivery_date IS DISTINCT FROM OLD.delivery_date THEN
      RAISE EXCEPTION 'Dispatched/completed Surat Jalan % cannot be altered', OLD.sj_number;
    END IF;
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER trg_delivery_orders_immutable
  BEFORE UPDATE ON delivery_orders
  FOR EACH ROW EXECUTE FUNCTION enforce_delivery_immutability();

CREATE OR REPLACE FUNCTION enforce_delivery_items_immutability()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
DECLARE
  v_status delivery_status;
BEGIN
  SELECT status INTO v_status FROM delivery_orders WHERE id = COALESCE(NEW.delivery_order_id, OLD.delivery_order_id);
  IF v_status IN ('delivered', 'partial', 'completed', 'cancelled') THEN
    RAISE EXCEPTION 'Cannot % line items on dispatched/completed Surat Jalan (status: %)', TG_OP, v_status;
  END IF;
  RETURN COALESCE(NEW, OLD);
END;
$$;

CREATE TRIGGER trg_delivery_order_items_immutable
  BEFORE INSERT OR UPDATE OR DELETE ON delivery_order_items
  FOR EACH ROW EXECUTE FUNCTION enforce_delivery_items_immutability();

CREATE OR REPLACE FUNCTION enforce_bast_immutability()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
BEGIN
  IF OLD.status <> 'draft' AND NEW.bast_number IS DISTINCT FROM OLD.bast_number THEN
    RAISE EXCEPTION 'BAST number % cannot be changed once issued', OLD.bast_number;
  END IF;
  IF OLD.status IN ('signed', 'completed', 'cancelled') THEN
    IF NEW.purchase_order_id IS DISTINCT FROM OLD.purchase_order_id
       OR NEW.delivery_order_id IS DISTINCT FROM OLD.delivery_order_id
       OR NEW.bast_date IS DISTINCT FROM OLD.bast_date
       OR NEW.receiver_name IS DISTINCT FROM OLD.receiver_name THEN
      RAISE EXCEPTION 'Signed/completed BAST % cannot be altered', OLD.bast_number;
    END IF;
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER trg_bast_immutable
  BEFORE UPDATE ON bast
  FOR EACH ROW EXECUTE FUNCTION enforce_bast_immutability();

CREATE OR REPLACE FUNCTION enforce_bast_items_immutability()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
DECLARE
  v_status bast_status;
BEGIN
  SELECT status INTO v_status FROM bast WHERE id = COALESCE(NEW.bast_id, OLD.bast_id);
  IF v_status IN ('signed', 'completed', 'cancelled') THEN
    RAISE EXCEPTION 'Cannot % line items on signed/completed BAST (status: %)', TG_OP, v_status;
  END IF;
  RETURN COALESCE(NEW, OLD);
END;
$$;

CREATE TRIGGER trg_bast_items_immutable
  BEFORE INSERT OR UPDATE OR DELETE ON bast_items
  FOR EACH ROW EXECUTE FUNCTION enforce_bast_items_immutability();

CREATE OR REPLACE FUNCTION enforce_payment_immutability()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
BEGIN
  IF OLD.status IN ('confirmed', 'reversed', 'cancelled') THEN
    IF NEW.payment_number IS DISTINCT FROM OLD.payment_number
       OR NEW.invoice_id IS DISTINCT FROM OLD.invoice_id
       OR NEW.purchase_order_id IS DISTINCT FROM OLD.purchase_order_id
       OR NEW.customer_id IS DISTINCT FROM OLD.customer_id
       OR NEW.payment_date IS DISTINCT FROM OLD.payment_date
       OR NEW.amount IS DISTINCT FROM OLD.amount
       OR NEW.currency IS DISTINCT FROM OLD.currency THEN
      RAISE EXCEPTION 'Confirmed payment % cannot have financial fields mutated', OLD.payment_number;
    END IF;
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER trg_payments_immutable
  BEFORE UPDATE ON payments
  FOR EACH ROW EXECUTE FUNCTION enforce_payment_immutability();

CREATE OR REPLACE FUNCTION enforce_sales_and_adjustment_immutability()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
BEGIN
  IF TG_TABLE_NAME = 'quotations' AND OLD.status IN ('approved', 'rejected', 'expired') THEN
    IF NEW.quotation_number IS DISTINCT FROM OLD.quotation_number
       OR NEW.customer_id IS DISTINCT FROM OLD.customer_id
       OR NEW.grand_total IS DISTINCT FROM OLD.grand_total THEN
      RAISE EXCEPTION 'Finalized quotation % (status: %) cannot be mutated directly', OLD.quotation_number, OLD.status;
    END IF;
  ELSIF TG_TABLE_NAME = 'sales_orders' AND OLD.status IN ('confirmed', 'processing', 'completed', 'cancelled') THEN
    IF NEW.so_number IS DISTINCT FROM OLD.so_number
       OR NEW.purchase_order_id IS DISTINCT FROM OLD.purchase_order_id
       OR NEW.customer_id IS DISTINCT FROM OLD.customer_id
       OR NEW.grand_total IS DISTINCT FROM OLD.grand_total THEN
      RAISE EXCEPTION 'Confirmed Sales Order % (status: %) cannot be mutated directly', OLD.so_number, OLD.status;
    END IF;
  ELSIF TG_TABLE_NAME = 'credit_notes' AND OLD.status IN ('issued', 'applied', 'cancelled') THEN
    IF NEW.credit_note_number IS DISTINCT FROM OLD.credit_note_number
       OR NEW.invoice_id IS DISTINCT FROM OLD.invoice_id
       OR NEW.grand_total IS DISTINCT FROM OLD.grand_total THEN
      RAISE EXCEPTION 'Finalized Credit Note % cannot be mutated directly', OLD.credit_note_number;
    END IF;
  ELSIF TG_TABLE_NAME = 'debit_notes' AND OLD.status IN ('issued', 'applied', 'cancelled') THEN
    IF NEW.debit_note_number IS DISTINCT FROM OLD.debit_note_number
       OR NEW.invoice_id IS DISTINCT FROM OLD.invoice_id
       OR NEW.grand_total IS DISTINCT FROM OLD.grand_total THEN
      RAISE EXCEPTION 'Finalized Debit Note % cannot be mutated directly', OLD.debit_note_number;
    END IF;
  ELSIF TG_TABLE_NAME = 'receipts' AND OLD.status = 'issued' THEN
    IF NEW.receipt_number IS DISTINCT FROM OLD.receipt_number
       OR NEW.payment_id IS DISTINCT FROM OLD.payment_id
       OR NEW.amount IS DISTINCT FROM OLD.amount THEN
      RAISE EXCEPTION 'Issued Kwitansi % cannot be mutated directly', OLD.receipt_number;
    END IF;
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER trg_quotations_immutable BEFORE UPDATE ON quotations FOR EACH ROW EXECUTE FUNCTION enforce_sales_and_adjustment_immutability();
CREATE TRIGGER trg_sales_orders_immutable BEFORE UPDATE ON sales_orders FOR EACH ROW EXECUTE FUNCTION enforce_sales_and_adjustment_immutability();
CREATE TRIGGER trg_credit_notes_immutable BEFORE UPDATE ON credit_notes FOR EACH ROW EXECUTE FUNCTION enforce_sales_and_adjustment_immutability();
CREATE TRIGGER trg_debit_notes_immutable BEFORE UPDATE ON debit_notes FOR EACH ROW EXECUTE FUNCTION enforce_sales_and_adjustment_immutability();
CREATE TRIGGER trg_receipts_immutable BEFORE UPDATE ON receipts FOR EACH ROW EXECUTE FUNCTION enforce_sales_and_adjustment_immutability();

-- ============================================================================
-- 3. ATOMIC CONCURRENCY-SAFE DOCUMENT NUMBERING (SECTION 19)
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
-- 4. AUTH HELPERS & ROW LEVEL SECURITY (MULTI-COMPANY + RBAC)
-- ============================================================================

CREATE OR REPLACE FUNCTION current_user_company_id()
RETURNS UUID
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT company_id FROM users WHERE id = auth.uid() AND is_active = true LIMIT 1;
$$;

CREATE OR REPLACE FUNCTION current_user_role()
RETURNS user_role
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT role FROM users WHERE id = auth.uid() AND is_active = true LIMIT 1;
$$;

-- Enable RLS across all tenant tables
ALTER TABLE companies ENABLE ROW LEVEL SECURITY;
ALTER TABLE users ENABLE ROW LEVEL SECURITY;
ALTER TABLE role_permissions ENABLE ROW LEVEL SECURITY;
ALTER TABLE tax_rates ENABLE ROW LEVEL SECURITY;
ALTER TABLE settings ENABLE ROW LEVEL SECURITY;
ALTER TABLE document_sequences ENABLE ROW LEVEL SECURITY;
ALTER TABLE customers ENABLE ROW LEVEL SECURITY;
ALTER TABLE customer_contacts ENABLE ROW LEVEL SECURITY;
ALTER TABLE product_categories ENABLE ROW LEVEL SECURITY;
ALTER TABLE products ENABLE ROW LEVEL SECURITY;
ALTER TABLE product_prices ENABLE ROW LEVEL SECURITY;
ALTER TABLE price_histories ENABLE ROW LEVEL SECURITY;
ALTER TABLE quotations ENABLE ROW LEVEL SECURITY;
ALTER TABLE quotation_items ENABLE ROW LEVEL SECURITY;
ALTER TABLE purchase_orders ENABLE ROW LEVEL SECURITY;
ALTER TABLE purchase_order_items ENABLE ROW LEVEL SECURITY;
ALTER TABLE sales_orders ENABLE ROW LEVEL SECURITY;
ALTER TABLE sales_order_items ENABLE ROW LEVEL SECURITY;
ALTER TABLE purchase_requests ENABLE ROW LEVEL SECURITY;
ALTER TABLE purchase_request_items ENABLE ROW LEVEL SECURITY;
ALTER TABLE delivery_orders ENABLE ROW LEVEL SECURITY;
ALTER TABLE delivery_order_items ENABLE ROW LEVEL SECURITY;
ALTER TABLE bast ENABLE ROW LEVEL SECURITY;
ALTER TABLE bast_items ENABLE ROW LEVEL SECURITY;
ALTER TABLE delivery_receipts ENABLE ROW LEVEL SECURITY;
ALTER TABLE proforma_invoices ENABLE ROW LEVEL SECURITY;
ALTER TABLE proforma_invoice_items ENABLE ROW LEVEL SECURITY;
ALTER TABLE invoices ENABLE ROW LEVEL SECURITY;
ALTER TABLE invoice_items ENABLE ROW LEVEL SECURITY;
ALTER TABLE tax_invoices ENABLE ROW LEVEL SECURITY;
ALTER TABLE credit_notes ENABLE ROW LEVEL SECURITY;
ALTER TABLE credit_note_items ENABLE ROW LEVEL SECURITY;
ALTER TABLE debit_notes ENABLE ROW LEVEL SECURITY;
ALTER TABLE debit_note_items ENABLE ROW LEVEL SECURITY;
ALTER TABLE payments ENABLE ROW LEVEL SECURITY;
ALTER TABLE receipts ENABLE ROW LEVEL SECURITY;
ALTER TABLE documents ENABLE ROW LEVEL SECURITY;
ALTER TABLE audit_logs ENABLE ROW LEVEL SECURITY;
ALTER TABLE ocr_import_jobs ENABLE ROW LEVEL SECURITY;

-- Companies & Users Policies
CREATE POLICY companies_select_own ON companies
  FOR SELECT USING (id = current_user_company_id());

CREATE POLICY companies_update_admin ON companies
  FOR UPDATE USING (id = current_user_company_id() AND current_user_role() = 'admin');

CREATE POLICY users_select_company ON users
  FOR SELECT USING (company_id = current_user_company_id());

CREATE POLICY users_manage_admin ON users
  FOR ALL USING (company_id = current_user_company_id() AND current_user_role() = 'admin')
  WITH CHECK (company_id = current_user_company_id() AND current_user_role() = 'admin');

CREATE POLICY role_permissions_select ON role_permissions
  FOR SELECT USING (company_id IS NULL OR company_id = current_user_company_id());

CREATE POLICY role_permissions_manage_admin ON role_permissions
  FOR ALL USING (company_id = current_user_company_id() AND current_user_role() = 'admin')
  WITH CHECK (company_id = current_user_company_id() AND current_user_role() = 'admin');

-- Standard Tenant Select + Role-Scoped Write Policies
CREATE POLICY tax_rates_select ON tax_rates FOR SELECT USING (company_id = current_user_company_id());
CREATE POLICY tax_rates_write_admin ON tax_rates FOR ALL
  USING (company_id = current_user_company_id() AND current_user_role() = 'admin')
  WITH CHECK (company_id = current_user_company_id() AND current_user_role() = 'admin');

CREATE POLICY settings_select ON settings FOR SELECT USING (company_id = current_user_company_id());
CREATE POLICY settings_write_admin ON settings FOR ALL
  USING (company_id = current_user_company_id() AND current_user_role() = 'admin')
  WITH CHECK (company_id = current_user_company_id() AND current_user_role() = 'admin');

CREATE POLICY doc_seq_select ON document_sequences FOR SELECT USING (company_id = current_user_company_id());
CREATE POLICY doc_seq_write_admin ON document_sequences FOR ALL
  USING (company_id = current_user_company_id() AND current_user_role() = 'admin')
  WITH CHECK (company_id = current_user_company_id() AND current_user_role() = 'admin');

-- Customers & Contacts (Admin, Sales)
CREATE POLICY customers_select ON customers FOR SELECT USING (company_id = current_user_company_id());
CREATE POLICY customers_write ON customers FOR ALL
  USING (company_id = current_user_company_id() AND current_user_role() IN ('admin', 'sales'))
  WITH CHECK (company_id = current_user_company_id() AND current_user_role() IN ('admin', 'sales'));

CREATE POLICY customer_contacts_select ON customer_contacts FOR SELECT USING (company_id = current_user_company_id());
CREATE POLICY customer_contacts_write ON customer_contacts FOR ALL
  USING (company_id = current_user_company_id() AND current_user_role() IN ('admin', 'sales'))
  WITH CHECK (company_id = current_user_company_id() AND current_user_role() IN ('admin', 'sales'));

-- Catalog & Pricing (Admin manages prices; Admin/Sales/Finance can read)
CREATE POLICY categories_select ON product_categories FOR SELECT USING (company_id = current_user_company_id());
CREATE POLICY categories_write_admin ON product_categories FOR ALL
  USING (company_id = current_user_company_id() AND current_user_role() = 'admin')
  WITH CHECK (company_id = current_user_company_id() AND current_user_role() = 'admin');

CREATE POLICY products_select ON products FOR SELECT USING (company_id = current_user_company_id());
CREATE POLICY products_write_admin ON products FOR ALL
  USING (company_id = current_user_company_id() AND current_user_role() = 'admin')
  WITH CHECK (company_id = current_user_company_id() AND current_user_role() = 'admin');

CREATE POLICY product_prices_select ON product_prices FOR SELECT USING (company_id = current_user_company_id());
CREATE POLICY product_prices_write_admin ON product_prices FOR ALL
  USING (company_id = current_user_company_id() AND current_user_role() = 'admin')
  WITH CHECK (company_id = current_user_company_id() AND current_user_role() = 'admin');

CREATE POLICY price_histories_select ON price_histories FOR SELECT USING (company_id = current_user_company_id());
CREATE POLICY price_histories_insert_admin ON price_histories FOR INSERT
  WITH CHECK (company_id = current_user_company_id() AND current_user_role() = 'admin');

-- Quotations, PO, SO, PR
CREATE POLICY quotations_select ON quotations FOR SELECT USING (company_id = current_user_company_id());
CREATE POLICY quotations_write ON quotations FOR ALL
  USING (company_id = current_user_company_id() AND current_user_role() IN ('admin', 'sales'))
  WITH CHECK (company_id = current_user_company_id() AND current_user_role() IN ('admin', 'sales'));

CREATE POLICY quotation_items_select ON quotation_items FOR SELECT USING (company_id = current_user_company_id());
CREATE POLICY quotation_items_write ON quotation_items FOR ALL
  USING (company_id = current_user_company_id() AND current_user_role() IN ('admin', 'sales'))
  WITH CHECK (company_id = current_user_company_id() AND current_user_role() IN ('admin', 'sales'));

CREATE POLICY po_select ON purchase_orders FOR SELECT USING (company_id = current_user_company_id());
CREATE POLICY po_write ON purchase_orders FOR ALL
  USING (company_id = current_user_company_id() AND current_user_role() IN ('admin', 'sales'))
  WITH CHECK (company_id = current_user_company_id() AND current_user_role() IN ('admin', 'sales'));

CREATE POLICY po_items_select ON purchase_order_items FOR SELECT USING (company_id = current_user_company_id());
CREATE POLICY po_items_write ON purchase_order_items FOR ALL
  USING (company_id = current_user_company_id() AND current_user_role() IN ('admin', 'sales'))
  WITH CHECK (company_id = current_user_company_id() AND current_user_role() IN ('admin', 'sales'));

CREATE POLICY so_select ON sales_orders FOR SELECT USING (company_id = current_user_company_id());
CREATE POLICY so_write ON sales_orders FOR ALL
  USING (company_id = current_user_company_id() AND current_user_role() IN ('admin', 'sales', 'warehouse'))
  WITH CHECK (company_id = current_user_company_id() AND current_user_role() IN ('admin', 'sales', 'warehouse'));

CREATE POLICY so_items_select ON sales_order_items FOR SELECT USING (company_id = current_user_company_id());
CREATE POLICY so_items_write ON sales_order_items FOR ALL
  USING (company_id = current_user_company_id() AND current_user_role() IN ('admin', 'sales', 'warehouse'))
  WITH CHECK (company_id = current_user_company_id() AND current_user_role() IN ('admin', 'sales', 'warehouse'));

CREATE POLICY pr_select ON purchase_requests FOR SELECT USING (company_id = current_user_company_id());
CREATE POLICY pr_write ON purchase_requests FOR ALL
  USING (company_id = current_user_company_id() AND current_user_role() IN ('admin', 'sales', 'warehouse'))
  WITH CHECK (company_id = current_user_company_id() AND current_user_role() IN ('admin', 'sales', 'warehouse'));

CREATE POLICY pr_items_select ON purchase_request_items FOR SELECT USING (company_id = current_user_company_id());
CREATE POLICY pr_items_write ON purchase_request_items FOR ALL
  USING (company_id = current_user_company_id() AND current_user_role() IN ('admin', 'sales', 'warehouse'))
  WITH CHECK (company_id = current_user_company_id() AND current_user_role() IN ('admin', 'sales', 'warehouse'));

-- Delivery, BAST, Delivery Receipts (Admin, Sales, Warehouse)
CREATE POLICY do_select ON delivery_orders FOR SELECT USING (company_id = current_user_company_id());
CREATE POLICY do_write ON delivery_orders FOR ALL
  USING (company_id = current_user_company_id() AND current_user_role() IN ('admin', 'sales', 'warehouse'))
  WITH CHECK (company_id = current_user_company_id() AND current_user_role() IN ('admin', 'sales', 'warehouse'));

CREATE POLICY do_items_select ON delivery_order_items FOR SELECT USING (company_id = current_user_company_id());
CREATE POLICY do_items_write ON delivery_order_items FOR ALL
  USING (company_id = current_user_company_id() AND current_user_role() IN ('admin', 'sales', 'warehouse'))
  WITH CHECK (company_id = current_user_company_id() AND current_user_role() IN ('admin', 'sales', 'warehouse'));

CREATE POLICY bast_select ON bast FOR SELECT USING (company_id = current_user_company_id());
CREATE POLICY bast_write ON bast FOR ALL
  USING (company_id = current_user_company_id() AND current_user_role() IN ('admin', 'sales', 'warehouse'))
  WITH CHECK (company_id = current_user_company_id() AND current_user_role() IN ('admin', 'sales', 'warehouse'));

CREATE POLICY bast_items_select ON bast_items FOR SELECT USING (company_id = current_user_company_id());
CREATE POLICY bast_items_write ON bast_items FOR ALL
  USING (company_id = current_user_company_id() AND current_user_role() IN ('admin', 'sales', 'warehouse'))
  WITH CHECK (company_id = current_user_company_id() AND current_user_role() IN ('admin', 'sales', 'warehouse'));

CREATE POLICY dr_select ON delivery_receipts FOR SELECT USING (company_id = current_user_company_id());
CREATE POLICY dr_write ON delivery_receipts FOR ALL
  USING (company_id = current_user_company_id() AND current_user_role() IN ('admin', 'sales', 'finance', 'warehouse'))
  WITH CHECK (company_id = current_user_company_id() AND current_user_role() IN ('admin', 'sales', 'finance', 'warehouse'));

-- Proforma & Invoices (Admin, Sales, Finance)
CREATE POLICY pi_select ON proforma_invoices FOR SELECT USING (company_id = current_user_company_id());
CREATE POLICY pi_write ON proforma_invoices FOR ALL
  USING (company_id = current_user_company_id() AND current_user_role() IN ('admin', 'sales', 'finance'))
  WITH CHECK (company_id = current_user_company_id() AND current_user_role() IN ('admin', 'sales', 'finance'));

CREATE POLICY pi_items_select ON proforma_invoice_items FOR SELECT USING (company_id = current_user_company_id());
CREATE POLICY pi_items_write ON proforma_invoice_items FOR ALL
  USING (company_id = current_user_company_id() AND current_user_role() IN ('admin', 'sales', 'finance'))
  WITH CHECK (company_id = current_user_company_id() AND current_user_role() IN ('admin', 'sales', 'finance'));

CREATE POLICY invoices_select ON invoices FOR SELECT USING (company_id = current_user_company_id());
CREATE POLICY invoices_write ON invoices FOR ALL
  USING (company_id = current_user_company_id() AND current_user_role() IN ('admin', 'sales', 'finance'))
  WITH CHECK (company_id = current_user_company_id() AND current_user_role() IN ('admin', 'sales', 'finance'));

CREATE POLICY invoice_items_select ON invoice_items FOR SELECT USING (company_id = current_user_company_id());
CREATE POLICY invoice_items_write ON invoice_items FOR ALL
  USING (company_id = current_user_company_id() AND current_user_role() IN ('admin', 'sales', 'finance'))
  WITH CHECK (company_id = current_user_company_id() AND current_user_role() IN ('admin', 'sales', 'finance'));

-- Tax Invoices, Credit/Debit Notes, Payments, Kwitansi (Admin, Finance)
CREATE POLICY tax_invoices_select ON tax_invoices FOR SELECT USING (company_id = current_user_company_id());
CREATE POLICY tax_invoices_write ON tax_invoices FOR ALL
  USING (company_id = current_user_company_id() AND current_user_role() IN ('admin', 'finance'))
  WITH CHECK (company_id = current_user_company_id() AND current_user_role() IN ('admin', 'finance'));

CREATE POLICY cn_select ON credit_notes FOR SELECT USING (company_id = current_user_company_id());
CREATE POLICY cn_write ON credit_notes FOR ALL
  USING (company_id = current_user_company_id() AND current_user_role() IN ('admin', 'finance'))
  WITH CHECK (company_id = current_user_company_id() AND current_user_role() IN ('admin', 'finance'));

CREATE POLICY cn_items_select ON credit_note_items FOR SELECT USING (company_id = current_user_company_id());
CREATE POLICY cn_items_write ON credit_note_items FOR ALL
  USING (company_id = current_user_company_id() AND current_user_role() IN ('admin', 'finance'))
  WITH CHECK (company_id = current_user_company_id() AND current_user_role() IN ('admin', 'finance'));

CREATE POLICY dn_select ON debit_notes FOR SELECT USING (company_id = current_user_company_id());
CREATE POLICY dn_write ON debit_notes FOR ALL
  USING (company_id = current_user_company_id() AND current_user_role() IN ('admin', 'finance'))
  WITH CHECK (company_id = current_user_company_id() AND current_user_role() IN ('admin', 'finance'));

CREATE POLICY dn_items_select ON debit_note_items FOR SELECT USING (company_id = current_user_company_id());
CREATE POLICY dn_items_write ON debit_note_items FOR ALL
  USING (company_id = current_user_company_id() AND current_user_role() IN ('admin', 'finance'))
  WITH CHECK (company_id = current_user_company_id() AND current_user_role() IN ('admin', 'finance'));

CREATE POLICY payments_select ON payments FOR SELECT USING (company_id = current_user_company_id());
CREATE POLICY payments_write ON payments FOR ALL
  USING (company_id = current_user_company_id() AND current_user_role() IN ('admin', 'finance'))
  WITH CHECK (company_id = current_user_company_id() AND current_user_role() IN ('admin', 'finance'));

CREATE POLICY receipts_select ON receipts FOR SELECT USING (company_id = current_user_company_id());
CREATE POLICY receipts_write ON receipts FOR ALL
  USING (company_id = current_user_company_id() AND current_user_role() IN ('admin', 'finance'))
  WITH CHECK (company_id = current_user_company_id() AND current_user_role() IN ('admin', 'finance'));

-- Document Center, Audit Logs, OCR Jobs
CREATE POLICY documents_select ON documents FOR SELECT USING (company_id = current_user_company_id());
CREATE POLICY documents_insert ON documents FOR INSERT WITH CHECK (company_id = current_user_company_id());
CREATE POLICY documents_update ON documents FOR UPDATE
  USING (company_id = current_user_company_id())
  WITH CHECK (company_id = current_user_company_id());

CREATE POLICY audit_logs_select ON audit_logs FOR SELECT USING (company_id = current_user_company_id());
CREATE POLICY audit_logs_insert ON audit_logs FOR INSERT WITH CHECK (company_id = current_user_company_id());

CREATE POLICY ocr_jobs_select ON ocr_import_jobs FOR SELECT USING (company_id = current_user_company_id());
CREATE POLICY ocr_jobs_write ON ocr_import_jobs FOR ALL
  USING (company_id = current_user_company_id() AND current_user_role() IN ('admin', 'sales', 'finance'))
  WITH CHECK (company_id = current_user_company_id() AND current_user_role() IN ('admin', 'sales', 'finance'));

-- ============================================================================
-- 5. SYSTEM DEFAULT ROLE PERMISSIONS SEED
-- ============================================================================

INSERT INTO role_permissions (company_id, role, permission_key, is_allowed)
VALUES
  (NULL, 'admin', 'system.manage_settings', true),
  (NULL, 'admin', 'system.manage_users', true),
  (NULL, 'admin', 'product.manage_prices', true),
  (NULL, 'admin', 'delivery.override_qty', true),
  (NULL, 'admin', 'invoice.override_qty', true),
  (NULL, 'admin', 'document.cancel_final', true),
  (NULL, 'sales', 'customer.manage', true),
  (NULL, 'sales', 'quotation.manage', true),
  (NULL, 'sales', 'po.manage', true),
  (NULL, 'sales', 'so.manage', true),
  (NULL, 'sales', 'delivery.manage', true),
  (NULL, 'sales', 'invoice.manage', true),
  (NULL, 'sales', 'payment.view', true),
  (NULL, 'finance', 'invoice.manage', true),
  (NULL, 'finance', 'invoice.override_qty', true),
  (NULL, 'finance', 'tax_invoice.manage', true),
  (NULL, 'finance', 'adjustment_note.manage', true),
  (NULL, 'finance', 'payment.manage', true),
  (NULL, 'finance', 'receipt.manage', true),
  (NULL, 'finance', 'report.view_financial', true),
  (NULL, 'warehouse', 'so.view_and_process', true),
  (NULL, 'warehouse', 'delivery.manage', true),
  (NULL, 'warehouse', 'bast.manage', true),
  (NULL, 'warehouse', 'delivery_receipt.manage', true)
ON CONFLICT (role, permission_key) WHERE company_id IS NULL DO NOTHING;
